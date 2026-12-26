// EXT-11 : une source en panne ne fait plus attendre chaque appel.
'use strict';
process.env.SOURCE_PAUSE_SEUIL = '4';
process.env.SOURCE_PAUSE_MS = '200';
const test = require('node:test');
const assert = require('node:assert');

delete require.cache[require.resolve('../lib/source-health')];
const H = require('../lib/source-health');

const panne = () => Promise.reject(new Error('Command failed: curl -m 30 https://site.exemple — timed out'));

test('après 4 échecs d\'affilée, la source est au repos : refus immédiat, source non appelée', async () => {
    for (let i = 0; i < 4; i++) await assert.rejects(() => H.track('panne-a', panne));
    let appelee = false;
    const e = await H.track('panne-a', async () => { appelee = true; return {}; }).catch(x => x);
    assert.strictEqual(appelee, false, 'la source n’est pas sollicitée pendant le repos');
    assert.strictEqual(e.status, 503);
    assert.strictEqual(e.code, 'SOURCE_EN_PAUSE');
    assert.ok(e.retryAfter >= 1);
    assert.match(e.message, /panne-a/);
    assert.ok(!/curl|https?:/.test(e.message), 'aucun détail technique');
});

test('le test manuel n\'est jamais bloqué', async () => {
    let appelee = false;
    await H.track('panne-a', async () => { appelee = true; return {}; }, 'test', { forcer: true });
    assert.strictEqual(appelee, true);
});

test('passé le repos, un appel passe et un succès referme le disjoncteur', async () => {
    for (let i = 0; i < 4; i++) await assert.rejects(() => H.track('panne-b', panne));
    assert.ok(H.enPause('panne-b') > 0);
    await new Promise(r => setTimeout(r, 250));
    assert.strictEqual(H.enPause('panne-b'), 0);
    await H.track('panne-b', async () => ({ ok: true }));
    assert.strictEqual(H.enPause('panne-b'), 0);
    // et un nouvel échec isolé ne la remet pas au repos
    await assert.rejects(() => H.track('panne-b', panne));
    assert.strictEqual(H.enPause('panne-b'), 0);
});

test('une source saine n\'est jamais mise au repos', async () => {
    for (let i = 0; i < 10; i++) await H.track('saine', async () => ({}));
    assert.strictEqual(H.enPause('saine'), 0);
});

test('des liens périmés ne mettent pas la source au repos ; une liste introuvable, si', async () => {
    const absent = () => Promise.reject(new Error('Site source indisponible (HTTP 404)'));
    for (let i = 0; i < 6; i++) {
        const e = await H.track('perimes', absent, 'texte').catch(x => x);
        assert.strictEqual(e.status, 404, 'le lien est mort, le hub ne l’est pas');
    }
    assert.strictEqual(H.enPause('perimes'), 0);
    for (let i = 0; i < 4; i++) await assert.rejects(() => H.track('perimes', absent, 'recherche'));
    assert.ok(H.enPause('perimes') > 0);
});

test('une recherche que le site ne sait pas traiter ne met pas la source au repos', async () => {
    const refus = () => Promise.reject(Object.assign(new Error('essaie avec d’autres mots'), { status: 422, code: 'RECHERCHE_REFUSEE' }));
    for (let i = 0; i < 6; i++) await assert.rejects(() => H.track('refus', refus, 'recherche'), { status: 422 });
    for (let i = 0; i < 6; i++) H.recordFail('refus', { code: 'RECHERCHE_REFUSEE' });   // « Rechercher partout »
    assert.strictEqual(H.enPause('refus'), 0);
});

test('EXT-12 : la santé exposée dit combien de temps la source reste en pause', async () => {
    for (let i = 0; i < 4; i++) await assert.rejects(() => H.track('panne-c', panne));
    const s = H.snapshot().find(x => x.id === 'panne-c');
    assert.ok(s.pauseMs > 0 && s.pauseMs <= 200, String(s.pauseMs));
    assert.strictEqual(H.snapshot().find(x => x.id === 'saine').pauseMs, 0);
});

test('EXT-12 : la page Sources affiche la pause et ce que fait « Tester »', () => {
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'web', 'assets', 'js', 'sources.js'), 'utf8');
    assert.match(src, /h\.pauseMs > 0/);
    assert.match(src, /h\.pauseMs > 0\s*\? ` · nouvel essai dans/);
});
