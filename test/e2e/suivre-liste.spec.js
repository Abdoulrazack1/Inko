'use strict';
// PAGE-18 : suivre une liste publique, la retrouver dans ses collections, ne
// plus la suivre, et la signaler. La suite tourne avec un seul compte : la
// liste d'un autre compte et ses réponses sont simulées, rien n'est écrit.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');

test.use({ serviceWorkers: 'block' });

test('suivre puis ne plus suivre une liste, et la signaler', async ({ page }) => {
    test.setTimeout(60000);
    await page.setViewportSize({ width: 390, height: 844 });
    await passerPremierLancement(page, { consentement: true });
    let suivie = false;
    const signalements = [];
    const liste = () => ({ id: 9301, name: 'Pépites de Sam', description: 'Ce que je conseille', owner: 'Sam', createdAt: '2026-12-01',
        items: [{ id: 'p1', source: 'mangadex', title: 'Une série', cover: '' }], abonnes: suivie ? 3 : 2, suivie, aMoi: false });
    await page.route('**/api/lists/9301', (r) => r.fulfill({ json: liste() }));
    await page.route('**/api/me/listes-suivies/9301', (r) => {
        suivie = r.request().method() === 'PUT';
        return r.fulfill({ json: { suivie } });
    });
    await page.route('**/api/lists/9301/signaler', (r) => { signalements.push(r.request().postDataJSON()); return r.fulfill({ status: 201, json: { ok: true } }); });
    await page.route('**/api/me/listes-suivies', (r) => r.fulfill({ json: suivie
        ? [{ id: 9301, name: 'Pépites de Sam', description: null, owner: 'Sam', items: 1, suivieLe: '2026-12-19' }] : [] }));

    await page.goto('/liste.html?id=9301');
    const suivre = page.locator('#plSuivre');
    await expect(suivre).toHaveText('Suivre');
    await expect(page.locator('#plAbonnes')).toHaveText(' · 2 abonnés');
    await suivre.click();
    await expect(suivre).toHaveText('Ne plus suivre');
    await expect(suivre).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#plAbonnes')).toHaveText(' · 3 abonnés');

    // Signaler : derrière « ⋯ », la raison part avec.
    const signalerPar = async () => { await page.locator('#plPlus').click(); await page.getByRole('menuitem', { name: 'Signaler' }).click(); };
    await signalerPar();
    await page.locator('.mh-modal input').fill('Spam');
    await page.locator('.mh-modal [data-act="ok"]').click();
    await expect(page.getByText('Merci, la liste est signalée')).toBeVisible();
    expect(signalements).toEqual([{ raison: 'Spam' }]);

    // La liste suivie est dans les collections, et s'y retire.
    await page.goto('/collections.html');
    const zone = page.locator('#listesSuivies');
    await expect(zone).toBeVisible();
    await expect(zone.locator('.list-card-title')).toHaveAttribute('href', 'liste.html?id=9301');
    await expect(zone.locator('.list-card-faits')).toHaveText('1 série · par Sam');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await zone.getByRole('button', { name: 'Actions sur « Pépites de Sam »' }).click();
    await page.getByRole('menuitem', { name: 'Ne plus suivre' }).click();
    await expect(zone).toBeHidden();
    expect(suivie).toBe(false);
});

test('sa propre liste : ni « Suivre » ni « Signaler »', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route('**/api/lists/9302', (r) => r.fulfill({ json: { id: 9302, name: 'À moi', owner: 'moi', items: [], abonnes: 0, suivie: false, aMoi: true } }));
    await page.goto('/liste.html?id=9302');
    await expect(page.locator('#plQr')).toBeVisible();
    await expect(page.locator('#plSuivre')).toHaveCount(0);
    await expect(page.locator('#plPlus')).toHaveCount(0);
});
