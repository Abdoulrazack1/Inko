// SRC-04 : réglages propres à chaque source.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.NODE_ENV = 'test';
const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-reglages-src-'));
process.env.INKO_REGLAGES_DIR = dossier;
const R = require('../lib/reglages-sources');

function source() {
    return {
        id: 'essai',
        settings: [
            { key: 'langues', type: 'select', label: 'Langues', default: '', options: [{ value: '', label: 'Comme la lecture' }, { value: 'fr', label: 'Français' }] },
            { key: 'allegee', type: 'toggle', label: 'Images allégées' },
            { key: '../mal', type: 'select', options: [{ value: 'x' }] },       // clé refusée
            { key: 'vide', type: 'select', options: [] },                       // sans option : ignoré
            { key: 'mot_de_passe', type: 'password', label: 'Mot de passe' },   // type inconnu : ignoré
        ],
        recu: null,
        configure(v) { this.recu = v; },
    };
}

test.after(() => { R._reinitialiser(); delete process.env.INKO_REGLAGES_DIR; fs.rmSync(dossier, { recursive: true, force: true }); });
test.beforeEach(() => { R._reinitialiser(); fs.rmSync(path.join(dossier, 'sources.json'), { force: true }); });

test('le schéma garde ce qui est bien déclaré, et ajoute le rythme de vérification', () => {
    const s = R.schema(source());
    assert.deepStrictEqual(s.map((r) => r.cle), ['langues', 'allegee', '_frequence']);
    assert.deepStrictEqual(R.valeurs(source()), { langues: '', allegee: false, _frequence: '' });
    assert.deepStrictEqual(R.schema({ id: 'nue' }).map((r) => r.cle), ['_frequence'], 'une source sans réglage a le rythme');
});

test('enregistrer valide, garde, et remet ses réglages à l’extension (sans ceux du hub)', () => {
    const src = source();
    const v = R.enregistrer(src, { langues: 'fr', allegee: true, _frequence: '72', inconnu: 'x' });
    assert.deepStrictEqual(v, { langues: 'fr', allegee: true, _frequence: '72' });
    assert.deepStrictEqual(src.recu, { langues: 'fr', allegee: true });
    assert.strictEqual(R.frequence('essai'), 72);
    assert.notStrictEqual(R.empreinte(src), '');

    // Relu depuis le disque, puis réappliqué au chargement.
    R._reinitialiser();
    const autre = source();
    R.appliquer(autre);
    assert.deepStrictEqual(autre.recu, { langues: 'fr', allegee: true });

    // Revenir aux valeurs par défaut efface l'entrée.
    R.enregistrer(src, { langues: '', allegee: false, _frequence: '' });
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(dossier, 'sources.json'), 'utf8')), {});
    assert.strictEqual(R.frequence('essai'), null);
});

test('une valeur hors de la déclaration est refusée, sans rien écrire', () => {
    const src = source();
    assert.throws(() => R.enregistrer(src, { langues: 'klingon' }), /Valeur refusée pour « Langues »/);
    assert.throws(() => R.enregistrer(src, { allegee: 'oui' }), /Valeur refusée/);
    assert.throws(() => R.enregistrer(src, { _frequence: '5' }), /Valeur refusée/);
    assert.ok(!fs.existsSync(path.join(dossier, 'sources.json')));
});

test('le rythme d’une source espace la tâche de fond ; « jamais » vaut aussi pour le bouton', () => {
    const src = source();
    const maintenant = Date.now();
    const f = { source: 'essai', checked_at: new Date(maintenant - 10 * 3600000) };
    assert.strictEqual(R.aVerifier(f, { tacheDeFond: true, maintenant }), true, 'pas de rythme : comme d’habitude');
    R.enregistrer(src, { _frequence: '24' });
    assert.strictEqual(R.aVerifier(f, { tacheDeFond: true, maintenant }), false, 'vérifiée il y a 10 h');
    assert.strictEqual(R.aVerifier(f, { tacheDeFond: false, maintenant }), true, 'le bouton passe outre');
    assert.strictEqual(R.aVerifier({ ...f, checked_at: null }, { tacheDeFond: true, maintenant }), true);
    R.enregistrer(src, { _frequence: '0' });
    assert.strictEqual(R.aVerifier(f, { tacheDeFond: false, maintenant }), false);
    assert.strictEqual(R.aVerifier({ ...f, source: 'autre' }, { tacheDeFond: true, maintenant }), true);
});

test('une extension qui plante dans configure ne casse rien', () => {
    assert.doesNotThrow(() => R.appliquer({ id: 'x', configure() { throw new Error('boum'); } }));
});

test('MangaDex : ses langues remplacent celles de la lecture, et « Allégée » sert data-saver', async () => {
    const axios = require('axios');
    const demandes = [];
    const creer = axios.create;
    axios.create = () => ({ get: async (chemin, { params }) => {
        demandes.push({ chemin, params });
        if (chemin.startsWith('/at-home/')) return { data: { baseUrl: 'https://md.example', chapter: { hash: 'h', data: ['a.png'], dataSaver: ['a.jpg'] } } };
        return { data: { total: 0, data: [] } };
    } });
    delete require.cache[require.resolve('../extensions/mangadex/index.js')];
    const md = require('../extensions/mangadex/index.js');
    axios.create = creer;
    try {
        assert.deepStrictEqual(R.schema(md).map((r) => r.cle), ['langues', 'qualite', '_frequence']);
        R.appliquer(md);   // rien d'enregistré : comportement d'avant
        await md.getChapters('m1', { lang: 'fr,en' });
        assert.deepStrictEqual(demandes.at(-1).params['translatedLanguage[]'], ['fr', 'en']);
        assert.strictEqual((await md.getPages('c1')).pages[0].url, 'https://md.example/data/h/a.png');

        R.enregistrer(md, { langues: 'es,es-la', qualite: 'data-saver' });
        await md.getChapters('m2', { lang: 'fr,en' });
        assert.deepStrictEqual(demandes.at(-1).params['translatedLanguage[]'], ['es', 'es-la']);
        const p = (await md.getPages('c2')).pages[0];
        assert.strictEqual(p.url, 'https://md.example/data-saver/h/a.jpg');
        assert.strictEqual(p.urlSaver, 'https://md.example/data-saver/h/a.jpg');
    } finally { md.configure({ langues: '', qualite: 'data' }); delete require.cache[require.resolve('../extensions/mangadex/index.js')]; }
});
