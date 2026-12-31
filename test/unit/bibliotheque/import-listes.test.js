// ============================================================
// test/unit/bibliotheque/import-listes.test.js — reprendre sa liste MyAnimeList / AniList
// ------------------------------------------------------------
// Vérifié de bout en bout (Chromium, serveur et MySQL réels, recherches de la
// source simulées) avec un vrai export MyAnimeList GZIPPÉ de trois séries :
//   aperçu « 3 séries dans l'export MyAnimeList » ; bilan « 2 série(s)
//   ajoutée(s) · 1 introuvable » ; en base : Berserk (en cours, note 9,
//   chapitres 1 à 3 lus, reprise au 3), ONE PIECE (à lire). « Berserk of
//   Gluttony », proposé par la recherche, n'a PAS été pris pour Berserk.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const { window } = new JSDOM('');
// eslint-disable-next-line no-new-func
new Function('window', 'document', 'DOMParser',
    fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'import-listes.js'), 'utf8'))(window, undefined, window.DOMParser);
const { lireExport, correspondance, noteSurDix } = window.MH.importListes;
window.DecompressionStream = globalThis.DecompressionStream;   // jsdom ne l’a pas, Node si
// eslint-disable-next-line no-new-func
window.MH.charger = async (f) => new Function('window', fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', f), 'utf8'))(window);
const versJs = (x) => JSON.parse(JSON.stringify(x));   // tableaux d'un autre realm (jsdom)

const MAL = `<?xml version="1.0" encoding="UTF-8" ?>
<myanimelist>
  <myinfo><user_name>test</user_name></myinfo>
  <manga><manga_mangadb_id>2</manga_mangadb_id><manga_title><![CDATA[Berserk]]></manga_title><my_read_chapters>364</my_read_chapters><my_score>9</my_score><my_status>Reading</my_status></manga>
  <manga><series_title><![CDATA[Vagabond]]></series_title><my_read_chapters>0</my_read_chapters><my_score>0</my_score><my_status>On-Hold</my_status></manga>
  <manga><series_title><![CDATA[Plan]]></series_title><my_read_chapters>0</my_read_chapters><my_score>0</my_score><my_status>Plan to Read</my_status></manga>
</myanimelist>`;

test('export MyAnimeList : titre, statut, chapitres lus et note', () => {
    const r = versJs(lireExport(MAL));
    assert.equal(r.format, 'MyAnimeList');
    assert.deepStrictEqual(r.entrees[0], { titre: 'Berserk', titresAlt: [], statut: 'reading', chapitres: 364, note: 9 });
    assert.equal(r.entrees[1].statut, 'paused', 'On-Hold → en pause');
    assert.equal(r.entrees[1].note, null, 'score 0 = pas de note');
    assert.equal(r.entrees[2].statut, 'planned');
});

test('export AniList : titres alternatifs, progression, note sur 100 ramenée sur 10', () => {
    const r = versJs(lireExport(JSON.stringify({ data: { MediaListCollection: { lists: [{ name: 'Reading', entries: [
        { status: 'CURRENT', progress: 45, score: 85, media: { title: { romaji: 'Shingeki no Kyojin', english: 'Attack on Titan' }, synonyms: ['AoT'] } },
        { status: 'PLANNING', progress: 0, score: 0, media: { title: { romaji: 'Dandadan' } } },
    ] }] } } })));
    assert.equal(r.format, 'AniList');
    assert.deepStrictEqual(r.entrees[0], { titre: 'Shingeki no Kyojin', titresAlt: ['Attack on Titan', 'AoT'], statut: 'reading', chapitres: 45, note: 9 });
    assert.equal(r.entrees[1].statut, 'planned');
});

test('on ne devine pas : seul un titre identique (normalisé) est retenu', () => {
    const e = { titre: 'Berserk', titresAlt: [] };
    assert.equal(correspondance(e, [{ id: 'a', title: 'Berserk of Gluttony' }, { id: 'b', title: 'BERSERK' }]).id, 'b');
    assert.equal(correspondance(e, [{ id: 'a', title: 'Berserk of Gluttony' }]), null);
    assert.equal(correspondance({ titre: 'Shingeki no Kyojin', titresAlt: ['Attack on Titan'] }, [{ id: 'x', title: 'Attack on Titan' }]).id, 'x');
});

test('notes : échelle d\'Inko, rien quand il n\'y a pas de note', () => {
    assert.deepStrictEqual([noteSurDix(0), noteSurDix('7'), noteSurDix(73), noteSurDix(-1)], [null, 7, 7, null]);
});

test('un fichier qui n\'est ni l\'un ni l\'autre est refusé avec un message clair', () => {
    assert.throws(() => lireExport('bonjour'), /Format non reconnu/);
});

// ── FEA-29 : sauvegarde Mihon / Tachiyomi ─────────────────────
// Un petit encodeur protobuf, pour fabriquer une vraie sauvegarde gzippée.
const zlib = require('zlib');
const varint = (n) => { n = BigInt(n); const o = []; do { let b = Number(n & 0x7fn); n >>= 7n; if (n) b |= 0x80; o.push(b); } while (n); return o; };
const champ = (num, type, corps) => [...varint((num << 3) | type), ...corps];
const pv = (num, n) => champ(num, 0, varint(n));
const ps = (num, s) => { const b = [...Buffer.from(s, 'utf8')]; return champ(num, 2, [...varint(b.length), ...b]); };
const pm = (num, octets) => champ(num, 2, [...varint(octets.length), ...octets]);
const pf = (num, f) => { const b = Buffer.alloc(4); b.writeFloatLE(f); return champ(num, 5, [...b]); };
const chapitre = (n, lu) => [...ps(1, '/c/' + n), ...ps(2, 'Chapitre ' + n), ...(lu ? pv(4, 1) : []), ...pf(9, n)];
const SOURCE_MD = 2499283573021220255n;          // un identifiant de source au-delà de 2^53
function sauvegarde() {
    const berserk = [...pv(1, SOURCE_MD), ...ps(2, '/manga/b'), ...ps(3, 'Berserk'),
        ...pm(16, chapitre(1, true)), ...pm(16, chapitre(2, true)), ...pm(16, chapitre(2.5, true)), ...pm(16, chapitre(3, false)),
        ...pv(17, 1), ...pm(18, [...pv(1, 2), ...pf(6, 2), ...pf(8, 90)]), ...pv(110, 0)];
    const vagabond = [...pv(1, 7), ...ps(2, '/manga/v'), ...ps(3, 'Vagabond'), ...pm(18, [...pv(1, 1), ...pf(6, 37)])];
    const oublie = [...pv(1, 7), ...ps(3, 'Juste lu une fois'), ...pv(100, 0)];
    const brut = [
        ...pm(1, berserk), ...pm(1, vagabond), ...pm(1, oublie),
        ...pm(2, [...ps(1, 'Défaut'), ...pv(2, 0)]), ...pm(2, [...ps(1, 'Seinen'), ...pv(2, 1)]),
        ...pm(101, [...ps(1, 'MangaDex'), ...pv(2, SOURCE_MD)]), ...pm(101, [...ps(1, 'Autre'), ...pv(2, 7)]),
        ...pm(106, ps(1, 'un champ inconnu, à sauter')),
    ];
    return zlib.gzipSync(Buffer.from(brut));
}

test('sauvegarde Mihon (.tachibk) : séries suivies, chapitres lus, note, catégorie, source d’origine', async () => {
    const { lireFichier, lireExport } = window.MH.importListes;
    const gz = sauvegarde();
    const fichier = { arrayBuffer: async () => gz.buffer.slice(gz.byteOffset, gz.byteOffset + gz.length) };
    const r = versJs(lireExport(await lireFichier(fichier)));
    assert.equal(r.format, 'Mihon');
    assert.deepStrictEqual(r.entrees.map(e => e.titre), ['Berserk', 'Vagabond'], 'une série non suivie (favorite = false) n’est pas importée');
    assert.deepStrictEqual(r.entrees[0], {
        titre: 'Berserk', titresAlt: [], statut: 'reading', chapitres: 2.5, note: 9,
        categorie: 'Seinen', sourceOrigine: 'MangaDex',
    });
    assert.equal(r.entrees[1].chapitres, 37, 'aucun chapitre coché : le suivi (MyAnimeList) dit où on en est');
    assert.equal(r.entrees[1].sourceOrigine, 'Autre');
    assert.equal(r.entrees[1].categorie, null);
});

test('un fichier binaire qui n’est pas une sauvegarde Mihon le dit', () => {
    const { lireExport } = window.MH.importListes;
    assert.throws(() => lireExport(new Uint8Array([0x0f, 0xff, 0xff])), /Mihon/);
});
