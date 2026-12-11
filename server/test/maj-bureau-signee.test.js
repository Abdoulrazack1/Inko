// DSK-02 — l'empreinte de l'installeur ne vaut que signée, quand une clé est livrée.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const axios = require('axios');
const sig = require('../lib/signature-extensions');
const { expectedSha } = require('../controllers/update.controller')._internes;

const SHA = 'a'.repeat(64);
const SUMS = `${SHA}  Inko-Setup.exe\n${'b'.repeat(64)}  autre.exe\n`;
const assets = (avecSig) => [
    { name: 'Inko-Setup.exe', browser_download_url: 'https://x/Inko-Setup.exe' },
    { name: 'SHA256SUMS', browser_download_url: 'https://x/SHA256SUMS' },
    ...(avecSig ? [{ name: 'SHA256SUMS.sig', browser_download_url: 'https://x/SHA256SUMS.sig' }] : []),
];

function servir(fichiers) {
    const get = axios.get;
    axios.get = async (url) => {
        const nom = url.split('/').pop();
        if (!(nom in fichiers)) throw new Error('404 ' + nom);
        return { data: fichiers[nom] };
    };
    return () => { axios.get = get; };
}

test.afterEach(() => sig._reinitialiser());

test('sans clé livrée : SHA256SUMS suffit, comme avant', async () => {
    sig._utiliserCle(null);
    const rendre = servir({ SHA256SUMS: SUMS });
    try { assert.strictEqual(await expectedSha(assets(false), 'Inko-Setup.exe'), SHA); } finally { rendre(); }
});

test('clé livrée : empreinte acceptée signée, ignorée sinon', async () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    sig._utiliserCle(publicKey);
    const bonne = sig.signer(SUMS, privateKey);
    const err = console.error; console.error = () => {};
    try {
        let rendre = servir({ SHA256SUMS: SUMS, 'SHA256SUMS.sig': bonne + '\n' });
        try { assert.strictEqual(await expectedSha(assets(true), 'Inko-Setup.exe'), SHA); } finally { rendre(); }

        // Release compromise : empreintes changées, ancienne signature.
        rendre = servir({ SHA256SUMS: SUMS.replace(SHA, 'c'.repeat(64)), 'SHA256SUMS.sig': bonne });
        try { assert.strictEqual(await expectedSha(assets(true), 'Inko-Setup.exe'), null); } finally { rendre(); }

        // Signée par une autre clé que celle de l'application.
        rendre = servir({ SHA256SUMS: SUMS, 'SHA256SUMS.sig': sig.signer(SUMS, crypto.generateKeyPairSync('ed25519').privateKey) });
        try { assert.strictEqual(await expectedSha(assets(true), 'Inko-Setup.exe'), null); } finally { rendre(); }

        // Pas de .sig publiée (ou injoignable).
        rendre = servir({ SHA256SUMS: SUMS });
        try {
            assert.strictEqual(await expectedSha(assets(false), 'Inko-Setup.exe'), null);
            assert.strictEqual(await expectedSha(assets(true), 'Inko-Setup.exe'), null);
        } finally { rendre(); }
    } finally { console.error = err; }
});
