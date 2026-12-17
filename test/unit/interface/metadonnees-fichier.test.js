// FMT-03 : ComicInfo.xml et OPF d'EPUB lus à l'import.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

function charger() {
    const { window: w } = new JSDOM('', { runScripts: 'outside-only' });
    w.eval(fs.readFileSync(path.join(__dirname, '../../../web/assets/js/metadonnees-fichier.js'), 'utf8'));
    return w.MH.metaFichier;
}
const net = (o) => JSON.parse(JSON.stringify(o));

test('ComicInfo.xml : série, numéro, auteurs sans doublon, genres et étiquettes', () => {
    const m = charger();
    const r = net(m.comicInfo(`<?xml version="1.0"?>
        <ComicInfo xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
          <Series>Berserk</Series><Number>003</Number><Volume>3</Volume>
          <Writer>Kentaro Miura</Writer><Penciller>Kentaro Miura, Studio Gaga</Penciller>
          <Genre>Fantasy, Horreur</Genre><Tags>Seinen; Fantasy</Tags>
          <Summary>Guts   rencontre Griffith.</Summary><Year>1992</Year><LanguageISO>FR</LanguageISO>
        </ComicInfo>`));
    assert.deepStrictEqual(r, {
        serie: 'Berserk', numero: '3', tome: '3', auteurs: ['Kentaro Miura', 'Studio Gaga'],
        genres: ['Fantasy', 'Horreur', 'Seinen'], resume: 'Guts rencontre Griffith.', annee: 1992, langue: 'fr',
    });
    assert.strictEqual(m.titre(r, 'fichier'), 'Berserk T. 3');
});

test('OPF EPUB 2 : série Calibre, auteurs, sujets, résumé débarrassé du HTML', () => {
    const m = charger();
    const r = net(m.opf(`<?xml version="1.0"?>
        <package xmlns="http://www.idpf.org/2007/opf" version="2.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
          <dc:title>La Horde du Contrevent</dc:title><dc:creator>Alain Damasio</dc:creator>
          <dc:subject>Science-fiction</dc:subject><dc:subject>Aventure</dc:subject>
          <dc:description>&lt;p&gt;Vingt-trois &lt;b&gt;hordiers&lt;/b&gt;.&lt;/p&gt;</dc:description>
          <dc:date>2004-05-01</dc:date><dc:language>fr</dc:language>
          <meta name="calibre:series" content="Contrevent"/><meta name="calibre:series_index" content="1.0"/>
        </metadata></package>`));
    assert.strictEqual(r.serie, 'Contrevent');
    assert.strictEqual(r.numero, '1');
    assert.deepStrictEqual(r.auteurs, ['Alain Damasio']);
    assert.deepStrictEqual(r.genres, ['Science-fiction', 'Aventure']);
    assert.strictEqual(r.resume, 'Vingt-trois hordiers .');
    assert.strictEqual(r.annee, 2004);
    assert.strictEqual(m.titre(r), 'Contrevent n° 1 — La Horde du Contrevent');
});

test('OPF EPUB 3 : la série par belongs-to-collection et group-position', () => {
    const m = charger();
    const r = net(m.opf(`<package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
          <dc:title>Tome deux</dc:title>
          <meta property="belongs-to-collection" id="c1">Ma Saga</meta>
          <meta refines="#c1" property="collection-type">series</meta>
          <meta refines="#c1" property="group-position">2</meta>
        </metadata></package>`));
    assert.strictEqual(r.serie, 'Ma Saga');
    assert.strictEqual(r.numero, '2');
});

test('un XML abîmé ou vide ne casse rien : le titre retombe sur le nom donné', () => {
    const m = charger();
    assert.deepStrictEqual(net(m.comicInfo('<ComicInfo><Series>')), {});
    assert.deepStrictEqual(net(m.opf('')), {});
    assert.strictEqual(m.titre({}, 'mon fichier'), 'mon fichier');
});
