// API-10 : le hub annonce son contrat d'API, l'app le lit et dit quoi mettre
// à jour au lieu de planter sur un champ absent.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', '..');
const hub = fs.readFileSync(path.join(ROOT, 'web', 'assets', 'js', 'hub.js'), 'utf8').replace(/\r\n/g, '\n');
const routes = fs.readFileSync(path.join(ROOT, 'server', 'routes', 'index.js'), 'utf8');
const contrat = require(path.join(ROOT, 'server', 'lib', 'contrat-api'));

/** La fonction telle qu'écrite dans hub.js, avec les versions données. */
function ecart(apiClient, apiHubMin) {
    const m = /function ecartDeContrat\(j\) \{[\s\S]*?\n    \}/.exec(hub);
    assert.ok(m, 'ecartDeContrat doit rester repérable');
    return new Function('API_CLIENT', 'API_HUB_MIN', m[0] + '; return ecartDeContrat;')(apiClient, apiHubMin);
}

test('/api/health annonce le contrat servi', () => {
    assert.match(routes, /api: require\('\.\.\/lib\/contrat-api'\)\.API,/);
    assert.match(routes, /apiMin: require\('\.\.\/lib\/contrat-api'\)\.API_MIN,/);
    assert.ok(Number.isInteger(contrat.API) && contrat.API >= contrat.API_MIN && contrat.API_MIN >= 1);
});

test('l’app et le hub d’aujourd’hui sont compatibles', () => {
    const client = Number(/const API_CLIENT = (\d+);/.exec(hub)[1]);
    const hubMin = Number(/const API_HUB_MIN = (\d+);/.exec(hub)[1]);
    assert.strictEqual(ecart(client, hubMin)({ api: contrat.API, apiMin: contrat.API_MIN }), null);
});

test('un hub d’avant le contrat est lu comme contrat 1', () => {
    assert.strictEqual(ecart(1, 1)({ ok: true }), null);
    assert.strictEqual(ecart(2, 2)({ ok: true }), 'hub', 'une app qui exige le contrat 2 dit de mettre le PC à jour');
});

test('chaque écart désigne ce qu’il faut mettre à jour', () => {
    assert.strictEqual(ecart(1, 1)({ api: 3, apiMin: 2 }), 'app');
    assert.strictEqual(ecart(2, 2)({ api: 1, apiMin: 1 }), 'hub');
    assert.strictEqual(ecart(2, 1)({ api: 2, apiMin: 1 }), null);
});

test('un écart se signale sans bloquer l’app', () => {
    assert.match(hub, /if \(r\.ok && r\.ecart\) bandeauContrat\(r\.ecart, r\.version\);\n\s*if \(r\.ok\) return;/);
    assert.match(hub, /Mets l’app à jour/);
    assert.match(hub, /Mets Inko à jour sur ton ordinateur/);
});
