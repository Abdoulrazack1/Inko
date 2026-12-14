#!/usr/bin/env node
// ============================================================
// scripts-ci/release/release.js — une version, partout, d'une commande (CI-09)
// ------------------------------------------------------------
// La version était tenue à la main dans huit fichiers ; ils avaient dérivé
// (serveur en 2.5.7 quand la racine était en 2.9.0, verrou npm racine en
// 2.8.2). Ce script les écrit tous d'un coup, régénère ce qui en dépend et
// vérifie le résultat.
//
//   node scripts-ci/release/release.js 2.10.0                       # nouvelle version
//   node scripts-ci/release/release.js 2.10.0 --mobile 1.5.0 --code 10500
//   node scripts-ci/release/release.js 2.10.0 --tag                 # + tag git local v2.10.0
//   node scripts-ci/release/release.js --verifier                   # CI : tout est aligné ?
//
// Il ne pousse rien et ne publie rien : le tag reste local, la publication
// part du workflow « release » quand le tag est poussé.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const R = path.join(__dirname, '..', '..');
const lire = (f) => fs.readFileSync(path.join(R, f), 'utf8');
const ecrire = (f, s) => fs.writeFileSync(path.join(R, f), s);
const SEMVER = /^\d+\.\d+\.\d+$/;

// Chaque emplacement : comment le lire, comment l'écrire.
const JSON_VERSION = ['package.json', 'server/package.json', 'desktop-tauri/package.json', 'desktop-tauri/src-tauri/tauri.conf.json'];
const VERROUS_NPM = ['package-lock.json', 'server/package-lock.json', 'desktop-tauri/package-lock.json'];

function remplacerJson(f, v) {
    // Remplacement textuel de la PREMIÈRE clé "version" : on garde la mise
    // en forme et les fins de ligne du fichier telles quelles.
    const s = lire(f);
    const t = s.replace(/("version"\s*:\s*")[^"]*(")/, `$1${v}$2`);
    if (t !== s) ecrire(f, t);
}
function remplacerVerrou(f, v) {
    if (!fs.existsSync(path.join(R, f))) return;
    const s = lire(f);
    // la racine du verrou ET son entrée packages[""]
    let t = s.replace(/^(\s{2}"version"\s*:\s*")[^"]*(")/m, `$1${v}$2`);
    t = t.replace(/("packages"\s*:\s*\{\s*""\s*:\s*\{[^}]*?"version"\s*:\s*")[^"]*(")/, `$1${v}$2`);
    if (t !== s) ecrire(f, t);
}
function remplacerCargo(v) {
    const toml = 'desktop-tauri/src-tauri/Cargo.toml';
    ecrire(toml, lire(toml).replace(/(\[package\][\s\S]*?\nversion\s*=\s*")[^"]*(")/, `$1${v}$2`));
    const verrou = 'desktop-tauri/src-tauri/Cargo.lock';
    if (fs.existsSync(path.join(R, verrou))) {
        ecrire(verrou, lire(verrou).replace(/(name = "inko"\r?\nversion = ")[^"]*(")/, `$1${v}$2`));
    }
}

function relever() {
    const v = {};
    for (const f of JSON_VERSION) v[f] = JSON.parse(lire(f)).version;
    for (const f of VERROUS_NPM) {
        if (!fs.existsSync(path.join(R, f))) continue;
        const j = JSON.parse(lire(f));
        v[f] = j.version;
        if (j.packages && j.packages['']) v[f + ' (packages[""])'] = j.packages[''].version;
    }
    v['desktop-tauri/src-tauri/Cargo.toml'] = (/\[package\][\s\S]*?\nversion\s*=\s*"([^"]*)"/.exec(lire('desktop-tauri/src-tauri/Cargo.toml')) || [])[1];
    const lock = 'desktop-tauri/src-tauri/Cargo.lock';
    if (fs.existsSync(path.join(R, lock))) v[lock] = (/name = "inko"\r?\nversion = "([^"]*)"/.exec(lire(lock)) || [])[1];
    return v;
}

function verifier(attendue) {
    const v = relever();
    const reference = attendue || v['package.json'];
    const ecarts = Object.entries(v).filter(([, x]) => x !== reference);
    if (ecarts.length) {
        console.error(`✖ Versions désalignées (référence ${reference}) :`);
        for (const [f, x] of ecarts) console.error(`   ${f} : ${x}`);
        return false;
    }
    console.log(`✔ Version ${reference} partout (${Object.keys(v).length} emplacements).`);
    return true;
}

const args = process.argv.slice(2);
const val = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };

if (args.includes('--verifier')) process.exit(verifier() ? 0 : 1);

const version = args.find((a) => SEMVER.test(a));
if (!version) {
    console.error('Usage : node scripts-ci/release/release.js <x.y.z> [--mobile <x.y.z>] [--code <entier>] [--tag] | --verifier');
    process.exit(2);
}
const pkg = JSON.parse(lire('package.json'));
const comparer = (a, b) => { const [x, y] = [a, b].map((s) => s.split('.').map(Number)); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
if (comparer(version, pkg.version) <= 0) {
    console.error(`✖ ${version} n'est pas supérieure à la version actuelle ${pkg.version}.`);
    process.exit(1);
}
const mobile = val('--mobile');
const code = val('--code');
if (mobile && !SEMVER.test(mobile)) { console.error('✖ --mobile attend x.y.z'); process.exit(1); }
if (code && !(Number.isInteger(+code) && +code > (pkg.versionCodeMobile || 0))) {
    console.error(`✖ --code doit être un entier supérieur à ${pkg.versionCodeMobile} (Android refuse un code qui recule).`);
    process.exit(1);
}

for (const f of JSON_VERSION) remplacerJson(f, version);
for (const f of VERROUS_NPM) remplacerVerrou(f, version);
remplacerCargo(version);
if (mobile || code) {
    let s = lire('package.json');
    if (mobile) s = s.replace(/("versionMobile"\s*:\s*")[^"]*(")/, `$1${mobile}$2`);
    if (code) s = s.replace(/("versionCodeMobile"\s*:\s*)\d+/, `$1${+code}`);
    ecrire('package.json', s);
}

// Ce qui dérive de la version : l'empreinte du cache hors ligne.
cp.execFileSync(process.execPath, [path.join(R, 'scripts-ci', 'build', 'gen-precache.js')], { stdio: 'inherit' });

if (!verifier(version)) process.exit(1);
// Comparaison de chaînes, pas d'expression régulière bâtie sur l'argument.
const sectionPresente = lire('CHANGELOG.md').split(/\r?\n/).some((l) => {
    const t = l.startsWith('## [') ? l.slice(4) : l.startsWith('## ') ? l.slice(3) : null;
    return t !== null && (t === version || t.startsWith(version + ' ') || t.startsWith(version + ']'));
});
if (!sectionPresente) {
    console.warn(`⚠ CHANGELOG.md n'a pas encore de section « ## ${version} » : à écrire avant de publier.`);
}
if (args.includes('--tag')) {
    cp.execFileSync('git', ['tag', '-a', `v${version}`, '-m', `Inko ${version}`], { cwd: R, stdio: 'inherit' });
    console.log(`Tag local v${version} créé (non poussé).`);
}
console.log(`\nVersion ${version} écrite. Relis le diff, committe, puis pousse le tag pour publier.`);
