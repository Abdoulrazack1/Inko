// CPT-12 : le calcul des codes, sur les exemples de la RFC 6238 (SHA-1).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const T = require('../lib/totp');

const secret = T.base32(Buffer.from('12345678901234567890'));

test('les exemples officiels (six derniers chiffres)', () => {
    for (const [t, attendu] of [[59, '287082'], [1111111109, '081804'], [1111111111, '050471'], [1234567890, '005924'], [2000000000, '279037'], [20000000000, '353130']]) {
        assert.strictEqual(T.code(secret, t * 1000), attendu, String(t));
    }
    assert.deepStrictEqual(T.deBase32(secret), Buffer.from('12345678901234567890'));
});

test('un pas d’écart toléré de chaque côté, pas deux ; un pas déjà vu refusé', () => {
    const ms = 1111111109000, p = T.pasDe(ms);
    assert.strictEqual(T.verifier(secret, T.codePas(secret, p - 1), { ms }), p - 1);
    assert.strictEqual(T.verifier(secret, T.codePas(secret, p + 1), { ms }), p + 1);
    assert.strictEqual(T.verifier(secret, T.codePas(secret, p + 2), { ms }), null);
    assert.strictEqual(T.verifier(secret, T.codePas(secret, p), { ms, dernier: p }), null);
    for (const faux of ['', '12345', 'abcdef', '1234567', null]) assert.strictEqual(T.verifier(secret, faux, { ms }), null);
    assert.strictEqual(T.verifier(secret, ' 081 804 ', { ms }), p, 'espaces tolérés');
});

test('codes de secours : dix, lisibles, à usage unique, reconnus par empreinte', () => {
    const { codes, empreintes } = T.codesSecours();
    assert.strictEqual(new Set(codes).size, 10);
    for (const c of codes) assert.match(c, /^[a-hjkmnp-z2-9]{5}-[a-hjkmnp-z2-9]{5}$/);
    const reste = T.utiliserSecours(empreintes, codes[3].toUpperCase());
    assert.strictEqual(reste.length, 9);
    assert.strictEqual(T.utiliserSecours(reste, codes[3]), null);
    assert.strictEqual(T.utiliserSecours(empreintes, 'pas-un-code'), null);
});
