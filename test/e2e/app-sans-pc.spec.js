// ============================================================
// test/e2e/app-sans-pc.spec.js — l'application du téléphone, sans ordinateur
// ------------------------------------------------------------
// Le paquet de l'APK, tel qu'il part, dans un vrai navigateur : le pont Android
// est imité (il DÉCODE lui-même le JSON, comme CapacitorHttp), et le seul site
// qui réponde est une fausse Wikisource. Deux choses à prouver :
//
//   · les treize sources du paquet sont là, et un livre s'ouvre jusqu'au texte ;
//   · aucune page ne parle d'un serveur en panne à quelqu'un qui n'en a pas,
//     ne réclame un fichier absent du paquet, ni ne déborde.
// ============================================================
'use strict';
const { test, expect } = require('@playwright/test');
const { execFileSync } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');

const RACINE = path.join(__dirname, '..', '..');
const PAQUET = path.join(RACINE, 'mobile', 'www');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };
let serveur, base, pages = [];

test.beforeAll(async () => {
    execFileSync(process.execPath, ['scripts/mobile/build-mobile-www.js'], { cwd: RACINE, stdio: 'ignore' });
    // Lu une fois pour toutes : une autre construction peut vider le dossier pendant l'essai.
    const fichiers = new Map(fs.readdirSync(PAQUET, { recursive: true, withFileTypes: true }).filter((f) => f.isFile())
        .map((f) => path.join(f.parentPath, f.name)).map((f) => ['/' + path.relative(PAQUET, f).replace(/\\/g, '/'), fs.readFileSync(f)]));
    pages = [...fichiers.keys()].map((f) => f.slice(1)).filter((f) => !f.includes('/'));
    serveur = http.createServer((q, r) => {
        const u = new URL(q.url, 'http://x').pathname;
        if (!fichiers.has(u)) { r.writeHead(404); r.end(); return; }
        r.writeHead(200, { 'content-type': TYPES[path.extname(u)] || 'application/octet-stream' });
        r.end(fichiers.get(u));
    });
    await new Promise((ok) => { serveur.listen(0, '127.0.0.1', () => ok()); });
    base = `http://localhost:${serveur.address().port}`;
});
test.afterAll(() => new Promise((ok) => { serveur.close(() => ok()); }));

/** Le pont Android et la fausse bibliothèque. Tout autre site est injoignable. */
function pont() {
    localStorage.setItem('inko_autonome_vu', '1');
    localStorage.setItem('mh_eula_v2', JSON.stringify({ acceptedAt: Date.now(), version: 1 }));
    const candide = { pageid: 11, title: 'Candide', categories: [{ title: 'Catégorie:Bon pour export' }], terms: { description: ['conte de Voltaire'] } };
    const repondre = (u) => (u.searchParams.get('action') === 'parse'
        ? { parse: { pageid: 11, title: 'Candide', text: '<div class="mw-parser-output"><p>Il y avait en Westphalie un <b>jeune garçon</b>.</p><!-- note --></div>' } }
        : { query: { pages: [candide], mostviewed: [{ title: 'Candide' }], categorymembers: [candide], allpages: [], searchinfo: { totalhits: 1 } } });
    window.Capacitor = { isNativePlatform: () => false, Plugins: { CapacitorHttp: { request: async ({ url }) => {
        const u = new URL(url);
        if (u.hostname !== 'fr.wikisource.org') throw new Error('Unable to resolve host "' + u.hostname + '"');
        return { status: 200, headers: { 'Content-Type': 'application/json' }, data: repondre(u) };
    } } } };
}
async function ouvrir(browser) {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
    await ctx.addInitScript(pont);
    return ctx;
}

test('les sources du paquet sont toutes là, et un livre se lit jusqu’au texte', async ({ browser }) => {
    const ctx = await ouvrir(browser), page = await ctx.newPage();
    await page.goto(`${base}/sources.html`);
    const attendues = Object.keys(JSON.parse(fs.readFileSync(path.join(RACINE, 'extensions-community', 'hashes.json'), 'utf8')));
    const vues = await page.evaluate(async () => (await window.API.sources.list()).map((s) => [s.id, s.type]));
    expect(vues.map(([id]) => id).sort()).toEqual([...attendues].sort());
    expect(new Set(vues.map(([, t]) => t)).size).toBeGreaterThan(1);
    await expect(page.locator('#main')).toContainText('Royal Road');

    await page.goto(`${base}/catalogue.html?source=wikisource`);
    await page.evaluate(() => { window.API.sources.current = 'wikisource'; });
    await page.goto(`${base}/catalogue.html`);
    await expect(page.locator('#main')).toContainText('Candide');
    await page.goto(`${base}/serie.html?id=11&source=wikisource`);
    await page.locator('a[href*="lecture.html"]').first().click();
    await expect(page.locator('#novelContent')).toContainText('Il y avait en Westphalie un jeune garçon.');
    await ctx.close();
});

test('aucune page ne parle d’un serveur en panne, ne réclame un fichier absent, ni ne déborde', async ({ browser }) => {
    test.setTimeout(90000);
    const ctx = await ouvrir(browser);
    // Leurs exemples montrent exprès une erreur, ou elles existent pour dire que le réseau manque.
    const file = pages.filter((f) => f.endsWith('.html') && !['systeme.html', 'offline.html'].includes(f));
    const constats = [];
    await Promise.all([1, 2, 3].map(async () => {
        while (file.length) {
            const nom = file.shift(), page = await ctx.newPage();
            page.on('pageerror', (e) => constats.push(`${nom} : ${e.message}`));
            page.on('response', (r) => { if (r.url().startsWith(base) && r.status() >= 400) constats.push(`${nom} : absent du paquet ${r.url().slice(base.length)}`); });
            await page.goto(`${base}/${nom}`);
            await page.waitForTimeout(900);
            const vu = await page.evaluate(() => ({ texte: document.body.innerText, large: document.documentElement.scrollWidth - window.innerWidth }));
            const mauvais = /Impossible de joindre le serveur|Le serveur a rencontré|\[object |Failed to fetch|is not valid JSON/.exec(vu.texte);
            if (mauvais) constats.push(`${nom} : « ${mauvais[0]} »`);
            if (vu.large > 0) constats.push(`${nom} : déborde de ${vu.large} px`);
            await page.close();
        }
    }));
    expect(constats).toEqual([]);
    await ctx.close();
});

test('une page qui demande un PC le dit, et mène à l’écran qui le connecte', async ({ browser }) => {
    const ctx = await ouvrir(browser), page = await ctx.newPage();
    for (const nom of ['clubs', 'profils', 'reference-api']) {
        await page.goto(`${base}/${nom}.html`);
        await expect(page.getByText('Il faut un PC connecté')).toBeVisible();
    }
    await page.getByRole('link', { name: 'Connecter un PC' }).click();
    await expect(page.locator('#cardTonPc')).toBeInViewport();
    await ctx.close();
});
