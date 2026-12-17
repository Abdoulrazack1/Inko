// ============================================================
// INT-02 : empreintes et positions KOReader (lib/koreader.js).
// ============================================================
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ko = require('../lib/koreader');

// La même empreinte que KOReader, écrite à la main : échantillons de 1 Ko à
// 0, 1 Ko, 4 Ko, 16 Ko… tant qu'ils tombent dans le fichier.
function attendu(buf) {
    const h = crypto.createHash('md5');
    for (let i = -1; i <= 10; i++) {
        const pos = i < 0 ? 0 : 1024 * 4 ** i;
        if (pos >= buf.length) break;
        h.update(buf.subarray(pos, pos + 1024));
    }
    return h.digest('hex');
}

test('md5Partiel suit les échantillons de KOReader, petits et grands fichiers', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-ko-'));
    try {
        for (const n of [10, 1024, 1500, 5000, 70000, 300000]) {
            const buf = crypto.randomBytes(n);
            const f = path.join(dir, 'f' + n);
            fs.writeFileSync(f, buf);
            assert.strictEqual(ko.md5Partiel(f), attendu(buf), `taille ${n}`);
        }
        // Un octet changé au-delà des échantillons ne change pas l'empreinte.
        const buf = crypto.randomBytes(5000);
        fs.writeFileSync(path.join(dir, 'a'), buf);
        buf[3000] ^= 1;
        fs.writeFileSync(path.join(dir, 'b'), buf);
        assert.strictEqual(ko.md5Partiel(path.join(dir, 'a')), ko.md5Partiel(path.join(dir, 'b')));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('md5Nom ne garde que le nom du fichier', () => {
    assert.strictEqual(ko.md5Nom('/mnt/onboard/Tome 1.epub'), ko.md5('Tome 1.epub'));
    assert.strictEqual(ko.md5Nom('Tome 1.epub'), crypto.createHash('md5').update('Tome 1.epub').digest('hex'));
});

test('les positions passent d’Inko à KOReader et retour', () => {
    assert.deepStrictEqual(ko.versKoreader({ mode: 'epub', chapter: 4, total: 10 }), { progress: '/body/DocFragment[5]/body', percentage: 0.4 });
    assert.deepStrictEqual(ko.versKoreader({ mode: 'page', page: 9, total: 20 }), { progress: '10', percentage: 0.5 });
    assert.deepStrictEqual(ko.versKoreader({ mode: 'page', page: 0 }), { progress: '1', percentage: 0 });
    assert.strictEqual(ko.versKoreader({ mode: 'epub', chapter: -1 }), null);
    assert.strictEqual(ko.versKoreader(null), null);
    assert.deepStrictEqual(ko.depuisKoreader('/body/DocFragment[5]/body/div/p[3]/text().12', 'epub'), { mode: 'epub', chapter: 4 });
    assert.deepStrictEqual(ko.depuisKoreader('10', 'cbz'), { mode: 'page', page: 9 });
    assert.deepStrictEqual(ko.depuisKoreader('1', 'pdf'), { mode: 'page', page: 0 });
    assert.strictEqual(ko.depuisKoreader('10', 'epub'), null, 'un numéro de page ne vaut rien pour un EPUB');
    assert.strictEqual(ko.depuisKoreader('/body/DocFragment[2]', 'cbz'), null);
    assert.strictEqual(ko.depuisKoreader('0', 'pdf'), null);
    assert.ok(ko.docValide('0123456789abcdef0123456789ABCDEF'));
    assert.ok(!ko.docValide('../etc/passwd'));
});
