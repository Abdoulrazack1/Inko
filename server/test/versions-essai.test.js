// PLT-08 — les versions d'essai : la bonne, pour qui les demande, et elles seules.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const axios = require('axios');
const { _internes: { versionEssai, versionPrecedente, comparer } } = require('../controllers/update.controller');

const rel = (tag, plus = {}) => ({ tag_name: tag, draft: false, prerelease: /-essai/.test(tag), assets: [{ name: 'Inko-Setup.exe', browser_download_url: 'https://x/' + tag }], ...plus });
async function avec(liste, f) { const get = axios.get; axios.get = async () => ({ data: liste }); try { return await f(); } finally { axios.get = get; } }

test('un essai passe avant sa version finie, et après l’essai précédent', () => {
    const ordre = ['v2.9.0', 'v2.10.0-essai.1', 'v2.10.0-essai.2', 'v2.10.0-essai.10', 'v2.10.0', 'v2.10.1-essai.1'];
    for (let i = 1; i < ordre.length; i++) {
        assert.ok(comparer(ordre[i], ordre[i - 1]) > 0, `${ordre[i]} > ${ordre[i - 1]}`);
        assert.ok(comparer(ordre[i - 1], ordre[i]) < 0);
    }
    assert.equal(comparer('v2.10.0-essai.2', '2.10.0-essai.2'), 0);
});

test('la plus haute est proposée ; l’APK de main, les brouillons et les autres étiquettes jamais', async () => {
    const autres = [rel('apk-latest', { prerelease: true }), rel('mobile-v9.0.0'), rel('v3.0.0', { draft: true }), rel('v2.11.0', { prerelease: true })];
    await avec([...autres, rel('v2.9.0'), rel('v2.10.0-essai.2'), rel('v2.10.0-essai.1')], async () => assert.equal((await versionEssai()).tag, 'v2.10.0-essai.2'));
    await avec([...autres, rel('v2.10.0-essai.2'), rel('v2.10.0')], async () => assert.equal((await versionEssai()).tag, 'v2.10.0'));
    await avec(autres, async () => assert.equal(await versionEssai(), null));
});

test('depuis un essai, « revenir » ramène à la dernière version finie', async () => {
    await avec([rel('v2.10.0-essai.2'), rel('v2.10.0-essai.1'), rel('v2.9.0')], async () => assert.equal((await versionPrecedente('2.10.0-essai.2')).tag, 'v2.9.0'));
});

test('la route laisse passer « essais » : un champ non déclaré n’arrive jamais au contrôleur', () => {
    const routes = require('fs').readFileSync(require('path').join(__dirname, '..', 'routes', 'index.js'), 'utf8');
    assert.match(routes, /'\/app\/update'[^\n]*schema\(\{[^}]*essais: T\.booleen\(\)/);
});
