// ============================================================
// prep.js — Prépare les ressources embarquées de l'app Tauri
// ------------------------------------------------------------
// Copie (comme l'extraResources d'electron-builder) :
//   · ../server    → src-tauri/resources/server   (avec node_modules)
//   · le frontend  → src-tauri/resources/frontend (html + assets + PWA)
//   · node         → src-tauri/binaries/node-<cible Rust>[.exe]
// Windows embarque MariaDB ; le paquet Linux la demande au système (PLT-04).
// ============================================================
const { execSync, execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const RES  = path.join(__dirname, 'src-tauri', 'resources');
const BIN  = path.join(__dirname, 'src-tauri', 'binaries');

const WINDOWS = process.platform === 'win32';
/** La même copie hors de Windows : mêmes exclusions, lues dans la même liste. */
function copier(src, dst, extra) {
    const sansFichiers = [], sansDossiers = [];
    let ou = null;
    for (const x of extra) {
        if (x === '/XF') ou = sansFichiers; else if (x === '/XD') ou = sansDossiers;
        else ou.push(x.replace(/^"|"$/g, ''));
    }
    const fichier = (n) => sansFichiers.some((m) => (m.endsWith('*') ? n.startsWith(m.slice(0, -1)) : n === m));
    fs.cpSync(src, dst, { recursive: true, filter: (f) => {
        if (f === src) return true;
        const nom = path.basename(f);
        return fs.statSync(f).isDirectory() ? !sansDossiers.includes(nom) && !sansDossiers.includes(f) : !fichier(nom);
    } });
}
function robocopy(src, dst, extra = []) {
    fs.mkdirSync(dst, { recursive: true });
    if (!WINDOWS) { copier(src, dst, extra); return; }
    // robocopy : 0-7 = succès
    try {
        execSync(`robocopy "${src}" "${dst}" /E /NJH /NJS /NDL /NFL /NP ${extra.join(' ')}`, { stdio: 'inherit' });
    } catch (e) {
        if (!e.status || e.status >= 8) throw e;
    }
}

// Repart d'un dossier PROPRE : sans purge, les fichiers supprimés du repo
// (anciennes pages de connexion, admin…) resteraient embarqués dans l'app.
console.log('[prep] nettoyage…');
fs.rmSync(RES, { recursive: true, force: true });

console.log('[prep] serveur…');
// `backups` : les dumps nocturnes contiennent l'email ET la bibliotheque de
// CHAQUE compte de la machine de build, en clair tant que BACKUP_PASSPHRASE
// n'est pas defini. Sans cette exclusion ils partaient dans l'installeur
// distribue — 12 fichiers, 26 comptes, 1,3 Mo de donnees personnelles
// envoyees a tous ceux qui telechargent l'app. Constate sur le build 2.5.0.
robocopy(path.join(ROOT, 'server'), path.join(RES, 'server'),
    ['/XF', '.env', '.env.*', '/XD', 'test', 'uploads', 'backups', 'moteur-mihon',
        // En chemin complet : un simple nom exclurait aussi `server/lib/romans`, qui est du code.
        `"${path.join(ROOT, 'server', 'romans')}"`]);
// Les configs locales sensibles ne partent pas dans le bundle
for (const f of ['config/vapid.json', 'config/google.json', 'config/anilist.json', 'config/local-owner.json']) {
    const p = path.join(RES, 'server', f);
    if (fs.existsSync(p)) fs.unlinkSync(p);
}
// Filet de securite : on VERIFIE au lieu de faire confiance a la liste
// d'exclusions. Une exclusion oubliee ne se voit pas — c'est exactement
// comment `backups` est passe. Le build s'arrete plutot que de produire un
// installeur qui fuit.
const INTERDITS = ['backups', 'uploads', '.env', 'test', 'romans'];
for (const nom of INTERDITS) {
    const p = path.join(RES, 'server', nom);
    if (fs.existsSync(p)) {
        throw new Error(`[prep] ABANDON : « server/${nom} » s'est retrouve dans le bundle. `
            + 'Ce dossier contient des donnees locales qui ne doivent JAMAIS etre distribuees.');
    }
}

// ── Sources : la reference versionnee, jamais l'etat local ──
// `server/extensions/` est le dossier RUNTIME, et il est gitignore. Sur ma
// machine il contient 9 sources, donc le bundle en contenait 9 ; sur un
// checkout propre il est VIDE, donc l'installeur publie par la CI n'en
// contenait AUCUNE. « Aucune extension chargee » au demarrage, ecran
// « Impossible de demarrer » — constate sur le build 2.5.1 telecharge.
//
// On purge donc ce qui vient du runtime local, et on embarque
// `extensions-community/` : c'est de la que le loader installe les sources au
// premier demarrage, et c'est la que vit hashes.json (controle d'integrite).
// Le bundle devient identique qu'il soit construit ici ou en CI.
console.log('[prep] sources de reference…');
const EXT_RUNTIME = path.join(RES, 'server', 'extensions');
for (const e of fs.readdirSync(EXT_RUNTIME, { withFileTypes: true })) {
    if (e.isDirectory()) fs.rmSync(path.join(EXT_RUNTIME, e.name), { recursive: true, force: true });
}
const EXT_REF = path.join(RES, 'extensions-community');
robocopy(path.join(ROOT, 'extensions-community'), EXT_REF);

// Meme filet que pour les donnees personnelles, et pour la meme raison : une
// source absente ne se voit pas au build, elle se voit au demarrage, chez
// l'utilisateur. Le build s'arrete plutot que de produire une app sans source.
const refs = fs.existsSync(EXT_REF)
    ? fs.readdirSync(EXT_REF, { withFileTypes: true })
        .filter(d => d.isDirectory() && fs.existsSync(path.join(EXT_REF, d.name, 'index.js')))
    : [];
if (refs.length < 5 || !fs.existsSync(path.join(EXT_REF, 'hashes.json'))) {
    throw new Error(`[prep] ABANDON : ${refs.length} source(s) de reference embarquee(s)`
        + (fs.existsSync(path.join(EXT_REF, 'hashes.json')) ? '' : ', et hashes.json manque')
        + ". L'app demarrerait sans aucune source.");
}
console.log(`[prep] ${refs.length} source(s) de reference embarquee(s)`);

console.log('[prep] frontend…');
fs.mkdirSync(path.join(RES, 'frontend'), { recursive: true });
// Le front est `web/`, et lui seul : les captures du README vivent dans
// `docs/images/`, hors de portée de cette copie (PER-10).
robocopy(path.join(ROOT, 'web'), path.join(RES, 'frontend'));
for (const f of ['LICENSE', 'NOTICE.md']) fs.copyFileSync(path.join(ROOT, f), path.join(RES, 'frontend', f));
// PER-01 / ARC-09 : l'app embarque le front minifié. esbuild vient des
// dépendances de la RACINE : absent, le build s'arrête plutôt que de livrer
// les sources sans le dire.
console.log('[prep] minification du front…');
try { require.resolve('esbuild', { paths: [ROOT] }); } catch (e) {
    throw new Error('[prep] ABANDON : esbuild introuvable. Lancer « npm ci » à la racine du dépôt.');
}
execSync(`"${process.execPath}" "${path.join(ROOT, 'scripts', 'build', 'build-web.js')}" --sur-place "${path.join(RES, 'frontend')}"`, { stdio: 'inherit' });

// ── MariaDB embarquée (l'app doit marcher sans MySQL sur le PC) ──
// Téléchargée une fois puis mise en cache ; seuls ~29 Mo utiles sont
// embarqués (mariadbd + server.dll + install-db + share minimal).
const MARIADB_VER = '11.8.8';
const CACHE = path.join(__dirname, '.cache');
const MDB_MIN = path.join(CACHE, 'mariadb-min-' + MARIADB_VER);
// Un cache d'avant DOC-05 n'a pas les textes de licence : on le refait.
const MDB_LICENCES = ['COPYING', 'THIRDPARTY', 'README.md'];
if (WINDOWS && !['bin/mariadbd.exe', ...MDB_LICENCES].every((f) => fs.existsSync(path.join(MDB_MIN, f)))) {
    console.log('[prep] téléchargement MariaDB ' + MARIADB_VER + '…');
    fs.mkdirSync(CACHE, { recursive: true });
    const zip = path.join(CACHE, 'mariadb.zip');
    const url = 'https://downloads.mariadb.org/rest-api/mariadb/' + MARIADB_VER + '/mariadb-' + MARIADB_VER + '-winx64.zip';
    execSync('curl -sL -o "' + zip + '" "' + url + '"', { stdio: 'inherit' });
    // Le tar de Windows lit les zip ; celui de Git Bash, premier dans le PATH de ce terminal, non.
    const tarWindows = 'C:\\Windows\\System32\\tar.exe';
    const tar = fs.existsSync(tarWindows) ? tarWindows : 'tar';
    execFileSync(tar, ['-xf', zip, '-C', CACHE], { stdio: 'inherit' });
    const full = path.join(CACHE, 'mariadb-' + MARIADB_VER + '-winx64');
    fs.mkdirSync(path.join(MDB_MIN, 'bin'), { recursive: true });
    fs.mkdirSync(path.join(MDB_MIN, 'share'), { recursive: true });
    for (const f of fs.readdirSync(path.join(full, 'bin'))) {
        if (f === 'mariadbd.exe' || f === 'mariadb-install-db.exe' || f.endsWith('.dll')) {
            fs.copyFileSync(path.join(full, 'bin', f), path.join(MDB_MIN, 'bin', f));
        }
    }
    // La GPL-2.0 demande que son texte suive les binaires.
    for (const f of MDB_LICENCES) fs.copyFileSync(path.join(full, f), path.join(MDB_MIN, f));
    // mariadb-install-db cherche le binaire sous son nom historique
    fs.copyFileSync(path.join(MDB_MIN, 'bin', 'mariadbd.exe'), path.join(MDB_MIN, 'bin', 'mysqld.exe'));
    for (const d of ['english', 'charsets']) {
        robocopy(path.join(full, 'share', d), path.join(MDB_MIN, 'share', d));
    }
    for (const f of fs.readdirSync(path.join(full, 'share'))) {
        if (f.endsWith('.sql') && !f.startsWith('mariadb_test')) {
            fs.copyFileSync(path.join(full, 'share', f), path.join(MDB_MIN, 'share', f));
        }
    }
    fs.rmSync(full, { recursive: true, force: true });
    fs.rmSync(zip, { force: true });
    console.log('[prep] MariaDB min prête (cache)');
}
if (WINDOWS) {
    console.log('[prep] mariadb embarquée…');
    robocopy(MDB_MIN, path.join(RES, 'mariadb'));
}

console.log('[prep] sidecar node…');
fs.mkdirSync(BIN, { recursive: true });
// Tauri cherche le programme sous le nom de la machine visée : celle qui construit.
const CPU = { x64: 'x86_64', arm64: 'aarch64' }[process.arch];
const CIBLES = { win32: '-pc-windows-msvc.exe', linux: '-unknown-linux-gnu', darwin: '-apple-darwin' };
if (!CPU || !CIBLES[process.platform]) throw new Error(`[prep] ABANDON : ${process.platform} ${process.arch} n'est pas pris en charge.`);
const nodeLivre = path.join(BIN, (process.platform === 'linux' ? 'inko-node-' : 'node-') + CPU + CIBLES[process.platform]);
fs.copyFileSync(process.execPath, nodeLivre);
fs.chmodSync(nodeLivre, 0o755);

// DOC-05 : licences de tout ce qui part dans l'installeur. Un composant dont la
// licence est inconnue arrête le build.
console.log('[prep] licences…');
execSync(`"${process.execPath}" "${path.join(ROOT, 'scripts', 'build', 'gen-licences.js')}" ${WINDOWS ? `--cible windows --mariadb "${MDB_MIN}" --mariadb-version ${MARIADB_VER}` : `--cible ${process.platform === 'darwin' ? 'macos' : 'linux'}`} --sortie "${path.join(RES, 'frontend', 'assets', 'licences.txt')}"`, { stdio: 'inherit' });

console.log('[prep] OK');
