// CNF-10 : le téléphone passe en https chez SON hub, et n'en revient pas.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const HUB = fs.readFileSync(path.join(__dirname, '../../../web/assets/js/hub.js'), 'utf8');
const A = 'a'.repeat(43), B = 'b'.repeat(43);

/** Le réseau : quelles adresses répondent, et avec quelle clé en https. */
function ouvrir({ garde = {}, hubs, annonces = [], greffon = true }) {
    const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/parametres.html', runScripts: 'outside-only' });
    const w = dom.window;
    for (const [k, v] of Object.entries(garde)) w.localStorage.setItem(k, v);
    const vu = { ancre: [], demandes: [] };
    let ancre = null;
    w.fetch = async (url, o) => {
        const u = new URL(url);
        vu.demandes.push(u.origin + u.pathname);
        const h = hubs[u.host];
        if (!h || (u.protocol === 'https:' && !(ancre && ancre.cle === h.vraie && ancre.hote === u.hostname))) throw new Error('refusé');
        const corps = u.pathname === '/api/devices/pair' ? { token: 'jeton', hubId: h.id, code: JSON.parse(o.body).code } : { ok: true, hubId: h.id, ...(h.vraie ? { cle: h.annonce || h.vraie } : {}) };
        return { ok: true, status: 200, json: async () => corps };
    };
    w.INKO_NATIF = {
        surReseau() {}, nomAppareil: async () => 'essai', decouvrirHubs: async () => ({ hubs: annonces }),
        ...(greffon ? { saitAncrer: () => true, ancrer: async (cle, hote) => { ancre = cle ? { cle, hote } : null; vu.ancre.push(ancre); return true; } } : {}),
    };
    w.eval(HUB);
    return { w, vu, garde: (k) => w.localStorage.getItem(k), dit: () => w.document.getElementById('hubEtat').textContent };
}
const attendre = async (vrai) => { for (let i = 0; i < 100; i++) { if (vrai()) return; await new Promise((ok) => setTimeout(ok, 10)); } assert.fail('jamais arrivé : ' + vrai); };

async function parQR(o, cle) {
    const x = ouvrir(o);
    x.w.INKO_changerHub();
    // La caméra n'existe pas ici : on rejoue ce qu'elle rend.
    x.w.BarcodeDetector = class { async detect() { return [{ rawValue: JSON.stringify({ v: 1, hub: 'http://10.0.0.5:8088', code: 'ABCD-2345', hubId: 'moi', cle }) }]; } };
    Object.defineProperty(x.w.navigator, 'mediaDevices', { value: { getUserMedia: async () => ({ getTracks: () => [] }) } });
    x.w.HTMLMediaElement.prototype.play = async () => {};
    x.w.requestAnimationFrame = (f) => x.w.setTimeout(f, 5);
    x.w.document.getElementById('hubScan').click();
    return x;
}

test('avec le QR, le code part chiffré et l’adresse retenue est en https', async () => {
    const x = await parQR({ hubs: { '10.0.0.5:8088': { id: 'moi', vraie: A } } }, A);
    await attendre(() => x.garde('inko_device_token'));
    assert.strictEqual(x.garde('inko_hub_url'), 'https://10.0.0.5:8088');
    assert.strictEqual(x.garde('inko_hub_cle'), A);
    assert.deepStrictEqual(x.vu.demandes.filter((d) => d.endsWith('/pair')), ['https://10.0.0.5:8088/api/devices/pair']);
});

test('une machine qui se fait passer pour le hub n’a ni code ni jeton', async () => {
    const x = await parQR({ hubs: { '10.0.0.5:8088': { id: 'moi', vraie: B, annonce: A } } }, A);
    await attendre(() => /pas celui du QR/.test(x.dit()));
    assert.ok(!x.vu.demandes.some((d) => d.endsWith('/pair')), 'le code n’est pas parti');
    assert.strictEqual(x.garde('inko_hub_url'), null);
    assert.strictEqual(x.vu.ancre.at(-1), null, 'la clé essayée est oubliée');
});

test('un hub plus ancien, sans clé, se lie en http comme avant', async () => {
    const x = await parQR({ hubs: { '10.0.0.5:8088': { id: 'moi' } } }, undefined);
    await attendre(() => x.garde('inko_device_token'));
    assert.strictEqual(x.garde('inko_hub_url'), 'http://10.0.0.5:8088');
    assert.strictEqual(x.garde('inko_hub_cle'), null);
});

const LIE = { inko_hub_url: 'http://10.0.0.5:8088', inko_hub_id: 'moi', inko_device_token: 'j' };

test('déjà lié : le passage se fait seul, et pas avec le hub d’un autre', async () => {
    const x = ouvrir({ garde: LIE, hubs: { '10.0.0.5:8088': { id: 'moi', vraie: A } } });
    await attendre(() => x.garde('inko_hub_url') === 'https://10.0.0.5:8088');
    const y = ouvrir({ garde: LIE, hubs: { '10.0.0.5:8088': { id: 'autre', vraie: A } } });
    await attendre(() => y.w.document.getElementById('inko-hub-config'));
    assert.strictEqual(y.garde('inko_hub_url'), LIE.inko_hub_url);
    const z = ouvrir({ garde: LIE, greffon: false, hubs: { '10.0.0.5:8088': { id: 'moi', vraie: A } } });
    await attendre(() => z.vu.demandes.length);
    await new Promise((ok) => setTimeout(ok, 30));
    assert.strictEqual(z.garde('inko_hub_url'), LIE.inko_hub_url, 'une application plus ancienne reste en http');
});

test('le hub déménage : il doit montrer sa clé, et le http n’est plus jamais repris', async () => {
    const garde = { ...LIE, inko_hub_url: 'https://10.0.0.5:8088', inko_hub_cle: A };
    const x = ouvrir({ garde, hubs: { '10.0.0.9:8088': { id: 'moi', vraie: A } }, annonces: [{ hubId: 'moi', url: 'http://10.0.0.9:8088' }] });
    await attendre(() => x.garde('inko_hub_url') === 'https://10.0.0.9:8088');
    const y = ouvrir({ garde, hubs: { '10.0.0.9:8088': { id: 'moi', vraie: B, annonce: A } }, annonces: [{ hubId: 'moi', url: 'http://10.0.0.9:8088' }] });
    await attendre(() => y.vu.ancre.length >= 2);
    assert.strictEqual(y.garde('inko_hub_url'), garde.inko_hub_url);
    assert.deepStrictEqual({ ...y.vu.ancre.at(-1) }, { cle: A, hote: '10.0.0.5' }, 'la clé revient à l’adresse connue');
});
