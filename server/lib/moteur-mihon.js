// ============================================================
// lib/moteur-mihon.js — les extensions de Mihon, sans rien installer à la main (SRC-13)
// ------------------------------------------------------------
// Mihon et Komikku n'ont pas de sources à eux : ils lisent des dépôts
// d'extensions que la personne ajoute. Ces extensions sont des programmes
// Android ; Suwayomi (libre, MPL 2.0) sait les faire tourner sur un ordinateur.
// Le hub le télécharge à la demande, le lance pour lui seul, et le branche
// comme les autres serveurs de la maison (mes-serveurs.js, SRC-12).
//
// ── Ce qui est garanti ──────────────────────────────────────
//   · une version précise, dont l'empreinte est écrite ici : un fichier qui
//     n'est pas celui-là n'est jamais ouvert ;
//   · le moteur n'écoute que sur cette machine, avec un mot de passe tiré au
//     hasard, passé par l'environnement et non sur la ligne de commande ;
//   · il s'arrête avec Inko (gardien-moteur.js) ;
//   · le hub n'ajoute aucun dépôt de lui-même : la page Sources propose celui de
//     Mihon, et chaque extension s'installe par un clic de l'administrateur ;
//   · son navigateur intégré, qui sert à passer les vérifications anti-robot,
//     reste coupé : Inko ne contourne pas les protections d'un site.
//
// Retirer le moteur efface le programme et garde ses données : les séries
// rouvrent telles quelles s'il revient.
// ============================================================
'use strict';
const fs = require('fs');
const net = require('net');
const path = require('path');
const crypto = require('crypto');
const { fork, execFile } = require('child_process');
const { pipeline } = require('stream/promises');
const { Transform } = require('stream');
const axios = require('axios');
const coffre = require('./crypto');

// Monter la version : reprendre taille et empreinte de Checksums.sha256, dans
// la même publication. Le contrôle « Moteur Mihon » (CI) l'essaie pour de vrai.
const VERSION = 'v2.4.2366';
const PAQUETS = {
    'win32-x64': { nom: 'windows-x64.zip', taille: 343828201, sha256: 'b955f374a8d94b8d1c2750ae28fa7eb2066b479957561b5ba9cf8ac993c8fc13' },
    'linux-x64': { nom: 'linux-x64.tar.gz', taille: 337841487, sha256: '7a469f8c820e65305f795d61f1776c783919884531497b587bdff898a7e0fa73' },
    'darwin-x64': { nom: 'macOS-x64.tar.gz', taille: 336352325, sha256: '18768b2e3b7fb25bf3eff9e4b4b14b6235b2dfea320701ab172ea7f902eeb97e' },
    'darwin-arm64': { nom: 'macOS-arm64.tar.gz', taille: 329964641, sha256: '3b269855928070253a4d9f7c4a57d9ff99d0272102410233c459b02a732e87e7' },
};
const adressePaquet = (p) => `https://github.com/Suwayomi/Suwayomi-Server/releases/download/${VERSION}/Suwayomi-Server-${VERSION}-${p.nom}`;
const UTILISATEUR = 'inko';
const NOM = 'Extensions Mihon';
const PLACE = 1200 * 1024 * 1024;       // l'archive, puis ce qu'on en sort
const RELANCES = 3;
let delaiPret = 180_000;                // premier démarrage : Suwayomi crée sa base

const erreur = (message, status = 400) => Object.assign(new Error(message), { status });
const serveurs = () => require('./mes-serveurs');

// ── Où il vit ───────────────────────────────────────────────
const dossier = () => require('./dossiers').dossierDonnees('moteur-mihon', 'INKO_MOTEUR_MIHON_DIR');
const programme = () => path.join(dossier(), VERSION);
const donnees = () => path.join(dossier(), 'donnees');
const java = () => path.join(programme(), 'jre', 'bin', process.platform === 'win32' ? 'java.exe' : 'java');
const jar = () => path.join(programme(), 'bin', 'Suwayomi-Server.jar');
const installe = () => fs.existsSync(java()) && fs.existsSync(jar());

const fichier = () => path.join(require('./dossiers').dossierDonnees('reglages', 'INKO_REGLAGES_DIR'), 'moteur-mihon.json');
function lire() {
    try { const r = JSON.parse(fs.readFileSync(fichier(), 'utf8')); return { ...r, secret: coffre.decrypt(r.secret) || '' }; }
    catch (e) { return { actif: false, port: 0, secret: '' }; }
}
function ecrire(r) {
    const f = fichier();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f + '.tmp', JSON.stringify({ ...r, secret: coffre.encrypt(r.secret) }, null, 2), { mode: 0o600 });
    fs.renameSync(f + '.tmp', f);
}

// ── Cette machine peut-elle ? ───────────────────────────────
let paquetForce = null;   // les essais fournissent leur propre archive
function paquet() {
    if (paquetForce) return paquetForce;
    const p = PAQUETS[`${process.platform}-${process.arch}`];
    if (!p) return null;
    // Alpine (l'image Docker d'Inko) n'a pas la bibliothèque C que demande le Java fourni.
    if (process.platform === 'linux' && !(/** @type {any} */ (process.report.getReport()).header.glibcVersionRuntime)) return null;
    return { ...p, url: adressePaquet(p) };
}

// ── État montré à l'écran ───────────────────────────────────
// absent → telechargement → extraction → demarrage → pret ; arrete ; erreur
const etat = { phase: '', recu: 0, erreur: '' };
let enfant = null, voulu = false, relances = 0, tache = null, annuler = null;
function publier() {
    const p = paquet(), la = installe();
    const phase = etat.phase || (la ? 'arrete' : 'absent');
    return { possible: !!p, taille: p ? p.taille : 0, version: VERSION, phase, recu: etat.recu, erreur: etat.erreur, serveur: phase === 'pret' ? (serveurs().interne() || {}).id || null : null };
}
const passer = (phase, plus = {}) => Object.assign(etat, { phase, erreur: '' }, plus);

// ── Télécharger, vérifier, ouvrir ───────────────────────────
async function telecharger(p, cible) {
    const controle = new AbortController();
    annuler = () => controle.abort();
    const r = await axios.get(p.url, { responseType: 'stream', timeout: 60_000, maxContentLength: Infinity, signal: controle.signal, headers: { 'User-Agent': 'Inko' } });
    const somme = crypto.createHash('sha256');
    // Un téléchargement qui ne reçoit plus rien pendant une minute est perdu.
    let garde = null;
    const armer = () => { clearTimeout(garde); garde = setTimeout(() => controle.abort(), 60_000); };
    const compteur = new Transform({ transform(bloc, _e, suite) {
        etat.recu += bloc.length; somme.update(bloc); armer();
        suite(etat.recu > p.taille ? erreur('Le fichier reçu n’est pas celui attendu.', 502) : null, bloc);
    } });
    armer();
    try { await pipeline(r.data, compteur, fs.createWriteStream(cible), { signal: controle.signal }); }
    finally { clearTimeout(garde); annuler = null; }
    if (somme.digest('hex') !== p.sha256) throw erreur('Le fichier reçu n’est pas celui attendu : il a été effacé sans être ouvert.', 502);
}

/** `tar` est fourni avec Windows 10 et 11, et y lit aussi les ZIP. */
function ouvrir(archive, vers) {
    const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
    return /** @type {Promise<void>} */ (new Promise((ok, non) => {
        // Le navigateur livré avec Suwayomi (Electron) ne sert à rien ici.
        execFile(tar, ['-xf', archive, '-C', vers, '--strip-components=1', '--exclude=*/electron'], { windowsHide: true, timeout: 15 * 60_000 },
            (e) => (e ? non(erreur('L’archive ne s’ouvre pas. Vérifie la place libre sur le disque.', 500)) : ok()));
    }));
}

async function placeLibre(ou) {
    try { const s = await fs.promises.statfs(ou); return s.bavail * s.bsize; } catch (e) { return Infinity; }
}

async function installer() {
    const p = paquet();
    if (!p) throw erreur('Le moteur n’existe pas pour cette machine. Connecte plutôt un serveur Suwayomi.', 409);
    const base = dossier(), provisoire = path.join(base, 'provisoire'), archive = path.join(base, 'archive.part');
    fs.mkdirSync(base, { recursive: true });
    if (await placeLibre(base) < Math.min(PLACE, p.taille * 4)) throw erreur('Il faut environ 1,2 Go de place libre pour l’installation.', 507);
    passer('telechargement', { recu: 0 });
    try {
        await telecharger(p, archive);
        passer('extraction');
        fs.rmSync(provisoire, { recursive: true, force: true });
        fs.mkdirSync(provisoire);
        await ouvrir(archive, provisoire);
        fs.rmSync(programme(), { recursive: true, force: true });
        fs.renameSync(provisoire, programme());
        if (!installe()) throw erreur('L’archive ne contient pas le moteur attendu.', 502);
        // Une version précédente ne sert plus.
        for (const d of fs.readdirSync(base)) if (/^v\d/.test(d) && d !== VERSION) fs.rmSync(path.join(base, d), { recursive: true, force: true });
    } finally {
        fs.rmSync(archive, { force: true });
        fs.rmSync(provisoire, { recursive: true, force: true });
    }
}

// ── Lancer ──────────────────────────────────────────────────
const libre = (port) => new Promise((ok) => {
    const s = net.createServer().once('error', () => ok(0));
    s.listen(port, '127.0.0.1', () => { const p = /** @type {net.AddressInfo} */ (s.address()).port; s.close(() => ok(p)); });
});

/** Le proxy choisi dans Paramètres › Réseau vaut aussi pour le moteur. */
function proxy() {
    const { proxy: p } = require('./reseau-sortant').pourHote('exemple.org');
    if (!p) return [];
    if (p.username) throw erreur('Le moteur ne sait pas donner d’identifiant au proxy choisi dans Réseau.', 409);
    return ['http', 'https'].flatMap((x) => [`-D${x}.proxyHost=${p.hostname}`, `-D${x}.proxyPort=${p.port || 80}`]);
}

function reglagesJava(port) {
    const r = {
        rootDir: donnees(), ip: '127.0.0.1', port, authMode: 'basic_auth', authUsername: UTILISATEUR,
        webUIEnabled: false, initialOpenInBrowserEnabled: false, systemTrayEnabled: false, kcefEnabled: false,
        globalUpdateInterval: 0, backupInterval: 0, maxLogFiles: 3,
    };
    return Object.entries(r).map(([k, v]) => `-Dsuwayomi.tachidesk.config.server.${k}=${v}`);
}

const attendre = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function repond(port, secret) {
    try {
        const r = await axios.post(`http://127.0.0.1:${port}/api/graphql`, { query: 'query { aboutServer { version } }' },
            { timeout: 5000, proxy: false, auth: { username: UTILISATEUR, password: secret }, validateStatus: () => true });
        return !!(r.data && r.data.data && r.data.data.aboutServer);
    } catch (e) { return false; }
}

async function demarrer() {
    if (!installe()) throw erreur('Le moteur n’est pas installé.', 409);
    passer('demarrage');
    voulu = true;
    const r = lire();
    r.secret = r.secret || crypto.randomBytes(24).toString('hex');
    r.port = (r.port && await libre(r.port)) || await libre(0);
    r.actif = true;
    ecrire(r);
    fs.mkdirSync(donnees(), { recursive: true });
    const journal = fs.openSync(path.join(dossier(), 'moteur.log'), 'w');
    // Réglé pour un PC à peu de mémoire libre : un quart de moins qu'avec les valeurs d'office de Java.
    const lance = fork(path.join(__dirname, 'gardien-moteur.js'), [java(), '-Xmx512m', '-XX:+UseSerialGC', '-XX:TieredStopAtLevel=1', '-Xss512k', '-Djava.awt.headless=true', ...proxy(), ...reglagesJava(r.port), '-jar', jar()], {
        cwd: programme(), execArgv: [], stdio: ['ignore', journal, journal, 'ipc'],
        env: { ...process.env, JDK_JAVA_OPTIONS: `-Dsuwayomi.tachidesk.config.server.authPassword=${r.secret}` },
    });
    fs.closeSync(journal);
    enfant = lance;
    lance.on('error', () => {});
    lance.once('exit', (code) => tombe(lance, code));
    const fin = Date.now() + delaiPret;
    while (Date.now() < fin) {
        if (enfant !== lance) throw erreur(voulu ? 'Le moteur s’est arrêté en démarrant. Son journal : ' + path.join(dossier(), 'moteur.log') : 'Démarrage annulé.', 502);
        if (await repond(r.port, r.secret)) {
            serveurs().poserInterne({ type: 'suwayomi', nom: NOM, url: `http://127.0.0.1:${r.port}`, utilisateur: UTILISATEUR, secret: r.secret });
            passer('pret');
            return;
        }
        await attendre(500);
    }
    await couper();
    throw erreur('Le moteur ne répond pas après trois minutes.', 504);
}

/** Le moteur s'est arrêté sans qu'on le demande : on le relance, trois fois au plus. */
function tombe(lance, code) {
    if (enfant !== lance) return;
    enfant = null;
    if (!voulu || etat.phase !== 'pret') return;      // un arrêt demandé, ou demarrer() le dira
    console.warn(`[moteur-mihon] arrêt inattendu (code ${code})`);
    if (++relances > RELANCES) { passer('erreur', { erreur: 'Le moteur s’arrête sans cesse. Son journal : ' + path.join(dossier(), 'moteur.log') }); return; }
    setTimeout(() => { if (voulu && !tache) lancer(demarrer); }, 2000 * relances).unref();
}

/**
 * Au retour d'Inko, une page demande ses séries et ses couvertures avant que le
 * moteur soit prêt. Elles l'attendent : des échecs en rafale mettaient ses
 * images en pause deux minutes. Rend false s'il démarre encore après `max`.
 */
async function pretBientot(max = 45_000) {
    const demarre = () => voulu && etat.phase !== 'erreur' && !(etat.phase === 'pret' && enfant);
    for (const fin = Date.now() + max; demarre(); await attendre(200)) if (Date.now() > fin) return false;
    return true;
}

async function couper() {
    const e = enfant;
    enfant = null;
    if (!e || e.exitCode !== null) return;
    const parti = new Promise((ok) => e.once('exit', ok));
    try { e.send('arret'); } catch (err) { e.kill(); }
    await Promise.race([parti, attendre(10_000)]);
}

/** Une seule opération longue à la fois, dont l'écran suit l'avancée. */
function lancer(...etapes) {
    if (tache) throw erreur('Une opération est déjà en cours.', 409);
    tache = (async () => {
        try { for (const f of etapes) await f(); }
        catch (e) {
            const connu = e.status, coupe = e.code === 'ERR_CANCELED' || e.name === 'AbortError';
            if (!voulu && coupe) passer('');
            else passer('erreur', { erreur: connu ? e.message : coupe || e.isAxiosError ? 'Le téléchargement s’est interrompu. Vérifie la connexion, puis réessaie.' : `Le moteur n’a pas pu être installé (${e.code || e.message}).` });
            if (!connu && !coupe) console.error('[moteur-mihon]', e.message);
        } finally { tache = null; }
    })();
    return tache;
}

async function arreter() {
    voulu = false;
    if (annuler) annuler();
    await couper();
    if (tache) await tache;
    passer('');
}

const ACTIONS = {
    installer() { voulu = true; relances = 0; if (installe()) lancer(demarrer); else lancer(installer, demarrer); },
    async arreter() { ecrire({ ...lire(), actif: false }); await arreter(); serveurs().retirerInterne(); },
    async retirer() {
        ecrire({ ...lire(), actif: false });
        await arreter();
        fs.rmSync(programme(), { recursive: true, force: true });
        serveurs().retirerInterne();
    },
};

/** Au démarrage du hub : le moteur revient s'il était en service. */
function reprendre() {
    if (!lire().actif || !paquet()) return;
    ACTIONS.installer();     // après une mise à jour d'Inko, la nouvelle version s'installe
}

const servirLecture = (req, res) => { res.json(publier()); };
async function servirAction(req, res, next) {
    const action = String((req.body || {}).action || '');
    if (!Object.prototype.hasOwnProperty.call(ACTIONS, action)) return res.status(400).json({ error: 'Action inconnue.' });
    try { await ACTIONS[action](); res.json(publier()); }
    catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); next(e); }
}

module.exports = {
    VERSION, PAQUETS, adressePaquet, publier, pretBientot, reprendre, arreter, servirLecture, servirAction,
    _internes: { ACTIONS, fini: () => tache, forcer: (p, delai) => { paquetForce = p; if (delai) delaiPret = delai; }, enfant: () => enfant, dossier },
};
