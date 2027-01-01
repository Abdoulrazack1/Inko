// PLT-06 / PLT-07 : fichiers et liens inko:// ouverts avec l'app de bureau.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
const lire = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8').replace(/\r\n/g, '\n');
const { loadGlobal } = require('../../helpers/dom');

function bureau(file = []) {
    const etat = { file, appels: [], ecoute: null };
    const w = loadGlobal({ api: { isLoggedIn: () => true } });
    w.__TAURI__ = {
        core: { invoke: async (cmd, args) => { etat.appels.push([cmd, args]); return cmd === 'ouvertures_en_attente' ? etat.file.splice(0) : null; } },
        event: { listen: (nom, f) => { etat.ecoute = [nom, f]; } },
    };
    w.eval(lire('web', 'assets', 'js', 'ouvrir-bureau.js'));
    etat.w = w;
    return etat;
}

test('un lien inko:// ne mène qu’aux pages connues', () => {
    const c = bureau().w.MH._cibleLien;
    assert.strictEqual(c('inko://serie?id=12&source=mangadex'), 'serie.html?id=12&source=mangadex');
    assert.strictEqual(c('inko:serie?id=1'), 'serie.html?id=1');
    assert.strictEqual(c('INKO://Lecture?id=3#p5'), 'lecture.html?id=3#p5');
    assert.strictEqual(c('inko://accueil'), 'accueil.html');
    assert.strictEqual(c('inko://parametres'), null, 'les réglages ne s’ouvrent pas par un lien venu d’ailleurs');
    assert.strictEqual(c('inko://systeme?x=1'), null);
    assert.strictEqual(c('inko://..%2Fparametres'), null);
    assert.strictEqual(c('https://exemple.test/serie'), null);
    assert.strictEqual(c('javascript:alert(1)'), null);
    assert.strictEqual(c(''), null);
});

test('des fichiers ouverts partent vers Importer, mis de côté avec leur nom', async () => {
    const e = bureau([['fichier', 'C:\\Livres\\Tome 1.cbz', 'Tome 1.cbz'], ['lien', 'inko://accueil', '']]);
    let allee = null;
    e.w.MH.importerDepuisBureau = () => { allee = 'import'; };
    e.w.MH.ouvertureBureau();
    await new Promise((r) => setTimeout(r, 5));
    assert.strictEqual(allee, 'import');
    assert.deepStrictEqual(JSON.parse(e.w.sessionStorage.getItem('inko_ouvrir_fichiers')), [{ chemin: 'C:\\Livres\\Tome 1.cbz', nom: 'Tome 1.cbz' }]);
    assert.strictEqual(e.ecoute[0], 'inko-ouverture', 'écoute les ouvertures suivantes');
});

test('la page Importer lit les fichiers par l’app, et seulement ceux mis de côté', () => {
    const src = lire('web', 'assets', 'js', 'import.js');
    assert.match(src, /invoke\('lire_fichier', \{ chemin: f\.chemin \}\)/);
    const rust = lire('desktop-tauri', 'src-tauri', 'src', 'main.rs');
    assert.match(rust, /if !permis \{ return Err\("Fichier non autorisé"\.into\(\)\); \}/, 'lire_fichier refuse un chemin non reçu');
    const nsh = lire('desktop-tauri', 'src-tauri', 'installer-hooks.nsh');
    assert.match(nsh, /Software\\Classes\\inko\\shell\\open\\command/);
    assert.match(nsh, /DeleteRegKey HKCU "Software\\Classes\\inko"/, 'la désinstallation retire le lien');
    const conf = JSON.parse(lire('desktop-tauri', 'src-tauri', 'tauri.conf.json'));
    assert.deepStrictEqual(conf.bundle.fileAssociations.flatMap(a => a.ext).sort(), ['azw3', 'cb7', 'cbr', 'cbt', 'cbz', 'epub', 'fb2', 'mobi']);
});

test('le double-clic et le glisser prennent les mêmes fichiers que la page Importer, et le reste est dit', async () => {
    const rs = lire('desktop-tauri', 'src-tauri', 'src', 'main.rs');
    const app = /EXTENSIONS_OUVRABLES: \[&str; \d+\] = \[([^\]]+)\]/.exec(rs)[1].match(/\w+/g).sort();
    const page = new RegExp(/const LISIBLE = \/(.+)\/i;/.exec(lire('web', 'assets', 'js', 'import.js'))[1], 'i');
    for (const e of app) assert.ok(page.test('x.' + e), e);
    for (const e of page.source.match(/\(([^)]+)\)/)[1].split('|').flatMap((x) => (x === 'azw3?' ? ['azw', 'azw3'] : [x]))) assert.ok(app.includes(e), e);
    const e = bureau([['refus', 'photo.png', '']]);
    let dit = '';
    e.w.MH.toast = (m) => { dit = m; };
    e.w.MH.ouvertureBureau();
    await new Promise((r) => setTimeout(r, 10));
    assert.match(dit, /photo\.png/);
});

test('Windows propose Inko pour chaque format lisible, sans remplacer l’application habituelle', () => {
    const app = /EXTENSIONS_OUVRABLES: \[&str; \d+\] = \[([^\]]+)\]/.exec(lire('desktop-tauri', 'src-tauri', 'src', 'main.rs'))[1].match(/\w+/g);
    const conf = JSON.parse(lire('desktop-tauri', 'src-tauri', 'tauri.conf.json'));
    const nsh = lire('desktop-tauri', 'src-tauri', 'installer-hooks.nsh');
    const proposes = [...nsh.matchAll(/insertmacro \$\{ACTION\} "(\w+)"/g)].map((m) => m[1]);
    assert.deepStrictEqual([...conf.bundle.fileAssociations.flatMap((a) => a.ext), ...proposes].sort(), [...app].sort());
    assert.match(nsh, /\.\$\{EXT\}\\OpenWithProgids" "Inko\.Document"/);
    assert.doesNotMatch(nsh, /WriteRegStr HKCU "Software\\Classes\\\.\$\{EXT\}" ""/, 'le choix de l’utilisateur reste le sien');
    const retrait = nsh.slice(nsh.indexOf('NSIS_HOOK_POSTUNINSTALL'));
    assert.match(retrait, /NePlusProposerInko[\s\S]*DeleteRegKey HKCU "Software\\Classes\\Inko\.Document"/);
});

test('le menu près de l’horloge reçoit ses mots dans la langue choisie', async () => {
    const e = bureau();
    const menus = () => e.appels.filter(([c]) => c === 'traduire_menu').map(([, a]) => a.textes);
    Object.assign(e.w.MH, { lang: 'de', loadI18n: async () => {}, trText: (s) => `de:${s}` });
    e.w.MH.ouvertureBureau();
    await new Promise((r) => setTimeout(r, 5));
    assert.strictEqual(menus()[0].quitter, 'de:Quitter Inko');
    // Chaque ligne du menu a son texte, et rien d'autre ne part.
    const rs = lire('desktop-tauri', 'src-tauri', 'src', 'menu.rs');
    const lignes = [...rs.matchAll(/^    \("([a-z]+)", "[^"]+", "\/([a-z]+\.html)[^"]*"\),$/gm)];
    assert.ok(lignes.length >= 5);
    for (const [, , page] of lignes) assert.ok(fs.existsSync(path.join(ROOT, 'web', page)), page);
    assert.deepStrictEqual(Object.keys(menus()[0]).sort(), ['ouvrir', 'quitter', 'demarrage', ...lignes.map((l) => l[1])].sort());
    // Changer de langue change le menu.
    e.w.MH.lang = 'fr'; e.w.MH.trText = (s) => s;
    e.w.dispatchEvent(new e.w.CustomEvent('i18n:change'));
    await new Promise((r) => setTimeout(r, 5));
    assert.strictEqual(menus()[1].quitter, 'Quitter Inko');
});
