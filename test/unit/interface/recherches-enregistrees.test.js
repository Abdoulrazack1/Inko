// DEC-08 : recherches enregistrées et alertes — critères, filtrage, relance.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { loadScripts } = require('../../helpers/dom');
const RACINE = path.join(__dirname, '..', '..', '..');
const lire = (...p) => fs.readFileSync(path.join(RACINE, ...p), 'utf8');

function charger() {
    const w = loadScripts(['recherche-filtres.js', 'recherches-enregistrees.js']);
    let stock = [];
    w.UserData = { getRecherches: () => stock, setRecherches: (l) => { stock = [...l].slice(0, 20); } };
    w.MH.isNovelSource = (s) => s === 'roman';
    return { w, R: w.MHRecherches, stock: () => stock };
}
const groupes = (items, source = 'mangadex') => [{ source, sourceName: source, lang: 'fr', items }];

test('les critères vont et viennent par l’adresse, et se résument en clair', () => {
    const { R } = charger();
    const c = R.depuisAdresse('?q=berserk&t=manga&st=completed&g=seinen,-romance&an=1990-2010&x=1');
    assert.deepStrictEqual({ ...c }, { q: 'berserk', type: 'manga', statut: 'completed', filtres: 'g=seinen%2C-romance&an=1990-2010' });
    assert.strictEqual(R.adresse(c), 'recherche.html?q=berserk&t=manga&st=completed&g=seinen%2C-romance&an=1990-2010');
    assert.strictEqual(R.resume(c), 'mangas · terminé · seinen · sans romance · 1990–2010');
    assert.deepStrictEqual({ ...R.depuisAdresse('?q=x&t=film&st=perdu') }, { q: 'x', type: 'all', statut: 'all', filtres: '' });
});

test('le filtrage suit la page de recherche : type, statut, genres sans accents', () => {
    const { R } = charger();
    const w = R.aplatir([
        ...groupes([{ id: 1, title: 'A', status: 'completed', genres: ['Seinen'] }, { id: 2, title: 'B', status: 'ongoing', genres: ['Seinen'] }, { id: 3, title: 'C', status: 'completed', genres: ['Shōnen'] }]),
        ...groupes([{ id: 4, title: 'D', status: 'completed', genres: ['Seinen'] }], 'roman'),
        { source: 'hs', error: 'muette' },
    ]);
    assert.strictEqual(w.length, 4);
    const r = R.filtrer(w, { type: 'manga', statut: 'completed', filtres: 'g=seinen' });
    assert.deepStrictEqual([...r.map((x) => x.title)], ['A']);
});

test('la première relance note l’existant sans prévenir ; la suivante ne signale que le neuf', async () => {
    const { R, stock } = charger();
    const { recherche } = R.enregistrer({ nom: 'Seinen terminés', q: 'berserk', type: 'all', statut: 'completed', filtres: '', alerte: true });
    assert.ok(recherche.id);
    const envois = [];
    let items = [{ id: 1, title: 'A', status: 'completed' }, { id: 2, title: 'B', status: 'ongoing' }];
    const chercher = async () => groupes(items);
    const notifier = async (r, n) => { envois.push([r.nom, [...n].map((x) => x.title)]); };
    const t0 = Date.parse('2026-12-20T08:00:00Z');
    assert.strictEqual(await R.verifier({ maintenant: t0, chercher, notifier }), 0);
    assert.deepStrictEqual([...stock()[0].vus], ['mangadex:1']);

    items = [...items, { id: 3, title: 'C', status: 'completed' }];
    // Moins d'un jour plus tard : rien n'est relancé.
    assert.strictEqual(await R.verifier({ maintenant: t0 + 3600e3, chercher, notifier }), 0);
    assert.strictEqual(await R.verifier({ maintenant: t0 + 25 * 3600e3, chercher, notifier }), 1);
    assert.deepStrictEqual(envois, [['Seinen terminés', ['C']]]);
    // Rien de neuf le lendemain : pas de nouvelle alerte.
    assert.strictEqual(await R.verifier({ maintenant: t0 + 50 * 3600e3, chercher, notifier }), 0);
});

test('sans alerte, pas de relance ; dix recherches au plus ; même nom remplacé', async () => {
    const { R, stock } = charger();
    R.enregistrer({ nom: 'x', q: 'x', alerte: false });
    let appels = 0;
    await R.verifier({ chercher: async () => { appels++; return []; }, notifier: async () => {} });
    assert.strictEqual(appels, 0);
    R.enregistrer({ nom: 'X', q: 'autre', alerte: true });
    assert.strictEqual(stock().length, 1);
    assert.strictEqual(stock()[0].q, 'autre');
    for (let i = 0; i < 9; i++) R.enregistrer({ nom: 'n' + i, q: 'q' });
    assert.ok(R.enregistrer({ nom: 'onzième', q: 'q' }).erreur);
});

test('branché sur la recherche et l’accueil ; la page lit t et st', () => {
    for (const p of ['recherche.html', 'accueil.html']) {
        const h = lire('web', p);
        assert.ok(h.indexOf('recherches-enregistrees.js') > h.indexOf('recherche-filtres.js'), p);
    }
    const r = lire('web', 'assets', 'js', 'recherche.js');
    assert.match(r, /MHRecherches\?\.depuisAdresse\(location\.search\)/);
    assert.match(r, /data-se-enregistrer/);
});

test('DEC-14 : suivre un auteur ne signale que ses nouvelles œuvres, jamais une source de plus', async () => {
    const w = loadScripts(['noms-auteurs.js', 'recherches-enregistrees.js']);
    let stock = [];
    w.UserData = { getRecherches: () => stock, setRecherches: (l) => { stock = [...l].slice(0, 20); } };
    const R = w.MHRecherches;
    const { recherche } = R.suivreAuteur('Aki Mori', ['Lame du Nord']);
    assert.strictEqual(R.adresse(recherche), 'auteur.html?nom=Aki%20Mori');
    assert.strictEqual(R.resume(recherche), 'auteur');
    assert.strictEqual(R.auteurSuivi('MORI Aki').id, recherche.id, 'le même nom dans l’autre ordre');
    assert.strictEqual(R.auteurSuivi('Ren Sato'), null);

    const envois = [];
    let items = [{ id: 1, title: 'LAME DU NORD', author: 'Mori Aki' }, { id: 2, title: 'Aki Mori, la vie', author: 'Quelqu’un' }];
    const opts = (jours) => ({ maintenant: Date.now() + jours * 24 * 3600e3 + 1000, chercher: async () => groupes(items, 'autre-source'), notifier: async (r, n) => { envois.push([r.nom, [...n].map((x) => x.title)]); } });
    assert.strictEqual(await R.verifier(opts(1)), 0, 'déjà connue ailleurs, et un titre qui cite le nom ne compte pas');
    items = [...items, { id: 3, title: 'Ciel de cendres', authors: ['Aki Mori', 'Ren Sato'] }];
    assert.strictEqual(await R.verifier(opts(3)), 1);
    assert.deepStrictEqual(envois, [['Aki Mori', ['Ciel de cendres']]]);
});

test('DEC-14 : dix auteurs et dix recherches, chacun sa limite', () => {
    const w = loadScripts(['noms-auteurs.js', 'recherches-enregistrees.js']);
    let stock = [];
    w.UserData = { getRecherches: () => stock, setRecherches: (l) => { stock = [...l].slice(0, 20); } };
    const R = w.MHRecherches;
    for (let i = 0; i < 10; i++) assert.ok(R.suivreAuteur('Nom ' + 'abcdefghij'[i]).recherche);
    assert.match(R.suivreAuteur('Un de trop').erreur, /10 auteurs suivis au plus/);
    for (let i = 0; i < 10; i++) assert.ok(R.enregistrer({ nom: 'r' + i, q: 'r' + i }).recherche);
    assert.match(R.enregistrer({ nom: 'r10', q: 'r10' }).erreur, /10 recherches au plus/);
    assert.strictEqual(stock.length, 20);
});
