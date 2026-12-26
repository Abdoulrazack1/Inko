// FMT-11 : lire la table d'un livre raconté (SMIL). L'écoute est dans
// test/e2e/lecture-suivie.spec.js.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts } = require('../../helpers/dom');
const w = loadScripts(['lecture-suivie.js']);
const { temps, phrases } = w.MHLectureSuivie;

test('les heures SMIL, dans toutes leurs écritures', () => {
    for (const [t, s] of [['0:01:02.5', 62.5], ['1:00:00', 3600], ['02:03', 123], ['62.5s', 62.5], ['500ms', .5], ['1.5min', 90], ['2h', 7200], ['7', 7], ['npt=3s', 3]]) assert.equal(temps(t), s, t);
    for (const t of ['', null, 'demain', '1:2:3:4', '-3s']) assert.ok(Number.isNaN(temps(t)), String(t));
});

test('une phrase sans son, sans repère ou à l’envers est laissée de côté', () => {
    const doc = new w.DOMParser().parseFromString(`<smil xmlns="http://www.w3.org/ns/SMIL"><body><seq>
        <par><text src="../t/un.xhtml#a"/><audio src="../s/1.mp3" clipBegin="0s" clipEnd="1.5s"/></par>
        <seq><par><text src="../t/un.xhtml#b"/><audio src="../s/1.mp3" clipBegin="0:00:01.5" clipEnd="0:00:03"/></par></seq>
        <par><text src="../t/un.xhtml#c"/></par>
        <par><text src="../t/un.xhtml"/><audio src="../s/1.mp3" clipBegin="3s" clipEnd="4s"/></par>
        <par><text src="../t/un.xhtml#d"/><audio src="../s/1.mp3" clipBegin="5s" clipEnd="4s"/></par>
    </seq></body></smil>`, 'application/xml');
    assert.deepEqual(JSON.parse(JSON.stringify(phrases(doc, (c) => c.replace('../', 'OEBPS/')))), [
        { texte: 'OEBPS/t/un.xhtml', id: 'a', son: 'OEBPS/s/1.mp3', debut: 0, fin: 1.5 },
        { texte: 'OEBPS/t/un.xhtml', id: 'b', son: 'OEBPS/s/1.mp3', debut: 1.5, fin: 3 },
    ]);
});
