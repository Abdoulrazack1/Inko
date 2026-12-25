// UXD-107 : ce que voit quelqu'un qui ouvre Inko pour la première fois.
const { test, expect } = require('@playwright/test');
const { bloquantes } = require('../helpers/axe');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

/** Un appareil neuf, une seule fois : ce que la personne choisit ensuite reste d'une page à l'autre. */
async function neuf(page, theme, deja = []) {
    await page.addInitScript(([t, d]) => {
        if (sessionStorage.getItem('neuf')) return;
        sessionStorage.setItem('neuf', '1');
        localStorage.setItem('mh_prefs', JSON.stringify({ theme: t }));
        for (const k of d) localStorage.setItem(k, '1');
    }, [theme, deja]);
}
const tient = async (page, sel) => {
    const b = await page.locator(sel).boundingBox(), h = page.viewportSize().height;
    return b.y >= 0 && b.y + b.height <= h;
};

for (const [largeur, hauteur, theme] of /** @type {[number, number, 'light' | 'dark'][]} */ ([[1280, 800, 'light'], [360, 640, 'dark']])) {
    test(`conditions, refus, accord, puis la visite — ${largeur} × ${hauteur}`, async ({ page }) => {
        await page.setViewportSize({ width: largeur, height: hauteur });
        await neuf(page, theme);
        await page.goto('/accueil.html');
        const conditions = page.getByRole('dialog', { name: 'Conditions d’utilisation' });
        await expect(conditions.getByRole('heading')).toHaveText('Bienvenue dans Inko');
        await expect(conditions.getByRole('listitem')).toHaveCount(4);
        let axe = await bloquantes(page);
        expect(axe.nombre, axe.rapport).toBe(0);
        // Les gestes restent à portée sans défiler, même sur un petit écran.
        for (const s of ['#mh-eula-check', '#mh-eula-no', '#mh-eula-yes']) expect(await tient(page, s), s).toBe(true);
        // La visite attend l'accord : un seul écran à la fois.
        await page.waitForTimeout(900);
        await expect(page.locator('.itr-veil')).toHaveCount(0);
        await expect(conditions.getByRole('button', { name: 'Continuer' })).toBeDisabled();

        // Refuser se retient d'une page à l'autre, et se reprend.
        await conditions.getByRole('button', { name: 'Refuser' }).click();
        await page.goto('/catalogue.html');
        const refus = page.getByRole('dialog', { name: 'Conditions refusées' });
        await expect(refus).toContainText('Rien n’a été supprimé');
        await page.keyboard.press('Escape');
        await expect(refus).toBeVisible();
        await refus.getByRole('button', { name: 'Revenir sur ma décision' }).click();
        await conditions.getByRole('checkbox').check();
        await conditions.getByRole('button', { name: 'Continuer' }).click();
        await expect(conditions).toHaveCount(0);

        const visite = page.getByRole('dialog', { name: 'Visite guidée' });
        await expect(visite).toContainText('1 sur 3');
        axe = await bloquantes(page);
        expect(axe.nombre, axe.rapport).toBe(0);
        const suivant = visite.locator('.itr-next');
        await expect(suivant).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(visite.getByRole('heading')).toHaveText('Trouve, range, suis');
        await expect(suivant).toBeFocused();
        // Entrée sur « Retour » recule : elle avançait.
        await visite.getByRole('button', { name: 'Retour' }).focus();
        await page.keyboard.press('Enter');
        await expect(visite).toContainText('1 sur 3');
        await page.keyboard.press('ArrowRight');
        await page.keyboard.press('ArrowRight');
        await expect(visite.getByRole('link', { name: 'Régler Inko pas à pas' })).toBeVisible();
        expect(await tient(page, '.itr-next')).toBe(true);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await visite.getByRole('button', { name: 'Commencer' }).click();
        await expect(visite).toHaveCount(0);

        await page.reload();
        await expect(page.locator('main')).toBeVisible();
        await page.waitForTimeout(900);
        await expect(page.locator('.pl-voile')).toHaveCount(0);
    });
}

test('« Plus tard » reprend la visite où elle en était', async ({ page }) => {
    await neuf(page, 'light', ['mh_eula_v2', 'inko_consent']);
    await page.goto('/accueil.html');
    const visite = page.getByRole('dialog', { name: 'Visite guidée' });
    await visite.getByRole('button', { name: 'Suivant' }).click();
    await visite.getByRole('button', { name: 'Plus tard' }).click();
    await expect(visite).toHaveCount(0);
    await page.reload();
    await expect(visite).toContainText('2 sur 3');
    await visite.getByRole('button', { name: 'Passer la visite' }).click();
    await page.reload();
    await page.waitForTimeout(900);
    await expect(visite).toHaveCount(0);
});

test('l’écran des conditions n’arrive pas : la page reste fermée, on peut réessayer', async ({ page }) => {
    await neuf(page, 'light');
    await page.route(/premier-lancement\.js/, (r) => r.abort());
    await page.goto('/accueil.html');
    const b = page.getByRole('button', { name: 'Réessayer' });
    await expect(b).toBeFocused();
    await page.unroute(/premier-lancement\.js/);
    await b.click();
    await expect(page.getByRole('dialog', { name: 'Conditions d’utilisation' })).toBeVisible();
});

test('l’astuce d’une page : un mot, « Compris », et elle ne revient pas', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await neuf(page, 'light', ['mh_eula_v2', 'inko_consent', 'inko_tour_done']);
    // Une source qui refuse affiche son erreur, et l'astuce se tait : ici, elle répond.
    await page.route(/\/api\/.*mangas\/search/, (r) => r.fulfill({ json: { total: 1, results: [{ id: 'a1', title: 'Série', cover: '' }] } }));
    await page.goto('/catalogue.html');
    const astuce = page.locator('.itr-astuce');
    await expect(astuce).toContainText('Choisis une source');
    // Au-dessus de la barre du bas, et dans l'écran.
    const b = await astuce.boundingBox(), barre = await page.locator('.mobile-nav, .mh-onglets, nav[aria-label*="Navigation"]').last().boundingBox();
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(390);
    if (barre && barre.y > 700) expect(b.y + b.height).toBeLessThanOrEqual(barre.y);
    await astuce.getByRole('button', { name: 'Compris' }).click();
    await expect(astuce).toHaveCount(0);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('inko_astuces_vues')))).toContain('catalogue');
});
