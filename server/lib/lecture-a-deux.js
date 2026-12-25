// ============================================================
// lib/lecture-a-deux.js — la même page sur deux écrans (SOC-08)
// ------------------------------------------------------------
// Une séance tient dans la mémoire du hub : une série, un chapitre, une page,
// et qui regarde. Tourner la page d'un côté la tourne de l'autre. Rien en
// base : une séance oubliée s'éteint d'elle-même, et rien n'en reste.
//
// ── Pourquoi une attente longue, et pas le flux de la télécommande ──
// `EventSource` s'authentifie par cookie : l'application du téléphone, qui
// porte un jeton, ne peut pas s'y abonner. Ici les deux côtés écoutent. Une
// demande reste donc ouverte jusqu'au prochain changement (25 s au plus), et
// c'est la même pour un navigateur et pour un téléphone.
//
// ── Qui entre ───────────────────────────────────────────────
// N'importe quel compte du hub qui a le code. La séance ne donne que des
// identifiants : chacun ouvre la planche avec SON compte, donc avec ses
// propres limites (contrôle parental, sources permises).
// ============================================================
'use strict';
const crypto = require('crypto');

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // ni O ni 0, ni I ni 1 ni L
const LONGUEUR = 6;
const PLACES = 6;               // par séance
const MAX_SEANCES = 200;
const ATTENTE_MS = 25000;
const ABSENT_MS = 180000;       // sans nouvelle d'un écran : il est parti
const seances = new Map();

const erreur = (message, status, code) => Object.assign(new Error(message), { status, code, expose: true });
const finie = () => erreur('Cette lecture à deux est terminée.', 404, 'SEANCE_FINIE');

/** Six signes tirés au hasard, sans biais : les octets de trop sont rejetés. */
function tirerCode() {
    let code = '';
    while (code.length < LONGUEUR) {
        const o = crypto.randomBytes(1)[0];
        if (o < 256 - (256 % ALPHABET.length)) code += ALPHABET[o % ALPHABET.length];
    }
    return code;
}

function balayer(maintenant = Date.now()) {
    for (const [code, s] of seances) {
        let partis = false;
        for (const [cle, m] of s.membres) if (!m.reveil && maintenant - m.vu > ABSENT_MS) { s.membres.delete(cle); partis = true; }
        if (!s.membres.size) seances.delete(code);
        else if (partis) changer(s);
    }
}

/** Ce que voit un écran. Le même compte sur deux appareils n'a pas à lire son propre nom. */
function vue(s, cle) {
    const moi = s.membres.get(cle);
    const nom = (m) => (m.uid === moi.uid ? null : m.nom);
    const auteur = s.par === cle ? null : s.membres.get(s.par);
    return {
        code: s.code, v: s.v, lieu: s.lieu, deMoi: s.par === cle, par: auteur ? nom(auteur) : null,
        autres: [...s.membres].filter(([c]) => c !== cle).map(([, m]) => ({ nom: nom(m) })),
    };
}

/** Réveille tous ceux qui attendaient. */
function changer(s) {
    s.v++;
    for (const m of s.membres.values()) if (m.reveil) m.reveil();
}

function trouver(code, cle) {
    const s = seances.get(String(code || '').toUpperCase());
    if (!s || !s.membres.has(cle)) throw finie();
    s.membres.get(cle).vu = Date.now();
    return s;
}

function entrer(s, personne) {
    const cle = crypto.randomBytes(12).toString('hex');
    s.membres.set(cle, { uid: personne.id, nom: personne.nom, vu: Date.now(), reveil: null });
    return cle;
}

/** @param {{id:number, nom:string}} personne  @param {{manga:string, source:string, chapitre:string, page:number}} lieu */
function ouvrir(personne, lieu) {
    balayer();
    if (seances.size >= MAX_SEANCES) throw erreur('Trop de lectures à deux en ce moment. Réessaie dans quelques minutes.', 503, 'COMPLET');
    let code;
    do { code = tirerCode(); } while (seances.has(code));
    const s = { code, v: 1, lieu, par: null, membres: new Map() };
    const cle = entrer(s, personne);
    s.par = cle;
    seances.set(code, s);
    return { moi: cle, ...vue(s, cle) };
}

function rejoindre(personne, code) {
    balayer();
    const s = seances.get(String(code || '').trim().toUpperCase());
    if (!s) throw erreur('Aucune lecture à deux ne porte ce code.', 404, 'CODE_INCONNU');
    if (s.membres.size >= PLACES) throw erreur(`Cette lecture compte déjà ${PLACES} écrans.`, 409, 'COMPLET');
    const cle = entrer(s, personne);
    changer(s);
    return { moi: cle, ...vue(s, cle) };
}

/** Un écran a changé de page ou de chapitre. Toujours dans la même série : changer de série, c'est partir. */
function aller(code, cle, { chapitre, page }) {
    const s = trouver(code, cle);
    if (s.lieu.chapitre !== chapitre || s.lieu.page !== page) {
        s.lieu = { ...s.lieu, chapitre, page };
        s.par = cle;
        changer(s);
    }
    return vue(s, cle);
}

/** Rend l'état dès qu'il n'est plus celui que l'écran connaît (`v`), au plus tard après l'attente. */
function attendre(code, cle, v, abandon, delai = ATTENTE_MS) {
    const s = trouver(code, cle);
    if (s.v !== v) return Promise.resolve(vue(s, cle));
    const m = s.membres.get(cle);
    if (m.reveil) m.reveil();   // une demande par écran : la nouvelle remplace l'ancienne
    return new Promise((ok, ko) => {
        const finir = () => {
            if (m.reveil === finir) m.reveil = null;
            clearTimeout(minuterie);
            m.vu = Date.now();
            if (s.membres.get(cle) === m) ok(vue(s, cle)); else ko(finie());
        };
        const minuterie = setTimeout(finir, delai);
        m.reveil = finir;
        abandon?.(finir);
    });
}

function quitter(code, cle) {
    const s = seances.get(String(code || '').toUpperCase()), m = s && s.membres.get(cle);
    if (!m) return;
    s.membres.delete(cle);
    if (m.reveil) m.reveil();
    if (s.membres.size) changer(s); else seances.delete(s.code);
}

module.exports = { ouvrir, rejoindre, aller, attendre, quitter, balayer, _seances: seances, PLACES, ABSENT_MS };
