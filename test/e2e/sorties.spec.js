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

    const ligne = page.locator('.cf-site', { hasText: HOTE });
    await expect(ligne).toHaveClass(/cf-coupe/);
    await expect(ligne).toContainText('pas depuis le démarrage');
    const inter = ligne.getByRole('switch', { name: `Contacter ${HOTE}` });
    await expect(inter).not.toBeChecked();

    await inter.click();                                   // rallumer : sans confirmation
    await expect(inter).toBeChecked();
    await expect(ligne).not.toHaveClass(/cf-coupe/);

    await inter.click();                                   // couper : on demande d'abord
    const dialogue = page.getByRole('dialog');
    await expect(dialogue).toContainText(`Couper ${HOTE} ?`);
    await expect(inter).toBeChecked();                     // rien n'a bougé tant qu'on n'a pas répondu
    await dialogue.getByRole('button', { name: 'Couper' }).click();
    await expect(inter).not.toBeChecked();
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

test('UXD-112 : le relevé se filtre, et la page dit dans quel cas on est', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    const hote = (nom, appels, coupe = false) => ({ hote: nom, appels, echecs: 0, dernier: new Date(Date.now() - 7200000).toISOString(), dernierStatut: 200, coupe });
    const HOTES = ['openlibrary.org', 'api.mangaupdates.com', 'kitsu.app', 'ntfy.sh', 'a.example', 'b.example', 'c.example', 'd.example', 'e.example', 'f.example', 'g.example'];
    await page.route(/\/api\/instance\/sorties(\?|$)/, (r) => r.fulfill({ json: { depuis: new Date().toISOString(), hotes: [...HOTES.map((h, i) => hote(h, 10 + i)), hote('coupe.example', 0, true)] } }));
    await page.route(/\/api\/sources(\?|$)/, (r) => r.fulfill({ json: [{ id: 'x', name: 'Exemple', baseUrl: 'https://www.a.example', imageHosts: ['b.example'] }] }));
    await page.goto('/confidentialite.html');
    await expect(page.locator('.cf-mode--ici h3')).toHaveText('Avec un hub C’est ton cas');
    const lignes = page.locator('.cf-site:visible');
    await expect(page.locator('.cf-total')).toContainText('12 sites contactés');
    await expect(lignes).toHaveCount(8);                    // les autres attendent un clic
    await expect(lignes.first()).toContainText('coupe.example');
    await page.getByRole('button', { name: 'Voir les 12 sites' }).click();
    await expect(lignes).toHaveCount(12);
    const puce = (nom) => page.locator('.cf-filtres').getByRole('button', { name: nom });
    await puce(/^Sources/).click();
    await expect(lignes).toHaveCount(2);                    // le site, et l'hôte d'images qu'il annonce
    await expect(lignes.filter({ hasText: 'b.example' })).toContainText('Source : Exemple');
    await puce(/^Services/).click();
    await expect(lignes).toHaveCount(4);
    await puce(/^Coupés/).click();
    await expect(lignes).toHaveCount(1);
    await expect(puce(/^Coupés/)).toHaveAttribute('aria-pressed', 'true');
});
