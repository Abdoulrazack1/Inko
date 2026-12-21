// CNF-06 : « Ce qui sort de ta machine » — relevé et interrupteur par hôte.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 1280, height: 900 } });

const HOTE = 'inko-e2e.invalid';
test.afterEach(async ({ request }) => {
    // Rien ne reste coupé après le test.
    const jeton = await request.post('/api/auth/local').then((r) => r.json()).then((j) => j.token).catch(() => null);
    if (jeton) await request.put(`/api/instance/sorties/${HOTE}`, { data: { coupe: false }, headers: { Authorization: `Bearer ${jeton}` } });
});

test('un site coupé se voit, se rallume et se recoupe, avec confirmation', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/confidentialite.html');
    // Coupé d'avance par l'API : il n'a aucun appel, mais doit rester visible.
    const coupe = await page.evaluate(async (h) => { await window.API.ready; return window.API.couperHote(h, true); }, HOTE);
    expect(coupe).toEqual({ hote: HOTE, coupe: true });
    await page.getByRole('button', { name: 'Actualiser' }).click();

    const ligne = page.locator('.cf-table tbody tr', { hasText: HOTE });
    await expect(ligne).toHaveClass(/cf-coupe/);
    await expect(ligne).toContainText('pas depuis le démarrage');
    const inter = ligne.getByRole('switch', { name: `Contacter ${HOTE}` });
    await expect(inter).toHaveAttribute('aria-checked', 'false');

    await inter.click();                                   // rallumer : sans confirmation
    await expect(inter).toHaveAttribute('aria-checked', 'true');
    await expect(ligne).not.toHaveClass(/cf-coupe/);

    await inter.click();                                   // couper : on demande d'abord
    const dialogue = page.getByRole('dialog');
    await expect(dialogue).toContainText(`Couper ${HOTE} ?`);
    await dialogue.getByRole('button', { name: 'Couper' }).click();
    await expect(inter).toHaveAttribute('aria-checked', 'false');
    const liste = await page.evaluate(() => window.API.sorties());
    expect(liste.hotes.find((h) => h.hote === HOTE)).toMatchObject({ coupe: true, appels: 0 });
});

test('le relevé ne garde que le nom des sites, et refuse un nom invalide', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/confidentialite.html');
    await expect(page.locator('#cfSorties')).not.toHaveAttribute('aria-busy', 'true');
    const r = await page.evaluate(async () => {
        const l = await window.API.sorties();
        let refus = null;
        try { await window.API.couperHote('../../etc', true); } catch (e) { refus = e.status || e.message; }
        return { l, refus };
    });
    expect(typeof r.l.depuis).toBe('string');
    for (const h of r.l.hotes) expect(h.hote).not.toMatch(/[/?#]/);
    expect(r.refus).toBeTruthy();
});
