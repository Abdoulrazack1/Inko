// CNF-06 : le relevé de ce qui sort de la machine, et l'interrupteur par hôte.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

process.env.NODE_ENV = 'test';
const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-sorties-'));
process.env.INKO_REGLAGES_DIR = dossier;

const sorties = require('../lib/sorties');
sorties.installer();
const { execFile } = require('child_process');

test.after(() => { sorties._reinitialiser(); delete process.env.INKO_REGLAGES_DIR; fs.rmSync(dossier, { recursive: true, force: true }); });

/** Une requête vers un domaine réservé (.invalid) : elle part, puis échoue au DNS. */
function demander(hote) {
    return new Promise((resolve) => {
        const req = http.get({ host: hote, path: '/chemin/secret?titre=x', timeout: 2000 }, (r) => { r.resume(); resolve(null); });
        req.on('error', resolve);
        req.on('timeout', () => req.destroy());
    });
}

test('chaque hôte contacté est relevé, sans le chemin, et le local ne compte pas', async () => {
    sorties._reinitialiser();
    await demander('un.inko-test.invalid');
    await demander('un.inko-test.invalid');
    await demander('localhost');
    const { hotes, depuis } = sorties.liste();
    assert.ok(depuis);
    const l = hotes.find((h) => h.hote === 'un.inko-test.invalid');
    assert.ok(l, 'hôte relevé');
    assert.strictEqual(l.appels, 2);
    assert.strictEqual(l.coupe, false);
    assert.ok(!hotes.some((h) => h.hote === 'localhost'));
    assert.ok(!JSON.stringify(hotes).includes('secret'), 'le chemin n’est jamais retenu');
});

test('un hôte coupé n’est plus contacté, ni par http, ni par curl, et le reste après redémarrage', async () => {
    sorties._reinitialiser();
    sorties.basculer('inko-test.invalid', true);
    const err = await demander('img.inko-test.invalid');
    assert.strictEqual(err && err.code, 'HOTE_COUPE', 'le domaine parent coupe aussi ses sous-domaines');
    const errCurl = await new Promise((r) => execFile('curl', ['-s', 'https://cdn.inko-test.invalid/a.png'], (e) => r(e)));
    assert.strictEqual(errCurl && errCurl.code, 'HOTE_COUPE');

    assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(dossier, 'hotes-coupes.json'), 'utf8')), ['inko-test.invalid']);
    sorties._reinitialiser();   // « redémarrage » : le relevé repart, les coupures restent
    const ligne = sorties.liste().hotes.find((h) => h.hote === 'inko-test.invalid');
    assert.ok(ligne && ligne.coupe && ligne.appels === 0, 'un hôte coupé reste visible pour être rallumé');

    sorties.basculer('inko-test.invalid', false);
    assert.strictEqual(sorties.estCoupe('img.inko-test.invalid'), false);
});

test('un nom d’hôte invalide est refusé', () => {
    for (const mauvais of ['', 'pas un hote', 'a', '../../etc', 'x'.repeat(300) + '.com']) {
        assert.throws(() => sorties.basculer(mauvais, true), /invalide/, mauvais);
    }
});
