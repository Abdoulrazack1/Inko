// ROM-03 : lecture du format StarDict (dictionnaires hors ligne).
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
const { loadGlobal } = require('../../helpers/dom');

function dico() {
    const w = loadGlobal({});
    if (!w.TextDecoder) w.TextDecoder = TextDecoder;
    w.eval(fs.readFileSync(path.join(ROOT, 'web', 'assets', 'js', 'dictionnaires.js'), 'utf8'));
    return w.MH.dictionnaires;
}
const u8 = (b) => new Uint8Array(b.buffer, b.byteOffset, b.length);
const egal = (a, b, m) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), b, m);

test('le fichier .ifo : nom, nombre de mots, types ; un autre fichier est refusé', () => {
    const d = dico();
    egal(d.lireIfo("StarDict's dict ifo file\nversion=3.0.0\nbookname=Mon dico\nwordcount=42\nsametypesequence=m\nidxoffsetbits=64\n"),
        { nom: 'Mon dico', mots: 42, types: 'm', bits64: true });
    assert.throws(() => d.lireIfo('bonjour'), /StarDict/);
});

test('le fichier .idx, positions sur 32 et 64 bits', () => {
    const d = dico();
    const e32 = Buffer.concat([Buffer.from('été\0'), Buffer.from([0, 0, 1, 0, 0, 0, 0, 9])]);
    egal(d.lireIdx(u8(e32), false), [['été', 256, 9]]);
    const e64 = Buffer.concat([Buffer.from('a\0'), Buffer.from([0, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0, 3])]);
    egal(d.lireIdx(u8(e64), true), [['a', 2 ** 32 + 2, 3]]);
});

test('les champs d’un article, avec ou sans sametypesequence ; le balisage est retiré', () => {
    const d = dico();
    egal(d.champs(u8(Buffer.from('/plɛn/\0Grande étendue')), 'tm').map(c => [c.type, c.texte]), [['t', '/plɛn/'], ['m', 'Grande étendue']]);
    // Sans sametypesequence : chaque champ dit son type ; un champ binaire (W) est sauté.
    const brut = Buffer.concat([Buffer.from('m'), Buffer.from('sens\0'), Buffer.from('W'), Buffer.from([0, 0, 0, 2, 9, 9]), Buffer.from('hcourt<br>texte\0')]);
    const c = d.champs(u8(brut), '');
    egal(c.map(x => x.type), ['m', 'h']);
    assert.strictEqual(d.texteDe(c[1]), 'court\ntexte');
    assert.strictEqual(d.texteDe({ type: 'h', texte: '<p>a</p><script>alert(1)</script><style>p{}</style><p>b</p>' }), 'a\nb');
});

test('variantes d’un mot : élision, pluriels', () => {
    const d = dico();
    egal(d.variantes('Plaines,'), ['plaines', 'plaine', 'plain']);
    egal(d.variantes('l’Arbre'), ['arbre']);
    egal(d.variantes('chevaux'), ['chevaux', 'chevau', 'cheval']);
    egal(d.variantes('stories'), ['stories', 'storie', 'story', 'stori']);
    egal(d.variantes('vent'), ['vent']);
});

test('une archive tar : les fichiers et leur contenu', () => {
    const d = dico();
    const entete = (nom, n) => {
        const h = Buffer.alloc(512);
        h.write(nom, 0); h.write(n.toString(8).padStart(11, '0') + '\0', 124); h.write('0', 156);
        return h;
    };
    const corps = Buffer.from('StarDict');
    const tar = Buffer.concat([entete('dico/a.ifo', corps.length), corps, Buffer.alloc(512 - corps.length), Buffer.alloc(1024)]);
    const f = d.lireTar(u8(tar));
    egal(Object.keys(f), ['dico/a.ifo']);
    assert.strictEqual(Buffer.from(f['dico/a.ifo']).toString(), 'StarDict');
});
