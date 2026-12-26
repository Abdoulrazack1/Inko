// ROM-15 : un roman lu par le moteur de voix du hub. Vrai hub, faux Kokoro qui
// rend de vrais sons, muets et courts ; la voix de l'appareil est simulée.
const { test, expect } = require('@playwright/test');
const http = require('http');
const { passerPremierLancement } = require('../helpers/e2e');
const { bloquantes } = require('../helpers/axe');
test.use({ serviceWorkers: 'block', locale: 'fr-FR', launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] } });

const ID = 'voix-hub-e2e';
const PHRASE = (n) => `La phrase numéro ${n} traverse la vallée sans se presser, et le vent la suit jusqu’au bout du chemin de pierre.`;
const TEXTES = { 'vh-c1': `<p>${PHRASE(1)} ${PHRASE(2)}</p><p>${PHRASE(3)}</p>`, 'vh-c2': `<p>${PHRASE(4)}</p>` };

/** Un son muet de `ms` millisecondes. */
function son(ms) {
    const n = 8 * ms, b = Buffer.alloc(44 + n, 128);
    b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
    b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34);
    b.write('data', 36); b.writeUInt32LE(n, 40);
    return b;
}
const kokoro = { dits: /** @type {string[]} */ ([]), panne: false, duree: 300, srv: null, url: '' };
test.beforeAll(async () => {
    kokoro.srv = http.createServer((req, res) => {
        let corps = '';
        req.on('data', (d) => { corps += d; });
        req.on('end', () => {
            if (req.url === '/v1/audio/voices') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ voices: [{ id: 'ff_siwis', name: 'ff_siwis' }, { id: 'af_heart', name: 'af_heart' }] })); return; }
            if (req.url !== '/v1/audio/speech' || kokoro.panne) { res.writeHead(req.url === '/v1/models' ? 404 : 500); res.end(); return; }
            kokoro.dits.push(JSON.parse(corps).input);
            res.writeHead(200, { 'content-type': 'audio/wav' }); res.end(son(kokoro.duree));
        });
    });
    await new Promise((f) => kokoro.srv.listen(0, '127.0.0.1', () => f(null)));
    kokoro.url = `http://127.0.0.1:${kokoro.srv.address().port}`;
});
test.afterAll(() => new Promise((f) => { kokoro.srv.closeAllConnections?.(); kokoro.srv.close(() => f()); }));

const APPAREIL = () => {
    window.__dits = [];
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { speaking: false, getVoices: () => [{ voiceURI: 'fr-a', name: 'Amélie', lang: 'fr-FR', localService: true }], cancel() {}, pause() {}, resume() {}, speak(u) { window.__dits.push(u.text); }, addEventListener() {} } });
    window.SpeechSynthesisUtterance = /** @type {any} */ (class { constructor(t) { this.text = t; } });
};
async function ouvrir(page) {
    await page.route(new RegExp(`/mangas/${ID}(\\?|$)`), (r) => r.fulfill({ json: { id: ID, title: 'Roman', genres: [], authors: [], cover: '', status: 'ongoing', langs: ['fr'] } }));
    await page.route(new RegExp(`/mangas/${ID}/chapters`), (r) => r.fulfill({ json: { results: [1, 2].map((n) => ({ id: `vh-c${n}`, chapter: String(n), title: `Chapitre ${n}` })), total: 2 } }));
    await page.route(/\/chapters\/vh-c\d\/text/, (r) => { const id = r.request().url().match(/vh-c\d/)[0]; return r.fulfill({ json: { title: `Chapitre ${id.slice(-1)}`, content: TEXTES[id] } }); });
    await page.goto(`/lecture.html?manga=${ID}&chapter=vh-c1&source=novelbin`);
    await expect(page.locator('#novelContent')).toContainText('numéro 3');
}
const dite = (page) => page.evaluate(() => { const h = /** @type {any} */ (CSS).highlights?.get('inko-voix'); return h ? [...h][0].toString() : ''; });

test('relier un moteur de voix, choisir sa voix, l’écouter jusqu’au chapitre suivant, puis sans réseau', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.addInitScript(APPAREIL);
    try {
        await page.goto('/parametres.html#cardMoteurs');
        await page.locator('#cardMoteurs').getByRole('button', { name: 'Relier : Voix naturelles' }).click();
        const feuille = page.locator('.mh-feuille');
        await feuille.getByLabel('Adresse').fill(kokoro.url);
        await feuille.getByRole('button', { name: 'Relier' }).click();
        await expect(page.locator('#cardMoteurs')).toContainText('2 voix : français, anglais');

        kokoro.dits = []; kokoro.duree = 5000;
        await ouvrir(page);
        await page.locator('#btnNovelTTS').click();
        await expect.poll(() => page.evaluate(() => window.__dits.at(-1))).toBe('Chapitre 1');
        const barre = page.getByRole('region', { name: 'Lecture audio' });
        await barre.getByRole('button', { name: 'Voix, vitesse et minuterie' }).click();
        await expect(barre.locator('optgroup')).toHaveCount(2);
        await barre.getByLabel('Voix', { exact: true }).selectOption({ label: 'Siwis' });
        // Le hub parle à la place de l'appareil, prépare la suite, et la hauteur ne se règle plus.
        await expect.poll(() => kokoro.dits.length).toBeGreaterThanOrEqual(4);
        // Les premières phrases partent ensemble : leur ordre d'arrivée ne dit rien.
        expect(kokoro.dits.slice(0, 4)).toContain('Chapitre 1');
        await expect(barre.getByRole('group', { name: 'Hauteur de la voix' })).toHaveCount(0);
        await expect(barre.getByLabel('Voix', { exact: true })).toBeFocused();
        const a11y = await bloquantes(page);
        expect(a11y.nombre, a11y.rapport).toBe(0);

        // La phrase dite se montre, le paragraphe suivant aussi.
        await barre.getByRole('button', { name: 'Paragraphe suivant' }).click();
        await expect.poll(() => dite(page)).toContain(PHRASE(1));
        expect(await dite(page)).not.toContain('numéro 2');
        await expect(page.locator('.tts-reading')).toContainText('numéro 1');

        // Garder l'audio du chapitre : chaque phrase une fois, celles déjà faites comprises.
        await barre.getByRole('button', { name: 'Garder l’audio de ce chapitre' }).click();
        await expect(barre.getByRole('button', { name: 'Audio gardé sur cet appareil' })).toBeDisabled();
        expect(kokoro.dits.filter((t) => t.includes('numéro 3'))).toHaveLength(1);

        // Sans réseau : le chapitre gardé se réécoute.
        await barre.getByRole('button', { name: 'Arrêter la lecture audio' }).click();
        await page.route(/\/api\/(voix|moteurs)$/, (r) => r.abort());
        await page.reload();
        await expect(page.locator('#novelContent')).toContainText('numéro 3');
        await page.evaluate(() => { localStorage.removeItem('inko_tts_reprise'); scrollTo(0, 0); });
        await page.locator('#btnNovelTTS').click();
        await expect(page.locator('.tts-reading')).toHaveText('Chapitre 1');
        await barre.getByRole('button', { name: 'Paragraphe suivant' }).click();
        await expect.poll(() => dite(page)).toContain(PHRASE(1));
        expect(await page.evaluate(() => window.__dits)).toEqual([]);
        await page.unroute(/\/api\/(voix|moteurs)$/);

        // Des sons courts : la voix passe seule au chapitre suivant.
        kokoro.duree = 120;
        await page.evaluate(() => { indexedDB.deleteDatabase('inko-voix'); });
        await page.evaluate(() => window.API.moteurs.retirer('voix'));
        await page.evaluate((url) => window.API.moteurs.regler('voix', { url }), kokoro.url);
        await page.reload();
        await expect(page.locator('#novelContent')).toContainText('numéro 3');
        await page.locator('#btnNovelTTS').click();
        await expect(page.locator('#novelContent')).toContainText('numéro 4', { timeout: 15000 });
        await expect(barre).toHaveCount(0, { timeout: 15000 });

        // Le moteur tombe : l'appareil continue là où l'on en était.
        kokoro.duree = 5000;
        await page.evaluate(() => window.API.moteurs.retirer('voix'));
        await page.evaluate((url) => window.API.moteurs.regler('voix', { url }), kokoro.url);
        await page.goto(`/lecture.html?manga=${ID}&chapter=vh-c1&source=novelbin`);
        await expect(page.locator('#novelContent')).toContainText('numéro 3');
        await page.evaluate(() => localStorage.removeItem('inko_tts_reprise'));
        kokoro.panne = true;
        await page.locator('#btnNovelTTS').click();
        await expect(page.getByText('Le hub ne répond pas : une voix de cet appareil continue')).toBeVisible();
        await expect.poll(() => page.evaluate(() => window.__dits.at(-1))).toBe('Chapitre 1');
    } finally {
        kokoro.panne = false;
        await page.evaluate(() => window.API.moteurs.retirer('voix')).catch(() => {});
    }
});
