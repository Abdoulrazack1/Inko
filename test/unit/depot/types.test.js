// ============================================================
// types.test.js — ING-08 : le contrôle des types lit tout, et ne laisse rien empirer
// ============================================================
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const V = require('../../../scripts/qualite/types/verifier');

const RACINE = path.resolve(__dirname, '../../..');

test('un fichier neuf doit être propre, un ancien ne peut que s’améliorer', () => {
    const trouvees = new Map([['neuf.js', ['a']], ['pire.js', ['a', 'b', 'c']], ['pareil.js', ['a']], ['mieux.js', ['a']]]);
    const { pires, progres } = V.comparer(trouvees, { 'pire.js': 2, 'pareil.js': 1, 'mieux.js': 4, 'gueri.js': 3 });
    assert.deepEqual(pires.map((p) => [p.fichier, p.avant]), [['neuf.js', 0], ['pire.js', 2]]);
    assert.deepEqual(progres, { 'mieux.js': 1, 'gueri.js': 0 });
});

test('les scripts des pages, le hub et les sources sont tous lus', () => {
    const l = V.fichiers();
    for (const f of ['web/assets/js/global.js', 'web/assets/js/chapitre.js', 'server/index.js', 'extensions-community/mangadex/index.js']) {
        if (fs.existsSync(path.join(RACINE, f))) assert.ok(l.includes(f), f);
    }
    assert.ok(l.length > 400, `${l.length} fichiers`);
    assert.deepEqual(l.filter((f) => /node_modules|\/test\/|\.min\.js$/.test(f)), []);
});

test('le reste ne parle que de fichiers qui existent', () => {
    const reste = JSON.parse(fs.readFileSync(V.RESTE, 'utf8'));
    assert.deepEqual(Object.keys(reste).filter((f) => !fs.existsSync(path.join(RACINE, f))), []);
    assert.deepEqual(Object.entries(reste).filter(([, n]) => !(n > 0)), []);
});

test('une faute de frappe se voit, avec son fichier et sa ligne', () => {
    // Dans le dépôt (dist/ est ignoré) : sous Windows, le dossier temporaire peut être sur un autre disque.
    fs.mkdirSync(path.join(RACINE, 'dist'), { recursive: true });
    const dossier = fs.mkdtempSync(path.join(RACINE, 'dist', 'inko-types-'));
    try {
        const f = path.join(dossier, 'faute.js');
        fs.writeFileSync(f, '"use strict";\nconst titres = ["Berserk"];\nconsole.log(titres.lenght);\n');
        const rel = path.relative(RACINE, f).split(path.sep).join('/');
        const l = V.erreurs([rel]).get(rel) || [];
        assert.equal(l.length, 1);
        assert.match(l[0], /faute\.js:3 .*'lenght'/);
    } finally { fs.rmSync(dossier, { recursive: true, force: true }); }
});
