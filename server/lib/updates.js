// @ts-check
// ============================================================
// lib/updates.js — Détection des nouveaux chapitres (audit §15)
// ------------------------------------------------------------
// Cœur partagé entre :
//   · GET /api/me/updates (bouton « Mettre à jour » de la bibliothèque)
//   · la tâche de fond qui pousse une notification quand un nouveau
//     chapitre sort sur une série suivie (§15.3 — les deux briques,
//     détection + Web Push, existaient déjà mais n'étaient pas reliées).
//
// Améliorations §15 :
//   · filtre par statut (par défaut on ne re-scanne pas Terminé/Abandonné)
//   · les échecs de vérification sont REMONTÉS (plus de catch silencieux)
//   · vérification possible d'une seule série (fiche série)
//   · cooldown serveur sur les scans complets (15 min / utilisateur)
// ============================================================
// mysql2 rend [lignes, champs] pour un SELECT, [résultat, champs] pour une
// écriture : seul le SQL dit lequel, d'où `any`.
const { pool } = /** @type {{ pool: { query(sql: string, valeurs?: any[]): Promise<[any, any]> } }} */ (require('../config/db'));
const extensions = require('../extensions/loader');
const { planifier } = require('./ordonnanceur');
const { listeDe } = require('./formes-extensions');
const frequences = require('./frequences-categories');
const sourcesLiees = require('./sources-liees');
const { createNotification, purgerNotificationsLues, RETENTION_JOURS } = require('./notify');

// Concurrence bornée (reprend le mapLimit du controller, ici partagé)
async function mapLimit(items, limit, fn) {
    const out = new Array(items.length);
    let idx = 0;
    const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (idx < items.length) {
            const i = idx++;
            out[i] = await fn(items[i], i);
        }
    });
    await Promise.all(workers);
    return out;
}

// Cooldown en mémoire : uid → timestamp du dernier scan complet.
// (Un redémarrage remet à zéro — acceptable pour un garde-fou.)
const lastFullScan = new Map();
const FULL_SCAN_COOLDOWN_MS = 15 * 60 * 1000;

// ── BUG-13 : « déjà vérifié » n'est pas une erreur ──────────
// Le garde de 15 minutes ne retenait QUE l'horodatage. Pendant la fenêtre, le
// serveur n'avait donc rien à rendre et répondait 429 — un code d'ERREUR pour
// un état parfaitement normal. Relevé pendant l'audit sur 12 pages sur 20 :
// l'app se bridait elle-même, et chaque page affichait un échec en console
// alors que rien n'allait mal.
//
// On garde donc le DERNIER RÉSULTAT à côté de l'horodatage. Pendant la
// fenêtre, on le rend tel quel en 200, marqué comme non frais. C'est vrai —
// la donnée est réelle, seulement datée — et le garde reste entier : aucun
// scan sortant n'est déclenché.
//
// Cache borné : le résultat porte une entrée par série suivie (365 chez
// l'utilisateur de l'audit). Une Map sans limite ferait de ce garde-fou une
// fuite de mémoire sur un hub à plusieurs comptes.
const BoundedCache = require('./bounded-cache');
const derniersScans = new BoundedCache({ max: 50, ttl: FULL_SCAN_COOLDOWN_MS * 2 });

function fullScanCooldown(uid) {
    const last = lastFullScan.get(uid) || 0;
    const left = last + FULL_SCAN_COOLDOWN_MS - Date.now();
    return left > 0 ? left : 0;
}
// ── Reprendre un scan interrompu ───────────────────────
//
// Un scan de 496 series tient plusieurs minutes et parle a des sources
// lentes. S'il est coupe — fermeture de l'app, redemarrage, coupure
// reseau — tout etait a refaire : `jobs`, `lastFullScan` et `derniersScans`
// vivent en memoire et disparaissent avec le processus.
//
// Ce qui survit, en revanche, c'est `favorites.checked_at` : chaque serie
// examinee le pose. Il suffit donc de savoir QUAND le scan interrompu avait
// commence pour reconnaitre ce qu'il avait deja fait.
//
// Le marqueur est donc une date de depart, ecrite en base au lancement et
// effacee a l'arrivee. S'il est encore la au scan suivant, le precedent n'a
// pas fini : on reprend. Pas de fenetre glissante arbitraire — la regle est
// exacte, « deja examine PENDANT le scan interrompu ».
const CLE_SCAN = (uid) => `scan_en_cours:${uid}`;
// Au-dela, le marqueur est tenu pour perime : une serie examinee il y a huit
// heures merite d'etre revue, meme si le scan de l'epoque n'a jamais fini.
const REPRISE_MAX_MS = 6 * 60 * 60 * 1000;

async function marquerDebutScan(uid, quand) {
    try {
        await pool.query(
            'INSERT INTO app_settings (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)',
            [CLE_SCAN(uid), String(quand)]
        );
    } catch (e) { /* table absente : la reprise est un confort, pas un pre-requis */ }
}

async function effacerDebutScan(uid) {
    try { await pool.query('DELETE FROM app_settings WHERE k = ?', [CLE_SCAN(uid)]); }
    catch (e) { /* idem */ }
}

/** Date de depart du scan interrompu, ou null s'il n'y en a pas d'exploitable. */
async function debutScanInterrompu(uid) {
    try {
        const [[row]] = await pool.query('SELECT v FROM app_settings WHERE k = ?', [CLE_SCAN(uid)]);
        const t = row && Number(row.v);
        if (!t || !Number.isFinite(t)) return null;
        if (Date.now() - t > REPRISE_MAX_MS) return null;
        return t;
    } catch (e) { return null; }
}

function markFullScan(uid, resultat) {
    lastFullScan.set(uid, Date.now());
    if (resultat) derniersScans.set(`u:${uid}`, { ...resultat, checkedAt: Date.now() });
}

/** Dernier résultat connu, ou null si le cache l'a évincé. */
function dernierScan(uid) {
    return derniersScans.get(`u:${uid}`) || null;
}

/**
 * Scanne les séries suivies d'un utilisateur.
 * @param {number} uid
 * @param {object} opts
 *   scope   'active' (défaut : ignore Terminé/Abandonné) | 'all'
 *   mangaId vérifie UNE seule série (ignore scope/cooldown)
 *   lang    langues de chapitres ('fr,en' par défaut)
 *   notifyOnly  n'examine que les séries dont les notifications sont actives
 * @returns {{updates: Array, failures: Array, scanned: number, skipped: number}}
 */
// ── Mémo par série ──────────────────────────────────────────
// Une série vérifiée il y a moins de 20 minutes n'est pas redemandée au site :
// relancer « Mettre à jour » juste après un premier passage, ou l'enchaîner
// avec le scan de fond, ne coûte plus rien aux sources. Seule la forme
// compacte des chapitres est gardée (id + numéro), pas les listes complètes.
const MEMO_TTL = parseInt(process.env.UPDATES_MEMO_MS || String(20 * 60 * 1000), 10);
const memoSeries = new BoundedCache({ max: 5000, ttl: MEMO_TTL });
const MEMO_FORCE_MS = 3 * 60 * 1000;

/**
 * @param {import('../../extensions-community/extension').Source} src
 * @param {string} mangaId @param {string} lang
 * @param {{ force?: boolean, prio?: 'haute'|'normale'|'basse' }} [options]
 */
async function chapitresDe(src, mangaId, lang, { force = false, prio = 'normale' } = {}) {
    const cle = `${src.id}:${mangaId}:${lang}`;
    // Un clic manuel (force) revérifie, sauf ce qui vient de l'être : deux
    // clics rapprochés ne doivent pas doubler la charge sur les sites.
    const m = memoSeries.get(cle);
    if (m && (!force || Date.now() - m.at < MEMO_FORCE_MS)) return m.chaps;
    // Le délai ne court qu'une fois la requête PARTIE : l'attente dans la file
    // de la source (quand elle ralentit après un 429) n'est pas une panne.
    const data = await planifier(src.id, prio, () => withTimeout(src.getChapters(mangaId, { lang }), PER_SERIES_MS),
        { patient: prio !== 'haute' });
    const chaps = listeDe(data).map(c => ({
        id: c.id, chapter: c.chapter, title: c.title, publishedAt: c.publishedAt,
    }));
    memoSeries.set(cle, { chaps, at: Date.now() });
    return chaps;
}

/**
 * BIB-09 : les chapitres d'une série, complétés par ses autres sources. Sa
 * source muette ou désinstallée, les autres suffisent ; toutes muettes, c'est
 * l'erreur de la sienne qui remonte.
 */
async function chapitresDeSerie(f, lang, options) {
    const src = extensions.get(f.source || 'mangadex') || extensions.defaultSource();
    const lisible = (s) => !!s && typeof s.getChapters === 'function';
    const unite = (s) => (s && s.unit) || 'chapter';
    const autres = sourcesLiees.lire(f.liees).map((l) => ({ ...l, src: extensions.get(l.source) }))
        // Des tomes et des chapitres ne se numérotent pas pareil.
        .filter((l) => lisible(l.src) && (!lisible(src) || unite(l.src) === unite(src)));
    const [sienne, ...listes] = await Promise.allSettled([
        lisible(src) ? chapitresDe(src, f.manga_id, lang, options) : Promise.reject(new Error(`Source « ${f.source} » indisponible`)),
        ...autres.map((l) => chapitresDe(l.src, l.id, lang, options)),
    ]);
    const recues = listes.map((r, i) => ({ source: autres[i].source, chapitres: r.status === 'fulfilled' ? r.value : [] }));
    if (sienne.status === 'rejected' && !recues.some((r) => r.chapitres.length)) throw sienne.reason;
    return sourcesLiees.completer(sienne.status === 'fulfilled' ? sienne.value : [], recues);
}

// Timeout par série (robustesse) : une source lente/bloquée (Cloudflare,
// site HS) ne doit pas figer tout le scan.
const PER_SERIES_MS = 20000;
const withTimeout = (p, ms) => {
    let t;
    return Promise.race([
        p,
        new Promise((_, rej) => { t = setTimeout(() => rej(new Error('délai dépassé (source lente)')), ms); }),
    ]).finally(() => clearTimeout(t));
};

// ── Rythme de parution ─────────────────────────────────────
// À partir des dates des derniers chapitres (au plus dix) :
//   · « arret »      : rien depuis quatre mois ;
//   · « irregulier » : moins de 70 % des écarts autour de l'écart médian
//                      (entre sa moitié et son double), ou un trou de plus
//                      de six fois la médiane — une série qui sort par
//                      rafales (deux chapitres, puis deux mois de silence)
//                      a une médiane courte, mais pas de cadence ;
//   · « hebdo »      : écart médian ≤ 10 jours ;
//   · « mensuel »    : ≤ 45 jours ; au-delà, irrégulier.
// Moins de trois écarts datés : on ne sait pas, on ne dit rien.
const ARRET_JOURS = 120;
function rythmeDe(chapitres, maintenant = Date.now()) {
    const JOUR = 86400000;
    const dates = (chapitres || [])
        .map(c => (c?.publishedAt ? new Date(c.publishedAt).getTime() : NaN))
        .filter(Number.isFinite)
        .sort((a, b) => b - a)
        .slice(0, 10);
    if (!dates.length) return null;
    if ((maintenant - dates[0]) / JOUR > ARRET_JOURS) return { rythme: 'arret', jours: null };
    // Plusieurs chapitres le même jour (sortie groupée) : un seul écart.
    const jours = [...new Set(dates.map(d => Math.floor(d / JOUR)))];
    const ecarts = jours.slice(1).map((j, i) => jours[i] - j);
    if (ecarts.length < 3) return null;
    const tries = [...ecarts].sort((a, b) => a - b);
    const mediane = tries[Math.floor(tries.length / 2)];
    const reguliers = ecarts.filter(e => e >= mediane / 2 && e <= mediane * 2).length;
    if (reguliers / ecarts.length < 0.7 || tries[tries.length - 1] > mediane * 6) return { rythme: 'irregulier', jours: mediane };
    if (mediane <= 10) return { rythme: 'hebdo', jours: mediane };
    if (mediane <= 45) return { rythme: 'mensuel', jours: mediane };
    return { rythme: 'irregulier', jours: mediane };
}

async function scanUserUpdates(uid, { scope = 'active', mangaId = null, lang = 'fr,en', notifyOnly = false, force = false, onProgress = null, abandonnees = false, jeton = null } = {}) {
    const debutDeCeScan = Date.now();
    const params = [uid];
    let where = 'f.user_id = ?';
    if (mangaId) { where += ' AND f.manga_id = ?'; params.push(mangaId); }
    // BIB-20 : une série archivée n'est plus vérifiée, sauf à la demande
    // depuis sa fiche (« Vérifier les chapitres » sur CETTE série).
    else where += ' AND f.archived_at IS NULL';
    // Audit AMEL-54 : `notifyOnly` ne concerne QUE la tâche de fond. Le bouton
    // « Mettre à jour » de la bibliothèque doit continuer à tout vérifier —
    // couper les notifications d'une série n'est pas cesser de la suivre.
    if (notifyOnly) where += ' AND f.notify > 0';
    const [favs] = await pool.query(
        // Audit DB-02 : le statut est une colonne de `favorites` depuis la
        // migration 7 — plus de LEFT JOIN sur cette requête, qui tourne pour
        // chaque compte à chaque scan de mises à jour.
        `SELECT f.manga_id, f.source, f.title, f.cover, f.last_chapter, f.status, f.checked_at, f.latest_at, f.notify, f.category, f.liees
         FROM favorites f
         WHERE ${where}`,
        params
    );
    if (!favs.length) { await effacerDebutScan(uid); return { updates: [], failures: [], scanned: 0, skipped: 0, repris: 0 }; }

    // §15.2 : ne pas re-scanner les séries Terminé/Abandonné par défaut
    const SKIP_STATUS = new Set(['completed', 'dropped']);
    // Exception : la tâche de fond (`abandonnees`) jette encore un œil aux
    // séries ABANDONNÉES, une fois par semaine au plus. Beaucoup ont été
    // laissées parce qu'elles ne paraissaient plus ; c'est leur RETOUR qu'on
    // veut pouvoir signaler — et seulement lui (voir backgroundScan).
    const SEMAINE = 7 * 86400000;
    const revoirAbandonnee = (f) => abandonnees && f.status === 'dropped'
        && (!f.checked_at || Date.now() - new Date(f.checked_at).getTime() > SEMAINE);
    let targets = (mangaId || scope === 'all')
        ? favs
        : favs.filter(f => !SKIP_STATUS.has(f.status) || revoirAbandonnee(f));
    // MAJ-04 : à chaque catégorie son rythme. Une demande portant sur une
    // série, ou sur tout, reste entière ; « jamais » vaut aussi pour le bouton.
    if (!mangaId && scope !== 'all') {
        const parCategorie = await frequences.duCompte(uid);
        targets = targets.filter(f => frequences.aVerifier(f, parCategorie, { tacheDeFond: notifyOnly }));
        // SRC-04 : et à chaque source le sien, réglé par l'administrateur.
        const reglagesSources = require('./reglages-sources');
        targets = targets.filter(f => reglagesSources.aVerifier(f, { tacheDeFond: notifyOnly }));
    }
    const skipped = favs.length - targets.length;

    // Reprise. Une demande portant sur UNE serie ne reprend pas : on
    // designe precisement ce qu'on veut revoir.
    //
    // `force` NON PLUS n'annule la reprise, et c'est délibéré : il veut
    // dire « ne te sers pas du cache de chapitres », pas « refais ce que
    // tu viens de faire ». Les series sautees ici ont ete examinees il y
    // a quelques minutes, pendant le scan qui a ete coupe — les revoir
    // ne rendrait rien de plus, et c'est justement le bouton de
    // rafraichissement de la bibliotheque qui force, donc celui qu'on
    // reclique apres une interruption.
    let repris = 0;
    const depuis = mangaId ? null : await debutScanInterrompu(uid);
    if (depuis) {
        const avant = targets.length;
        targets = targets.filter(f => !(f.checked_at && new Date(f.checked_at).getTime() >= depuis));
        repris = avant - targets.length;
    }
    await marquerDebutScan(uid, debutDeCeScan);

    const [readRows] = await pool.query(
        'SELECT manga_id, chapter_number FROM read_chapters WHERE user_id = ?', [uid]
    );
    const progressByManga = {};
    try {
        const [progRows] = await pool.query('SELECT manga_id, chapter_number FROM progress WHERE user_id = ?', [uid]);
        progRows.forEach(r => { progressByManga[r.manga_id] = r.chapter_number; });
    } catch (e) { /* table absente : on s'en tient aux chapitres marqués lus */ }
    const readByManga = {};
    readRows.forEach(r => {
        (readByManga[r.manga_id] = readByManga[r.manga_id] || new Set()).add(r.chapter_number);
    });

    const failures = [];
    let faits = 0;
    const signaler = () => { if (onProgress) try { onProgress({ faits, total: targets.length }); } catch (e) { /* observateur fautif */ } };
    // Une file par source : une source lente ou freinée (429) n'immobilise
    // plus les séries des autres sources derrière elle.
    const parSource = new Map();
    targets.forEach(f => {
        const k = f.source || 'mangadex';
        if (!parSource.has(k)) parSource.set(k, []);
        parSource.get(k).push(f);
    });
    // UPD-07 : ordre utile. Les séries EN COURS d'abord — ce sont elles dont
    // on attend la suite —, puis celles vérifiées il y a le plus longtemps.
    // Arrêté en route, un scan a donc déjà fait le plus important.
    const quand = (f) => (f.checked_at ? new Date(f.checked_at).getTime() : 0);
    for (const groupe of parSource.values()) {
        groupe.sort((a, b) => ((a.status === 'reading' ? 0 : 1) - (b.status === 'reading' ? 0 : 1)) || (quand(a) - quand(b)));
    }
    let annulees = 0;
    const results = (await Promise.all([...parSource.values()].map(groupe =>
        mapLimit(groupe, 4, async (f) => {
            try { return await examinerSerie(f); }
            finally { faits++; signaler(); }
        })
    ))).flat();

    async function examinerSerie(f) {
        // UPD-07 : « Arrêter » — les séries pas encore commencées sont
        // laissées ; celles déjà en vol se terminent normalement.
        if (jeton && jeton.annule) { annulees++; return null; }
        let chaps = [];
        try {
            chaps = await chapitresDeSerie(f, lang, { force: force || !!mangaId, prio: mangaId ? 'haute' : 'normale' });
        } catch (e) {
            // §15.2 : l'échec est remonté, plus jamais avalé en silence
            failures.push({ mangaId: f.manga_id, title: f.title || f.manga_id, cover: f.cover || null, source: f.source, error: String(e.message || e).slice(0, 200) });
            return null;
        }
        if (!chaps.length) return null;

        const readSet = readByManga[f.manga_id] || new Set();
        const latest  = chaps[0];   // trié desc par les extensions
        // « Non lu » = APRÈS l'endroit où l'on en est. Beaucoup de lecteurs
        // reprennent une série au chapitre 1192 sans avoir marqué les 1191
        // précédents : les compter comme non lus annonçait « 1192 nouveaux »
        // sur One Piece, lu à jour. Le plafond est le plus loin des deux :
        // le chapitre de la PROGRESSION (où l'on est). Pas le plus haut chapitre
        // marqué lu : lire le 10 et le 12 en sautant le 11 doit laisser le 11
        // à lire.
        let plafond = -Infinity;
        const pc = Number(progressByManga[f.manga_id]);
        if (Number.isFinite(pc) && pc > plafond) plafond = pc;
        const unread  = chaps.filter(c => !readSet.has(c.chapter) && !(Number(c.chapter) <= plafond));
        // Audit AMEL-55 : « Lire maintenant » doit ouvrir le PREMIER non lu,
        // pas le dernier paru. Sur trois chapitres en retard, envoyer au plus
        // récent fait sauter les deux du milieu.
        // FIC-04 : le même chapitre par deux équipes n'est à lire qu'une fois.
        const aLire = new Set(unread.map(c => String(c.chapter))).size;
        const premierNonLu = unread.length
            ? unread.reduce((a, b) => (Number(a.chapter) <= Number(b.chapter) ? a : b))
            : null;

        // Le vrai nombre de non-lus, gardé en base : la bibliothèque l'affiche
        // ensuite sans rien estimer, même après un redémarrage.
        const parution = latest?.publishedAt ? new Date(latest.publishedAt) : null;
        pool.query(
            `UPDATE favorites SET last_chapter = COALESCE(?, last_chapter), unread_count = ?,
                latest_at = COALESCE(?, latest_at), checked_at = NOW()
             WHERE user_id = ? AND manga_id = ?`,
            [latest?.chapter ?? null, aLire,
             parution && !Number.isNaN(parution.getTime()) ? parution : null, uid, f.manga_id]
        ).catch(() => { /* colonne absente (migration 22 pas encore passée) : sans gravité */ });
        // Rythme de parution, à part : une base sans la migration 27 ne doit
        // pas perdre la mise à jour ci-dessus.
        const r = rythmeDe(chaps);
        if (r) {
            pool.query('UPDATE favorites SET rythme = ?, rythme_jours = ? WHERE user_id = ? AND manga_id = ?',
                [r.rythme, r.jours, uid, f.manga_id]).catch(() => { /* migration 27 pas encore passée */ });
        }

        // Retour après une longue pause : la parution précédente connue date
        // d'au moins RETOUR_JOURS avant celle-ci.
        const avant = f.latest_at ? new Date(f.latest_at).getTime() : NaN;
        const ecart = parution ? (parution.getTime() - avant) / 86400000 : NaN;
        const retour = Number.isFinite(ecart) && ecart >= RETOUR_JOURS ? { jours: Math.round(ecart) } : null;

        return {
            mangaId:    f.manga_id,
            status:     f.status || null,
            groupee:    f.notify === 2,
            category:   f.category || null,
            retour,
            source:     f.source || 'mangadex',
            title:      f.title || f.manga_id,
            cover:      f.cover || null,
            latest:     latest ? { id: latest.id, chapter: latest.chapter, title: latest.title, publishedAt: latest.publishedAt } : null,
            resume:     premierNonLu ? { id: premierNonLu.id, chapter: premierNonLu.chapter } : null,
            unreadCount: aLire,
            hasNew:     latest && f.last_chapter != null && latest.chapter > f.last_chapter,
        };
    }

    const updates = results.filter(Boolean)
        .sort((a, b) => (b.hasNew - a.hasNew) || (b.unreadCount - a.unreadCount));
    // Arrive au bout : le marqueur s'efface. S'il reste, c'est que le scan
    // n'est pas alle jusqu'ici — et c'est exactement ce qu'on veut savoir.
    await effacerDebutScan(uid);
    return { updates, failures, scanned: targets.length - annulees, skipped, repris, ...(annulees ? { annulees } : {}) };
}

// ── §15.3/15.4-6/7 : tâche de fond → notification « nouveau chapitre » ──
// Pour chaque utilisateur ayant une bibliothèque, scanne ses séries et
// notifie celles avec du nouveau. createNotification() enregistre la notif
// in-app (cloche du header) ET tente le Web Push si un abonnement existe.
// (Avant : seuls les abonnés push étaient scannés — dans l'app desktop
// personne ne s'abonne au push, donc la cloche restait vide à jamais.)
// Au-delà de deux mois sans chapitre, une parution est un RETOUR : c'est
// souvent ce qui a fait mettre la série en pause, ou l'abandonner.
const RETOUR_JOURS = 60;

/** Titre et corps de la notification d'une série qui a du nouveau. */
function contenuNotification(f, cible) {
    if (f.retour) {
        const mois = Math.max(2, Math.round(f.retour.jours / 30));
        return {
            title: `De retour après ${mois} mois`,
            body: `${f.title} reprend : chap. ${cible.chapter}`
                + (f.status === 'paused' || f.status === 'dropped' ? ' — tu l’avais mise de côté' : ''),
        };
    }
    // Audit AMEL-53 : le compte de chapitres en retard est la seule
    // information utile quand on en a plusieurs — « Chap. 14 » ne dit pas
    // qu'il en reste trois à lire avant.
    return f.unreadCount > 1
        ? { title: `${f.unreadCount} nouveaux chapitres`, body: `${f.title} · ${f.unreadCount} chapitres à lire (reprends au ${cible.chapter})` }
        : { title: 'Nouveau chapitre', body: `${f.title} · Chap. ${cible.chapter}` };
}

/** CPT-10 : les catégories que l'utilisateur a cachées (réglage du compte). */
async function categoriesCachees(uid) {
    try {
        const [[row]] = await pool.query('SELECT data FROM user_settings WHERE user_id = ?', [uid]);
        const data = row ? (typeof row.data === 'string' ? JSON.parse(row.data) : row.data) : null;
        const l = data && data.libCatMasquees;
        return new Set(Array.isArray(l) ? l.filter((c) => typeof c === 'string') : []);
    } catch (e) { return new Set(); }
}

let scanRunning = false;
async function backgroundScan() {
    if (scanRunning) return;   // jamais deux scans en parallèle
    scanRunning = true;
    try {
        // Audit AMEL-56 : une purge par cycle suffit, et elle doit passer même
        // si aucun utilisateur n'est éligible au scan.
        const purgees = await purgerNotificationsLues();
        if (purgees) console.log(`[notif] ${purgees} notification(s) lues de plus de ${RETENTION_JOURS} j purgées`);

        // Audit AMEL-54 : la fréquence est propre au compte. Le planificateur
        // continue de battre toutes les 4 h — c'est le pas le plus fin — mais
        // chaque utilisateur n'est scanné que si SON intervalle est écoulé.
        // `notif_every_hours = 0` coupe les notifications sans toucher au
        // suivi des séries.
        const [users] = await pool.query(
            `SELECT DISTINCT f.user_id, u.notif_every_hours, u.last_notif_scan
             FROM favorites f JOIN users u ON u.id = f.user_id
             WHERE f.notify > 0 AND f.archived_at IS NULL AND u.notif_every_hours > 0`
        );
        for (const u of users) {
            try {
                const dernier = u.last_notif_scan ? new Date(u.last_notif_scan).getTime() : 0;
                if (Date.now() - dernier < u.notif_every_hours * 3600 * 1000) continue;
                await pool.query('UPDATE users SET last_notif_scan = NOW() WHERE id = ?', [u.user_id]);
                const { updates } = await scanUserUpdates(u.user_id, { scope: 'active', notifyOnly: true, abandonnees: true });
                // Une série abandonnée ne se signale QUE si elle revient d'une
                // longue pause : un chapitre ordinaire, on l'a choisi de ne plus le suivre.
                // CPT-10 : une catégorie cachée ne s'annonce jamais : une
                // notification s'affiche sur l'écran verrouillé du téléphone.
                const cachees = await categoriesCachees(u.user_id);
                const fresh = updates.filter(x => x.hasNew && x.latest && (x.status !== 'dropped' || x.retour)
                    && !(x.category && cachees.has(x.category)));
                // Audit N46 : l'ancien `fresh.slice(0, 5)` budgétisait AVANT le
                // garde anti-doublon — des séries déjà notifiées consommaient le
                // quota, et tout ce qui dépassait la 5e place était abandonné
                // (jamais reporté). Désormais : on écarte d'abord les doublons,
                // on notifie jusqu'à 5 NOUVELLES séries, et le surplus reste
                // non-notifié → il sera repris au cycle suivant (le chapitre
                // reste « nouveau » tant qu'il n'est pas lu).
                // FON-07 : « le reste au cycle suivant » n'arrivait jamais. Le
                // même scan enregistre le dernier chapitre de TOUTES les séries :
                // au cycle suivant, aucune n'était plus « nouvelle ». Rejoué :
                // douze séries à jour, cinq annonces, puis plus aucune.
                // On garde la limite de cinq notifications distinctes, et le
                // reste part dans UNE notification qui les résume.
                const aAnnoncer = [];
                for (const f of fresh) {
                    // Audit AMEL-55 : on ouvre le premier chapitre NON LU, pas
                    // le dernier paru — sinon trois chapitres de retard font
                    // sauter les deux du milieu.
                    const cible = f.resume || f.latest;
                    const link = `/chapitre.html?manga=${encodeURIComponent(f.mangaId)}&chapter=${encodeURIComponent(cible.id)}&source=${encodeURIComponent(f.source)}`;
                    // Garde anti-doublon : même chapitre déjà notifié → on passe
                    try {
                        const [[dup]] = await pool.query(
                            'SELECT id FROM notifications WHERE user_id = ? AND type = ? AND link = ? LIMIT 1',
                            [u.user_id, 'new_chapter', link]
                        );
                        if (dup) continue;
                    } catch (e) { /* table absente : createNotification l'ignorera aussi */ }
                    aAnnoncer.push({ f, cible, link });
                }
                for (const { f, cible, link } of aAnnoncer.slice(0, 5)) {
                    await createNotification(u.user_id, {
                        type: 'new_chapter',
                        ...contenuNotification(f, cible),
                        link,
                        image: f.cover || null,
                        groupKey: f.mangaId,
                        groupee: f.groupee,
                    });
                }
                const reste = aAnnoncer.slice(5);
                if (reste.length) {
                    const titres = reste.map(x => x.f.title).filter(Boolean);
                    await createNotification(u.user_id, {
                        type: 'new_chapter_resume',
                        title: `${reste.length} autres séries ont de nouveaux chapitres`,
                        body: titres.slice(0, 6).join(', ') + (titres.length > 6 ? `… (+${titres.length - 6})` : ''),
                        link: '/bibliotheque.html',
                    });
                }
            } catch (e) { /* utilisateur suivant */ }
        }
    } catch (e) { /* table absente ou DB down : prochain cycle */ }
    finally { scanRunning = false; }
    await require('./reparation-couvertures').lancerPasse();   // COV-03
}

// ── Scan en tâche de fond, suivi par le client ─────────────
// Avant : une seule requête HTTP qui durait tant que TOUTE la bibliothèque
// n'était pas vérifiée — plusieurs minutes pour 400 séries, au-delà du délai
// du client (« serveur trop long »), sans aucune progression visible.
// Désormais le scan tourne ici ; le client relit l'état toutes les secondes
// et affiche « 142 / 491 ». Un second clic rejoint le scan en cours.
// ── Les scans termines ne doivent pas s'accumuler ────────
//
// `jobs` etait une Map jamais purgee. Chaque scan termine y gardait son
// resultat COMPLET — la liste des mises a jour et celle des echecs pour les
// 495 series de la bibliotheque, avec titres et couvertures — et l'y gardait
// pour la duree de vie du processus.
//
// Sur un hub a un seul compte, cela fait une entree qui ne se libere jamais.
// Sur un hub partage, une par compte ayant lance un scan, et rien ne les
// enleve.
//
// ── La regle qui compte ──
//
// On ne retire JAMAIS un job en cours. Le client interroge l'avancement
// jusqu'a ce que l'etat change ; si le job disparaissait entre deux appels,
// `scanUpdates` verrait `null`, sortirait de sa boucle et rendrait un
// resultat VIDE — un scan qui a bien tourne, presente comme n'ayant rien
// trouve. C'est pire que de garder la memoire.
/**
 * @typedef {object} Job
 * @property {string} id
 * @property {'en_cours'|'fini'} etat  un échec est « fini », avec `erreur`
 * @property {number} faits            séries vérifiées
 * @property {number} total
 * @property {number} startedAt
 * @property {number} [finishedAt]
 * @property {{ annule: boolean }} jeton  partagé avec le scan, qui le relit
 * @property {any} [resultat]
 * @property {string} [erreur]
 */
/** @type {Map<number, Job>} */
const jobs = new Map();   // uid -> job

// Dix minutes : le client finit d'interroger en quelques dizaines de
// secondes au plus, et peut relire le resultat apres coup. Au-dela, il le
// redemandera.
const RETENTION_JOB_MS = 10 * 60 * 1000;
const MAX_JOBS = 50;

function purgerJobs() {
    const maintenant = Date.now();
    for (const [uid, j] of jobs) {
        if (j.etat === 'en_cours') continue;                 // jamais un scan vivant
        if (maintenant - (j.finishedAt || 0) > RETENTION_JOB_MS) jobs.delete(uid);
    }
    // Filet : si beaucoup de comptes scannent dans la meme fenetre, on retire
    // les plus anciens TERMINES plutot que de laisser la Map grossir.
    if (jobs.size <= MAX_JOBS) return;
    const finis = [...jobs.entries()]
        .filter(([, j]) => j.etat !== 'en_cours')
        .sort((a, b) => (a[1].finishedAt || 0) - (b[1].finishedAt || 0));
    for (const [uid] of finis.slice(0, jobs.size - MAX_JOBS)) jobs.delete(uid);
}

/** Ce que le client reçoit. @param {Job|null} [j] */
function vueJob(j) {
    if (!j) return null;
    return {
        id: j.id, etat: j.etat, faits: j.faits, total: j.total,
        startedAt: j.startedAt, finishedAt: j.finishedAt || null,
        ...(j.etat === 'fini' ? { ...j.resultat, frais: true, checkedAt: j.finishedAt } : {}),
        ...(j.erreur ? { erreur: j.erreur } : {}),
        ...(j.jeton && j.jeton.annule ? { annule: true } : {}),
    };
}

/** UPD-07 : arrête le scan en cours de ce compte (les séries en vol finissent). */
function annulerScan(uid) {
    const j = jobs.get(uid);
    if (!j || j.etat !== 'en_cours') return vueJob(j) || { etat: 'aucun' };
    j.jeton.annule = true;
    return vueJob(j);
}

function lancerScan(uid, opts = {}) {
    purgerJobs();
    const courant = jobs.get(uid);
    if (courant && courant.etat === 'en_cours') return vueJob(courant);
    /** @type {Job} */
    const j = { id: Date.now().toString(36), etat: 'en_cours', faits: 0, total: 0, startedAt: Date.now(), jeton: { annule: false } };
    jobs.set(uid, j);
    scanUserUpdates(uid, { ...opts, jeton: j.jeton, onProgress: ({ faits, total }) => { j.faits = faits; j.total = total; } })
        // Un scan arrêté n'ouvre pas le délai de 15 min : il n'a pas tout vu.
        .then(r => { j.resultat = r; j.total = r.scanned; j.faits = r.scanned; if (!r.annulees) markFullScan(uid, r); })
        .catch(e => { j.erreur = String(e && e.message || e).slice(0, 200); })
        .finally(() => {
            j.etat = 'fini'; j.finishedAt = Date.now();
            // COV-03 : un scan vient de redemander chaque série ; on en profite
            // pour réparer les couvertures absentes ou mortes, en arrière-plan.
            require('./reparation-couvertures').lancerPasse();
        });
    return vueJob(j);
}

// La purge tourne aussi ICI, et pas seulement au lancement : sur un hub a un
// seul compte, le scan suivant peut n'arriver que des jours plus tard, et le
// resultat precedent occuperait la memoire jusque-la. Le client interroge cet
// endroit a chaque consultation, ce qui en fait le bon endroit pour balayer.
// Pas de minuteur : il faudrait l'`unref` pour ne pas retenir le processus,
// et deux points d'appel suffisent.
function etatScan(uid) { purgerJobs(); return vueJob(jobs.get(uid)); }

module.exports = { rythmeDe, scanUserUpdates, fullScanCooldown, markFullScan, dernierScan, backgroundScan, lancerScan, annulerScan, etatScan, contenuNotification, categoriesCachees };
