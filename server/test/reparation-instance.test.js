// HUB-06 : « Vérifier et réparer » ne fait que des gestes sans risque.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { verifierEtReparer, causeSource } = require('../lib/reparation-instance');

const JOUR = 86400000, MAINTENANT = Date.parse('2026-12-14T12:00:00Z');
function monde({ abimees = [], copies = [], sante = [], test = async () => ({}) } = {}) {
    const fait = [];
    return { fait, deps: {
        integrite: { verifier: async () => ({ abimees }) },
        sauvegarde: { listerSauvegardes: () => copies, runBackup: async () => { fait.push('copie'); return { accounts: 2 }; } },
        couvertures: { lancerPasse: async () => { fait.push('couvertures'); throw new Error('AniList muet'); } },
        extensions: { manifest: () => [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], get: (id) => ({ id }) },
        sante: { SEUIL_PAUSE: 4, snapshot: () => sante, test },
    } };
}
const lancer = async (o) => { const m = monde(o); const r = await verifierEtReparer(m.deps, { maintenant: MAINTENANT, attente: 30 }); return { fait: m.fait, ...Object.fromEntries(r.map((e) => [e.id, e])) }; };

test('la sauvegarde manquante est faite, la récente respectée', async () => {
    assert.equal((await lancer()).sauvegarde.etat, 'repare');
    const recente = await lancer({ copies: [{ at: new Date(MAINTENANT - JOUR) }] });
    assert.equal(recente.sauvegarde.etat, 'ok');
    assert.ok(!recente.fait.includes('copie'));
    // Un instantané « avant retrait » n'est pas la sauvegarde du jour.
    assert.equal((await lancer({ copies: [{ at: new Date(MAINTENANT), avant: 'retrait' }] })).sauvegarde.etat, 'repare');
});

test('une base abîmée n’écrase pas la dernière bonne copie', async () => {
    const r = await lancer({ abimees: [{ table: 'lists', message: 'x' }] });
    assert.deepEqual(r.base.tables, ['lists']);
    assert.equal(r.sauvegarde.raison, 'base');
    assert.ok(!r.fait.includes('copie'));
});

test('seules les sources en panne sont réessayées, et une muette n’attend pas', async () => {
    const r = await lancer({
        sante: [{ id: 'a', streak: 5 }, { id: 'b', streak: 6 }, { id: 'partie', streak: 9 }, { id: 'c', streak: 0 }],
        test: ({ id }) => (id === 'a' ? Promise.resolve({}) : new Promise(() => {})),
    });
    assert.deepEqual(r.sources, { id: 'sources', etat: 'attention', revenues: ['A'], muettes: [{ nom: 'B', cause: 'lenteur' }] });
});

test('la cause d’une panne de source', () => {
    assert.equal(causeSource({ code: 'CERT_HAS_EXPIRED' }), 'certificat');
    assert.equal(causeSource(new Error('getaddrinfo ENOTFOUND x')), 'domaine');
    assert.equal(causeSource(new Error('HTTP 429')), 'limite');
    assert.equal(causeSource(new Error('Page illisible')), 'panne');
});
