// Catalogue Gutenberg gardé sur place (audit FEA-10). Aucun réseau : le flux
// est fabriqué ici, avec ses pièges (guillemets, retours à la ligne, audio).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const DOSSIER = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-catalogue-'));
process.env.INKO_CATALOGUES_DIR = DOSSIER;
const catalogue = require('../lib/catalogue-local');
test.after(() => fs.rmSync(DOSSIER, { recursive: true, force: true }));

const CSV = [
    'Text#,Type,Issued,Title,Language,Authors,Subjects,LoCC,Bookshelves',
    '4,Text,1973-11-01,"Lincoln\'s ""Gettysburg"" Address\nGiven November 19, 1863",en,"Lincoln, Abraham, 1809-1865","Cemeteries, old; Speeches",E456,x',
    '135,Text,1994-06-22,Les Misérables,en,"Hugo, Victor, 1802-1885; Hapgood, Isabel Florence, 1850-1928 [Translator]",Paris,PQ,x',
    '17489,Text,2006-01-11,"Les misérables Tome I: Fantine",fr,"Hugo, Victor, 1802-1885",Paris,PQ,x',
    '9999,Sound,2006-01-11,Les Misérables (audio),fr,"Hugo, Victor, 1802-1885",Paris,PQ,x',
    '42,Text,2000-01-01,Recueil,en; fr,Homer? ,,PQ,x',
].join('\r\n') + '\r\n';
const flux = (texte, statut = 200) => async () => new Response(zlib.gzipSync(texte), { status: statut });

test('sans catalogue, la source garde la main', () => {
    assert.deepStrictEqual(catalogue.etat(), { present: false });
    assert.strictEqual(catalogue.chercher('gutenberg', { q: 'hugo' }), null);
});

test('un flux tronqué, refusé ou trop gros ne laisse rien derrière lui', async () => {
    await assert.rejects(catalogue.telecharger({ demander: flux(CSV) }), /incomplet \(4 livres\)/);
    await assert.rejects(catalogue.telecharger({ demander: flux(CSV, 503), min: 1 }), /réponse 503/);
    await assert.rejects(catalogue.telecharger({ demander: flux(CSV), min: 1, max: 100 }), /trop volumineux/);
    await assert.rejects(catalogue.telecharger({ demander: flux('a,b\n1,2\n'), min: 1 }), /colonnes inattendues/);
    await assert.rejects(catalogue.telecharger({ demander: async () => new Response('pas du gzip'), min: 1 }));
    assert.deepStrictEqual(fs.readdirSync(DOSSIER), []);
});

test('la recherche répond comme l’extension, sans accents ni casse', async () => {
    let appels = 0;
    const demander = async () => { appels++; return flux(CSV)(); };
    const [e] = await Promise.all([catalogue.telecharger({ demander, min: 1 }), catalogue.telecharger({ demander, min: 1 })]);
    assert.strictEqual(appels, 1, 'deux clics, un seul téléchargement');
    assert.strictEqual(e.titres, 4, 'l’enregistrement audio est écarté');

    const r = catalogue.chercher('gutenberg', { q: 'MISERABLES hugo' });
    assert.deepStrictEqual(r.results.map(x => x.id), ['135', '17489']);
    assert.strictEqual(r.results[0].author, 'Hugo, Victor, Hapgood, Isabel Florence');
    assert.match(r.results[0].cover, /\/135\/pg135\.cover/);
    // gutenberg-fr ne montre que le français, y compris les livres bilingues.
    assert.deepStrictEqual(catalogue.chercher('gutenberg-fr', { q: 'miserables' }).results.map(x => x.id), ['17489']);
    assert.strictEqual(catalogue.chercher('gutenberg-fr', { q: 'recueil' }).total, 1);
    // Champ cité : guillemets doublés et retour à la ligne.
    assert.strictEqual(catalogue.chercher('gutenberg', { q: 'gettysburg' }).results[0].title, 'Lincoln\'s "Gettysburg" Address Given November 19, 1863');
    // Pagination.
    const p = catalogue.chercher('gutenberg', { q: 'hugo', limit: 1, offset: 1 });
    assert.strictEqual(p.total, 2);
    assert.deepStrictEqual(p.results.map(x => x.id), ['17489']);
});

test('titre inconnu ou autre source : pas de réponse locale', () => {
    assert.strictEqual(catalogue.chercher('gutenberg', { q: 'zzz introuvable' }), null);
    assert.strictEqual(catalogue.chercher('mangadex', { q: 'hugo' }), null);
    assert.strictEqual(catalogue.chercher('constructor', { q: 'hugo' }), null);
    assert.strictEqual(catalogue.chercher('gutenberg', { q: ' !? ' }), null);
});

test('un téléchargement raté garde l’ancien catalogue, la suppression l’efface', async () => {
    await assert.rejects(catalogue.telecharger({ demander: flux(CSV, 500), min: 1 }));
    assert.strictEqual(catalogue.etat().titres, 4);
    assert.deepStrictEqual(catalogue.supprimer(), { present: false });
    assert.deepStrictEqual(fs.readdirSync(DOSSIER), []);
});
