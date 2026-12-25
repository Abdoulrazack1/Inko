// UXD-19, UXD-131 : l'écran de démarrage mène à la scène, et la scène à la page.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const RACINE = path.join(__dirname, '..', '..', '..');
const lire = (...p) => fs.readFileSync(path.join(RACINE, ...p), 'utf8');
const RES = ['android', 'app', 'src', 'main', 'res', 'values'];
const JAVA = ['android', 'app', 'src', 'main', 'java', 'app', 'inko', 'mobile'];

test('le fond de démarrage est celui de l’estampe qui suit, le même que sur le web', () => {
    const css = lire('web', 'assets', 'css', 'blocs.css');
    const java = lire(...JAVA, 'SceneDemarrage.java');
    const xml = lire(...RES, 'scenes.xml');
    for (const [couleur, jeton] of [['scene_nuit', 'nuit'], ['scene_jour', 'jour']]) {
        const hex = new RegExp(`name="${couleur}">#([0-9a-f]{6})<`).exec(xml)[1];
        assert.match(css, new RegExp(`--scene-${jeton}: #${hex};`), couleur);
        assert.ok(java.includes(`R.drawable.${couleur.replace('scene', 'estampe')}`), couleur);
        assert.ok(fs.existsSync(path.join(RACINE, ...RES, '..', 'drawable-nodpi', `${couleur.replace('scene', 'estampe')}.webp`)), couleur);
    }
});

test('chaque style choisi par le code existe, et le premier est celui du manifeste', () => {
    const styles = lire(...RES, 'styles.xml');
    const java = lire(...JAVA, 'BarresPlugin.java');
    const choisis = new Set([...java.matchAll(/R\.style\.(AppTheme_NoActionBarLaunch\w*)/g)].map((m) => m[1].replace(/_/g, '.')));
    assert.equal(choisis.size, 2, 'la nuit et le jour');
    for (const s of choisis) assert.ok(styles.includes(`name="${s}"`), s);
    assert.match(lire('android', 'app', 'src', 'main', 'AndroidManifest.xml'), /@style\/AppTheme\.NoActionBarLaunch"/);
});

test('la scène attend la page, mais jamais indéfiniment', () => {
    const activite = lire(...JAVA, 'MainActivity.java');
    const installe = activite.indexOf('installSplashScreen(this)'), cree = activite.indexOf('super.onCreate(');
    assert.ok(installe > 0 && installe < cree, 'avant super.onCreate, sinon il est ignoré');
    assert.ok(activite.indexOf('SceneDemarrage.poser(') > cree, 'après super.onCreate : la fenêtre doit exister');
    assert.match(lire(...JAVA, 'SceneDemarrage.java'), /!BarresPlugin\.pagePrete && [^;]*DEMARRAGE_MAX_MS/);
    // Le thème annoncé ne la lève pas : la page est encore vide à ce moment-là.
    const barres = lire(...JAVA, 'BarresPlugin.java');
    assert.equal(barres.match(/pagePrete = true/g).length, 1);
    assert.match(barres, /public void lever\(PluginCall call\) \{\s*pagePrete = true;/);
    assert.match(lire('web', 'assets', 'js', 'global.js'), /INKO_NATIF\?\.leverScene/);
});

test('l’app s’ouvre sur l’accueil, sans passer par la page de redirection', () => {
    // index.html n'a ni thème ni greffon : la scène partait sans signal et la découvrait, noire.
    const depart = JSON.parse(lire('capacitor.config.json')).server.appStartPath;
    assert.equal(depart, '/accueil.html');
    assert.ok(fs.existsSync(path.join(RACINE, 'web', depart)));
});

test('aucun commentaire XML ne contient deux tirets : Android refuserait de construire', () => {
    const racine = path.join(RACINE, 'android', 'app', 'src', 'main');
    const fautes = [];
    for (const f of fs.readdirSync(racine, { recursive: true }).map(String).filter((x) => x.endsWith('.xml'))) {
        for (const m of lire('android', 'app', 'src', 'main', f).matchAll(/<!--([\s\S]*?)-->/g)) if (m[1].includes('--')) fautes.push(f);
    }
    assert.deepEqual(fautes, []);
});
