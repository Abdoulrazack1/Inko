// ============================================================
// lib/suivi/index.js — services de suivi derrière une même interface (SUI-02)
// ------------------------------------------------------------
// MangaUpdates, Kitsu, Shikimori, Bangumi, MangaBaka et MyAnimeList parlent
// chacun leur langue ; ce module leur donne la même :
//   services(uid)                 → ce que la personne peut connecter, et où elle en est
//   connecter(uid, id, champs)    → identifiant/mot de passe ou jeton personnel
//   autoriser / retour            → OAuth (MyAnimeList, Shikimori)
//   chercher, lire, ecrire, liste → avec les jetons de la personne
//   lier / liens                  → quelle série Inko correspond à quelle fiche
//
// Les jetons sont chiffrés au repos (lib/crypto.js) et ne quittent jamais le
// hub : ni l'export du compte, ni le navigateur ne les voient. Un mot de
// passe sert à ouvrir la session puis est oublié.
// ============================================================
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { pool } = require('../../config/db');
const { encrypt, decrypt } = require('../crypto');
const C = require('./commun');

const ADAPTATEURS = [require('./myanimelist'), require('./mangaupdates'), require('./kitsu'), require('./shikimori'), require('./bangumi'), require('./mangabaka')];
const SERVICES = Object.fromEntries(ADAPTATEURS.map(a => [a.id, a]));

function service(id) {
    const a = SERVICES[id];
    if (!a) throw new C.ErreurSuivi('INTROUVABLE', 'Service de suivi inconnu.', 404);
    return a;
}

// ── Applications OAuth du hub (MyAnimeList, Shikimori) ──
const fichierClients = () => path.join(require('../dossiers').dossierDonnees('reglages', 'INKO_REGLAGES_DIR'), 'suivi.json');
function lireClients() {
    try { return JSON.parse(fs.readFileSync(fichierClients(), 'utf8')) || {}; } catch (e) { return {}; }
}
function client(id) {
    const c = lireClients()[id];
    return c && c.id ? { id: c.id, secret: c.secret ? decrypt(c.secret) : null } : null;
}
/** Ce que voit l'administrateur : l'identifiant, jamais le secret. */
function configClients() {
    const c = lireClients();
    return ADAPTATEURS.filter(a => a.connexion === 'oauth').map(a => ({
        id: a.id, nom: a.nom, clientId: (c[a.id] && c[a.id].id) || '', secret: !!(c[a.id] && c[a.id].secret), secretFacultatif: !!a.secretFacultatif,
    }));
}
function poserClient(id, { clientId, secret }) {
    const a = service(id);
    if (a.connexion !== 'oauth') throw new C.ErreurSuivi('ENTREE', `${a.nom} n’a pas besoin d’application.`);
    // Table reconstruite sous la clé déclarée par l’adaptateur, jamais sous
    // la valeur reçue (injection de propriété).
    const tout = new Map(Object.entries(lireClients()));
    const cle = a.id;
    const cid = String(clientId || '').trim();
    if (!cid) { tout.delete(cle); }
    else {
        if (!/^[\w.-]{6,200}$/.test(cid)) throw new C.ErreurSuivi('ENTREE', 'Cet identifiant client n’a pas la bonne forme.');
        const avant = tout.get(cle);
        const s = secret === undefined ? (avant && avant.secret) : (String(secret || '').trim() ? encrypt(String(secret).trim()) : null);
        if (!s && !a.secretFacultatif) throw new C.ErreurSuivi('ENTREE', `${a.nom} demande aussi le secret de l’application.`);
        tout.set(cle, { id: cid, secret: s || null });
    }
    fs.mkdirSync(path.dirname(fichierClients()), { recursive: true });
    fs.writeFileSync(fichierClients(), JSON.stringify(Object.fromEntries(tout), null, 2), { mode: 0o600 });
}

// ── Comptes de la personne ──
async function compte(uid, id) {
    const [[r]] = await pool.query('SELECT * FROM suivi_comptes WHERE user_id = ? AND service = ?', [uid, id]);
    if (!r) return null;
    let j = null;
    try { j = JSON.parse(decrypt(r.jetons) || 'null'); } catch (e) { j = null; }
    return { ...(j || {}), compte: { id: r.compte_id, nom: r.compte_nom }, etat: j ? r.etat : 'reconnecter' };
}
async function enregistrer(uid, id, s) {
    const jetons = encrypt(JSON.stringify({ jeton: s.jeton, rafraichir: s.rafraichir || null, expire: s.expire || null }));
    await pool.query(
        `INSERT INTO suivi_comptes (user_id, service, jetons, compte_id, compte_nom, etat) VALUES (?, ?, ?, ?, ?, 'ok')
         ON DUPLICATE KEY UPDATE jetons = VALUES(jetons), compte_id = VALUES(compte_id), compte_nom = VALUES(compte_nom), etat = 'ok'`,
        [uid, id, jetons, String(s.compte.id || '').slice(0, 64), String(s.compte.nom || '').slice(0, 120)]);
}

async function services(uid) {
    const [lignes] = await pool.query('SELECT service, compte_nom, etat, auto FROM suivi_comptes WHERE user_id = ?', [uid]);
    const par = Object.fromEntries(lignes.map(l => [l.service, l]));
    const [liens] = await pool.query('SELECT service, COUNT(*) AS n FROM suivi_liens WHERE user_id = ? GROUP BY service', [uid]);
    const nb = Object.fromEntries(liens.map(l => [l.service, Number(l.n)]));
    const [rates] = await pool.query("SELECT service, COUNT(*) AS n FROM suivi_envois WHERE user_id = ? AND etat = 'echec' GROUP BY service", [uid]);
    const echecs = Object.fromEntries(rates.map(l => [l.service, Number(l.n)]));
    return ADAPTATEURS.map(a => ({
        id: a.id, nom: a.nom, site: a.site, connexion: a.connexion, capacites: a.capacites, aideJeton: a.aideJeton || null,
        pret: a.connexion !== 'oauth' || !!client(a.id),
        compte: par[a.id] ? { nom: par[a.id].compte_nom, etat: par[a.id].etat, auto: !!par[a.id].auto } : null,
        liens: nb[a.id] || 0, echecs: echecs[a.id] || 0,
    }));
}

async function connecter(uid, id, champs) {
    const a = service(id);
    if (a.connexion === 'oauth') throw new C.ErreurSuivi('ENTREE', `${a.nom} se connecte par sa propre page.`);
    const s = await a.connecter({
        identifiant: String((champs && champs.identifiant) || '').trim(), motDePasse: String((champs && champs.motDePasse) || ''),
        jeton: String((champs && champs.jeton) || '').trim(),
    });
    await enregistrer(uid, id, s);
    return { nom: s.compte.nom };
}

// OAuth : l'état et le vérificateur PKCE restent sur le hub, 10 minutes.
const ETATS = new Map();
const VIE_ETAT = 10 * 60 * 1000;
/** `app` : la demande vient de l'application du téléphone ; suivi-retour.js y ramène grâce à l'état « app. ». */
function autoriser(uid, id, redirection, app = false) {
    const a = service(id);
    if (a.connexion !== 'oauth') throw new C.ErreurSuivi('ENTREE', `${a.nom} ne passe pas par une page d’autorisation.`);
    const c = client(id);
    if (!c) throw new C.ErreurSuivi('CONFIG', `${a.nom} n’est pas encore configuré sur ce hub : l’administrateur doit saisir l’identifiant de son application.`, 409);
    let u;
    try { u = new URL(String(redirection || '')); } catch (e) { u = null; }
    if (!u || !/^https?:$/.test(u.protocol) || u.pathname !== '/suivi-retour.html' || u.search || u.hash) throw new C.ErreurSuivi('ENTREE', 'Adresse de retour invalide.');
    for (const [k, v] of ETATS) if (v.expire < Date.now()) ETATS.delete(k);
    const etat = (app ? 'app.' : '') + crypto.randomBytes(18).toString('base64url');
    const verificateur = crypto.randomBytes(48).toString('base64url');   // 64 caractères, dans la plage PKCE
    ETATS.set(etat, { uid, id, verificateur, redirection: u.href, expire: Date.now() + VIE_ETAT });
    return { url: a.autoriser({ client: c, etat, defi: verificateur, redirection: u.href }), etat };
}
async function retour(uid, etat, code) {
    const e = ETATS.get(String(etat || ''));
    ETATS.delete(String(etat || ''));
    if (!e || e.uid !== uid || e.expire < Date.now()) throw new C.ErreurSuivi('ENTREE', 'Cette autorisation a expiré : recommence depuis Paramètres.');
    if (!code) throw new C.ErreurSuivi('IDENTIFIANTS', 'L’autorisation a été refusée.');
    const a = service(e.id);
    const s = await a.connecter({ code: String(code), verificateur: e.verificateur, redirection: e.redirection, client: client(e.id) });
    await enregistrer(uid, e.id, s);
    return { service: e.id, nom: s.compte.nom };
}

async function deconnecter(uid, id) {
    service(id);
    await pool.query('DELETE FROM suivi_envois WHERE user_id = ? AND service = ?', [uid, id]);
    await pool.query('DELETE FROM suivi_comptes WHERE user_id = ? AND service = ?', [uid, id]);
}

/** Exécute fn(session) avec un jeton valide : rafraîchi s'il expire, une fois de plus après un refus. */
async function avecSession(uid, id, fn) {
    const a = service(id);
    const s = await compte(uid, id);
    if (!s) throw new C.ErreurSuivi('RECONNECTER', `Aucun compte ${a.nom} n’est connecté.`, 409);
    if (!s.jeton) throw new C.ErreurSuivi('RECONNECTER', `${a.nom} ne reconnaît plus la connexion : reconnecte le compte.`, 409);
    const rafraichir = async () => {
        const t = await a.rafraichir(s, { client: client(id) });
        Object.assign(s, t);
        await enregistrer(uid, id, s);
    };
    try {
        if (a.rafraichir && s.expire && s.expire - Date.now() < 60 * 60 * 1000) await rafraichir();
        return await fn(s);
    } catch (e) {
        if (e.code === 'RECONNECTER' && a.rafraichir && s.rafraichir) {
            try { await rafraichir(); return await fn(s); } catch (e2) { e = e2; }
        }
        if (e.code === 'RECONNECTER') await pool.query("UPDATE suivi_comptes SET etat = 'reconnecter' WHERE user_id = ? AND service = ?", [uid, id]);
        throw e;
    }
}

const chercher = (uid, id, titre) => {
    const t = String(titre || '').trim().slice(0, 200);
    if (!t) throw new C.ErreurSuivi('ENTREE', 'Un titre est nécessaire.');
    return avecSession(uid, id, (s) => service(id).chercher(t, s));
};

// ── Liens série Inko ↔ fiche du service ──
async function liens(uid, mangaId, source) {
    const [l] = mangaId
        ? await pool.query('SELECT service, manga_id, source, distant_id, distant_titre FROM suivi_liens WHERE user_id = ? AND manga_id = ? AND source = ?', [uid, mangaId, source || ''])
        : await pool.query('SELECT service, manga_id, source, distant_id, distant_titre FROM suivi_liens WHERE user_id = ?', [uid]);
    return l;
}
async function lier(uid, id, mangaId, source, distantId, distantTitre) {
    service(id);
    if (!mangaId) throw new C.ErreurSuivi('ENTREE', 'Série manquante.');
    // Autre fiche, ou plus de fiche : ce qui attendait de partir ne vaut plus.
    await pool.query('DELETE FROM suivi_envois WHERE user_id = ? AND service = ? AND manga_id = ? AND source = ? AND distant_id <> ?',
        [uid, id, String(mangaId), source || '', String(distantId || '')]);
    if (!distantId) {
        await pool.query('DELETE FROM suivi_liens WHERE user_id = ? AND service = ? AND manga_id = ? AND source = ?', [uid, id, mangaId, source || '']);
        return;
    }
    if (!/^[\w-]{1,64}$/.test(String(distantId))) throw new C.ErreurSuivi('ENTREE', 'Identifiant de fiche invalide.');
    await pool.query(
        `INSERT INTO suivi_liens (user_id, service, manga_id, source, distant_id, distant_titre) VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE distant_id = VALUES(distant_id), distant_titre = VALUES(distant_titre)`,
        [uid, id, String(mangaId).slice(0, 191), String(source || '').slice(0, 64), String(distantId), String(distantTitre || '').slice(0, 255)]);
}

const lire = (uid, id, distantId) => avecSession(uid, id, (s) => service(id).lire(s, String(distantId)));
async function ecrire(uid, id, distantId, entree) {
    const e = C.entreeValide(entree);
    const a = service(id);
    // Ce que le service ne garde pas n'est pas envoyé.
    for (const k of Object.keys(e)) if (!a.capacites.includes(k)) delete e[k];
    if (!Object.keys(e).length) return lire(uid, id, distantId);
    return avecSession(uid, id, async (s) => { await a.ecrire(s, String(distantId), e); return a.lire(s, String(distantId)); });
}
const liste = (uid, id) => avecSession(uid, id, (s) => service(id).liste(s));

// ── SUI-04 : association en lot ──
// La fiche la plus probable de chaque série : suivi-regles.js (proposer).
const proposer = (uid, id, series) => avecSession(uid, id, (s) => C.proposer(service(id), s, series));
async function lierEnLot(uid, id, liens) {
    let n = 0;
    for (const l of (Array.isArray(liens) ? liens : []).slice(0, 500)) {
        await lier(uid, id, l.mangaId, l.source, l.distantId, l.distantTitre);
        n++;
    }
    return n;
}

// ── SUI-05 : ce qui diffère entre Inko et un service ──
/** Ce que dit Inko, par série de la bibliothèque : statut, dernier chapitre lu, note sur 10. */
async function coteInko(uid) {
    const [favs] = await pool.query('SELECT manga_id, source, title, status FROM favorites WHERE user_id = ?', [uid]);
    const [lus] = await pool.query('SELECT manga_id, MAX(chapter_number) AS n FROM read_chapters WHERE user_id = ? GROUP BY manga_id', [uid]);
    const [notes] = await pool.query('SELECT manga_id, rating FROM ratings WHERE user_id = ?', [uid]);
    const chap = Object.fromEntries(lus.map(l => [l.manga_id, l.n == null ? null : Math.floor(Number(l.n))]));
    const note = Object.fromEntries(notes.map(n => [n.manga_id, Number(n.rating)]));
    return favs.map(f => ({ mangaId: f.manga_id, source: f.source || '', titre: f.title || f.manga_id,
        entree: { statut: f.status || 'reading', chapitre: chap[f.manga_id] ?? null, note: note[f.manga_id] ?? null } }));
}
async function ecarts(uid, id) {
    const a = service(id);
    const inko = await coteInko(uid);
    const [ls] = await pool.query('SELECT manga_id, source, distant_id, distant_titre FROM suivi_liens WHERE user_id = ? AND service = ?', [uid, id]);
    return C.ecarts(a, inko, ls, await liste(uid, id));
}

module.exports = {
    SERVICES, ADAPTATEURS, ErreurSuivi: C.ErreurSuivi, service,
    configClients, poserClient, services, connecter, autoriser, retour, deconnecter,
    chercher, liens, lier, lire, ecrire, liste, proposer, lierEnLot, ecarts, ressemblance: C.ressemblance, _etats: ETATS,
};
