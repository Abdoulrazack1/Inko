// ============================================================
// veille-seule.js — chercher les nouveaux chapitres sans PC (MOB-28)
// ------------------------------------------------------------
// Le hub vérifie les séries suivies à son rythme. Sans lui, personne ne le
// faisait : ni le bouton « Vérifier », ni les pastilles, ni la cloche. Ici, le
// téléphone demande lui-même à ses sources, avec les règles du hub
// (nouveautes-regles.js), et range le résultat dans la bibliothèque.
//
// Une page quittée emporte sa vérification : ce qui est fait s'enregistre au
// fur et à mesure, et la page suivante reprend où la précédente s'est arrêtée,
// en commençant par les séries vues il y a le plus longtemps.
// ============================================================
(function () {
    'use strict';
    const R = window.InkoNouveautes, HEURE = 3600e3, JOUR = 24 * HEURE;
    const QUAND = 'inko_veille_quand';       // heure de la prochaine vérification complète
    const PAR_SOURCE = 2, PAUSE = 300;       // deux séries à la fois, et un temps entre deux demandes : un site n'est pas pressé
    const DELAI = 25000, LOT = 8;            // une série au plus ; et tous les combien on enregistre
    const FRAICHE = 3 * 60e3;                // vérifiée il y a moins de trois minutes : on ne redemande pas

    const moi = () => window.INKO_MOI_LOCAL;
    const temps = (d) => (d ? new Date(d).getTime() || 0 : 0);
    const numero = (v) => (v == null || v === '' || !Number.isFinite(+v) ? v : +v);
    const attendre = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
    const preference = (cle) => { try { return window.Storage?.getPref?.(cle); } catch (e) { return undefined; } };
    const statut = (s, f) => (s.library[f.mangaId] || {}).status || f.status || null;

    /** Les chapitres d'une série chez une source, comme les rend le moteur du téléphone. */
    async function lire(source, id, langues) {
        let t;
        const demande = window.INKO_SOURCES_EMBARQUEES?.repondre(`/sources/${encodeURIComponent(source)}/mangas/${encodeURIComponent(id)}/chapters?lang=${encodeURIComponent(langues)}`);
        try {
            const r = await Promise.race([demande, new Promise((_, non) => { t = setTimeout(() => non(new Error('Cette source met trop de temps à répondre.')), DELAI); })]);
            if (!r) throw new Error('Cette source demande un PC.');
            return r.results || r.chapters || [];
        } finally { clearTimeout(t); }
    }

    /** Ceux de sa source, complétés par ses autres sources (BIB-09). */
    async function chapitresDe(f, langues) {
        const liees = (f.liees || []).slice(0, 5);
        const [sienne, ...autres] = await Promise.allSettled([lire(f.source || 'mangadex', f.mangaId, langues), ...liees.map((l) => lire(l.source, l.id, langues))]);
        const recues = autres.map((r, i) => ({ source: liees[i].source, chapitres: r.status === 'fulfilled' ? r.value : [] }));
        if (sienne.status === 'rejected' && !recues.some((r) => r.chapitres.length)) throw sienne.reason;
        return R.completer(sienne.status === 'fulfilled' ? sienne.value : [], recues);
    }

    /** Une série jamais revue depuis, telle que la bibliothèque la connaît. */
    const connue = (s, f) => ({
        mangaId: f.mangaId, source: f.source || 'mangadex', title: f.title || f.mangaId, cover: f.cover || null, status: statut(s, f), category: f.category || null,
        latest: f.lastChapter == null ? null : { id: null, chapter: f.lastChapter, title: null, publishedAt: f.latestAt || null }, resume: null,
        unreadCount: f.unreadCount || 0, hasNew: false, retour: null, groupee: false,
    });

    /** Vérifie une série et range ce qu'on a appris. La série a pu être retirée entre-temps. */
    async function verifier(id, langues) {
        const avant = moi()._etat().favorites.find((x) => String(x.mangaId) === id);
        const chapitres = await chapitresDe(avant, langues);
        const s = moi()._etat(), f = s.favorites.find((x) => String(x.mangaId) === id);
        if (!f) return null;
        f.checkedAt = new Date().toISOString();
        if (!chapitres.length) return null;
        // Les règles attendent le plus récent d'abord ; MangaDex, ici, rend le premier.
        const rang = (c) => (typeof c.chapter === 'number' ? c.chapter : -Infinity);
        const ranges = chapitres.map((c) => ({ ...c, chapter: numero(c.chapter) })).sort((a, b) => (rang(a) === rang(b) ? 0 : rang(b) - rang(a)));
        const u = R.examiner({ ...f, status: statut(s, f), groupee: false }, ranges, {
            lus: new Set((s.readChapters[id] || []).map((c) => numero(c.chapter)).filter((n) => n != null)),
            position: s.progress[id]?.chapter,
        });
        f.lastChapter = u.latest.chapter ?? f.lastChapter ?? null;
        f.unreadCount = u.unreadCount;
        if (temps(u.latest.publishedAt)) f.latestAt = new Date(u.latest.publishedAt).toISOString();
        const r = R.rythmeDe(chapitres);
        if (r) { f.rythme = r.rythme; f.rythmeJours = r.jours; }
        return u;
    }

    // ── L'annonce, dans la cloche et les canaux reliés (MOB-30) ─
    function deposer(n) { if (moi().deposerNotification(n)) window.InkoCanauxSeul?.ajouter(n); }
    function annonceur() {
        const autres = [], groupe = 'reste|' + Date.now();
        let faites = 0;
        return (u) => {
            const s = moi()._etat(), cachees = new Set([].concat(preference('libCatMasquees') || []));
            if (s.notifWatch[u.mangaId] === false || !R.aAnnoncer(u, cachees)) return;
            const link = R.lienDe(u);
            if (s.notifications.some((n) => n.link === link)) return;
            if (faites < R.DISTINCTES) {
                faites++;
                deposer({ type: 'new_chapter', ...R.contenu(u), link, image: u.cover, mangaId: u.mangaId, cle: 'chap|' + link });
                return;
            }
            autres.push(u.title);
            s.notifications = s.notifications.filter((n) => n.groupe !== groupe);
            deposer({ type: 'new_chapter_resume', ...R.resumer(autres), groupe, cle: groupe + '|' + autres.length });
        };
    }

    // ── La vérification ────────────────────────────────────────
    /** @type {any} */
    let travail = null;   // { faits, total, etat, annule, promesse, … }

    /**
     * Qui vérifier. À la demande : tout ce qui se suit, sauf ce qui vient de
     * l'être. De lui-même : ce qui n'a pas été vu depuis l'intervalle choisi.
     */
    function aVoir(s, { scope = 'active', age = FRAICHE, seul = false } = {}) {
        const t = Date.now();
        return s.favorites.filter((f) => {
            const e = statut(s, f), vue = t - temps(f.checkedAt);
            if (f.archivedAt || vue < age) return false;
            if (seul && s.notifWatch[f.mangaId] === false) return false;
            if (scope === 'all') return true;
            // Une série abandonnée se revoit une fois par semaine : on guette son retour.
            return e !== 'completed' && (e !== 'dropped' || (seul && vue > 7 * JOUR));
        }).sort((a, b) => ((statut(s, a) === 'reading' ? 0 : 1) - (statut(s, b) === 'reading' ? 0 : 1)) || (temps(a.checkedAt) - temps(b.checkedAt)));
    }

    function lancer(o = {}) {
        if (travail && travail.etat === 'en_cours') {
            // Une vérification demandée prend la place de celle qui tournait en silence.
            if (!travail.seul || o.seul) return travail;
            travail.annule = true;
        }
        const s = moi()._etat(), langues = o.lang || preference('readingLang') || 'fr,en', cibles = aVoir(s, o), annoncer = annonceur();
        /** @type {any} */
        const j = travail = { id: Date.now().toString(36), etat: 'en_cours', faits: 0, total: cibles.length, startedAt: Date.now(), annule: false, seul: !!o.seul, updates: [], failures: [], promesse: null };
        const vues = new Set(), parSource = new Map();
        for (const f of cibles) { const k = f.source || 'mangadex'; if (!parSource.has(k)) parSource.set(k, []); parSource.get(k).push(f); }
        let depuis = 0;
        const noter = () => { j.faits++; if (++depuis >= LOT) { depuis = 0; moi()._ecrire(); } };
        const suivre = async (file) => {
            while (file.length && !j.annule) {
                const f = file.shift(), id = String(f.mangaId);
                try {
                    const u = await verifier(id, langues);
                    if (u) { j.updates.push(u); annoncer(u); }
                } catch (e) {
                    j.failures.push({ mangaId: id, title: f.title || id, cover: f.cover || null, source: f.source, error: String(e?.message || e).slice(0, 200) });
                }
                vues.add(id); noter();
                if (file.length) await attendre(PAUSE);
            }
        };
        j.promesse = Promise.all([...parSource.values()].flatMap((file) => Array.from({ length: PAR_SOURCE }, () => suivre(file)))).then(() => {
            const e = moi()._etat();
            // Celles qu'on n'a pas redemandées comptent avec ce qu'on en sait.
            for (const f of e.favorites) if (!vues.has(String(f.mangaId)) && !f.archivedAt && f.unreadCount) j.updates.push(connue(e, f));
            j.updates.sort((a, b) => (+b.hasNew - +a.hasNew) || (b.unreadCount - a.unreadCount));
            j.etat = 'fini'; j.finishedAt = Date.now();
            if (!j.annule) prochaine(e);
            moi()._ecrire();
            window.MH?.refreshNotifBadge?.();
            return window.InkoCanauxSeul?.vider();
        }).then(() => j);
        return j;
    }
    /** Quand revenir : l'intervalle choisi, ou jamais. */
    function prochaine(s) {
        const h = s.notifPrefs.everyHours;
        try { localStorage.setItem(QUAND, String(h ? Date.now() + h * HEURE : Number.MAX_SAFE_INTEGER)); } catch (e) { /* stockage plein */ }
    }
    // Ce qui a été vérifié depuis le dernier enregistrement survit à la page.
    window.addEventListener('pagehide', () => { if (travail?.etat === 'en_cours') moi()._ecrire(); });

    const vue = (j) => ({
        id: j.id, etat: j.etat, faits: j.faits, total: j.total, startedAt: j.startedAt, finishedAt: j.finishedAt || null, local: true,
        ...(j.etat === 'fini' ? { updates: j.updates, failures: j.failures, scanned: j.faits, skipped: 0, repris: 0, frais: true, checkedAt: j.finishedAt } : {}),
        ...(j.annule ? { annule: true } : {}),
    });

    /** Les routes du hub : `/me/updates/scan`, et `/me/updates?manga=…`. */
    async function repondre(method, quoi, q, corps) {
        if (quoi === 'scan') {
            if (method === 'POST') return vue(lancer({ lang: corps?.lang, scope: corps?.scope, age: corps?.force ? FRAICHE : HEURE }));
            if (method === 'DELETE' && travail) travail.annule = true;
            // Le premier rendez-vous attend la fin si elle est proche : une petite bibliothèque répond d'un coup.
            if (method === 'GET' && travail?.etat === 'en_cours') await Promise.race([travail.promesse, attendre(700)]);
            return travail ? vue(travail) : { etat: 'aucun' };
        }
        const id = String(q.get('manga')), f = moi()._etat().favorites.find((x) => String(x.mangaId) === id);
        const r = { updates: [], failures: [], scanned: f ? 1 : 0, skipped: 0, repris: 0, frais: true, checkedAt: Date.now(), local: true };
        if (!f) return r;
        try {
            const u = await verifier(id, q.get('lang') || 'fr,en');
            if (u) r.updates.push(u);
            moi()._ecrire();
        } catch (e) { r.failures.push({ mangaId: id, title: f.title || id, cover: f.cover || null, source: f.source, error: String(e?.message || e).slice(0, 200) }); }
        return r;
    }

    /** De lui-même, à l'ouverture d'une page : ce qui est dû, sans rien afficher. */
    function passer() {
        window.InkoCanauxSeul?.vider();   // ce qu'une page quittée n'a pas eu le temps d'envoyer
        const s = moi()._etat(), h = s.notifPrefs.everyHours;
        if (!h || navigator.onLine === false || window.MH?.modeStrict?.() || /** @type {any} */ (navigator).connection?.saveData) return null;
        if (!aVoir(s, { seul: true, age: h * HEURE }).length) { prochaine(s); return null; }
        return lancer({ seul: true, age: h * HEURE }).promesse;
    }

    window.InkoVeilleSeule = { repondre, passer, _lancer: lancer, _aVoir: aVoir };
})();
