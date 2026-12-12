// MOB-05 : « nouveau chapitre → notification sur le téléphone » est une des
// raisons d'être de l'app mobile, et push-fcm.js n'avait aucun test. Ces
// tests remplacent `fetch` par un faux Google (jeton OAuth + FCM v1) : rien
// ne part sur le réseau. Une vraie paire RSA permet de vérifier la signature.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const DOSSIER = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-fcm-'));
const COMPTE = path.join(DOSSIER, 'compte.json');
fs.writeFileSync(COMPTE, JSON.stringify({
    client_email: 'inko@projet-test.iam.gserviceaccount.com',
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    project_id: 'projet-test',
}));

const fetchOrigine = global.fetch;
test.after(() => { global.fetch = fetchOrigine; fs.rmSync(DOSSIER, { recursive: true, force: true }); });

/** Charge un module NEUF (cache du jeton vidé) avec ou sans compte de service. */
function charger(avecCompte) {
    const chemin = require.resolve('../lib/push-fcm');
    delete require.cache[chemin];
    const avant = process.env.FCM_SERVICE_ACCOUNT;
    if (avecCompte) process.env.FCM_SERVICE_ACCOUNT = COMPTE; else delete process.env.FCM_SERVICE_ACCOUNT;
    try { return require('../lib/push-fcm'); }
    finally { if (avant === undefined) delete process.env.FCM_SERVICE_ACCOUNT; else process.env.FCM_SERVICE_ACCOUNT = avant; }
}

/** Faux Google : `envoi` décide de la réponse de FCM. */
function fauxGoogle(envoi = () => ({ status: 200, corps: { name: 'projects/projet-test/messages/1' } })) {
    const appels = [];
    global.fetch = async (url, opts = {}) => {
        appels.push({ url: String(url), opts });
        const repondre = (status, corps) => ({ ok: status >= 200 && status < 300, status, json: async () => corps });
        if (String(url).startsWith('https://oauth2.googleapis.com/token')) {
            return repondre(200, { access_token: 'jeton-acces', expires_in: 3600 });
        }
        const r = envoi(JSON.parse(opts.body));
        return repondre(r.status, r.corps);
    };
    return appels;
}

const silencieux = async (fn) => {
    const [l, e] = [console.log, console.error];
    console.log = () => {}; console.error = () => {};
    try { return await fn(); } finally { console.log = l; console.error = e; }
};

test('sans compte de service : rien ne part, et le reste continue', async () => {
    const appels = fauxGoogle();
    const P = charger(false);
    assert.strictEqual(P.configure(), false);
    const r = await silencieux(() => P.envoyer('tok', { titre: 'T', corps: 'C' }));
    assert.deepStrictEqual(r, { ok: false, raison: 'non configuré' });
    assert.strictEqual(appels.length, 0);
});

test('envoi : JWT signé par le compte, message FCM v1 conforme', async () => {
    let message = null;
    const appels = fauxGoogle((corps) => { message = corps.message; return { status: 200, corps: {} }; });
    const P = charger(true);
    const r = await P.envoyer('jeton-appareil', { titre: 'Nouveau chapitre', corps: 'Chapitre 12', donnees: { mangaId: 'm1', chapitre: 12 } });
    assert.deepStrictEqual(r, { ok: true });

    // 1. Jeton OAuth : assertion RS256 vérifiable avec la clé publique.
    const assertion = new URLSearchParams(appels[0].opts.body.toString()).get('assertion');
    const [h, c, s] = assertion.split('.');
    const ok = crypto.createVerify('RSA-SHA256').update(`${h}.${c}`).verify(publicKey, Buffer.from(s, 'base64url'));
    assert.ok(ok, 'la signature du JWT est valide');
    const charge = JSON.parse(Buffer.from(c, 'base64url').toString());
    assert.strictEqual(charge.iss, 'inko@projet-test.iam.gserviceaccount.com');
    assert.strictEqual(charge.scope, 'https://www.googleapis.com/auth/firebase.messaging');
    assert.ok(charge.exp - charge.iat <= 3600);

    // 2. Envoi : bonne adresse, bon porteur, données en chaînes, priorité normale.
    assert.strictEqual(appels[1].url, 'https://fcm.googleapis.com/v1/projects/projet-test/messages:send');
    assert.strictEqual(appels[1].opts.headers.Authorization, 'Bearer jeton-acces');
    assert.strictEqual(message.token, 'jeton-appareil');
    assert.deepStrictEqual(message.data, { mangaId: 'm1', chapitre: '12' }, 'FCM n\'accepte que des chaînes');
    assert.strictEqual(message.android.priority, 'normal');
    assert.strictEqual(message.android.notification.channel_id, 'chapitres');
    assert.strictEqual(message.android.notification.visibility, 'PRIVATE',
        'écran verrouillé : le titre suit le réglage « contenu sensible » du téléphone, jamais PUBLIC');
});

test('le jeton OAuth est réutilisé tant qu\'il est valide', async () => {
    const appels = fauxGoogle();
    const P = charger(true);
    await P.envoyer('a', { titre: 'T', corps: 'C' });
    await P.envoyer('b', { titre: 'T', corps: 'C' });
    assert.strictEqual(appels.filter(a => a.url.startsWith('https://oauth2')).length, 1);
    assert.strictEqual(appels.filter(a => a.url.startsWith('https://fcm')).length, 2);
});

test('jeton d\'appareil mort (UNREGISTERED) : signalé comme invalide, à supprimer', async () => {
    fauxGoogle(() => ({ status: 404, corps: { error: { status: 'NOT_FOUND', message: 'Requested entity was not found.', details: [{ errorCode: 'UNREGISTERED' }] } } }));
    const P = charger(true);
    const r = await P.envoyer('mort', { titre: 'T', corps: 'C' });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.invalide, true);
});

test('jeton jamais valide (400 sur le token) : invalide aussi', async () => {
    fauxGoogle(() => ({ status: 400, corps: { error: { status: 'INVALID_ARGUMENT', message: 'The registration token is not a valid FCM registration token' } } }));
    const P = charger(true);
    const r = await P.envoyer('faux', { titre: 'T', corps: 'C' });
    assert.strictEqual(r.invalide, true);
});

test('panne passagère de FCM : échec, mais le jeton est GARDÉ', async () => {
    fauxGoogle(() => ({ status: 503, corps: { error: { status: 'UNAVAILABLE', message: 'Service unavailable' } } }));
    const P = charger(true);
    const r = await P.envoyer('vivant', { titre: 'T', corps: 'C' });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.invalide, false, 'un 503 ne doit pas faire supprimer un appareil');
});

test('jeton OAuth refusé : échec explicite, sans envoi', async () => {
    const appels = [];
    global.fetch = async (url) => {
        appels.push(String(url));
        return { ok: false, status: 400, json: async () => ({ error: 'invalid_grant', error_description: 'Invalid JWT Signature.' }) };
    };
    const P = charger(true);
    const r = await silencieux(() => P.envoyer('x', { titre: 'T', corps: 'C' }));
    assert.deepStrictEqual(r, { ok: false, raison: 'jeton d’accès indisponible' });
    assert.ok(!appels.some(u => u.startsWith('https://fcm')), 'aucun envoi sans jeton');
});
