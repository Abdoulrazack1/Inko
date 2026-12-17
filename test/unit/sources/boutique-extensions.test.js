// SRC-03 : la boutique d'extensions — contenu, santé, filtres, journal des versions.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
const { loadGlobal } = require('../../helpers/dom');

function boutique() {
    const w = loadGlobal({});
    w.eval(fs.readFileSync(path.join(ROOT, 'web', 'assets', 'js', 'sources.js'), 'utf8'));
    return w.MH._boutique;
}
const ids = (l) => l.map(c => c.id).join(',');

test('contenu : déclaré par le hub, sinon déduit de nsfw', () => {
    const b = boutique();
    assert.strictEqual(b.contenuDe({ contenu: 'mixte' }), 'mixte');
    assert.strictEqual(b.contenuDe({ nsfw: true }), 'adulte');
    assert.strictEqual(b.contenuDe({ contenu: 'autre', nsfw: false }), 'sur');
});

test('santé : en difficulté dès un échec à la suite ou des réponses vides', () => {
    const b = boutique();
    assert.strictEqual(b.etatSante(null), '');
    assert.strictEqual(b.etatSante({ oks: 0, fails: 0 }), '');
    assert.strictEqual(b.etatSante({ oks: 9, fails: 0, streak: 0 }), 'ok');
    assert.strictEqual(b.etatSante({ oks: 9, fails: 1, streak: 1 }), 'ko');
    assert.strictEqual(b.etatSante({ oks: 0, vides: 3, streak: 0 }), 'ko', 'répond mais ne renvoie rien');
    assert.strictEqual(b.etatSante({ oks: 5, fails: 5, streak: 0, tauxEchec: 50 }), 'ko');
});

test('filtres : texte sans accents, langue, type, contenu, état', () => {
    const b = boutique();
    const cartes = [
        { id: 'a', langue: 'fr', type: 'manga', contenu: 'mixte', sante: 'ok', texte: 'sushiscan scans français' },
        { id: 'b', langue: 'en', type: 'texte', contenu: 'sur', sante: 'ko', texte: 'royal road web novels' },
        { id: 'c', langue: 'fr', type: 'texte', contenu: 'sur', sante: '', texte: 'wikisource bibliothèque libre' },
    ];
    assert.strictEqual(ids(b.filtrer(cartes, {})), 'a,b,c');
    assert.strictEqual(ids(b.filtrer(cartes, { texte: 'BIBLIOTHEQUE' })), 'c');
    assert.strictEqual(ids(b.filtrer(cartes, { texte: 'web novels' })), 'b');
    assert.strictEqual(ids(b.filtrer(cartes, { langue: 'fr', type: 'texte' })), 'c');
    assert.strictEqual(ids(b.filtrer(cartes, { contenu: 'mixte' })), 'a');
    assert.strictEqual(ids(b.filtrer(cartes, { sante: 'ko' })), 'b');
});

test('le hub déclare le contenu des sources et sert leur journal des versions', async () => {
    const { contenuDe } = require('../../../server/extensions/loader');
    assert.strictEqual(contenuDe({ id: 'sushiscan' }), 'mixte');
    assert.strictEqual(contenuDe({ id: 'wikisource' }), 'sur');
    assert.strictEqual(contenuDe({ id: 'tiers', nsfw: true }), 'adulte');
    assert.strictEqual(contenuDe({ id: 'mangadex', contenu: 'sur' }), 'sur', 'ce que l’extension déclare l’emporte');
    assert.strictEqual(contenuDe({ id: 'sushiscan-copie' }), 'sur', 'la table ne vaut que pour les officielles');
    const { journalVersions } = require('../../../server/controllers/extensions.controller');
    const rep = (cb) => ({ status(c) { this.c = c; return this; }, json(d) { cb(this.c || 200, d); } });
    const [statut, corps] = await new Promise((ok) => journalVersions({ params: { id: 'chireads' } }, rep((c, d) => ok([c, d])), (e) => ok([500, e])));
    assert.strictEqual(statut, 200);
    assert.ok(corps.versions.length >= 2);
    assert.ok(corps.versions[0].version.localeCompare(corps.versions[1].version, undefined, { numeric: true }) > 0, 'la plus récente d’abord');
    const [s400] = await new Promise((ok) => journalVersions({ params: { id: '../x' } }, rep((c, d) => ok([c, d])), (e) => ok([500, e])));
    assert.strictEqual(s400, 400);
});
