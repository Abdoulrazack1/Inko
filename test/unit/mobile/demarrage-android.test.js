// UXD-19 : l'écran de démarrage a le fond de la page qui suit, dans les quatre éditions.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const RACINE = path.join(__dirname, '..', '..', '..');
const lire = (...p) => fs.readFileSync(path.join(RACINE, ...p), 'utf8');
const RES = ['android', 'app', 'src', 'main', 'res', 'values'];
const JAVA = ['android', 'app', 'src', 'main', 'java', 'app', 'inko', 'mobile'];

test('chaque fond de démarrage est un fond de la feuille de style', () => {
    const fonds = new Set([...lire('web', 'assets', 'css', 'global.css').matchAll(/--bg:\s*(#[0-9a-f]{6})/gi)].map((m) => m[1].toLowerCase()));
    const poses = [...lire(...RES, 'colors.xml').matchAll(/name="demarrage_\w+">(#[0-9a-f]{6})</gi)].map((m) => m[1].toLowerCase());
    assert.equal(poses.length, 4);
    for (const c of poses) assert.ok(fonds.has(c), `${c} n'est le fond d'aucune édition`);
});

test('chaque style choisi par le code existe, et le premier est celui du manifeste', () => {
    const styles = lire(...RES, 'styles.xml');
    const java = lire(...JAVA, 'BarresPlugin.java');
    const choisis = new Set([...java.matchAll(/R\.style\.(AppTheme_NoActionBarLaunch\w*)/g)].map((m) => m[1].replace(/_/g, '.')));
    assert.equal(choisis.size, 4);
    for (const s of choisis) assert.ok(styles.includes(`name="${s}"`), s);
    assert.match(lire('android', 'app', 'src', 'main', 'AndroidManifest.xml'), /@style\/AppTheme\.NoActionBarLaunch"/);
});

test('l’écran attend la page, mais jamais indéfiniment', () => {
    const activite = lire(...JAVA, 'MainActivity.java');
    const installe = activite.indexOf('installSplashScreen(this)');
    assert.ok(installe > 0 && installe < activite.indexOf('super.onCreate('), 'avant super.onCreate, sinon il est ignoré');
    assert.match(activite, /!BarresPlugin\.pagePrete && [^;]*DEMARRAGE_MAX_MS/);
});

test('aucun commentaire XML ne contient deux tirets : Android refuserait de construire', () => {
    const racine = path.join(RACINE, 'android', 'app', 'src', 'main');
    const fautes = [];
    for (const f of fs.readdirSync(racine, { recursive: true }).map(String).filter((x) => x.endsWith('.xml'))) {
        for (const m of lire('android', 'app', 'src', 'main', f).matchAll(/<!--([\s\S]*?)-->/g)) if (m[1].includes('--')) fautes.push(f);
    }
    assert.deepEqual(fautes, []);
});
