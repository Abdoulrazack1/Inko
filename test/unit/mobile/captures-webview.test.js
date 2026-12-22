'use strict';
// MOB-07 : la traversée a longtemps photographié six fois le même écran en
// annonçant un succès. Ce qui la fait échouer est donc vérifié ici.
const test = require('node:test');
const assert = require('node:assert/strict');
const { defauts, defautsTheme, barreDetat } = require('../../../scripts/mobile/captures-webview');
const bon = { page: '/stats.html', contenu: 1, largeur: 411, fenetre: 411, hauteur: 683, ecran: 731 };

test('une page à sa place ne dit rien', () => assert.deepEqual(defauts('stats.html', bon), []));

test('mauvaise page, page vide, débordement, barres du système : chacun est dit', () => {
    const un = (p, re) => { const d = defauts('stats.html', { ...bon, ...p }); assert.equal(d.length, 1); assert.match(d[0], re); };
    un({ page: '/accueil.html' }, /arrivé sur \/accueil/);
    un({ contenu: 0 }, /n'est pas affiché/);
    un({ largeur: 440 }, /déborde de 29 px/);
    un({ hauteur: 731 }, /sous les barres/);
});

/** Une capture brute : fond uni, une bande d'« icônes » en haut. */
function capture(fond, icones, tete = 16) {
    const l = 60, h = 40, b = Buffer.alloc(tete + l * h * 4);
    b.writeUInt32LE(l, 0); b.writeUInt32LE(h, 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < l; x++) {
        const k = y > 5 && y < 12 && x > 40 ? icones : fond, o = tete + (y * l + x) * 4;
        b[o] = k[0]; b[o + 1] = k[1]; b[o + 2] = k[2]; b[o + 3] = 255;
    }
    return b;
}
const sain = { theme: 'light', lus: 12, pales: [] };

test('barre claire aux icônes foncées : rien à dire, sur les deux formats de capture', () => {
    for (const tete of [12, 16]) assert.deepEqual(defautsTheme('stats.html', 'light', sain, barreDetat(capture([238, 236, 230], [60, 60, 60], tete))), []);
});

test('barre à contre-thème, icônes invisibles, texte pâle, mauvais thème : chacun est dit', () => {
    const un = (t, barre, re) => { const d = defautsTheme('stats.html', 'light', { ...sain, ...t }, barre); assert.equal(d.length, 1, d.join()); assert.match(d[0], re); };
    un({}, barreDetat(capture([17, 17, 19], [240, 240, 240])), /contre-thème/);
    un({}, barreDetat(capture([238, 236, 230], [255, 255, 255])), /illisibles/);
    un({ pales: ['.x « oui » à 2:1'] }, null, /trop pâle/);
    un({ theme: 'dark' }, null, /le thème posé est « dark »/);
    un({ lus: 0 }, null, /aucun texte/);
});
