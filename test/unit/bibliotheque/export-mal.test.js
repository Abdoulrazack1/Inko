// Emporter sa liste vers MyAnimeList ou Kitsu (audit FEA-17).
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const { window } = new JSDOM('');
const charger = (f, ...noms) => new Function(...noms, fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', f), 'utf8'));
charger('export-mal.js', 'window', 'document')(window, undefined);
charger('import-listes.js', 'window', 'document', 'DOMParser')(window, undefined, window.DOMParser);
const { composer, rassembler } = window.MH.exportMal;
const relire = (xml) => JSON.parse(JSON.stringify(window.MH.importListes.lireExport(xml).entrees));

test('le fichier se relit à l’identique par l’import d’Inko', () => {
    const xml = composer([
        { idMal: 2, titre: 'Berserk', statut: 'reading', chapitres: 364.5, note: 9 },
        { idMal: 3, titre: 'A & B <x> ]]> fin', statut: 'paused', chapitres: 0 },
        { idMal: 4, titre: 'Sans statut', chapitres: 3 },
    ]);
    assert.deepStrictEqual(relire(xml), [
        { titre: 'Berserk', titresAlt: [], statut: 'reading', chapitres: 364, note: 9 },
        { titre: 'A & B <x> ]]> fin', titresAlt: [], statut: 'paused', chapitres: 0, note: null },
        { titre: 'Sans statut', titresAlt: [], statut: 'reading', chapitres: 3, note: null },
    ]);
    assert.match(xml, /<manga_mangadb_id>2<\/manga_mangadb_id>/);
    assert.match(xml, /<update_on_import>1</);
});

test('la même œuvre sur deux sources ne fait qu’une ligne, la plus avancée', () => {
    const r = relire(composer([
        { idMal: 2, titre: 'Berserk', statut: 'planned', chapitres: 1, note: 8 },
        { idMal: 2, titre: 'Berserk', statut: 'reading', chapitres: 40 },
    ]));
    assert.deepStrictEqual(r, [{ titre: 'Berserk', titresAlt: [], statut: 'reading', chapitres: 40, note: 8 }]);
});

test('sans correspondance sûre, la série est laissée de côté et nommée', async () => {
    window.API = { me: {
        favorites: async () => [{ mangaId: 'a', title: 'Berserk', status: 'reading' }, { mangaId: 'b', title: 'Flou' }, { mangaId: 'c', title: 'Sans fiche MAL' }],
        progress: async () => ({ a: { chapter: '12.5' } }),
        myRatings: async () => [{ mangaId: 'a', rating: 9 }],
    } };
    window.AniList = {
        lienExact: async (t) => ({ Berserk: 30002, 'Sans fiche MAL': 7 })[t] || null,
        numerosMal: async (ids) => { assert.deepStrictEqual([...ids], [30002, 7]); return { 30002: 2 }; },
    };
    const r = JSON.parse(JSON.stringify(await rassembler()));
    assert.deepStrictEqual(r.entrees, [{ idMal: 2, titre: 'Berserk', statut: 'reading', chapitres: '12.5', note: 9 }]);
    assert.deepStrictEqual(r.sansNumero, ['Flou', 'Sans fiche MAL']);
});

test('un refus temporaire d’AniList fait attendre, pas oublier', async () => {
    let n = 0; const pauses = [];
    window.API.me.favorites = async () => [{ mangaId: 'a', title: 'Berserk' }];
    window.AniList.lienExact = async () => { if (!n++) throw Object.assign(new Error('x'), { status: 429, retryAfter: 0.01 }); return 30002; };
    window.AniList.numerosMal = async () => ({ 30002: 2 });
    const r = await rassembler({ onPause: (s) => pauses.push(s) });
    assert.strictEqual(r.entrees.length, 1);
    assert.deepStrictEqual(pauses, [0.01]);
});
