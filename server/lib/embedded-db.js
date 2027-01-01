// ============================================================
// lib/embedded-db.js — Base de données garantie sur n'importe quel PC
// ------------------------------------------------------------
// L'app desktop doit marcher sans AUCUN environnement de dev :
//   1. Si le MySQL configuré (env DB_*, défaut 127.0.0.1:3306) répond,
//      on l'utilise — c'est le cas du dev (Laragon) et des self-hosts.
//   2. Sinon, on démarre la MariaDB EMBARQUÉE dans l'app (port 3406,
//      données dans %APPDATA%\Inko\db), on crée la base + le schéma.
//      Sous Linux (PLT-04), c'est la MariaDB du système, que le paquet demande :
//      lancée par Inko, dans ~/.config/Inko/db, sans toucher au service ni à
//      la configuration de la machine.
// Appelé par server.js AVANT tout require de l'app : le pool MySQL lit
// process.env au moment du require, il faut fixer DB_* d'abord.
// ============================================================
const fs   = require('fs');
const os   = require('os');
const path = require('path');
const crypto = require('crypto');
const net = require('net');
const { spawn, spawnSync } = require('child_process');
const mysql = require('mysql2/promise');

const EMBEDDED_PORT = parseInt(process.env.INKO_EMBEDDED_DB_PORT || '3406', 10);
const DB_NAME = process.env.DB_NAME || 'inko';

function log(msg) { console.log('[db] ' + msg); }

// Dossier de la MariaDB embarquée : env explicite, sinon resources/mariadb
// (déposé par prep.js à côté de resources/server dans le bundle Tauri).
function mariadbDir() {
    if (process.env.INKO_MARIADB_DIR) return process.env.INKO_MARIADB_DIR;
    return path.join(__dirname, '..', '..', 'mariadb');
}

const SUR_WINDOWS = process.platform === 'win32';
/** Le programme `nom` : dans le dossier demandé ou livré, sinon celui du système (hors Windows). */
function programme(nom) {
    const bin = path.join(mariadbDir(), 'bin');
    const livre = [nom + '.exe', nom].map((n) => path.join(bin, n)).find((p) => fs.existsSync(p));
    if (livre || SUR_WINDOWS || process.env.INKO_MARIADB_DIR) return livre || path.join(bin, nom + '.exe');
    const ou = ['/usr/sbin', '/usr/bin', '/usr/local/sbin', '/usr/local/bin', '/opt/homebrew/opt/mariadb/bin', '/usr/local/opt/mariadb/bin'];
    return ou.map((d) => path.join(d, nom)).find((p) => fs.existsSync(p)) || path.join(bin, nom);
}
// Hors Windows, la machine peut avoir sa propre MariaDB : ni ses réglages, ni sa
// prise, ni son fichier de processus ne doivent servir à la nôtre.
const aPart = () => (SUR_WINDOWS ? [] : [`--socket=${path.join(dataDir(), 'inko.sock')}`, `--pid-file=${path.join(dataDir(), 'inko.pid')}`]);

// Les données de l'utilisateur SURVIVENT aux mises à jour et à la
// désinstallation : %APPDATA%\Inko\db, jamais dans le dossier d'install.
// Marqueur du dernier mode utilisé : si l'app tournait sur MySQL externe et
// qu'il ne répond plus (Laragon pas démarré…), on bascule quand même sur
// l'embarquée MAIS on lève un drapeau que le frontend affiche en bandeau —
// sinon l'utilisateur croit avoir « perdu » sa bibliothèque.
function modeMarkerPath() {
    const base = process.env.APPDATA || path.join(os.homedir(), '.config');
    return path.join(base, 'Inko', 'db-mode.json');
}
function readModeMarker() {
    try { return JSON.parse(fs.readFileSync(modeMarkerPath(), 'utf8')).mode || null; }
    catch (e) { return null; }
}
function writeModeMarker(mode) {
    try {
        fs.mkdirSync(path.dirname(modeMarkerPath()), { recursive: true });
        fs.writeFileSync(modeMarkerPath(), JSON.stringify({ mode, at: new Date().toISOString() }));
    } catch (e) {}
}

function dataDir() {
    const base = process.env.APPDATA || path.join(os.homedir(), '.config');
    return path.join(base, 'Inko', 'db');
}

// ── Audit S12 : mot de passe root de la base embarquée ───────
// root/mot de passe vide protégeait d'un accès réseau (bind 127.0.0.1)
// mais pas d'un AUTRE compte Windows du même PC familial. Un mot de passe
// aléatoire est généré au premier lancement et stocké dans le profil de
// l'utilisateur courant (%APPDATA%\Inko) — illisible pour les autres
// comptes non-admin de la machine.
function credsPath() {
    const base = process.env.APPDATA || path.join(os.homedir(), '.config');
    return path.join(base, 'Inko', 'db-credentials.json');
}
function readDbPassword() {
    try { return JSON.parse(fs.readFileSync(credsPath(), 'utf8')).password || ''; }
    catch (e) { return ''; }
}
function writeDbPassword(pw) {
    const p = credsPath();
    fs.mkdirSync(path.dirname(p), { recursive: true });
    // Audit SEC-13 : le fichier était écrit avec les droits par défaut. Le mot
    // de passe doit rester lisible par le service (il faut bien se reconnecter),
    // mais on restreint l'accès au seul propriétaire — c'est tout l'intérêt de
    // le placer dans %APPDATA%. mode 0600 est honoré sur POSIX ; sur Windows on
    // retire l'héritage d'ACL et on ne laisse que l'utilisateur courant.
    fs.writeFileSync(p, JSON.stringify({ password: pw, at: new Date().toISOString() }), { mode: 0o600 });
    try { fs.chmodSync(p, 0o600); } catch (e) { /* système de fichiers sans permissions */ }
    if (process.platform === 'win32') {
        try {
            require('child_process').execFileSync('icacls',
                [p, '/inheritance:r', '/grant:r', `${process.env.USERNAME}:F`],
                { stdio: 'ignore', windowsHide: true, timeout: 10000 });
        } catch (e) { log('⚠ ACL non restreinte sur le fichier de credentials'); }
    }
}

// Pose (ou re-pose) le mot de passe sur le compte root effectivement utilisé.
// BEST-EFFORT : un échec ici ne DOIT jamais empêcher le backend de démarrer
// (sinon écran noir pour tout desktop sur base embarquée). En cas d'échec on
// repart en mot de passe vide — le bind 127.0.0.1 reste la protection de base.
async function secureEmbedded(conn) {
    try {
        const existing = readDbPassword();
        const pw  = existing || crypto.randomBytes(24).toString('hex');
        const esc = conn.escape(pw);   // littéral échappé (placeholders refusés par SET PASSWORD sur certaines versions)
        // ALTER USER = forme portable (MariaDB 10.2+/MySQL 8) ; repli SET PASSWORD
        // pour les serveurs plus anciens où PASSWORD() existe encore.
        try {
            await conn.query(`ALTER USER 'root'@'localhost' IDENTIFIED BY ${esc}`);
        } catch (e1) {
            await conn.query(`SET PASSWORD = PASSWORD(${esc})`);
        }
        await fermerLesAutresComptes(conn, esc);
        if (!existing) writeDbPassword(pw);   // n'écrit le fichier qu'après un succès RÉEL
        log('mot de passe root de la base embarquée posé ✓ (audit S12)');
        return pw;
    } catch (e) {
        log(`⚠ mot de passe embarqué non posé (${e.code || e.message}) — démarrage en mot de passe vide, bind 127.0.0.1 conservé`);
        return '';   // le backend démarre quand même
    }
}

// ── DSK-11 / SEC-33 : le mot de passe ne protégeait PERSONNE ─────────
// `mariadb-install-db` crée quatre comptes root : localhost, 127.0.0.1, ::1
// et le nom de la machine. Seul `root@localhost` recevait le mot de passe.
// Or le serveur tourne avec `--skip-name-resolve` et l'application s'y
// connecte en TCP sur 127.0.0.1 : elle arrive comme `root@127.0.0.1`, resté
// SANS mot de passe. Deux conséquences, rejouées sur une installation neuve :
//   · tout programme de la machine entrait sans mot de passe ;
//   · l'application, elle, se présentait AVEC le mot de passe qu'elle venait
//     de poser — et se voyait refuser l'entrée au démarrage suivant.
// On pose donc le même mot de passe sur tous les comptes root, et on retire
// les comptes anonymes. Les installations existantes sont réparées au
// démarrage suivant : `connectEmbedded` y retombe sur le mot de passe vide,
// puis repasse ici.
async function fermerLesAutresComptes(conn, esc) {
    try {
        const [roots] = await conn.query("SELECT Host AS h FROM mysql.user WHERE User = 'root'");
        for (const r of Array.isArray(roots) ? roots : []) {
            if (!r || !r.h || r.h === 'localhost') continue;
            const compte = `'root'@${conn.escape(r.h)}`;
            try { await conn.query(`ALTER USER ${compte} IDENTIFIED BY ${esc}`); }
            catch (e) {
                // Le compte au nom de la machine refuse ALTER USER (ER_CANNOT_USER,
                // constaté sur MariaDB 11.8). Il ne sert à rien : la résolution
                // de noms est désactivée, aucune connexion ne peut le désigner.
                // On le retire ; une adresse de boucle locale, elle, DOIT passer.
                if (/^(127\.0\.0\.1|::1)$/.test(r.h)) throw e;
                await conn.query(`DROP USER ${compte}`).catch(() => {});
            }
        }
        const [anonymes] = await conn.query("SELECT Host AS h FROM mysql.user WHERE User = ''");
        for (const a of Array.isArray(anonymes) ? anonymes : []) {
            if (a && a.h) await conn.query(`DROP USER ''@${conn.escape(a.h)}`);
        }
        // Base d'exemple ouverte à tous par défaut : elle n'a rien à faire ici.
        await conn.query('DROP DATABASE IF EXISTS `test`');
    } catch (e) {
        log(`⚠ comptes root secondaires non protégés (${e.code || e.message})`);
    }
}

// Connexion à l'embarquée : essaie le mot de passe stocké, sinon l'héritage
// « mot de passe vide » (anciennes installations) qu'on sécurise au passage.
async function connectEmbedded(timeout = 2500) {
    const stored = readDbPassword();
    if (stored) {
        try {
            const conn = await tryConnect({ host: '127.0.0.1', port: EMBEDDED_PORT, user: 'root', password: stored, timeout });
            return { conn, password: stored };
        } catch (e) { /* datadir recréé sans le fichier de creds : tente vide */ }
    }
    const conn = await tryConnect({ host: '127.0.0.1', port: EMBEDDED_PORT, user: 'root', password: '', timeout });
    const password = await secureEmbedded(conn);   // migration douce des installs existantes
    return { conn, password };
}

async function tryConnect({ host, port, user, password, timeout = 2500 }) {
    const conn = await mysql.createConnection({
        host, port, user, password, connectTimeout: timeout,
    });
    await conn.query('SELECT 1');
    return conn;
}

async function ensureSchemaOn(conn, motDePasse) {
    await conn.query(`CREATE DATABASE IF NOT EXISTS ${mysql.escapeId(DB_NAME)} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    const [[t]] = await conn.query(
        'SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = ? AND table_name = ?',
        [DB_NAME, 'users']
    );
    if (t.n) return;
    log('base vierge : application du schéma complet…');
    const sql = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
    // DSK-10 : `schema.sql` ne choisit plus de base depuis la 2.5.0 (c'est
    // voulu : il visait « inko » en dur). La connexion qui le joue doit donc
    // la choisir elle-même — sans quoi « No database selected », et une
    // installation neuve sans MySQL ne démarrait JAMAIS.
    const multi = await mysql.createConnection({
        host: conn.config.host, port: conn.config.port,
        // le mot de passe vient d'être posé : celui de `conn` est l'ancien
        user: conn.config.user, password: motDePasse !== undefined ? motDePasse : conn.config.password,
        database: DB_NAME,
        multipleStatements: true,
    });
    try { await multi.query(sql); } finally { await multi.end(); }
    log('schéma appliqué ✓');
}

let mariadbChild = null;
let lanceeA = 0;
let enArret = false;

function lancerMariadb() {
    log(`démarrage de MariaDB embarquée (port ${EMBEDDED_PORT})…`);
    lanceeA = Date.now();
    const enfant = spawn(programme('mariadbd'), [
        ...(SUR_WINDOWS ? [] : ['--no-defaults']),   // toujours en premier
        `--datadir=${dataDir()}`,
        `--port=${EMBEDDED_PORT}`,
        '--bind-address=127.0.0.1',
        '--skip-networking=0',
        '--skip-name-resolve',
        '--console',
        ...aPart(),
    ], { windowsHide: true, stdio: 'ignore' });
    const fini = (raison) => { log(`mariadbd terminé (${raison})`); if (mariadbChild === enfant) mariadbChild = null; };
    enfant.on('exit', (code) => fini(`code ${code}`));
    enfant.on('error', (e) => fini(e.message));
    mariadbChild = enfant;
}
function tuerMariadb() { try { mariadbChild && mariadbChild.kill(); } catch (e) { /* déjà partie */ } }

function baseRepond() {
    return new Promise((ok) => {
        const s = net.connect({ host: '127.0.0.1', port: EMBEDDED_PORT, timeout: 2000 });
        const dire = (v) => { s.destroy(); ok(v); };
        s.once('connect', () => dire(true)); s.once('timeout', () => dire(false)); s.once('error', () => dire(false));
    });
}

/**
 * PLT-17 : la base embarquée pouvait s'arrêter pendant la lecture sans que
 * personne ne la relance. Toutes les cinq secondes, on vérifie qu'elle répond ;
 * deux silences d'affilée et aucun processus à nous en cours : on la relance.
 * Le pool MySQL se reconnecte seul.
 */
function surveiller(periode = 5000) {
    let silences = 0;
    const minuteur = setInterval(async () => {
        if (enArret) return;
        if (await baseRepond()) { silences = 0; return; }
        if (++silences < 2 || mariadbChild || enArret) return;
        silences = 0;
        log('⚠ la base embarquée ne répond plus : relance');
        lancerMariadb();
    }, periode);
    minuteur.unref();
    return minuteur;
}

/** Arrête la base embarquée proprement, y compris celle d'un lancement précédent. Cinq secondes au plus. */
async function arreter() {
    enArret = true;
    if (!dossierActif()) return;
    try {
        const conn = await tryConnect({ host: '127.0.0.1', port: EMBEDDED_PORT, user: 'root', password: process.env.DB_PASSWORD || '', timeout: 1500 });
        await conn.query('SHUTDOWN');
        conn.destroy();
        for (let i = 0; i < 25 && await baseRepond(); i++) await new Promise((r) => setTimeout(r, 200));
    } catch (e) { /* déjà arrêtée */ }
}

async function startEmbedded() {
    const exe = programme('mariadbd');
    if (!fs.existsSync(exe)) {
        throw new Error(`MySQL injoignable et MariaDB embarquée absente (${exe})`);
    }
    const data = dataDir();

    // Premier lancement : initialisation du datadir
    if (!fs.existsSync(path.join(data, 'mysql'))) {
        log('premier lancement : initialisation de la base embarquée…');
        fs.mkdirSync(data, { recursive: true });
        const r = spawnSync(programme('mariadb-install-db'), SUR_WINDOWS ? [`--datadir=${data}`, '--password=']
            // Sans `normal`, root n'entrerait que par la prise du système, jamais par 127.0.0.1.
            : ['--no-defaults', `--datadir=${data}`, '--auth-root-authentication-method=normal', '--skip-test-db'], {
            windowsHide: true, timeout: 120000, encoding: 'utf8',
        });
        if (r.status !== 0 || !fs.existsSync(path.join(data, 'mysql'))) {
            throw new Error('initialisation MariaDB échouée : ' + ((r.stderr || r.stdout || '').slice(-400)));
        }
        log('base embarquée initialisée ✓');
    }

    lancerMariadb();

    // Le serveur embarqué meurt avec le process Node
    process.on('exit', tuerMariadb);
    process.on('SIGINT', () => { tuerMariadb(); process.exit(0); });
    process.on('SIGTERM', () => { tuerMariadb(); process.exit(0); });

    // Attend que l'embarquée réponde, avec le mot de passe stocké ou
    // l'héritage vide (sécurisé au passage — audit S12).
    const until = Date.now() + 45000;
    let lastErr;
    while (Date.now() < until) {
        try { return await connectEmbedded(1500); }
        catch (e) {
            lastErr = e;
            await new Promise(r => setTimeout(r, 700));
            // La base d'un lancement précédent finit de s'arrêter et tient encore ses
            // fichiers : la nouvelle s'est refermée aussitôt. On la relance.
            if (!mariadbChild && Date.now() - lanceeA > 2000) lancerMariadb();
        }
    }
    throw lastErr || new Error('délai dépassé');
}

// Point d'entrée : garantit une base joignable et fixe process.env.DB_*
// AVANT que config/db.js ne crée le pool.
async function ensureDatabase() {
    const cfg = {
        host: process.env.DB_HOST || '127.0.0.1',
        port: parseInt(process.env.DB_PORT || '3306', 10),
        user: process.env.DB_USER || 'root',
        password: process.env.DB_PASSWORD || '',
    };

    // 1. MySQL configuré (dev / self-host) — les données existantes priment.
    // PLT-09 : la version portable garde les siennes, même si l'ordinateur a un MySQL.
    if (process.env.INKO_PORTABLE !== '1') try {
        const conn = await tryConnect(cfg);
        await ensureSchemaOn(conn);
        await conn.end();
        log(`MySQL externe utilisé (${cfg.host}:${cfg.port})`);
        writeModeMarker('external');
        return { mode: 'external' };
    } catch (e) {
        log(`MySQL ${cfg.host}:${cfg.port} injoignable (${e.code || e.message}) → base embarquée`);
    }

    // 2. Une MariaDB embarquée tourne déjà (instance précédente) ? On la réutilise.
    let embeddedPassword = '';
    try {
        const { conn, password } = await connectEmbedded(1200);
        embeddedPassword = password;
        await ensureSchemaOn(conn, password);
        await conn.end();
        log(`MariaDB embarquée déjà active (port ${EMBEDDED_PORT})`);
    } catch (e) {
        // 3. Démarrage de l'embarquée
        const { conn, password } = await startEmbedded();
        embeddedPassword = password;
        await ensureSchemaOn(conn, password);
        await conn.end();
        log('MariaDB embarquée prête ✓');
    }

    process.env.DB_HOST = '127.0.0.1';
    process.env.DB_PORT = String(EMBEDDED_PORT);
    process.env.DB_USER = 'root';
    process.env.DB_PASSWORD = embeddedPassword;   // audit S12 : plus jamais vide
    if (readModeMarker() === 'external') {
        // La base habituelle de cet utilisateur est ailleurs : bandeau côté UI.
        process.env.INKO_DB_FALLBACK = '1';
        log('⚠ repli : la base habituelle (MySQL externe) est injoignable');
    } else {
        writeModeMarker('embedded');
    }
    surveiller();
    return { mode: 'embedded' };
}

/** Le dossier de la base embarquée si c'est elle qui sert, sinon null (MySQL). */
function dossierActif() {
    return String(process.env.DB_PORT) === String(EMBEDDED_PORT) ? dataDir() : null;
}

module.exports = { ensureDatabase, secureEmbedded, dossierActif, arreter, __test: { programme, secureEmbedded, ensureSchemaOn, surveiller, lancerMariadb, tuerMariadb } };
