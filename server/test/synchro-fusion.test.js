'use strict';
// SAU-09 : réunir deux bibliothèques. Tout ce qui pourrait perdre une lecture est ici.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const F = require('../lib/synchro-fusion');

const chap = (id, manga = 'm') => ({ chapter_id: id, manga_id: manga, chapter_number: 1, read_at: 0 });
const fav = (id, o = {}) => ({ manga_id: id, source: 's', title: id, status: 'reading', notify: 1, 'status_updated_at@': 100, ...o });
const base = (table, lignes) => F.fusionner(table, null, lignes, lignes).base;
const bilan = (r) => [r.ici.ecrire.length, r.ici.effacer.length, r.labas.ecrire.length, r.labas.effacer.length, r.conflits.length];

test('la première fois on réunit, et rien ne s’efface', () => {
    const r = F.fusionner('read_chapters', null, [chap('a'), chap('b')], [chap('b'), chap('c')]);
    assert.deepEqual(bilan(r), [1, 0, 1, 0, 0]);
    assert.deepEqual(Object.keys(r.base).sort(), ['["a"]', '["b"]', '["c"]']);
});

test('ensuite, une absence est une suppression, sauf si l’autre y a touché', () => {
    const b = base('favorites', [fav('a'), fav('b'), fav('c')]);
    const r = F.fusionner('favorites', b, [fav('a'), fav('c')], [fav('a'), fav('b'), fav('d')]);
    assert.deepEqual(bilan(r), [1, 1, 0, 1, 0]);   // d arrive, c part d'ici, b part de là-bas
    assert.deepEqual([r.ici.effacer[0].cle, r.labas.effacer[0].cle], ['["c"]', '["b"]']);
    const garde = F.fusionner('favorites', b, [fav('a'), fav('b')], [fav('a'), fav('b'), fav('c', { category: 'Nuit' })]);
    assert.deepEqual(bilan(garde), [1, 0, 0, 0, 0]);
    assert.equal(garde.ici.ecrire[0].ligne.category, 'Nuit', 'retirée ici, rangée là-bas : elle revient');
});

test('un seul côté a changé : l’autre reprend, sans conflit, et dit ce qu’il croyait trouver', () => {
    const avant = { manga_id: 'm', chapter_id: 'c1', page: 3, 'updated_at@': 10 }, apres = { ...avant, page: 9, 'updated_at@': 5 };
    const r = F.fusionner('progress', base('progress', [avant]), [avant], [apres]);
    assert.deepEqual(bilan(r), [1, 0, 0, 0, 0]);
    assert.equal(r.ici.ecrire[0].ligne.page, 9, 'même si son horloge retarde');
    assert.equal(r.ici.ecrire[0].avant, F.empreinte('progress', avant));
});

test('conflit : la lecture la plus récente l’emporte, horloges remises d’accord', () => {
    const b = base('progress', [{ manga_id: 'm', chapter_id: 'c1', page: 1 }]);
    const ici = { manga_id: 'm', chapter_id: 'c2', page: 1, 'updated_at@': 1000 }, labas = { manga_id: 'm', chapter_id: 'c5', page: 1, 'updated_at@': 1500 };
    const r = F.fusionner('progress', b, [ici], [labas]);
    assert.deepEqual([r.base['["m"]'][0], r.conflits], ['c5', [{ table: 'progress', cle: 'm', garde: 'labas' }]]);
    // L'autre hub avance de dix minutes : son 1500 est notre 900.
    assert.equal(F.fusionner('progress', b, [ici], [labas], 600).base['["m"]'][0], 'c2');
});

test('deux champs de la même fiche ne se disputent pas ; le même champ, si', () => {
    const b = base('favorites', [fav('a')]);
    const r = F.fusionner('favorites', b, [fav('a', { category: 'Nuit' })], [fav('a', { status: 'paused', 'status_updated_at@': 200 })]);
    assert.deepEqual(bilan(r), [1, 0, 1, 0, 0]);
    assert.deepEqual([r.ici.ecrire[0].ligne.category, r.ici.ecrire[0].ligne.status, r.ici.ecrire[0].ligne['status_updated_at@']], ['Nuit', 'paused', 200]);
    const s = F.fusionner('favorites', b, [fav('a', { status: 'dropped', 'status_updated_at@': 300 })], [fav('a', { status: 'paused', 'status_updated_at@': 200 })]);
    assert.deepEqual([s.labas.ecrire[0].ligne.status, s.conflits[0].garde, s.ici.ecrire.length], ['dropped', 'ici', 0]);
    // Sans base, un champ vide n'efface pas un champ rempli.
    const p = F.fusionner('favorites', null, [fav('a', { category: null })], [fav('a', { category: 'Nuit' })]);
    assert.deepEqual([p.base['["a"]'][2], p.conflits.length], ['Nuit', 0]);
});

test('une note modifiée des deux côtés : les deux restent', () => {
    const note = (body) => ({ 'created_at@': 5, manga_id: 'm', body });
    const r = F.fusionner('reading_notes', base('reading_notes', [note('un')]), [note('un, ici')], [note('un, là-bas')]);
    assert.deepEqual(bilan(r), [1, 0, 1, 0, 0]);
    assert.equal(Object.keys(r.base).length, 2);
});

test('les deux bases n’écrivent pas les nombres pareil', () => {
    assert.equal(F.empreinte('read_chapters', { manga_id: 'm', chapter_number: '12.50' }), F.empreinte('read_chapters', { manga_id: 'm', chapter_number: 12.5 }));
    assert.notEqual(F.cleDe('read_chapters', { chapter_id: '12.50' }), F.cleDe('read_chapters', { chapter_id: '12.5' }), 'un identifiant n’est pas un nombre');
});

test('une bibliothèque vidée n’en vide pas une autre sans demander', () => {
    const l = Array.from({ length: 60 }, (_, i) => chap('c' + i)), b = base('read_chapters', l);
    assert.ok(F.tropEffacer(F.fusionner('read_chapters', b, [], l)));
    assert.ok(!F.tropEffacer(F.fusionner('read_chapters', b, l.slice(5), l)), 'cinq chapitres remis en non lu : c’est voulu');
});

test('deux passages de suite : le second n’a rien à faire', () => {
    const ici = [fav('a', { category: 'x' }), fav('b')], labas = [fav('b', { status: 'paused' }), fav('c')];
    const r = F.fusionner('favorites', null, ici, labas), appliquer = (l, o) => {
        const m = new Map(l.map((x) => [F.cleDe('favorites', x), x]));
        for (const e of o.effacer) m.delete(e.cle);
        for (const e of o.ecrire) m.set(F.cleDe('favorites', e.ligne), e.ligne);
        return [...m.values()];
    };
    assert.deepEqual(bilan(F.fusionner('favorites', r.base, appliquer(ici, r.ici), appliquer(labas, r.labas))), [0, 0, 0, 0, 0]);
});
