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
const JSZip = require('../../web/assets/vendor/jszip.min.js');
const { tar, planches } = require('../helpers/archives');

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
    for (const c of ['inko_autonome_vu', 'inko_tour_done', 'inko_consent']) localStorage.setItem(c, '1');
    localStorage.setItem('mh_eula_v2', JSON.stringify({ acceptedAt: Date.now(), version: 1 }));
    const candide = { pageid: 11, title: 'Candide', categories: [{ title: 'Catégorie:Bon pour export' }], terms: { description: ['conte de Voltaire'] } };
    const repondre = (u) => (u.searchParams.get('action') === 'parse'
        ? { parse: { pageid: 11, title: 'Candide', text: '<div class="mw-parser-output"><p>Il y avait en Westphalie un <b>jeune garçon</b>.</p><!-- note --></div>' } }
        : { query: { pages: [candide], mostviewed: [{ title: 'Candide' }], categorymembers: [candide], allpages: [], searchinfo: { totalhits: 1 } } });
    const oeuvre = (id, titre) => ({ id, type: 'MANGA', title: { romaji: titre }, genres: ['Drama'], averageScore: 82, startDate: { year: 2026, month: 11, day: 2 }, coverImage: {} });
    const anilist = (q) => (q.includes('TRENDING') ? { montent: { media: [1, 2, 3, 4].map((n) => oeuvre(n, 'Tendance ' + n)) }, nouvelles: { media: [oeuvre(9, 'Toute neuve')] } }
        : q.includes('MediaSeason') ? { Page: { media: [{ id: 50, format: 'TV', relations: { edges: [{ relationType: 'SOURCE', node: oeuvre(51, 'Adaptée') }] } }] } }
            : { Media: { id: 60, title: { romaji: 'Candide' }, coverImage: {}, recommendations: { nodes: [{ mediaRecommendation: { id: 61, title: { romaji: 'Zadig' }, coverImage: {} } }] } } });
    // Un faux MangaUpdates : ce qu'on lui envoie se relit dans `muTrace`.
    const mangaupdates = (methode, chemin, corps, entetes) => {
        const rendre = (status, x) => ({ status, headers: { 'Content-Type': 'application/json' }, data: x });
        if (chemin === '/account/login') return corps.password === 'bon' ? rendre(200, { context: { session_token: 'jeton-mu', uid: 42 } }) : rendre(401, {});
        if (chemin === '/series/search') return rendre(200, { results: [{ record: { series_id: 77, title: 'Candide', year: 1759 } }] });
        if (entetes.Authorization !== 'Bearer jeton-mu') return rendre(401, {});
        const fiche = JSON.parse(localStorage.getItem('muFiche') || 'null');
        if (methode === 'GET' && chemin === '/lists/series/77') return fiche ? rendre(200, fiche) : rendre(404, {});
        if (methode === 'POST' && chemin.startsWith('/lists/series')) { localStorage.setItem('muFiche', JSON.stringify(corps[0])); return rendre(200, {}); }
        return rendre(404, {});
    };
    let recu = '';
    window.Capacitor = { isNativePlatform: () => false, convertFileSrc: () => URL.createObjectURL(new Blob([recu])), Plugins: { Filesystem: {
        downloadFile: async ({ url }) => { recu = url.endsWith('/fable') ? '%PDF-1.4\n1 0 obj << >> endobj' : '<html>une page</html>'; }, getUri: async () => ({ uri: 'file:///cache/x' }), deleteFile: async () => { recu = ''; }, addListener: async () => ({ remove() {} }),
    }, CapacitorHttp: { request: async ({ url, data, method, headers }) => {
        const u = new URL(url);
        if (u.hostname === 'covers.openlibrary.org') return { status: 200, headers: {}, data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==' };
        if (u.hostname === 'openlibrary.org') return { status: 200, headers: {}, data: u.pathname.startsWith('/works/') ? { description: 'Des animaux qui parlent.' } : { docs: [{ key: '/works/OL1W', title: 'Fables', author_name: ['Jean de La Fontaine'], first_publish_year: 1668, cover_i: 7 }] } };
        if (u.hostname === 'myanimelist.net') return { status: 200, headers: {}, data: { access_token: 'jeton-mal', refresh_token: 'r', expires_in: 99999 } };
        if (u.hostname === 'api.myanimelist.net') return { status: 200, headers: {}, data: { id: 5, name: 'Lina' } };
        if (u.hostname === 'livres.test') return { status: 200, headers: { 'Content-Disposition': u.pathname === '/fable' ? 'attachment; filename="Les fables.pdf"' : '' }, data: '' };
        if (u.hostname === 'ntfy.sh') { localStorage.setItem('ntfyRecu', data); return { status: u.pathname === '/refuse' ? 403 : 200, headers: {}, data: '{}' }; }
        if (u.hostname === 'ko.test') {
            if (headers['x-auth-user'] !== 'nora') return { status: 401, headers: {}, data: { code: 2001 } };
            if (method === 'PUT') { localStorage.setItem('koRecu', JSON.stringify(data)); return { status: 200, headers: {}, data: { document: data.document } }; }
            return { status: 200, headers: {}, data: u.pathname === '/users/auth' ? { authorized: 'OK' } : { progress: '/body/DocFragment[2]/body/p[1]', percentage: 0.33, device: 'Kobo de Nora', device_id: 'K', timestamp: Math.floor(Date.now() / 1000) + 5 } };
        }
        if (u.hostname === 'pc-de-nora.test') {
            if (localStorage.getItem('noraEteinte')) throw new Error('timeout');
            return { status: 200, headers: {}, data: { id: 12, name: 'À lire cet été', description: 'Trois contes courts.', owner: 'Nora', aMoi: false, suivie: null, abonnes: 0, items: [{ id: '11', source: 'wikisource', title: 'Candide', cover: null }, { id: '12', source: 'wikisource', title: 'Zadig', cover: null }] } };
        }
        if (u.hostname === 'api.mangaupdates.com') return mangaupdates(method, u.pathname.slice(3), data, headers);
        if (u.hostname === 'graphql.anilist.co') return { status: 200, headers: {}, data: { data: anilist(data.query) } };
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

test('un livre, un CBT et un CB7 importés se retrouvent dans « Mes fichiers », et un fichier abîmé est refusé', async ({ browser }) => {
    test.setTimeout(60000);
    const ctx = await ouvrir(browser), page = await ctx.newPage();
    await page.goto(`${base}/import.html`);
    const zip = new JSZip();
    zip.file('mimetype', 'application/epub+zip');
    zip.file('META-INF/container.xml', '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="c.opf"/></rootfiles></container>');
    zip.file('c.opf', '<package xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Carnet du phare</dc:title></metadata><manifest><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/></spine></package>');
    zip.file('a.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml"><body><p>La mer était haute.</p></body></html>');
    const epub = await zip.generateAsync({ type: 'nodebuffer' });
    await page.locator('#imFile').setInputFiles([
        { name: 'phare.epub', mimeType: 'application/epub+zip', buffer: epub },
        { name: 'voilier.cbt', mimeType: 'application/x-cbt', buffer: tar(planches()) },
        { name: 'essai.cb7', mimeType: 'application/x-cb7', buffer: fs.readFileSync(path.join(RACINE, 'test', 'fixtures', 'archives', 'essai.cb7')) },
        { name: 'coupe.epub', mimeType: 'application/epub+zip', buffer: epub.subarray(0, 200) },
        { name: 'casse.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\nrien de lisible') },
    ]);
    await expect(page.locator('.im-q-item.encours, .im-q-item.attente')).toHaveCount(0, { timeout: 30000 });
    await expect(page.locator('.im-q-item.echec')).toHaveCount(2);
    for (const i of [0, 1]) await expect(page.locator('.im-q-item.echec').nth(i)).toContainText('Fichier abîmé ou incomplet');
    await page.reload();
    await expect(page.locator('#main')).toContainText('Carnet du phare');
    await expect(page.locator('#main')).toContainText('2 tomes');   // rangés sous leur série
    expect(await page.evaluate(async () => (await window.API.local.list()).items.map((f) => f.type).sort())).toEqual(['cbz', 'cbz', 'epub']);
    await ctx.close();
});

test('un livre s’importe depuis son adresse, une page web est refusée', async ({ browser }) => {
    const ctx = await ouvrir(browser), page = await ctx.newPage();
    await page.goto(`${base}/import.html`);
    await page.getByRole('button', { name: 'Une adresse' }).click();
    for (const chemin of ['page', 'fable']) {
        await page.locator('#imLien').fill('https://livres.test/' + chemin);
        await page.getByRole('button', { name: 'Importer', exact: true }).click();
        if (chemin === 'page') await expect(page.locator('.im-q-item.echec')).toContainText('ne mène pas à un livre');
        else await expect(page.locator('.im-q-item.ok')).toContainText('Les fables.pdf');
    }
    await expect(page.locator('#imList')).toContainText('Les fables');
    // MBM-06 : sa fiche se trouve aussi, couverture comprise.
    await page.locator('#imList [data-plus]').first().click();
    await page.getByRole('menuitem', { name: 'Fiche', exact: true }).click();
    await page.getByRole('button', { name: 'Trouver la fiche' }).click();
    await page.locator('.fp-carte', { hasText: 'La Fontaine' }).click();
    await expect(page.locator('[name="auteurs"]')).toHaveValue('Jean de La Fontaine');
    await expect(page.locator('[name="resume"]')).toHaveValue('Des animaux qui parlent.');
    await expect(page.locator('#imFicheCouv img')).toHaveAttribute('src', /^data:image/);
    await ctx.close();
});

test('le nom et la photo du profil se choisissent sans PC, et restent', async ({ browser }) => {
    const ctx = await ouvrir(browser), page = await ctx.newPage();
    await page.goto(`${base}/profil.html`);
    await page.evaluate(async () => {
        await API.ready;
        await API.auth.updateProfile({ username: 'Mina', avatar: '🦊' });
        await API.auth.definirPhoto('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==');
    });
    await page.goto(`${base}/index.html`);
    await expect(page.locator('.header-avatar img')).toHaveAttribute('src', /^data:image\/png/);
    await page.goto(`${base}/profil.html`);
    await expect(page.locator('.profil-hero')).toContainText('Mina');
    await page.evaluate(() => API.auth.retirerPhoto());
    await page.reload();
    await expect(page.locator('.profil-avatar').first()).toHaveText('🦊');
    await ctx.close();
});

test('la copie faite par le téléphone se restaure sur le téléphone', async ({ browser }) => {
    const ctx = await ouvrir(browser), page = await ctx.newPage();
    await page.goto(`${base}/parametres.html`);
    const copie = await page.evaluate(async () => {
        await API.ready;
        await API.me.addFavorite('11', { title: 'Candide', source: 'wikisource' });
        const c = await API.me.exportData();
        await API.me.removeFavorite('11');
        return JSON.stringify(c);
    });
    await page.locator('#importFile').setInputFiles({ name: 'inko.json', mimeType: 'application/json', buffer: Buffer.from(copie) });
    await expect(page.locator('#mh-toasts').filter({ hasText: '1 favoris' })).toBeVisible();
    await page.goto(`${base}/bibliotheque.html`);
    await expect(page.locator('main')).toContainText('Candide');
    await ctx.close();
});

test('une page qui demande un PC le dit, et mène à l’écran qui le connecte', async ({ browser }) => {
    const ctx = await ouvrir(browser), page = await ctx.newPage();
    for (const nom of ['clubs', 'reference-api']) {
        await page.goto(`${base}/${nom}.html`);
        await expect(page.getByText('Il faut un PC connecté')).toBeVisible();
    }
    await page.getByRole('link', { name: 'Connecter un PC' }).click();
    await expect(page.locator('#cardTonPc')).toBeInViewport();
    await ctx.close();
});

test('les Paramètres ne montrent que ce qui marche sans PC, et disent ce qu’il apporterait', async ({ browser }) => {
    const ctx = await ouvrir(browser), page = await ctx.newPage();
    await page.goto(base + '/parametres.html#compte');
    await expect(page.locator('#pcCompte')).toBeVisible();
    await expect(page.locator('#cardFoyer, #sessionsCard').filter({ visible: true })).toHaveCount(0);
    if (process.env.PHOTO) await page.screenshot({ path: '/tmp/m6.png', fullPage: true });
    await page.goto(base + '/parametres.html#donnees');
    await expect(page.locator('#pcDonnees')).toBeVisible();
    if (process.env.PHOTO) await page.locator('#pcDonnees').screenshot({ path: '/tmp/m7.png' });
    await page.goto(base + '/parametres.html#contenu');
    await expect(page.locator('#masquageCard')).toBeVisible();
    await expect(page.locator('#strictCard')).toBeHidden();
    // Déjà activé, le mode strict doit pouvoir se retirer.
    await page.evaluate(() => localStorage.setItem('inko_mode_strict', '1'));
    await page.reload();
    await expect(page.locator('#strictCard')).toBeVisible();
    await page.evaluate(() => localStorage.removeItem('inko_mode_strict'));
    await page.goto(base + '/parametres.html#appareils');
    await expect(page.locator('#cardAppareils h2')).toHaveText('Ce téléphone');
    await page.goto(base + '/parametres.html#compte');
    await page.locator('#pcCompte').getByRole('link', { name: 'Connecter un PC' }).click();
    await expect(page.locator('#cardTonPc')).toBeInViewport();
    await ctx.close();
});

test('sans PC, le téléphone cherche lui-même les nouveaux chapitres et les annonce', async ({ browser }) => {
    const ctx = await ouvrir(browser), page = await ctx.newPage();
    await page.goto(base + '/bibliotheque.html');
    await page.evaluate(async () => {
        await API.ready;
        await API.me.addFavorite('11', { title: 'Candide', source: 'wikisource' });
        const M = window.INKO_MOI_LOCAL;
        M._etat().favorites[0].lastChapter = 0;   // la dernière fois, le livre n'avait encore rien
        M._ecrire();
        localStorage.removeItem('inko_veille_quand');
    });
    await page.goto(base + '/notifications.html');
    // Personne n'a rien demandé : la vérification part d'elle-même.
    await expect.poll(() => page.evaluate(() => window.INKO_MOI_LOCAL._etat().notifications.length), { timeout: 20000 }).toBe(1);
    await page.reload();
    await expect(page.locator('main')).toContainText(/Candide\s+Chap\. 1/);
    if (process.env.PHOTO) await page.screenshot({ path: '/tmp/m10.png', fullPage: true });
    await page.locator('[data-actions-plus]').click();
    await page.getByRole('menuitem', { name: 'Quand me prévenir' }).click();
    await expect(page.locator('#ntFreq')).toBeVisible();
    await expect(page.locator('#ntResume')).toBeHidden();
    await expect(page.locator('#ntCalme')).toBeHidden();
    if (process.env.PHOTO) await page.screenshot({ path: '/tmp/m11.png' });
    await page.locator('#ntFreq').selectOption('24');
    await expect.poll(() => page.evaluate(() => window.INKO_MOI_LOCAL._etat().notifPrefs.everyHours)).toBe(24);
    // La pastille de la bibliothèque, puis le chapitre lu qui la vide.
    expect(await page.evaluate(() => window.INKO_MOI_LOCAL._etat().favorites[0].unreadCount)).toBe(1);
    await page.evaluate(async () => { await API.ready; await window.INKO_MOI_LOCAL.repondre('POST', '/me/read-chapters', { mangaId: '11', chapterId: '11', chapter: 1 }); });
    expect(await page.evaluate(() => window.INKO_MOI_LOCAL._etat().favorites[0].unreadCount)).toBe(0);
    // Et à la demande, une série ou toutes.
    const [une, toutes] = await page.evaluate(async () => {
        const u = await API.me.updates({ manga: '11' });
        window.INKO_MOI_LOCAL._etat().favorites[0].checkedAt = null;
        return [u, await window.MH.checkUpdates({ force: true })];
    });
    expect([une.updates[0].latest.chapter, une.updates[0].hasNew, toutes.scanned, toutes.failures.length]).toEqual([1, false, 1, 0]);
    await expect(page.locator('#mh-toasts')).toContainText('Tout est à jour');
    await ctx.close();
});

test('application fermée : la page invisible cherche, et la première page ouverte range', async ({ browser }) => {
    const ctx = await ouvrir(browser), page = await ctx.newPage();
    // Le côté Java de PageDeFond, imité : mêmes réponses que le pont de l'application.
    await ctx.addInitScript(() => {
        if (!location.pathname.startsWith('/fond/')) return;
        const pontWeb = /** @type {any} */ (window).Capacitor.Plugins.CapacitorHttp;
        /** @type {any} */ (window).InkoPont = {
            http: (id, j) => { const d = JSON.parse(j); pontWeb.request({ url: d.url, method: d.methode }).then((r) => window.InkoPontRendre(id, r.status, r.headers, JSON.stringify(r.data)), (e) => window.InkoPontRendre(id, 0, {}, e.message)); },
            fini: (j) => { window.__fini = JSON.parse(j); },
        };
    });
    await page.goto(base + '/aide.html');
    await page.evaluate(async () => {
        await API.ready;
        await API.me.addFavorite('11', { title: 'Candide', source: 'wikisource' });
        window.INKO_MOI_LOCAL._etat().favorites[0].lastChapter = 0;
        window.INKO_MOI_LOCAL._ecrire();
    });
    // `loadDataWithBaseURL` donne la racine pour adresse ; ici, la balise base fait de même.
    await page.route('**/fond/veille.html', async (r) => { const t = await (await r.fetch()).text(); await r.fulfill({ contentType: 'text/html', body: t.replace('<head>', '<head><base href="/">') }); });
    await page.goto(base + '/fond/veille.html');
    await expect.poll(() => page.evaluate(() => window.__fini), { timeout: 20000 }).toEqual({ vues: 1, echecs: 0, annonces: [{ titre: 'Nouveau chapitre', corps: 'Candide · Chap. 1', lien: '/chapitre.html?manga=11&chapter=11%3A11&source=wikisource', type: 'new_chapter' }] });
    await page.goto(base + '/notifications.html');
    await expect(page.locator('main')).toContainText(/Candide\s+Chap\. 1/);
    expect(await page.evaluate(() => window.INKO_MOI_LOCAL._etat().favorites[0].lastChapter)).toBe(1);
    await ctx.close();
});

test('sans PC, un canal se relie et reçoit les nouveaux chapitres', async ({ browser }) => {
    const ctx = await ouvrir(browser), page = await ctx.newPage();
    await page.goto(base + '/notifications.html');
    await page.locator('[data-actions-plus]').click();
    await page.getByRole('menuitem', { name: 'Où les recevoir' }).click();
    await page.getByRole('button', { name: 'Ajouter un canal' }).click();
    const f = page.getByRole('dialog', { name: 'Recevoir aussi par' });
    await expect(f.getByRole('radio')).toHaveCount(5);
    await expect(f.getByText('Courriel')).toHaveCount(0);
    await f.getByRole('radio', { name: 'ntfy' }).check();
    await f.getByLabel('Adresse du sujet').fill('https://ntfy.sh/refuse');
    await f.getByRole('button', { name: 'Relier' }).click();
    await expect(f.getByRole('alert')).toHaveText('ntfy refuse la clé.');
    await f.getByLabel('Adresse du sujet').fill('https://ntfy.sh/mes-lectures');
    await f.getByRole('button', { name: 'Relier' }).click();
    await expect(page.locator('[data-canal] .nt-canal-detail')).toHaveText('ntfy.sh/mes…');
    if (process.env.PHOTO) await page.screenshot({ path: '/tmp/canaux.png' });
    await page.evaluate(async () => {
        await API.me.addFavorite('11', { title: 'Candide', source: 'wikisource' });
        window.INKO_MOI_LOCAL._etat().favorites[0].lastChapter = 0;
        window.INKO_MOI_LOCAL._ecrire();
        localStorage.removeItem('inko_veille_quand');
    });
    await page.goto(base + '/aide.html');
    await expect.poll(() => page.evaluate(() => localStorage.getItem('ntfyRecu')), { timeout: 20000 }).toBe('Candide · Chap. 1');
    await ctx.close();
});

test('sans PC, l’historique s’exporte depuis le téléphone', async ({ browser }) => {
    const ctx = await ouvrir(browser), page = await ctx.newPage();
    await page.goto(base + '/aide.html');
    await page.evaluate(async () => {
        await API.ready;
        await API.me.addFavorite('11', { title: '=Candide', source: 'wikisource' });
        await API.me.markChapter({ mangaId: '11', chapterId: 'c1', chapter: 1, read: true });
    });
    await page.goto(base + '/profil.html');
    const [fichier] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => { document.getElementById('btnExportHistCsv').click(); })]);
    expect(fichier.suggestedFilename()).toBe('inko-historique.csv');
    expect(fs.readFileSync(await fichier.path(), 'utf8')).toMatch(/"Titre";"Chapitre".*\r\n"'=Candide";1;?|"'=Candide";"1"/);
    await ctx.close();
});

test('un service de suivi se connecte sans PC : la série s’associe, et le chapitre lu part', async ({ browser }) => {
    const ctx = await ouvrir(browser), page = await ctx.newPage();
    await page.goto(base + '/parametres.html#compte');
    const ligne = page.locator('.suivi-ligne[data-service="mangaupdates"]');
    await expect(page.locator('.suivi-ligne')).toHaveCount(6);
    if (process.env.PHOTO) await page.locator('#cardComptes').screenshot({ path: '/tmp/m8.png' });
    await ligne.getByRole('button', { name: 'Connecter' }).click();
    const feuille = page.getByRole('dialog', { name: 'Connecter MangaUpdates' });
    await feuille.getByLabel('Identifiant').fill('lina');
    await feuille.getByLabel('Mot de passe').fill('faux');
    await feuille.getByRole('button', { name: 'Connecter' }).click();
    await expect(feuille.getByRole('alert')).toHaveText('MangaUpdates a refusé ces identifiants.');
    await feuille.getByLabel('Mot de passe').fill('bon');
    await feuille.getByRole('button', { name: 'Connecter' }).click();
    await expect(ligne).toContainText('Connecté : lina');

    await page.goto(base + '/serie.html?id=11&source=wikisource');
    await expect(page.locator('.serie-info h1')).toContainText('Candide');
    await page.evaluate(async () => {
        await window.INKO_MOI_LOCAL.repondre('POST', '/me/favorites', { mangaId: '11', title: 'Candide', source: 'wikisource' });
        await window.API.suivi.lier('mangaupdates', { mangaId: '11', source: 'wikisource', distantId: '77', distantTitre: 'Candide' });
        await window.API.suivi.regler('mangaupdates', true);
        await window.INKO_MOI_LOCAL.repondre('POST', '/me/read-chapters', { mangaId: '11', chapterId: 'c4', chapter: 4 });
    });
    // Parti tout seul, sans PC ni bouton.
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('muFiche') || 'null')?.status?.chapter), { timeout: 20000 }).toBe(4);
    await page.goto(base + '/suivi.html?service=mangaupdates#envois');
    await expect(page.locator('#svFile')).toContainText('Candide');
    if (process.env.PHOTO) await page.screenshot({ path: '/tmp/m9.png' });
    // Ni le mot de passe gardé, ni le jeton dans une copie exportée.
    const garde = await page.evaluate(async () => ({ tout: JSON.stringify(localStorage), copie: JSON.stringify(await window.INKO_MOI_LOCAL.repondre('GET', '/me/export')) }));
    expect(garde.tout).toContain('jeton-mu');
    expect(garde.tout).not.toContain('"bon"');
    expect(garde.copie).not.toContain('jeton-mu');
    await ctx.close();
});

test('MyAnimeList se relie sans PC : son application, sa page, puis le retour dans Inko', async ({ browser }) => {
    const ctx = await ouvrir(browser), page = await ctx.newPage();
    // Sur le téléphone, c'est le navigateur qui s'ouvre ; ici, on regarde où il irait.
    let ouverte = '';
    await ctx.route('https://myanimelist.net/**', (r) => { ouverte = r.request().url(); return r.abort(); });
    await page.goto(base + '/parametres.html#compte');
    const ligne = page.locator('.suivi-ligne[data-service="myanimelist"]');
    await expect(ligne).toContainText('À configurer une fois.');
    await ligne.getByRole('button', { name: 'Configurer' }).click();
    const feuille = page.getByRole('dialog', { name: 'Application MyAnimeList' });
    await expect(feuille).toContainText('inko://suivi-retour');
    await expect(feuille.getByRole('button', { name: 'Copier l’adresse' })).toBeVisible();
    if (process.env.PHOTO) { await page.waitForTimeout(700); await page.screenshot({ path: '/tmp/m38.png' }); }
    await feuille.getByLabel('Identifiant client').fill('abcdef123456');
    await feuille.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(ligne).toContainText('Non connecté.');
    await ligne.getByRole('button', { name: 'Connecter' }).click();
    await expect.poll(() => ouverte).toContain('redirect_uri=inko');
    await page.goto(base + '/suivi-retour.html?code=bon&state=' + new URL(ouverte).searchParams.get('state'));
    await expect(page.getByRole('heading', { name: 'Compte connecté' })).toBeVisible();
    await page.waitForURL('**/parametres.html**');
    await expect(page.locator('.suivi-ligne[data-service="myanimelist"]')).toContainText('Connecté : Lina');
    await page.goto(base + '/suivi-retour.html?code=bon&state=inconnu');
    await expect(page.getByRole('heading', { name: 'La connexion n’a pas abouti' })).toBeVisible();
    await ctx.close();
});

test('le verrou s’ouvre avec l’empreinte, et un code oublié demande celui du téléphone', async ({ browser }) => {
    const ctx = await ouvrir(browser), page = await ctx.newPage();
    // La fenêtre du système : `doigt` et `telephone` disent ce qu'elle répond.
    await ctx.addInitScript(() => { window.Capacitor.Plugins.InkoEmpreinte = {
        disponible: async () => ({ empreinte: true, ecran: localStorage.ecran !== 'non' }),
        demander: async () => ({ ok: localStorage.doigt === 'oui', annule: localStorage.doigt === 'code' }),
        ecranDuTelephone: async () => ({ ok: localStorage.telephone === 'oui', annule: false }),
    }; });
    const reponses = (r) => page.evaluate((o) => Object.assign(localStorage, o), r);
    // Une nouvelle ouverture de l'application : la session d'avant est finie.
    const rouvrir = async () => { await page.evaluate(() => sessionStorage.clear()); await page.goto(base + '/bibliotheque.html'); };
    await page.goto(base + '/parametres.html#compte');
    await page.evaluate(() => window.MH.verrou.definir('2468'));
    await reponses({ doigt: 'oui' });
    await page.reload();
    const bascule = page.locator('#verrouEmpreinte');
    await expect(page.locator('#verrouEmpreinteAide')).toContainText('enregistrés sur ce téléphone');
    await bascule.check();
    if (process.env.PHOTO) await page.locator('#cardVerrou').screenshot({ path: '/tmp/m4.png' });
    await expect.poll(() => page.evaluate(() => window.MH.verrou.lire().cle)).toBe('natif');
    const ecran = page.locator('.mh-verrou');
    await reponses({ doigt: 'code' });
    await rouvrir();
    await page.waitForTimeout(500);
    await expect(ecran).toBeVisible();
    await expect(ecran.locator('.mh-verrou-erreur')).toBeEmpty();
    await reponses({ doigt: 'oui' });
    await rouvrir();
    await expect(ecran).toHaveCount(0);

    // Code oublié : rien ne s'ouvre sans la preuve que le téléphone est à soi.
    await reponses({ doigt: 'non', telephone: 'non' });
    await rouvrir();
    await expect(ecran.locator('.mh-verrou-erreur')).toHaveText('Empreinte non reconnue. Saisis le code.');
    await page.getByRole('button', { name: 'Code oublié ?' }).click();
    if (process.env.PHOTO) await page.screenshot({ path: '/tmp/m5.png' });
    await page.getByRole('button', { name: 'Confirmer avec le téléphone' }).click();
    await expect(ecran.locator('.mh-verrou-erreur')).toHaveText('Le téléphone n’a pas confirmé.');
    expect(await page.evaluate(() => !!window.MH.verrou.lire())).toBe(true);
    await reponses({ telephone: 'oui' });
    await page.getByRole('button', { name: 'Confirmer avec le téléphone' }).click();
    await expect(ecran).toHaveCount(0);
    expect(await page.evaluate(() => window.MH.verrou.lire())).toBe(null);

    // Un téléphone sans verrouillage d'écran ne prouve rien.
    await page.evaluate(() => window.MH.verrou.definir('2468'));
    await reponses({ ecran: 'non' });
    await rouvrir();
    await page.getByRole('button', { name: 'Code oublié ?' }).click();
    await expect(ecran).toContainText('n’a pas de verrouillage d’écran');
    await expect(page.getByRole('button', { name: 'Confirmer avec le téléphone' })).toHaveCount(0);
    await ctx.close();
});

test('tendances et séries proches viennent sans PC', async ({ browser }) => {
    const ctx = await ouvrir(browser), page = await ctx.newPage();
    await page.goto(base + '/tendances.html');
    await expect(page.locator('#tdMonte')).toContainText('Tendance 1');
    await expect(page.locator('#tdAnime')).toContainText('Adaptée');
    await expect(page.locator('#tdNeuf')).toContainText('Toute neuve');
    if (process.env.PHOTO) await page.screenshot({ path: '/tmp/m1.png', fullPage: true });
    await page.goto(base + '/serie.html?id=11&source=wikisource');
    await expect(page.locator('#similarBlock')).toContainText('Zadig');
    if (process.env.PHOTO) { await page.locator('#similarBlock').scrollIntoViewIfNeeded(); await page.screenshot({ path: '/tmp/m2.png' }); }
    // MBM-06 : noter marche sans PC, et rien ne parle des autres membres.
    await page.locator('.serie-tab[data-tab="carnet"]').click();
    await page.getByRole('button', { name: '4 étoiles sur 5' }).click();
    await page.locator('#reviewText').fill('Un conte qui pique.');
    await page.locator('#btnSaveReview').click();
    await expect(page.locator('#commentsBlock')).toHaveCount(0);
    await page.reload();
    await page.locator('.serie-tab[data-tab="carnet"]').click();
    await expect(page.locator('#rateHint')).toContainText('Ta note : 4,0/5');
    await expect(page.locator('#reviewText')).toHaveValue('Un conte qui pique.');
    if (process.env.PHOTO) await page.locator('#ratingCard').screenshot({ path: '/tmp/m3.png' });
    await ctx.close();
});

test('sans PC, deux profils sur le téléphone, dont un profil enfant qui demande son code', async ({ browser }) => {
    test.setTimeout(90000);
    const ctx = await ouvrir(browser), page = await ctx.newPage();
    const photo = async (n) => { if (process.env.PHOTO) await page.screenshot({ path: `/tmp/p${n}.png` }); };
    await page.goto(`${base}/accueil.html`);
    await page.evaluate(() => window.API.me.addFavorite('11', { title: 'Candide', source: 'wikisource' }));

    // Le chemin d'une personne : Paramètres, puis « Qui lit ? ».
    await page.goto(`${base}/parametres.html#cardProfils`);
    await expect(page.locator('#profilsEtat')).toContainText('Seulement le tien');
    await page.goto(`${base}/profils.html`);
    await expect(page.locator('.pf-profil')).toHaveCount(1);
    await page.getByRole('button', { name: 'Ajouter un profil' }).click();
    await page.getByLabel('Son nom').fill('Tom');
    await page.locator('input[name="enfant"]').check();
    await photo(1);
    await page.getByRole('button', { name: 'Ajouter', exact: true }).click();
    await expect(page.getByText('Profil enfant — Tom')).toBeVisible();
    await page.locator('input[name="toutes"]').uncheck();
    await page.locator('input[name="source"][value="wikisource"]').check();
    await page.locator('input[name="code"]').fill('4321');
    await photo(2);
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.locator('.pf-enfant')).toHaveText('Profil enfant');
    await page.getByRole('button', { name: 'Gérer' }).click();
    await expect(page.getByRole('button', { name: 'Régler les limites' })).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await photo(3);
    await page.getByRole('button', { name: 'Terminé' }).click();

    // Tom arrive dans une bibliothèque vide, avec sa seule source.
    await page.locator('.pf-profil', { hasText: 'Tom' }).click();
    await page.waitForURL(/accueil\.html/);
    const vu = () => page.evaluate(async () => { await window.API.ready; return [window.API.user.username, (await window.API.me.favorites()).length, (await window.API.sources.list()).map((s) => s.id).join()]; });
    expect(await vu()).toEqual(['Tom', 0, 'wikisource']);
    await page.goto(`${base}/catalogue.html`);
    await expect(page.locator('#main')).toContainText('Candide');

    // Les réglages passent par un autre profil, et en sortir demande le code.
    await page.goto(`${base}/parametres.html`);
    await page.waitForURL(/profils\.html\?reserve=1/);
    await expect(page.locator('#pfChapeau')).toContainText('depuis un autre profil');
    await expect(page.locator('#pfAjouter')).toBeHidden();
    await expect(page.locator('#pfGerer')).toBeHidden();
    await photo(4);
    const autre = page.locator('.pf-profil[aria-current="false"]');
    await autre.click();
    await page.locator('input[name="code"]').fill('0000');
    await page.getByRole('button', { name: 'Valider' }).click();
    await expect(page.getByText('Code incorrect. Réessaie.')).toBeVisible();
    await expect(page.locator('input[name="code"]')).toHaveCount(1);   // la première feuille s'est refermée
    await page.locator('input[name="code"]').fill('4321');
    await page.getByRole('button', { name: 'Valider' }).click();
    await page.waitForURL(/accueil\.html/);
    const [, favoris, sources] = await vu();
    expect(favoris).toBe(1);
    expect(sources.split(',').length).toBeGreaterThan(5);

    // Une nouvelle ouverture demande qui lit.
    await page.evaluate(() => sessionStorage.removeItem('inko_profil_ok'));
    await page.goto(`${base}/accueil.html`);
    await page.waitForURL(/profils\.html\?retour=/);
    await expect(page.locator('.pf-profil')).toHaveCount(2);
    await ctx.close();
});

test('sans PC, une liste partagée s’ouvre par son lien, se suit et se copie', async ({ browser }) => {
    const ctx = await ouvrir(browser), page = await ctx.newPage();
    await page.goto(`${base}/collections.html`);
    await page.getByRole('button', { name: 'Ouvrir un lien' }).click();
    if (process.env.PHOTO) await page.screenshot({ path: '/tmp/l1.png' });
    await page.getByRole('dialog').getByRole('textbox').fill('Tiens : http://pc-de-nora.test:8088/liste.html?id=12');
    await page.getByRole('button', { name: 'Ouvrir', exact: true }).click();
    await expect(page.locator('h1')).toHaveText('À lire cet été');
    await expect(page.locator('.cd-faits').first()).toContainText('par Nora');
    await expect(page.locator('.cd-serie-card')).toHaveCount(2);
    await page.getByRole('button', { name: 'Suivre', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Ne plus suivre' })).toBeVisible();
    await page.getByRole('button', { name: 'Copier chez moi' }).click();
    await expect(page.getByRole('button', { name: 'Copiée dans tes listes' })).toBeVisible();

    // Son PC s'éteint : la copie reste lisible, et le dit.
    await page.evaluate(() => localStorage.setItem('noraEteinte', '1'));
    await page.reload();
    await expect(page.locator('#plWrap')).toContainText('Voici ta copie du');
    await expect(page.locator('.cd-serie-card')).toHaveCount(2);
    if (process.env.PHOTO) await page.screenshot({ path: '/tmp/l2.png' });

    await page.goto(`${base}/collections.html`);
    await expect(page.locator('#listsGrid')).toContainText('À lire cet été');
    await expect(page.locator('#listesSuivies')).toContainText('par Nora');
    if (process.env.PHOTO) await page.screenshot({ path: '/tmp/l3.png', fullPage: true });
    // « Dupliquer » passe par la même route ; et à trois boutons, la tête ne déborde pas.
    await page.locator('#listsGrid .df-plus').click();
    await page.getByRole('menuitem', { name: 'Dupliquer' }).click();
    await expect(page.locator('#listsGrid')).toContainText('À lire cet été (copie)');
    await expect(page.locator('#btnFusionner')).toBeVisible();
    expect(await page.evaluate(() => [...document.querySelectorAll('.ls-actions .btn')].every((b) => b.getBoundingClientRect().left >= 0 && b.getBoundingClientRect().right <= innerWidth))).toBe(true);
    if (process.env.PHOTO) await page.screenshot({ path: '/tmp/l4.png' });

    // Jamais suivie, et son PC est éteint : on le dit, sans parler du sien.
    await page.goto(`${base}/liste.html?id=${encodeURIComponent('http://pc-de-nora.test:8088/liste.html?id=13')}`);
    await expect(page.locator('#plWrap')).toContainText('Le PC qui partage cette liste ne répond pas.');
    await ctx.close();
});

test('sans PC, un livre importé reprend à la page lue sur une liseuse KOReader, et la lui rend', async ({ browser }) => {
    const ctx = await ouvrir(browser), page = await ctx.newPage();
    await page.goto(`${base}/parametres.html#cardKoreader`);
    const carte = page.locator('#cardKoreader');
    await carte.getByRole('button', { name: 'Se connecter' }).click();
    const feuille = page.getByRole('dialog', { name: 'Compte KOReader' });
    await feuille.getByLabel('Nom').fill('jules');
    await feuille.getByLabel('Mot de passe').fill('sésame');
    await feuille.getByLabel('Serveur').fill('https://ko.test');
    if (process.env.PHOTO) await page.screenshot({ path: '/tmp/ko-feuille.png' });
    await feuille.getByRole('button', { name: 'Se connecter' }).click();
    await expect(feuille.getByRole('alert')).toHaveText('Nom ou mot de passe refusé.');
    await feuille.getByLabel('Nom').fill('nora');
    await feuille.getByRole('button', { name: 'Se connecter' }).click();
    await expect(carte).toContainText('Synchronisé avec ko.test');
    if (process.env.PHOTO) { await carte.scrollIntoViewIfNeeded(); await page.screenshot({ path: '/tmp/ko-carte.png' }); }

    const zip = new JSZip(), ch = ['a', 'b', 'c'];
    zip.file('mimetype', 'application/epub+zip');
    zip.file('META-INF/container.xml', '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="c.opf"/></rootfiles></container>');
    zip.file('c.opf', `<package xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Trois lettres</dc:title></metadata><manifest>${ch.map((x) => `<item id="${x}" href="${x}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine>${ch.map((x) => `<itemref idref="${x}"/>`).join('')}</spine></package>`);
    for (const x of ch) zip.file(`${x}.xhtml`, `<html xmlns="http://www.w3.org/1999/xhtml"><body><p>Lettre ${x}.</p></body></html>`);
    await page.goto(`${base}/import.html`);
    await page.locator('#imFile').setInputFiles([{ name: 'lettres.epub', mimeType: 'application/epub+zip', buffer: await zip.generateAsync({ type: 'nodebuffer' }) }]);
    await expect(page.locator('.im-q-item.ok')).toHaveCount(1, { timeout: 30000 });
    const id = await page.evaluate(async () => (await window.API.local.list()).items[0].id);
    await page.goto(`${base}/localreader.html?id=${id}&type=epub`);
    await expect(page.locator('#lrText')).toContainText('Lettre b.');
    await expect(page.getByText('Reprise à ta position sur Kobo de Nora.')).toBeVisible();
    await page.locator('#lrSuite').click();
    await expect(page.locator('#lrText')).toContainText('Lettre c.');
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('koRecu') || '{}').progress), { timeout: 10000 }).toBe('/body/DocFragment[3]/body');
    await ctx.close();
});

test('la bibliothèque du téléphone se sauvegarde seule, et revient à un jour précis', async ({ browser }) => {
    const ctx = await ouvrir(browser), page = await ctx.newPage();
    await page.goto(`${base}/aide.html`);
    const suivre = (mangaId, title) => page.evaluate((f) => window.API.me.addFavorite(f.mangaId, f), { mangaId, title, source: 'wikisource' });
    await suivre('11', 'Candide');
    // Une copie par jour, d'elle-même ; la page d'après n'en refait pas une.
    await page.evaluate(() => localStorage.removeItem('inko_sauvegarde_quand'));
    await page.reload();
    const noms = () => page.evaluate(async () => (await window.API.me.backups()).items.map((x) => x.avant || 'jour'));
    await expect.poll(noms, { timeout: 15000 }).toEqual(['jour']);

    await suivre('12', 'Zadig');
    await page.evaluate(() => window.API.me.removeFavorite('11'));
    await page.goto(`${base}/parametres.html#backupCard`);
    const carte = page.locator('#backupCard');
    await expect(carte).toContainText('Une copie par jour, gardée sur cet appareil.');
    await expect(carte.getByRole('button', { name: 'Vérifier' })).toHaveCount(0);
    await carte.getByRole('button', { name: 'Revenir à ce jour' }).click();
    const fenetre = page.getByRole('dialog').filter({ hasText: 'Revenir à ta bibliothèque' });
    await expect(fenetre).toContainText('« Candide »');
    await expect(fenetre).toContainText('« Zadig »');
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: `${process.env.INKO_CAPTURE}-sauvegardes.png` });
    await fenetre.getByRole('button', { name: 'Revenir à ce jour' }).click();
    await expect.poll(() => page.evaluate(async () => (await window.API.me.favorites()).map((f) => f.title))).toEqual(['Candide']);
    // Ce qu'on vient de quitter se retrouve aussi.
    await expect.poll(noms).toEqual(['retour', 'jour']);
    await page.getByRole('button', { name: 'Sauvegarder maintenant' }).click();
    await expect.poll(noms).toEqual(['jour', 'retour', 'jour']);
    if (process.env.INKO_CAPTURE) await carte.screenshot({ path: `${process.env.INKO_CAPTURE}-carte.png` });
    await ctx.close();
});
