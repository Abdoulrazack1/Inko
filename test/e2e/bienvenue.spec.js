// HUB-01 : l'assistant de premier lancement.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement, EULA_KEY } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 1280, height: 900 } });

const etapeVisible = (page) => page.locator('.bv-etape:not([hidden]) h2');

// L'étape « Sources » désactive des sources, et le réglage suit le compte de
// test : sans ce nettoyage, les specs suivantes (catalogue-liste) ne
// voyaient plus qu'une source.
test.afterEach(async ({ page }) => {
    await page.evaluate(async () => {
        try { localStorage.removeItem('inko_disabled_sources'); } catch (e) { /* stockage fermé */ }
        if (window.API?.isLoggedIn?.()) await window.API.me.saveSettings({ disabledSources: [] }).catch(() => {});
    }).catch(() => {});
});

test('six étapes, une à la fois, chacune appliquée tout de suite', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/bienvenue.html');
    await expect(page.locator('#bvEtapes li')).toHaveCount(6);
    await expect(etapeVisible(page)).toHaveText('Quelle langue ?');
    await expect(page.locator('#bvEtapes [aria-current="step"]')).toContainText('Langue');
    await expect(page.locator('#bvPrec')).toBeHidden();

    await page.locator('#bvSuiv').click();
    await expect(etapeVisible(page)).toHaveText('Clair ou sombre ?');
    await expect(etapeVisible(page)).toBeFocused();
    await page.getByRole('radio', { name: 'Sombre' }).check();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('radio', { name: 'Clair', exact: true }).check();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    await page.locator('#bvSuiv').click();
    await expect(etapeVisible(page)).toHaveText('Où lire ?');
    const cases = page.locator('#bvSources input[data-source]');
    await expect(cases.first()).toBeVisible();
    const n = await cases.count();
    const premiere = await cases.first().getAttribute('data-source');
    await cases.first().uncheck();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('inko_disabled_sources') || '[]'))).toContain(premiere);
    // On ne peut pas tout décocher : la dernière reste.
    for (let k = 1; k < n; k++) await cases.nth(k).click();
    await expect(page.locator('#bvSources input[data-source]:checked')).toHaveCount(1);
    await cases.first().check();

    // Quitter et revenir reprend à la même étape.
    await page.reload();
    await expect(etapeVisible(page)).toHaveText('Où lire ?');

    await page.locator('#bvPasser').click();
    await expect(etapeVisible(page)).toHaveText('Tu lisais déjà ailleurs ?');
    await expect(page.getByRole('button', { name: 'Choisir le fichier' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Importer des fichiers' })).toHaveAttribute('href', 'import.html');
    await page.locator('#bvPasser').click();
    await expect(etapeVisible(page)).toHaveText('Garde une copie');
    await expect(page.getByRole('button', { name: 'Créer la sauvegarde' })).toBeVisible();
    await page.locator('#bvSuiv').click();
    await expect(etapeVisible(page)).toHaveText('Et sur ton autre appareil ?');
    await expect(page.locator('#bvSuiv')).toHaveText('Terminer');
    await expect(page.getByRole('button', { name: 'Afficher le code' })).toBeVisible();
    await page.locator('#bvSuiv').click();
    await expect(etapeVisible(page)).toHaveText('C’est prêt');
    await expect(page.locator('#bvSuiv')).toBeHidden();
    await expect(page.locator('#bvPasser')).toBeHidden();
    await expect(page.locator('.bv-fin .chemin')).toHaveCount(3);
    await expect(page.locator('#bvEtapes .fait')).toHaveCount(6);
    const etat = await page.evaluate(() => JSON.parse(localStorage.getItem('inko_bienvenue')));
    expect(etat.fini).toBe(true);
    expect(etat.vues).toEqual(expect.arrayContaining(['theme', 'sauvegarde', 'appareil']));
    expect(etat.vues).not.toContain('import');
});

test('les traits du fil mènent à une étape, et l’assistant fini repart du début', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.addInitScript(() => localStorage.setItem('inko_bienvenue', JSON.stringify({ etape: 6, vues: [], fini: true })));
    await page.goto('/bienvenue.html');
    await expect(etapeVisible(page)).toHaveText('Quelle langue ?');
    await page.locator('#bvEtapes').getByRole('button', { name: /Sauvegarde/ }).click();
    await expect(etapeVisible(page)).toHaveText('Garde une copie');
    await page.locator('#bvPrec').click();
    await expect(etapeVisible(page)).toHaveText('Tu lisais déjà ailleurs ?');
});

test('les paramètres et la fin de la visite y mènent', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/parametres.html#aide');
    await expect(page.getByRole('link', { name: 'Ouvrir l’assistant' })).toHaveAttribute('href', 'bienvenue.html');
});

test('la dernière diapositive de la visite propose l’assistant', async ({ page }) => {
    await page.addInitScript(([e]) => { localStorage.setItem(e, '1'); localStorage.setItem('inko_consent', '1'); localStorage.setItem('inko_tour_reprise', '2'); }, [EULA_KEY]);
    await page.goto('/accueil.html');
    const lien = page.locator('.itr-lien');
    await expect(lien).toContainText('Régler Inko pas à pas');
    await lien.click();
    await page.waitForURL(/bienvenue\.html/);
    expect(await page.evaluate(() => localStorage.getItem('inko_tour_done'))).toBe('1');
});

// UXD-98 : la feuille en deux volets sur PC, l'affiche au-dessus au téléphone.
for (const largeur of [390, 768, 1280]) {
    test(`chaque étape tient dans l’écran, sans défilement de côté (${largeur} px)`, async ({ page }) => {
        await page.setViewportSize({ width: largeur, height: 844 });
        await passerPremierLancement(page, { consentement: true });
        await page.goto('/bienvenue.html');
        for (let k = 0; k < 7; k++) {
            const etape = page.locator('.bv-etape:not([hidden])');
            await expect(etape.locator('.as-affiche')).toBeVisible();
            if (k === 2) await expect(page.locator('#bvSources .bascule').first()).toBeVisible();
            expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `étape ${k + 1}`).toBeLessThanOrEqual(0);
            const boites = await etape.evaluate((e) => [e.querySelector('.as-affiche'), e.querySelector('.as-corps')].map((x) => { const r = x.getBoundingClientRect(); return { x: r.left, y: r.top, bas: r.bottom }; }));
            if (largeur > 860) expect(boites[1].x).toBeGreaterThan(boites[0].x);
            else expect(boites[1].y).toBeGreaterThanOrEqual(boites[0].bas - 1);
            // Les gestes restent sous les yeux, au-dessus de la barre du bas.
            if (k < 6) { await expect(page.locator('#bvSuiv')).toBeInViewport({ ratio: 1 }); await page.locator('#bvSuiv').click(); }
        }
    });
}

test('le thème se choisit sur son aperçu, au clic comme au clavier', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.addInitScript(() => localStorage.setItem('inko_bienvenue', JSON.stringify({ etape: 1, vues: [], fini: false })));
    await page.goto('/bienvenue.html');
    await page.locator('.bv-themes label', { hasText: 'Noir pur' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'amoled');
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'contrast');
    await page.locator('.bv-themes label', { hasText: 'Clair' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('C44 : téléphone couché, les réponses ne passent sous aucune barre', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto('/bienvenue.html');
    const langues = page.locator('.bv-langues label');
    await expect(langues.first()).toBeVisible();
    const bas = (await page.locator('.mobile-nav').boundingBox()).y;
    for (const l of await langues.all()) { const b = await l.boundingBox(); expect(b.y + b.height).toBeLessThanOrEqual(bas); }
    const suite = await page.locator('.as-nav').boundingBox(), choix = await langues.first().boundingBox();
    expect(suite.x + suite.width).toBeLessThanOrEqual(choix.x);
});
