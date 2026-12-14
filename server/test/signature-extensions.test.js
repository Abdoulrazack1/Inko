// EXT-15 — empreintes des extensions signées (Ed25519).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const sig = require('../lib/signature-extensions');

const paire = () => crypto.generateKeyPairSync('ed25519');

test.afterEach(() => sig._reinitialiser());

test('une signature vaut pour ces octets exacts, avec cette clé', () => {
    const { publicKey, privateKey } = paire();
    const texte = '{\n  "mangadex": "abc"\n}\n';
    const s = sig.signer(texte, privateKey);
    assert.ok(sig.verifier(texte, s, publicKey));
    assert.ok(sig.verifier(texte, s + '\n', publicKey), 'un saut de ligne final (fichier .sig) est toléré');
    // Un espace de plus, une autre empreinte : refus.
    assert.ok(!sig.verifier(texte.replace('abc', 'abd'), s, publicKey));
    assert.ok(!sig.verifier(texte + ' ', s, publicKey));
    // Une autre clé (le dépôt compromis signe avec la sienne) : refus.
    assert.ok(!sig.verifier(texte, sig.signer(texte, paire().privateKey), publicKey));
    // Absente, vide, mal formée : refus, sans exception.
    for (const mauvaise of [null, undefined, '', '   ', 'pas du base64 !', Buffer.alloc(10).toString('base64'), 42]) {
        assert.strictEqual(sig.verifier(texte, mauvaise, publicKey), false, String(mauvaise));
    }
});

test('sans clé publique livrée, la vérification dort (comportement d’avant)', () => {
    // Aucun cle-extensions.pem n'est livré tant que le mainteneur ne l'a pas
    // décidé ; ce test échouera le jour où il le sera, pour qu'on le relise.
    assert.strictEqual(fs.existsSync(sig.CHEMIN_CLE), false);
    assert.strictEqual(sig.active(), false);
    assert.strictEqual(sig.verifier('x', sig.signer('x', paire().privateKey)), false, 'sans clé, rien ne vérifie');
});

test('getExpectedHashes : empreintes rendues sans clé, refusées si la signature manque', async () => {
    const ctl = require('../controllers/extensions.controller');
    const { getExpectedHashes } = ctl._internes;
    const attendues = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'extensions-community', 'hashes.json'), 'utf8'));

    sig._utiliserCle(null);
    assert.deepStrictEqual(await getExpectedHashes(), attendues);

    // Clé livrée, mais pas de hashes.json.sig : aucune empreinte, donc
    // getLatestSource() refusera toute installation (SEC-07).
    sig._utiliserCle(paire().publicKey);
    const err = console.error; const vus = [];
    console.error = (...a) => vus.push(a.join(' '));
    try { assert.deepStrictEqual(await getExpectedHashes(), {}); } finally { console.error = err; }
    assert.ok(vus.some(l => /signature absente ou invalide/.test(l)));
});

test('signer-extensions --check : rien à exiger sans clé ; --generer refuse le dépôt', () => {
    const script = path.join(__dirname, '..', '..', 'scripts-ci', 'extensions', 'signer-extensions.js');
    const ok = spawnSync(process.execPath, [script, '--check'], { encoding: 'utf8' });
    assert.strictEqual(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /signature non exigée/);
    const dedans = spawnSync(process.execPath, [script, '--generer', path.join(__dirname, 'cles')], { encoding: 'utf8' });
    assert.strictEqual(dedans.status, 2);
    assert.match(dedans.stderr, /pas être écrite dans le dépôt/);
    assert.strictEqual(fs.existsSync(path.join(__dirname, 'cles')), false);
});
