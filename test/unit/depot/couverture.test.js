// TST-06 : le rapport de couverture compte À 0 % les fichiers qu'aucun test ne
// charge — sinon le taux mesurerait seulement ce qui est déjà testé.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const C = require('../../../scripts/qualite/couverture');

test('le lcov est lu fichier par fichier', () => {
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'inko-lcov-')), 'lcov.info');
    fs.writeFileSync(f, 'TN:\nSF:lib\\a.js\nLF:10\nLH:7\nend_of_record\nSF:controllers/b.js\nLF:4\nLH:0\nend_of_record\n');
    assert.deepStrictEqual(C.lireLcov(f), { 'lib/a.js': { total: 10, couvertes: 7 }, 'controllers/b.js': { total: 4, couvertes: 0 } });
});

test('un fichier jamais chargé fait baisser le taux au lieu de disparaître', () => {
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'inko-lcov-')), 'lcov.info');
    // Un rapport qui ne mesure qu'UN fichier, couvert à 100 %
    fs.writeFileSync(f, 'SF:lib/bounded-cache.js\nLF:20\nLH:20\nend_of_record\n');
    const m = C.mesurer(f);
    assert.ok(m.global < 10, `tout le reste du serveur compte à 0 % : ${m.global} %`);
    assert.ok(m.jamaisCharges.includes('routes/index.js'));
    assert.ok(!m.jamaisCharges.includes('lib/bounded-cache.js'));
});

test('le plancher existe et la CI applique le cliquet', () => {
    const p = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'docs', 'audit', 'couverture.json'), 'utf8'));
    assert.ok(p.global > 0 && p.global <= 100);
    const ci = fs.readFileSync(path.join(__dirname, '..', '..', '..', '.github', 'workflows', 'ci.yml'), 'utf8');
    assert.match(ci, /npm run test:couverture/);
    assert.match(ci, /couverture\.js lcov\.info --cliquet/);
});
