// BIB-21 — « Me le rappeler » sur la fiche d'une série.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const lire = (f) => fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', f), 'utf8');
const window = { MH: { date: (d) => 'le-' + String(d).slice(0, 10) } };
vm.runInNewContext(lire('assets/js/serie-rappel.js'), { window, document: {} });
const { libelle, DELAIS, SEUILS } = window.MHRappelSerie;

test('le résumé du rappel dans le menu', () => {
    assert.strictEqual(libelle(null), 'Aucun');
    assert.strictEqual(libelle({ le: null, chapitres: 10 }), 'À 10 chapitres non lus');
    assert.strictEqual(libelle({ le: '2027-01-03T10:00:00Z', chapitres: null }), 'Le le-2027-01-03');
    assert.strictEqual(libelle({}), 'Aucun');
});

test('les choix restent dans les bornes acceptées par le serveur', () => {
    for (const d of DELAIS) assert.ok(d.jours >= 1 && d.jours <= 365);
    for (const n of SEUILS) assert.ok(n >= 1 && n <= 500);
    assert.match(lire('../server/routes/index.js'), /\/rappel',\s+auth\.authRequired, writeLimiter, schema\(\{ jours: T\.entier\(1, 365\), chapitres: T\.entier\(1, 500\) \}\)/);
});

test('la fiche charge le module et propose l’entrée aux séries suivies', () => {
    assert.match(lire('serie.html'), /assets\/js\/serie-rappel\.js/);
    const src = require('../../helpers/source-lecteur').sourcePage('serie.js');
    assert.match(src, /favorited && window\.MHRappelSerie \? `<button class="serie-pop-item" id="btnRappel"/);
    assert.match(src, /rappelSerie = myFav\?\.rappel \|\| null;/);
});
