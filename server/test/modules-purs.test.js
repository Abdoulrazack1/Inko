// TST-09 — les trous trouvés par les mutations (scripts-ci/qualite/mutations.js) :
// des règles que l'on pouvait fausser sans qu'un seul test s'en aperçoive.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { typeImage, apercu } = require('../lib/type-image');
const BoundedCache = require('../lib/bounded-cache');
const { brute, adresseSure } = require('../lib/couverture');
const { verifier, scorer, MIN } = require('../lib/password-policy');

// ── type-image ──
const octets = (...o) => Buffer.concat([Buffer.from(o), Buffer.alloc(Math.max(0, 16 - o.length))]);
const boite = (marque) => Buffer.concat([Buffer.from([0, 0, 0, 32]), Buffer.from('ftyp' + marque + '\0\0\0\0', 'latin1')]);

test('type-image : une signature INCOMPLÈTE n’est pas une image', () => {
    const png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
    const jpeg = [0xFF, 0xD8, 0xFF];
    assert.strictEqual(typeImage(octets(...png)), 'image/png');
    assert.strictEqual(typeImage(octets(...jpeg)), 'image/jpeg');
    assert.strictEqual(typeImage(octets(0x42, 0x4D)), 'image/bmp');
    for (const sig of [png, jpeg, [0x42, 0x4D]]) {
        for (let i = 0; i < sig.length; i++) {
            const faux = [...sig]; faux[i] = 0x20;
            assert.strictEqual(typeImage(octets(...faux)), null, `octet ${i} de ${sig.length} faussé`);
        }
    }
});

test('type-image : douze octets suffisent, onze non ; RIFF sans WEBP et ftyp inconnu refusés', () => {
    const jpeg = Buffer.alloc(12); jpeg.set([0xFF, 0xD8, 0xFF]);
    assert.strictEqual(typeImage(jpeg), 'image/jpeg');
    assert.strictEqual(typeImage(jpeg.subarray(0, 11)), null);
    assert.strictEqual(typeImage(Buffer.from('RIFF1234WAVEfmt ')), null);
    assert.strictEqual(typeImage(Buffer.from('XXXX1234WEBPVP8 ')), null);
    assert.strictEqual(typeImage(boite('avif')), 'image/avif');
    assert.strictEqual(typeImage(boite('heic')), 'image/heic');
    assert.strictEqual(typeImage(boite('mif1')), 'image/heic');
    assert.strictEqual(typeImage(boite('isom')), null, 'une vidéo MP4 n’est pas une image');
    assert.strictEqual(typeImage(Buffer.from('1234abcdavifzzzz')), null, 'la marque seule ne suffit pas');
});

test('type-image : l’aperçu cite le début de ce qui est arrivé, en quarante caractères', () => {
    assert.strictEqual(apercu(Buffer.from('<!doctype html>' + 'a'.repeat(60))), '<!doctype html>' + 'a'.repeat(25));
});

// ── bounded-cache ──
test('bounded-cache : ttl 0 ne périme jamais ; une durée invalide retombe sur celle du cache', (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
    const sans = new BoundedCache({ max: 3 });
    sans.set('a', 1); sans.set('zero', 1, 0); sans.set('nan', 1, NaN); sans.set('neg', 1, -5);
    const avec = new BoundedCache({ max: 9, ttl: 100 });
    avec.set('defaut', 1); avec.set('long', 1, 500); avec.set('nan', 1, NaN); avec.set('neg', 1, -5); avec.set('inf', 1, Infinity);
    t.mock.timers.tick(99);
    assert.strictEqual(avec.get('defaut'), 1);
    t.mock.timers.tick(1);
    for (const k of ['defaut', 'nan', 'neg', 'inf']) assert.strictEqual(avec.get(k), undefined, k + ' périmé pile à l’échéance');
    assert.strictEqual(avec.get('long'), 1);
    assert.strictEqual(avec.size, 1, 'une entrée périmée est retirée, pas seulement cachée');
    t.mock.timers.tick(1e12);
    for (const k of ['zero', 'nan', 'neg']) assert.strictEqual(sans.get(k), 1, k);
    assert.strictEqual(sans.get('a'), undefined, 'la plus ancienne évincée');
    assert.strictEqual(sans.get('jamais'), undefined);
});

// ── couverture ──
test('couverture : les adresses ordinaires PASSENT (seuls les refus étaient testés)', () => {
    for (const u of ['https://s.test/c.jpg', 'http://s.test/c.jpg', 'HTTPS://S.test/c.jpg', 'blob:https://x/1', 'data:image/png;base64,AA', '/uploads/c.jpg', 'c.jpg']) {
        assert.strictEqual(adresseSure(u), true, u);
        assert.strictEqual(brute(u), u);
    }
    for (const u of ['javascript:alert(1)', 'java\tscript:alert(1)', 'data:text/html,x', 'ftp://x/c.jpg', 'httpx://x']) assert.strictEqual(brute(u), null, u);
    assert.strictEqual(brute('http://127.0.0.1:8088/api/img?u=https%3A%2F%2Fs.test%2Fc.jpg&w=2'), 'https://s.test/c.jpg');
    assert.strictEqual(brute('/api/img?u=%E0%A4%A'), '/api/img?u=%E0%A4%A', 'encodage cassé : on garde l’adresse reçue');
});

// ── password-policy ──
const refuse = (mdp, qui, re) => { const r = verifier(mdp, qui); assert.strictEqual(r.ok, false, mdp); assert.strictEqual(r.score, 0); assert.match(r.error, re); };

test('mot de passe : longueur, communs, répétition, suites', () => {
    assert.strictEqual(MIN, 8);
    refuse('x7!kQp2', {}, /trop court/);
    assert.strictEqual(verifier('x7!kQp2z').ok, true, 'huit caractères suffisent');
    refuse(undefined, {}, /trop court/);
    refuse('MotDePasse', {}, /plus utilisés/);
    refuse('PÀSSWÔRD', {}, /plus utilisés/);
    refuse('zzzzzzzzz', {}, /répété/);
    refuse('ijklmnop', {}, /suite/);
    refuse('ponmlkji', {}, /suite/);
    assert.strictEqual(verifier('zzzzzzzzy').ok, true);
});

test('mot de passe : ni le pseudo, ni le début de l’email', () => {
    const qui = { username: 'Élodie', email: 'lectrice@exemple.test' };
    refuse('elodie-2026!', qui, /pseudo/);
    refuse('ma-Lectrice-9', qui, /pseudo/);
    assert.strictEqual(verifier('exemple-ruisseau', qui).ok, true, 'le domaine de l’email ne compte pas');
    assert.strictEqual(verifier('abricot-vert-9', { username: 'ab' }).ok, true, 'deux lettres ne font pas un indice');
    refuse('abricot-vert-9', { username: 'abr' }, /pseudo/);
    assert.strictEqual(verifier('ruisseau-calme').ok, true);
});

test('mot de passe : le score suit la longueur et la variété', () => {
    const cas = [['abcdefg', 0], ['abcdefgh', 1], ['abcdefghijk', 1], ['abcdefghijkl', 2], ['abcdefghijklmno', 2], ['abcdefghijklmnop', 3],
        ['abcdefG1', 2], ['abcdefgG', 1], ['abcdef-1', 2], ['abcdefghijklmnoP1', 4], ['ABCDEF-1', 2]];
    for (const [m, s] of cas) assert.strictEqual(scorer(m), s, m);
    assert.strictEqual(verifier('ruisseau-Calme-9').score, 4);
});

// ── étiquettes ──
test('étiquettes : ajout sans doublon, retrait, colonne absente', () => {
    const E = require('../lib/etiquettes');
    assert.deepStrictEqual(E.appliquer(['a', 'b'], ['b', 'c'], ['a']), ['b', 'c']);
    assert.deepStrictEqual(E.appliquer(['a']), ['a']);
    for (const vide of [null, undefined, '', 0]) assert.deepStrictEqual(E.lire(vide), []);
});

test('formes d’extension : la description de ce qui a été reçu', () => {
    const { decrire, valider } = require('../lib/formes-extensions');
    assert.strictEqual(decrire('x'), 'un string');
    assert.strictEqual(decrire({ a: 1, b: 1, c: 1, d: 1, e: 1, f: 1 }), 'un objet { a, b, c, d, e, f }');
    assert.strictEqual(decrire({ a: 1, b: 1, c: 1, d: 1, e: 1, f: 1, g: 1 }), 'un objet { a, b, c, d, e, f, … }');
    assert.throws(() => valider('liste', '', []), (e) => e.upstream === true && e.status === 502);
});
