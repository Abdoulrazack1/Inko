// ============================================================
// lib/presence-discord.js — ce qu'on lit, montré sur Discord (INT-08)
// ------------------------------------------------------------
// Discord écoute sur l'ordinateur où il est ouvert : un tube nommé sous
// Windows, un socket ailleurs. Rien ne passe par Internet depuis Inko ; c'est
// Discord qui montre ensuite le statut à ceux qui voient le profil.
//
// Coupé tant qu'on ne l'a pas allumé. Et une fois allumé, ne part JAMAIS :
//   · la lecture d'un autre compte que celui qui a réglé la carte, ni ce qu'on
//     lit depuis un téléphone ou un autre ordinateur ;
//   · une série d'une source pour adultes, d'une catégorie cachée, archivée ;
//   · la lecture privée : elle n'enregistre rien, donc rien n'arrive ici.
// Le titre n'est donné que si la série est dans la bibliothèque et que sa
// source ne mélange pas les genres. Dans le doute : « Un manga ».
//
// Discord demande l'identifiant d'une application : c'est elle qui donne le
// nom affiché (« Regarde Inko »). Chacun crée la sienne, gratuitement.
//
// Trames : code (4 octets), longueur (4 octets), puis du JSON.
// https://docs.discord.com/developers/topics/rpc
// ============================================================
'use strict';
const fs = require('fs');
const net = require('net');
const path = require('path');
const crypto = require('crypto');

const POIGNEE = 0, TRAME = 1, FERMER = 2, PING = 3, PONG = 4;
const REGARDE = 3;                 // le verbe devant le nom de l'application
const SILENCE = 10 * 60e3;         // plus rien lu depuis dix minutes : on efface
const REESSAI = 30e3;              // Discord fermé : inutile de frapper à chaque page
const DELAI = 4000;

const fichier = () => path.join(require('./dossiers').dossierDonnees('reglages', 'INKO_REGLAGES_DIR'), 'discord.json');
const DEFAUT = { actif: false, application: '', titre: true, langue: 'fr', compte: null };
let reglages = null;
function lire() {
    if (reglages) return reglages;
    try { reglages = { ...DEFAUT, ...JSON.parse(fs.readFileSync(fichier(), 'utf8')) }; } catch (e) { reglages = { ...DEFAUT }; }
    return reglages;
}
function ecrire(r) {
    const f = fichier();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f + '.tmp', JSON.stringify(r, null, 2), { mode: 0o600 });
    fs.renameSync(f + '.tmp', f);
    reglages = r;
}

/** Où Discord peut écouter, du plus courant au moins courant. Pure, testée. */
function chemins(env = process.env, plateforme = process.platform) {
    const n = [...Array(10).keys()];
    if (plateforme === 'win32') return n.map((i) => `\\\\?\\pipe\\discord-ipc-${i}`);
    const base = env.XDG_RUNTIME_DIR || env.TMPDIR || env.TMP || env.TEMP || '/tmp';
    // Installé par Flatpak ou Snap, il écoute dans son propre dossier.
    return ['', 'app/com.discordapp.Discord', 'snap.discord'].flatMap((d) => n.map((i) => path.posix.join(base, d, `discord-ipc-${i}`)));
}
function trame(code, objet) {
    const corps = Buffer.from(JSON.stringify(objet)), tete = Buffer.alloc(8);
    tete.writeUInt32LE(code, 0);
    tete.writeUInt32LE(corps.length, 4);
    return Buffer.concat([tete, corps]);
}

let lien = null, enCours = null, dernierEchec = 0, minuteur = null, affiche = null, debut = 0;

/** Ouvre le premier chemin qui répond, ou `null`. */
function ouvrir(chemin) {
    return new Promise((rendre) => {
        const s = net.createConnection(chemin);
        const non = () => { s.destroy(); rendre(null); };
        s.once('error', non);
        s.setTimeout(DELAI, non);
        s.once('connect', () => { s.off('error', non); s.setTimeout(0); s.off('timeout', non); rendre(s); });
    });
}
/** Se présente à Discord. Rejette avec une phrase à montrer. */
async function relier(application) {
    if (lien && lien.application === application && !lien.socket.destroyed) return lien;
    fermer();
    if (enCours) return enCours;
    enCours = (async () => {
        let socket = null;
        for (const c of chemins()) { socket = await ouvrir(c); if (socket) break; }
        if (!socket) throw Object.assign(new Error('Discord n’est pas ouvert sur cet ordinateur.'), { code: 'ABSENT' });
        socket.unref?.();
        const l = { socket, application, nom: null };
        await new Promise((ok, non) => {
            let recu = Buffer.alloc(0);
            const garde = setTimeout(() => { socket.destroy(); non(new Error('Discord ne répond pas. Réessaie dans un instant.')); }, DELAI);
            socket.on('data', (d) => {
                recu = Buffer.concat([recu, d]);
                while (recu.length >= 8) {
                    const code = recu.readUInt32LE(0), n = recu.readUInt32LE(4);
                    if (n > 1e6) { socket.destroy(); return; }
                    if (recu.length < 8 + n) return;
                    let m = {};
                    try { m = JSON.parse(recu.subarray(8, 8 + n).toString('utf8')); } catch (e) { m = {}; }
                    recu = recu.subarray(8 + n);
                    if (code === PING) socket.write(trame(PONG, m));
                    else if (code === FERMER) { clearTimeout(garde); socket.destroy(); non(Object.assign(new Error('Discord refuse cet identifiant d’application. Recopie-le depuis sa page.'), { code: 'REFUS' })); }
                    else if (m.evt === 'READY') { clearTimeout(garde); l.nom = m.data?.user?.global_name || m.data?.user?.username || null; ok(l); }
                }
            });
            socket.on('error', () => socket.destroy());
            socket.on('close', () => { clearTimeout(garde); if (lien === l) { lien = null; affiche = null; } non(new Error('Discord s’est fermé.')); });
            socket.write(trame(POIGNEE, { v: 1, client_id: application }));
        });
        lien = l;
        return l;
    })();
    try { return await enCours; } finally { enCours = null; }
}
function fermer() {
    clearTimeout(minuteur);
    if (lien) lien.socket.destroy();
    lien = null; affiche = null;
}
const envoyer = (l, activity) => l.socket.write(trame(TRAME, {
    cmd: 'SET_ACTIVITY', nonce: crypto.randomUUID(), args: { pid: process.pid, ...(activity ? { activity } : {}) } }));

/** Deux à 128 caractères, ce que Discord accepte. */
const court = (t) => { const s = String(t || '').trim(); return s.length > 128 ? s.slice(0, 127) + '…' : s.padEnd(2, ' '); };
/** Ce que Discord montrera. Pure, testée. */
function activite(/** @type {any} */ { titre, chapitre, type = 'manga', unite = 'chapter', langue = 'fr' }, depuis) {
    const en = langue === 'en', n = chapitre == null || chapitre === '' ? null : String(Number(chapitre));
    const mot = unite === 'volume' ? (en ? 'Volume' : 'Tome') : (en ? 'Chapter' : 'Chapitre');
    return {
        type: REGARDE,
        details: court(titre || (type === 'novel' ? (en ? 'A novel' : 'Un roman') : (en ? 'A manga' : 'Un manga'))),
        ...(titre && n && n !== 'NaN' ? { state: `${mot} ${n}` } : {}),
        timestamps: { start: depuis },
        instance: false,
    };
}

/**
 * Ce qu'on a le droit de montrer de cette lecture : `null` si rien, sinon
 * l'activité, avec ou sans titre.
 */
async function montrable(pool, compte, { mangaId, source, chapter }, r) {
    const chargeur = require('../extensions/loader'), src = source && chargeur.get(source);
    const contenu = src ? chargeur.contenuDe(src) : 'sur';
    if (contenu === 'adulte') return null;
    const [[f]] = await pool.query('SELECT title, category, archived_at, perso FROM favorites WHERE user_id = ? AND manga_id = ?', [compte, mangaId]);
    const base = { type: src?.type, unite: src?.unit, langue: r.langue };
    if (!f) return base;
    const [[s]] = await pool.query('SELECT data FROM user_settings WHERE user_id = ?', [compte]);
    let g = {};
    try { g = (typeof s?.data === 'string' ? JSON.parse(s.data) : s?.data) || {}; } catch (e) { g = {}; }
    if (f.archived_at || (f.category && Array.isArray(g.libCatMasquees) && g.libCatMasquees.includes(f.category))) return null;
    if (!r.titre || contenu !== 'sur') return base;
    let perso = {};
    try { perso = JSON.parse(f.perso || '{}') || {}; } catch (e) { perso = {}; }
    return { ...base, titre: perso.title || f.title, chapitre: chapter };
}

const MAISON = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
/** Une page vient d'être tournée. Ne bloque jamais la lecture, ne lève jamais. */
async function lecture(req, mangaId, corps) {
    try {
        const r = lire();
        if (!r.actif || !r.application || r.compte !== req.user?.id || req.deviceId || !MAISON.has(req.ip)) return;
        if (!lien && Date.now() - dernierEchec < REESSAI) return;
        const quoi = await montrable(require('../config/db').pool, r.compte, { mangaId, source: corps.source, chapter: corps.chapter }, r);
        if (!quoi) { effacer(); return; }
        const cle = JSON.stringify([mangaId, quoi]);
        if (lien && affiche?.cle === cle) { effacerDans(SILENCE); return; }
        // La même série, un chapitre plus loin : le temps continue de courir.
        if (affiche?.serie !== mangaId) debut = Date.now();
        const l = await relier(r.application);
        envoyer(l, activite(quoi, debut));
        affiche = { cle, serie: mangaId };
        effacerDans(SILENCE);
    } catch (e) {
        dernierEchec = Date.now();
    }
}
function effacerDans(ms) {
    clearTimeout(minuteur);
    minuteur = setTimeout(effacer, ms);
    minuteur.unref?.();
}
/** Retire le statut, et raccroche. */
function effacer() {
    if (lien) { try { envoyer(lien, null); lien.socket.end(); } catch (e) { /* déjà fermé */ } }
    clearTimeout(minuteur);
    lien = null; affiche = null;
}

function etat(userId) {
    const r = lire();
    const mien = r.compte === userId;
    return { actif: r.actif && mien, application: mien ? r.application : '', titre: r.titre, autreCompte: r.actif && !mien, relie: !!lien && mien };
}
const erreur = (message, status = 400) => Object.assign(new Error(message), { status });
function regler(userId, { actif, application, titre, langue }) {
    const id = String(application ?? lire().application ?? '').trim();
    if (id && !/^\d{17,20}$/.test(id)) throw erreur('Cet identifiant n’est pas valide : c’est une suite de 17 à 20 chiffres.');
    if (actif && !id) throw erreur('Colle d’abord l’identifiant de ton application Discord.');
    ecrire({ actif: !!actif, application: id, titre: titre !== false, langue: !langue || langue === 'fr' ? 'fr' : 'en', compte: userId });
    dernierEchec = 0;
    effacer();
    return etat(userId);
}
/** Montre une ligne d'essai pendant une minute, et dit chez qui. */
async function essayer(userId) {
    const r = lire();
    if (r.compte !== userId || !r.application) throw erreur('Colle d’abord l’identifiant de ton application Discord.');
    let l;
    try { l = await relier(r.application); } catch (e) { throw erreur(e.message, 409); }
    debut = Date.now();
    envoyer(l, activite({ titre: r.langue === 'en' ? 'Test from Inko' : 'Essai depuis Inko', langue: r.langue }, debut));
    affiche = { cle: 'essai', serie: null };
    effacerDans(60e3);
    return { compte: l.nom };
}

module.exports = { chemins, trame, activite, montrable, lecture, effacer, etat, regler, essayer, _oublier: () => { reglages = null; dernierEchec = 0; effacer(); } };
