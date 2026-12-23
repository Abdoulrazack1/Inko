// PLT-11 — se déplacer avec quatre flèches, et reconnaître une télévision.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { loadScripts } = require('../../helpers/dom');

const RACINE = path.join(__dirname, '..', '..', '..');
const lire = (...p) => fs.readFileSync(path.join(RACINE, ...p), 'utf8');
const { voisin } = loadScripts(['mode-tele.js']).MHTele;
const r = (x, y, l = 100, h = 150) => ({ x, y, l, h });

test('dans une grille, chaque flèche mène à la carte d’à côté', () => {
    // Trois par rangée, la dernière rangée incomplète.
    const g = [r(0, 0), r(120, 0), r(240, 0), r(0, 170), r(120, 170)];
    const de = (i, dir) => { const reste = g.filter((_, j) => j !== i); const k = voisin(g[i], reste, dir); return k < 0 ? -1 : g.indexOf(reste[k]); };
    assert.deepStrictEqual(['droite', 'gauche', 'bas', 'haut'].map((d) => de(1, d)), [2, 0, 4, -1]);
    assert.strictEqual(de(2, 'bas'), 4, 'rien dessous : la plus proche de la rangée suivante');
    assert.strictEqual(de(2, 'droite'), -1);
    assert.strictEqual(de(3, 'gauche'), -1);
});

test('à l’horizontale on ne change de rangée que si on l’accepte', () => {
    const plusBas = [r(300, 400)];
    assert.strictEqual(voisin(r(0, 0), plusBas, 'droite'), -1);
    assert.strictEqual(voisin(r(0, 0), plusBas, 'droite', true), 0);
});

test('ce qui est en face passe avant ce qui est un peu plus près mais de côté', () => {
    assert.strictEqual(voisin(r(400, 0), [r(0, 160), r(400, 260)], 'bas'), 1);
});

function avecNom(nom, largeur, choix) {
    const w = loadScripts(['storage.js']);
    Object.defineProperty(w.navigator, 'userAgent', { value: nom, configurable: true });
    Object.defineProperty(w, 'innerWidth', { value: largeur, configurable: true });
    if (choix) w.localStorage.setItem('inko_tele', choix);
    w.eval(lire('web/assets/js/theme.js'));
    w.Theme.applyEchelle();
    const h = w.document.documentElement;
    return [h.hasAttribute('data-tele'), h.style.zoom || h.style.getPropertyValue('zoom') || ''];
}

test('les télévisions courantes sont reconnues, les autres appareils non', () => {
    const teles = [
        'Mozilla/5.0 (SMART-TV; LINUX; Tizen 7.0) AppleWebKit/537.36 (KHTML, like Gecko) Version/7.0 TV Safari/537.36',
        'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Safari/537.36 WebAppManager',
        'Mozilla/5.0 (Linux; Android 12; BRAVIA 4K VH2) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36',
        'Mozilla/5.0 (Linux; Android 9; AFTKA) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
        'Mozilla/5.0 (Linux; Android 12; Chromecast; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/140.0 Safari/537.36 InkoTele',
    ];
    for (const t of teles) assert.strictEqual(avecNom(t, 1280)[0], true, t);
    const autres = [
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36',
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36',
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    ];
    for (const t of autres) assert.strictEqual(avecNom(t, 1280)[0], false, t);
});

test('le choix de l’appareil l’emporte sur la reconnaissance', () => {
    assert.strictEqual(avecNom('Mozilla/5.0 (X11; Linux x86_64)', 1920, '1')[0], true);
    assert.strictEqual(avecNom('Mozilla/5.0 (SMART-TV; LINUX; Tizen 7.0)', 1920, '0')[0], false);
});

test('l’application s’installe et se montre sur Android TV', () => {
    const m = lire('android/app/src/main/AndroidManifest.xml');
    assert.match(m, /android\.intent\.category\.LEANBACK_LAUNCHER/);
    assert.match(m, /android:banner="@drawable\/banniere_tele"/);
    assert.match(m, /android\.hardware\.touchscreen" android:required="false"/);
    assert.match(m, /android\.software\.leanback" android:required="false"/);
    // Une bannière fait 320 × 180 en xhdpi : ailleurs, l'écran d'accueil la refuse.
    const png = fs.readFileSync(path.join(RACINE, 'android/app/src/main/res/drawable-xhdpi/banniere_tele.png'));
    assert.deepStrictEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [320, 180]);
    const nom = lire('android/app/src/main/java/app/inko/mobile/MainActivity.java').match(/\+ " (\w+)"/)[1];
    assert.ok(lire('web/assets/js/theme.js').includes(nom), 'theme.js reconnaît le nom que pose l’application');
});
