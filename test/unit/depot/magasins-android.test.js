// ============================================================
// test/unit/depot/magasins-android.test.js — PLT-03
// ------------------------------------------------------------
// Une fiche trop longue est coupée ou refusée par F-Droid, et une version
// sans notes sort muette. Quant à Obtainium, il ne lit que les noms publiés :
// renommer un fichier dans android-release.yml couperait les mises à jour de
// tous ceux qui ont ajouté Inko, sans une erreur.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const RACINE = path.join(__dirname, '..', '..', '..');
const lire = (...p) => fs.readFileSync(path.join(RACINE, ...p), 'utf8');
const FICHE = path.join('fastlane', 'metadata', 'android');
const LANGUES = fs.readdirSync(path.join(RACINE, FICHE));
const paquet = JSON.parse(lire('package.json'));
const [a, b, c] = paquet.versionMobile.split('.').map(Number);
const CODE = Math.max(a * 10000 + b * 100 + c, paquet.versionCodeMobile || 0);   // android/app/build.gradle
const obtainium = require('../../../scripts/mobile/lien-obtainium');

test('la fiche existe en français et en anglais, dans les limites de F-Droid', () => {
    assert.deepStrictEqual(LANGUES.sort(), ['en-US', 'fr-FR']);
    for (const l of LANGUES) {
        for (const [f, max] of [['title.txt', 50], ['short_description.txt', 80], ['full_description.txt', 4000]]) {
            const t = lire(FICHE, l, f).trim();
            assert.ok(t.length > 0 && t.length <= max, `${l}/${f} : ${t.length} signes, ${max} au plus`);
        }
        assert.ok(fs.existsSync(path.join(RACINE, FICHE, l, 'images', 'icon.png')));
        const vues = fs.readdirSync(path.join(RACINE, FICHE, l, 'images', 'phoneScreenshots'));
        assert.ok(vues.length >= 2 && vues.every((v) => /^\d\.jpg$/.test(v)), l + ' : ' + vues.join(', '));
    }
});

test('la version mobile actuelle a ses notes, dans les deux langues', () => {
    for (const l of LANGUES) {
        const t = lire(FICHE, l, 'changelogs', CODE + '.txt').trim();
        assert.ok(t.length > 0 && t.length <= 500, `${l}/changelogs/${CODE}.txt : ${t.length} signes`);
    }
});

test('les filtres d’Obtainium suivent ce que publie android-release.yml', () => {
    const flux = lire('.github', 'workflows', 'android-release.yml');
    const nom = (re) => re.exec(flux)[1].replace(/\$\{?VERSION\}?/g, paquet.versionMobile);
    const titre = nom(/--title "([^"]+)"/), fichier = nom(/DST="([^"]+)"/);
    const f = JSON.parse(obtainium.application().additionalSettings);
    assert.match(titre, new RegExp(f.filterReleaseTitlesByRegEx));
    assert.match(fichier, new RegExp(f.apkFilterRegEx));
    assert.strictEqual(new RegExp(f.versionExtractionRegEx).exec('mobile-v' + paquet.versionMobile)[0], paquet.versionMobile);
    assert.doesNotMatch('Inko 2.9.0 — Des sources qui répondent', new RegExp(f.filterReleaseTitlesByRegEx));
    assert.strictEqual(obtainium.application().id, /applicationId "([^"]+)"/.exec(lire('android', 'app', 'build.gradle'))[1]);
});

test('le lien du README est celui du script, et se relit', () => {
    const l = obtainium.lien();
    assert.ok(lire('README.md').includes(l), 'relancer scripts/mobile/lien-obtainium.js et recopier le lien');
    assert.ok(!decodeURIComponent(l).includes('+'), 'un « + » décodé deux fois devient une espace');
    const r = new URL(l).searchParams.get('r');
    assert.deepStrictEqual(JSON.parse(r.replace('obtainium://app/', '')), obtainium.application());
});
