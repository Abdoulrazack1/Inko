// HUB-08 — prévenir avant que le disque du hub soit plein.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const disque = require('../lib/espace-disque');

const GO = disque.GO;

test('seuil : 2 Go ou 5 % par défaut, réglable, valeurs absurdes ignorées', () => {
    assert.deepStrictEqual(disque.seuil({ go: undefined, pourcent: undefined }), { go: 2, pourcent: 5 });
    assert.deepStrictEqual(disque.seuil({ go: '10', pourcent: '1.5' }), { go: 10, pourcent: 1.5 });
    assert.deepStrictEqual(disque.seuil({ go: '-1', pourcent: '150' }), { go: 2, pourcent: 5 });
    assert.deepStrictEqual(disque.seuil({ go: 'beaucoup', pourcent: '' }), { go: 2, pourcent: 5 });
});

test('enAlerte : l’un ou l’autre seuil suffit', () => {
    const s = { go: 2, pourcent: 5 };
    assert.strictEqual(disque.enAlerte(1 * GO, 16 * GO, s), true);        // moins de 2 Go
    assert.strictEqual(disque.enAlerte(100 * GO, 8000 * GO, s), true);    // 1,25 % d'un gros disque
    assert.strictEqual(disque.enAlerte(3 * GO, 16 * GO, s), false);
    assert.strictEqual(disque.enAlerte(0, 0, s), false);                  // mesure absente : pas d'alerte inventée
});

test('mesurer : un vrai dossier, et un dossier pas encore créé se mesure sur son parent', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-disque-'));
    try {
        const m = await disque.mesurer(tmp);
        assert.ok(m.total > 0 && m.libre >= 0 && m.libre <= m.total);
        const absent = await disque.mesurer(path.join(tmp, 'pas', 'encore'));
        assert.strictEqual(absent.total, m.total);
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('emplacements : la place s’ajoute aux dossiers, MySQL reste tel quel', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-disque-'));
    try {
        const lister = () => [{ cle: 'base', serveur: '127.0.0.1:3306', nom: 'inko' }, { cle: 'sauvegardes', chemin: tmp, existe: true }];
        const [base, sauv] = await disque.emplacements(lister, { go: 0, pourcent: 0 });
        assert.deepStrictEqual(base, { cle: 'base', serveur: '127.0.0.1:3306', nom: 'inko' });
        assert.ok(sauv.total > 0);
        assert.strictEqual(sauv.alerte, false);
        const [, plein] = await disque.emplacements(lister, { go: 1e9, pourcent: 0 });
        assert.strictEqual(plein.alerte, true);
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('surveiller : une notification par administrateur, puis plus rien pendant 24 h', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-disque-'));
    const avant = process.env.DISQUE_ALERTE_GO;
    process.env.DISQUE_ALERTE_GO = '1000000';   // n'importe quel disque est « plein »
    try {
        const reglages = new Map();
        const pool = {
            async query(sql, p) {
                if (/^SELECT v FROM app_settings/.test(sql)) return [[reglages.has(p[0]) ? { v: reglages.get(p[0]) } : undefined]];
                if (/FROM users/.test(sql)) return [[{ id: 1 }, { id: 7 }]];
                if (/^INSERT INTO app_settings/.test(sql)) { reglages.set(p[0], p[1]); return [{}]; }
                throw new Error('requête inattendue : ' + sql);
            },
        };
        const envois = [];
        const notifier = async (id, n) => { envois.push([id, n]); };
        const lister = () => [{ cle: 'imports', chemin: tmp, existe: true }];
        const t0 = 1_800_000_000_000;
        assert.deepStrictEqual(await disque.surveiller({ pool, notifier, lister, maintenant: t0 }), { alerte: true, notifie: 2 });
        assert.deepStrictEqual(envois.map(([id]) => id), [1, 7]);
        assert.strictEqual(envois[0][1].type, 'disque_plein');
        assert.match(envois[0][1].body, /^Il reste [\d\s,]+ Go\./);
        assert.strictEqual(envois[0][1].link, '/parametres.html#emplacementsCard');
        assert.deepStrictEqual(await disque.surveiller({ pool, notifier, lister, maintenant: t0 + 3600e3 }), { alerte: true, notifie: 0 });
        assert.deepStrictEqual(await disque.surveiller({ pool, notifier, lister, maintenant: t0 + 25 * 3600e3 }), { alerte: true, notifie: 2 });
        process.env.DISQUE_ALERTE_GO = '0';
        process.env.DISQUE_ALERTE_POURCENT = '0';
        assert.deepStrictEqual(await disque.surveiller({ pool, notifier, lister, maintenant: t0 + 50 * 3600e3 }), { alerte: false });
    } finally {
        if (avant === undefined) delete process.env.DISQUE_ALERTE_GO; else process.env.DISQUE_ALERTE_GO = avant;
        delete process.env.DISQUE_ALERTE_POURCENT;
        fs.rmSync(tmp, { recursive: true, force: true });
    }
});
