// UXD-15 — l'application va jusqu'aux bords de l'écran, et rien de ce qui se
// touche ne passe sous l'heure, l'encoche ou la barre de gestes.
//
// Le navigateur sait simuler ces zones : `env(safe-area-inset-*)` y vaut alors
// ce que mesurerait un Android 15 ou un iPhone à encoche.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');

test.use({ serviceWorkers: 'block', hasTouch: true, isMobile: true });

const DEBOUT = { l: 390, h: 844, zones: { top: 44, bottom: 34, left: 0, right: 0 } };
const COUCHE = { l: 844, h: 390, zones: { top: 0, bottom: 21, left: 44, right: 44 } };
const LECTEUR = '/chapitre.html?manga=ref-0&chapter=c1&source=weebcentral&page=1';

async function ouvrir(page, url, ecran = DEBOUT) {
    await page.setViewportSize({ width: ecran.l, height: ecran.h });
    await figer(page, 'dark');
    const cdp = await page.context().newCDPSession(page);
    const poser = (insets) => cdp.send('Emulation.setSafeAreaInsetsOverride', { insets });
    await poser(ecran.zones);
    await page.goto(url);
    await page.waitForLoadState('load');
    await page.waitForTimeout(500);
    return poser;
}

/** Les commandes visibles qui mordent sur une zone du système. */
const mordus = (page, ecran = DEBOUT) => page.evaluate(({ l, h, zones }) => {
    const out = [];
    for (const e of document.querySelectorAll('a[href], button, input:not([type=file]), select, textarea, [role=button]')) {
        const r = e.getBoundingClientRect();
        if (r.width < 2 || r.height < 2 || r.bottom <= 0 || r.top >= h || r.right <= 0 || r.left >= l) continue;
        const dessus = document.elementFromPoint(Math.min(l - 1, Math.max(0, (r.left + r.right) / 2)), Math.min(h - 1, Math.max(0, (r.top + r.bottom) / 2)));
        if (!dessus || !(e === dessus || e.contains(dessus))) continue;
        // Ce qui défile finira par sortir de la zone ; ce qui est posé, jamais.
        let pose = false, defile = false;
        for (let p = e; p && p !== document.documentElement; p = p.parentElement) {
            const s = getComputedStyle(p);
            if (!pose && /auto|scroll/.test(s.overflowX + s.overflowY) && (p.scrollHeight > p.clientHeight + 1 || p.scrollWidth > p.clientWidth + 1)) defile = true;
            if (s.position === 'fixed') { pose = true; break; }
        }
        const nom = (e.getAttribute('aria-label') || e.textContent || e.id).trim().slice(0, 40);
        const [x1, x2, y1, y2] = [r.left, r.right, r.top, r.bottom].map(Math.round);
        if (!defile && y1 < zones.top - 1) out.push(`${nom} : ${y1} px, sous l’heure`);
        if (pose && !defile && y2 > h - zones.bottom + 1) out.push(`${nom} : ${h - y2} px du bas, sous la barre de gestes`);
        if (!defile && (x1 < zones.left - 1 || x2 > l - zones.right + 1)) out.push(`${nom} : de ${x1} à ${x2}, sous l’encoche`);
    }
    return [...new Set(out)];
}, ecran);

const PAGES = ['/accueil.html', '/bibliotheque.html', '/catalogue.html', '/recherche.html', '/profil.html', '/parametres.html', '/stats.html',
    '/notes.html', '/downloads.html', '/import.html', '/collections.html', '/serie.html?id=ref-1&source=weebcentral', LECTEUR];

for (const [nom, ecran] of [['debout', DEBOUT], ['couché', COUCHE]]) {
    test(`téléphone ${nom} : aucune commande sous l’heure, l’encoche ou la barre de gestes`, async ({ page }) => {
        test.slow();
        const fautes = [];
        for (const url of PAGES) {
            await ouvrir(page, url, ecran);
            fautes.push(...(await mordus(page, ecran)).map((f) => `${url} — ${f}`));
        }
        expect(fautes, fautes.join('\n')).toEqual([]);
    });
}

test('les fenêtres, les feuilles et le menu « Plus » s’arrêtent avant la barre de gestes', async ({ page }) => {
    await ouvrir(page, '/bibliotheque.html');
    await page.getByRole('button', { name: 'Plus de sections' }).click();
    await expect(page.locator('.palette')).toBeVisible();
    expect(await mordus(page)).toEqual([]);
    await page.keyboard.press('Escape');

    await page.evaluate(() => { window.MH.confirm('Une question ?'); });
    await expect(page.locator('.mh-modal-actions')).toBeVisible();
    expect(await mordus(page)).toEqual([]);
    await page.keyboard.press('Escape');

    await page.evaluate(() => { window.MH.feuille({ titre: 'Un choix', hauteur: 'rapide', contenu: '<p>Texte</p>', actions: [{ label: 'Garder', onClick() {} }] }); });
    await expect(page.locator('.mh-feuille.ouverte')).toBeVisible();
    await page.waitForTimeout(400);
    expect(await mordus(page)).toEqual([]);
});

test('en lecture, la page ne saute pas quand Android cache puis rend l’heure', async ({ page }) => {
    const poser = await ouvrir(page, LECTEUR);
    const planche = page.locator('.reader-page-img').first();
    await expect(planche).toBeVisible();
    const avant = (await planche.boundingBox()).y;
    expect(await page.locator('#readerToolbar').evaluate((e) => Math.round(e.getBoundingClientRect().top))).toBe(44);

    await poser({ top: 0, bottom: 34, left: 0, right: 0 });
    await page.waitForTimeout(200);
    expect((await planche.boundingBox()).y).toBeCloseTo(avant, 0);
    // Et la barre revient au bon endroit, pas sous l'heure.
    expect(await page.locator('#readerToolbar').evaluate((e) => Math.round(e.getBoundingClientRect().top))).toBe(44);
});

test('clavier ouvert : les onglets s’écartent et le champ reste en vue', async ({ page }) => {
    await page.route('**/bibliotheque.html', async (r) => {
        const rep = await r.fetch();
        await r.fulfill({ response: rep, body: (await rep.text()).replace(/<script src="assets\/js\/api\.js"/, '<script src="assets/js/natif.js"></script>$&') });
    });
    await page.addInitScript(() => { window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: {} }; });
    await ouvrir(page, '/bibliotheque.html');
    const onglets = page.locator('.mobile-nav');
    await expect(onglets).toBeVisible();
    const champ = page.getByLabel('Rechercher dans ma bibliothèque');
    await champ.focus();
    // Android rétrécit la vue au-dessus du clavier.
    await page.setViewportSize({ width: 390, height: 500 });
    await expect(onglets).toBeHidden();
    const r = await champ.boundingBox();
    expect(r.y).toBeGreaterThan(60);
    expect(r.y + r.height).toBeLessThan(500);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(onglets).toBeVisible();
});
