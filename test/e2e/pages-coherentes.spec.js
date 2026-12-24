// Les pages se tiennent : même bord gauche sur PC, et des icônes de l'app à la
// place des emojis (qui changent de dessin et de couleur selon l'appareil).
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
const { bloquantes } = require('../helpers/axe');

test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

test('profil : une rangée d’onglets, une semaine par colonne, le profil public à un geste', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await figer(page, 'light');
    await page.goto('/profil.html');
    const nav = page.getByRole('navigation', { name: 'Sections du profil' });
    await expect(nav.getByRole('link')).toHaveCount(5);
    const case_ = page.locator('.heatmap-cell').filter({ visible: true });
    await expect.poll(() => case_.count()).toBeGreaterThan(120);
    expect((await case_.first().boundingBox())?.width).toBeGreaterThan(8);
    await nav.getByRole('link', { name: 'Confidentialité' }).click();
    await expect(page.getByRole('switch', { name: 'Profil privé' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Confidentialité' })).toBeInViewport({ ratio: 1 });
    // Le profil public, celui qu'on partage, est à un geste.
    await page.getByRole('link', { name: 'Profil public', exact: true }).click();
    await expect(page).toHaveURL(/\/u\.html\?u=./);
});

for (const largeur of [1100, 1440, 1920]) {
    test(`toutes les pages commencent au même endroit, à ${largeur} px`, async ({ page }) => {
        test.setTimeout(90_000);
        await figer(page, 'dark');
        await page.setViewportSize({ width: largeur, height: 900 });
        const bords = {};
        for (const p of ['bibliotheque', 'stats', 'notes', 'downloads', 'notifications', 'import', 'sources', 'historique', 'versions', 'suivi', 'parametres']) {
            await page.goto(`/${p}.html`, { waitUntil: 'load' });
            bords[p] = await page.locator(p === 'parametres' ? '#setSommaire' : 'main h1').first()
                .evaluate((e) => Math.round(e.getBoundingClientRect().left));
        }
        const v = Object.values(bords);
        expect(Math.max(...v) - Math.min(...v), JSON.stringify(bords)).toBeLessThanOrEqual(8);
    });
}

test('ni les états vides, ni les actions, ni les badges ne portent d’emoji', async ({ page }) => {
    test.setTimeout(60_000);
    await figer(page, 'light');
    await page.setViewportSize({ width: 390, height: 844 });
    for (const p of ['import', 'notifications', 'stats', 'profil', 'downloads', 'catalogue']) {
        await page.goto(`/${p}.html`, { waitUntil: 'networkidle' });
        const emojis = await page.locator('main').evaluate((m) => (m.innerText.match(/[\u{1F000}-\u{1FAFF}\u231A-\u23FF\u26A0]/gu) || []));
        expect(emojis, p).toEqual([]);
    }
});

test('profil au téléphone : le nom à côté de l’avatar, trois chiffres sur une rangée, une icône par section', async ({ page }) => {
    await figer(page, 'light');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/profil.html', { waitUntil: 'load' });
    await expect(page.locator('.sidebar-nav-item .sidebar-nav-icon svg')).toHaveCount(await page.locator('.sidebar-nav-item').count());
    const boite = (s) => page.locator(s).evaluateAll((es) => es.map((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, b: r.bottom }; }));
    const [avatar] = await boite('.profil-avatar'), [nom] = await boite('.profil-name'), chiffres = await boite('.profil-stat-num');
    expect(nom.y).toBeLessThan(avatar.b);
    expect(nom.x).toBeGreaterThan(avatar.x + 60);
    expect(new Set(chiffres.map((c) => Math.round(c.y))).size).toBe(1);
    // La dernière lecture se voit sans défiler.
    expect((await boite('.last-read-card'))[0].y).toBeLessThan(420);
});

test('au téléphone, toutes les pages ont la même marge de 16 px', async ({ page }) => {
    test.setTimeout(90_000);
    await figer(page, 'light');
    await page.setViewportSize({ width: 390, height: 844 });
    const bords = {};
    for (const [p, s] of Object.entries({
        accueil: 'main h1', catalogue: '.results-count', bibliotheque: '.lib2-toolbar', recherche: '.se-bar', stats: '.st-panel',
        parametres: '.set-chercher', collections: '.list-card', historique: 'main h1', notes: '#jrBody', downloads: '.dl-reglages',
        sources: '#sourceActuelle', profil: '.profil-layout .card', import: '.im-drop', versions: '.ve-affiche', connexion: 'main h1',
    })) {
        await page.goto(`/${p}.html`, { waitUntil: 'load' });
        const el = page.locator(s).filter({ visible: true }).first();
        await expect(el, p).toBeVisible();
        bords[p] = await el.evaluate((e) => Math.round(e.getBoundingClientRect().left));
    }
    expect(Object.entries(bords).filter(([, x]) => x !== 16)).toEqual([]);
});

// UXD-50, UXD-131 : une page vide a son œuvre d'art, une phrase et de quoi continuer.
const VIDES = { collections: '#listsState', historique: '#hiListe', downloads: '#dlBody', calendrier: 'main', tomes: '#cpListe', suivi: '#svAucun', doublons: 'main', bibliotheque: '#libVide', notifications: 'main' };
for (const [largeur, theme] of /** @type {[number, 'light' | 'dark'][]} */ ([[1280, 'light'], [360, 'dark']])) test(`les pages vides ont le même dessin et une vraie œuvre — ${largeur} px`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: largeur, height: 800 });
    await figer(page, theme);
    for (const m of [/\/api\/me\/lists(\?|$)/, /\/api\/me\/listes-suivies/, /\/api\/me\/favorites(\?|$)/, /\/api\/me\/notifications/, /\/api\/me\/tomes/]) await page.route(m, (r) => r.fulfill({ json: [] }));
    await page.route(/\/api\/me\/(historique|history|lectures)/, (r) => r.fulfill({ json: { lectures: [], suite: null } }));
    const oeuvres = new Set();
    for (const [nom, zone] of Object.entries(VIDES)) {
        await page.goto(`/${nom}.html`);
        const vide = page.locator(`${zone} .mh-etat-vide--oeuvre`);
        await expect(vide, nom).toBeVisible();
        oeuvres.add(/scene-(\w+)/.exec(await vide.getAttribute('class'))[1]);
        // L'œuvre est à droite ou dessous : ni le texte ni les boutons ne passent dessus.
        const libre = await vide.evaluate((e) => {
            const cadres = [...e.children].map((c) => c.getBoundingClientRect()), b = e.getBoundingClientRect();
            return Math.max(b.right - Math.max(...cadres.map((c) => c.right)), b.bottom - Math.max(...cadres.map((c) => c.bottom)));
        });
        expect(libre, nom).toBeGreaterThan(200);
        const { nombre, rapport } = await bloquantes(page);
        expect(nombre, `${nom} ${rapport}`).toBe(0);
        if (nom === 'collections') await expect(page.locator('#btnNewList')).toBeHidden();
        if (nom === 'historique') await expect(page.locator('.hi-outils')).toBeHidden();
        if (nom === 'bibliotheque') await expect(page.locator('#tabLibrary > .lib2-toolbar')).toBeHidden();
    }
    expect(oeuvres.size, 'pas partout la même').toBeGreaterThan(3);
});

test('les lecteurs, un auteur inconnu et la page hors ligne ont aussi leur œuvre, lisible', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    for (const theme of /** @type {('light' | 'contrast')[]} */ (['light', 'contrast'])) {
        await figer(page, theme);
        await page.route(/\/api\/(manga|mangas|search)[^.]*zz/, (r) => r.fulfill({ json: { results: [], total: 0 } }));
        for (const [adresse, zone] of [['/lecture.html', '.mh-etat-vide--oeuvre'], ['/chapitre.html', '.mh-etat-vide--oeuvre'], ['/auteur.html?nom=zz%20ab', '.mh-etat-vide--oeuvre'], ['/offline.html', '.box']]) {
            await page.goto(adresse);
            const vide = page.locator(zone);
            await expect(vide, adresse).toBeVisible();
            // Le lecteur ne chargeait pas la mise en page : le texte passait sur l'œuvre.
            expect(await vide.evaluate((e) => [getComputedStyle(e).textAlign, e.getBoundingClientRect().bottom - Math.max(...[...e.children].map((c) => c.getBoundingClientRect().bottom)) > 180, /scenes\//.test(getComputedStyle(e).backgroundImage)]), adresse).toEqual([adresse === '/offline.html' ? 'start' : 'left', true, true]);
            const { nombre, rapport } = await bloquantes(page);
            expect(nombre, `${adresse} ${theme} ${rapport}`).toBe(0);
        }
    }
});
