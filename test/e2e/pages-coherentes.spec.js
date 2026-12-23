// Les pages se tiennent : même bord gauche sur PC, et des icônes de l'app à la
// place des emojis (qui changent de dessin et de couleur selon l'appareil).
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
const { bloquantes } = require('../helpers/axe');

test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

test('profil : une rangée d’onglets, une semaine par colonne, le lien partagé est public', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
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
    await page.locator('#btnPartagerProfil').click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toMatch(/\/u\.html\?u=./);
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

// UXD-50, UXD-92 : une page vide a son signe, une phrase et de quoi continuer.
const VIDES = { collections: '#listsState', historique: '#hiListe', downloads: '#dlBody', calendrier: 'main', tomes: '#cpListe', suivi: '#svAucun', doublons: 'main', bibliotheque: '#libVide', notifications: 'main' };
for (const [largeur, theme] of /** @type {[number, 'light' | 'dark'][]} */ ([[1280, 'light'], [360, 'dark']])) test(`les pages vides ont le même dessin, chacune son signe — ${largeur} px`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: largeur, height: 800 });
    await figer(page, theme);
    for (const m of [/\/api\/me\/lists(\?|$)/, /\/api\/me\/listes-suivies/, /\/api\/me\/favorites(\?|$)/, /\/api\/me\/notifications/, /\/api\/me\/tomes/]) await page.route(m, (r) => r.fulfill({ json: [] }));
    await page.route(/\/api\/me\/(historique|history|lectures)/, (r) => r.fulfill({ json: { lectures: [], suite: null } }));
    const signes = new Set();
    for (const [nom, zone] of Object.entries(VIDES)) {
        await page.goto(`/${nom}.html`);
        const vide = page.locator(`${zone} .mh-etat-vide--signe`);
        await expect(vide, nom).toBeVisible();
        signes.add(await vide.getAttribute('data-signe'));
        // Le signe est dessous et dans l'angle : ni le texte ni les boutons ne passent dessus.
        const { libre, taille } = await vide.evaluate((e) => {
            const bas = Math.max(...[...e.children].map((c) => c.getBoundingClientRect().bottom)), droite = Math.max(...[...e.children].map((c) => c.getBoundingClientRect().right));
            const b = e.getBoundingClientRect();
            return { libre: Math.max(b.right - droite, b.bottom - bas), taille: parseFloat(getComputedStyle(e, '::before').fontSize) };
        });
        expect(libre, nom).toBeGreaterThan(taille * 0.7);
        const { nombre, rapport } = await bloquantes(page);
        expect(nombre, `${nom} ${rapport}`).toBe(0);
        if (nom === 'collections') await expect(page.locator('#btnNewList')).toBeHidden();
        if (nom === 'historique') await expect(page.locator('.hi-outils')).toBeHidden();
        if (nom === 'bibliotheque') await expect(page.locator('#tabLibrary > .lib2-toolbar')).toBeHidden();
    }
    expect(signes.size).toBe(Object.keys(VIDES).length);
});
