// DEC-12 : reconnaître une image dans une autre — entière, réduite, entourée, ou en morceau.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const window = {};
new Function('window', 'performance', fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'empreinte-image.js'), 'utf8'))(window, performance);
const { vignette, rogner, chercher } = window.MHEmpreinte;

// ── De petits dessins, toujours les mêmes ────────────────────
function hasard(graine) { let n = graine * 2654435761 % 4294967296; return () => { n = (n * 1664525 + 1013904223) % 4294967296; return n / 4294967296; }; }
function planche(graine, l = 240, h = 340) {
    const a = hasard(graine + 1), g = new Uint8Array(l * h).fill(255);
    for (let k = 0; k < 26; k++) {
        const cx = a() * l, cy = a() * h, r = 8 + a() * 46, gris = [0, 30, 90, 150, 210, 255][Math.floor(a() * 6)], rond = a() < 0.5;
        for (let y = Math.max(0, Math.floor(cy - r)); y < Math.min(h, cy + r); y++) for (let x = Math.max(0, Math.floor(cx - r)); x < Math.min(l, cx + r); x++) {
            if (!rond || (x - cx) ** 2 + (y - cy) ** 2 < r * r) g[y * l + x] = gris;
        }
    }
    return { g, l, h };
}
const morceau = ({ g, l }, x, y, w, H) => { const o = new Uint8Array(w * H); for (let j = 0; j < H; j++) for (let i = 0; i < w; i++) o[j * w + i] = g[(y + j) * l + x + i]; return { g: o, l: w, h: H }; };
/** L'image `im` réduite de `k`, posée en (x, y) sur un fond uni. */
function dans(im, k, L, H, x, y, fond) {
    const g = new Uint8Array(L * H).fill(fond);
    for (let j = 0; j < im.h * k; j++) for (let i = 0; i < im.l * k; i++) g[(y + j) * L + x + i] = im.g[Math.floor(j / k) * im.l + Math.floor(i / k)];
    return { g, l: L, h: H };
}
/** @param {{g:Uint8Array,l:number,h:number}} im bruit et lumière, comme une photo d'écran */
const abimer = (im, graine) => { const a = hasard(graine); return { ...im, g: im.g.map((n) => Math.max(0, Math.min(255, n * 0.8 + 14 + (a() - 0.5) * 24))) }; };

const BANQUE = Array.from({ length: 60 }, (_, i) => ({ id: i, ...vignette(planche(i)) }));
const premier = async (im, banque = BANQUE) => (await chercher(im, banque))[0];

test('la même image, plus sombre et bruitée, est reconnue sans hésiter', async () => {
    const r = await premier(abimer(planche(7), 3));
    assert.equal(r?.item.id, 7);
    assert.ok(r.sur, `score ${r.score}`);
});

test('dans une capture de téléphone, l’endroit trouvé est le bon', async () => {
    const r = await premier(abimer(dans(planche(12), 0.6, 200, 420, 28, 90, 12), 5));
    assert.equal(r?.item.id, 12);
    const { x, y, l, h } = r.zone;
    for (const [vu, vrai] of [[x, 28 / 200], [y, 90 / 420], [l, 144 / 200], [h, 204 / 420]]) assert.ok(Math.abs(vu - vrai) < 0.05, JSON.stringify(r.zone));
});

test('un morceau de planche mène à la planche entière', async () => {
    const r = await premier(abimer(morceau(planche(33), 40, 70, 150, 190), 9));
    assert.equal(r?.item.id, 33);
});

test('une longue bande se retrouve à partir d’un écran', async () => {
    const bande = planche(501, 200, 1000);
    const a = hasard(77);
    for (let k = 0; k < 90; k++) { const x = Math.floor(a() * 170), y = Math.floor(a() * 960), c = a() < 0.5 ? 20 : 170; for (let j = 0; j < 34; j++) for (let i = 0; i < 28; i++) bande.g[(y + j) * 200 + x + i] = c; }
    const banque = [...BANQUE, { id: 'bande', ...vignette(bande) }];
    assert.equal((await premier(abimer(morceau(bande, 0, 420, 200, 360), 4), banque))?.item.id, 'bande');
});

test('une image inconnue n’est jamais « trouvée »', async () => {
    for (const n of [900, 901, 902, 903]) assert.ok(!(await premier(abimer(planche(n), n)))?.sur, `dessin ${n}`);
});

test('les bandes noires sont ôtées, une image unie ne donne pas de vignette', () => {
    assert.deepEqual(rogner(dans(planche(2), 0.5, 200, 300, 40, 60, 0)), { x: 40, y: 60, l: 120, h: 170 });
    assert.equal(vignette({ g: new Uint8Array(200 * 300).fill(240), l: 200, h: 300 }), null);
});

test('une recherche arrêtée ne rend rien', async () => {
    const c = new AbortController();
    c.abort();
    assert.deepEqual(await chercher(planche(7), BANQUE, { arret: c.signal }), []);
});
