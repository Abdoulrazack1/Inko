// test/dossier-surveille.test.js — FMT-02 : ce que disent le chemin et l'archive, sans base.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const D = require('../lib/dossier-surveille');
const zip = require('../lib/zip-lecture');
const { fabriquerZip } = require('./helpers/zip');

test('le chemin donne la série et le tome', () => {
    assert.deepStrictEqual(D.analyserChemin('Lanfeust/Lanfeust de Troy T03.cbz'), { titre: 'Lanfeust de Troy T03', tome: '3', serie: 'Lanfeust' });
    // Un sous-dossier « Tomes » ne fait pas une série : on la lit dans le nom.
    assert.deepStrictEqual(D.analyserChemin('One Piece/Tomes/One Piece - Vol.012.cbz'), { titre: 'One Piece - Vol 012', tome: '12', serie: 'One Piece' });
    assert.deepStrictEqual(D.analyserChemin('Akira 02.cbz'), { titre: 'Akira 02', tome: '2', serie: 'Akira' });
    assert.deepStrictEqual(D.analyserChemin('Blacksad/Blacksad #4.cbz'), { titre: 'Blacksad #4', numero: '4', serie: 'Blacksad' });
    assert.deepStrictEqual(D.analyserChemin('Le Petit Prince.epub'), { titre: 'Le Petit Prince' });
});

test('ComicInfo.xml et fiche OPF', () => {
    const ci = D.comicInfo('<ComicInfo><Title>Le Pari</Title><Series>Lanfeust</Series><Number>003</Number><Volume>3.0</Volume><Writer>Arleston</Writer><Penciller>Tarquin</Penciller><Genre>Fantasy, Humour</Genre><Year>1996</Year><Summary>Un &amp; deux</Summary></ComicInfo>');
    assert.deepStrictEqual(ci, { titre: 'Le Pari', serie: 'Lanfeust', numero: '3', tome: '3', resume: 'Un & deux', langue: '', editeur: '',
        auteurs: ['Arleston', 'Tarquin'], genres: ['Fantasy', 'Humour'], annee: 1996 });
    const o = D.opf('<package><metadata><dc:title>Dune</dc:title><dc:creator opf:role="aut">Frank Herbert</dc:creator><dc:subject>SF</dc:subject><meta name="calibre:series" content="Dune"/><meta name="calibre:series_index" content="1.0"/></metadata></package>');
    assert.strictEqual(o.titre, 'Dune');
    assert.deepStrictEqual(o.auteurs, ['Frank Herbert']);
    assert.strictEqual(o.serie, 'Dune');
    assert.strictEqual(o.tome, '1');
});

test('lecture d’une entrée ZIP, stockée ou compressée, et première planche', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-zip-'));
    try {
        const f = path.join(dir, 'a.cbz');
        fs.writeFileSync(f, fabriquerZip([['p10.png', 'DIX', false], ['p2.png', 'DEUX', true], ['ComicInfo.xml', '<ComicInfo><Series>S</Series></ComicInfo>', true]]));
        const e = zip.entrees(f);
        assert.deepStrictEqual(e.map((x) => x.nom), ['p10.png', 'p2.png', 'ComicInfo.xml']);
        assert.strictEqual(zip.premiereImage(e).nom, 'p2.png');
        assert.strictEqual(zip.lire(f, e[0]).toString(), 'DIX');
        assert.strictEqual(zip.lire(f, e[1]).toString(), 'DEUX');
        assert.strictEqual(zip.lire(f, e[1], 2), null, 'au-delà du plafond : rien');
        assert.strictEqual(D.metaArchive(f, 'cbz').serie, 'S');
        assert.deepStrictEqual(D.metaArchive(path.join(dir, 'absent.cbz'), 'cbz'), {});
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('un livre audio du dossier : ses parties, sa voix, sa couverture (FMT-08)', () => {
    const { mp3, IMAGE } = require('../../test/helpers/livre-audio');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-audio-'));
    try {
        fs.mkdirSync(path.join(dir, 'Dune'));
        const rel = path.join('Dune', '03.mp3');
        fs.writeFileSync(path.join(dir, rel), mp3({ secondes: 12, image: IMAGE, textes: { TPE1: 'Frank Herbert', TCOM: 'Une Voix' } }));
        assert.deepStrictEqual(D.parcourir(dir).fichiers, [rel]);
        const m = D.metaArchive(path.join(dir, rel), 'mp3', rel);
        assert.deepStrictEqual([m.serie, m.piste, m.titre, m.duree, m.auteurs, m.narrateurs, m.pochette], ['Dune', '3', '03', 12, ['Frank Herbert'], ['Une Voix'], true]);
        assert.strictEqual(require('../lib/audio-fichier').lire(path.join(dir, rel), { image: true }).pochette.octets.length, IMAGE.length);
        fs.writeFileSync(path.join(dir, 'faux.mp3'), 'PK');
        assert.deepStrictEqual(D.metaArchive(path.join(dir, 'faux.mp3'), 'mp3', 'faux.mp3'), {});
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('chemin du dossier : complet, existant, pas la racine ; un fichier ne sort pas de son dossier', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-dossier-'));
    try {
        assert.throws(() => D.validerChemin('BD'), /complet/);
        assert.throws(() => D.validerChemin(path.join(dir, 'absent')), /n’existe pas/);
        assert.throws(() => D.validerChemin(path.parse(dir).root), /racine/);
        const reel = D.validerChemin(dir);
        fs.writeFileSync(path.join(dir, 'a.cbz'), 'x');
        assert.ok(D.cheminFichier(reel, 'a.cbz'));
        assert.strictEqual(D.cheminFichier(reel, '../a.cbz'), null);
        const dehors = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-dehors-'));
        fs.writeFileSync(path.join(dehors, 'secret.cbz'), 'x');
        fs.symlinkSync(path.join(dehors, 'secret.cbz'), path.join(dir, 'lien.cbz'));
        assert.strictEqual(D.cheminFichier(reel, 'lien.cbz'), null, 'un lien vers l’extérieur est refusé');
        const p = D.parcourir(reel);
        assert.deepStrictEqual(p.fichiers, ['a.cbz'], 'les liens ne sont pas suivis au balayage');
        fs.rmSync(dehors, { recursive: true, force: true });
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
