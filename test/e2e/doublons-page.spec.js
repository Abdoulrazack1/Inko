// BIB-18 : la page des séries en double — comparer, choisir, fusionner en lot.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

const FAVORIS = [
    { mangaId: 'op-w', source: 'weebcentral', title: 'One Piece', cover: null, lastChapter: '1130' },
    { mangaId: 'op-m', source: 'mangadex', title: 'ONE PIECE', cover: null, lastChapter: '1128' },
    { mangaId: 'bl-w', source: 'weebcentral', title: 'Blue Lock', cover: null },
    { mangaId: 'bl-m', source: 'mangadex', title: 'Blue Lock!', cover: null },
    { mangaId: 'seul', source: 'mangadex', title: 'Berserk', cover: null },
];

async function preparer(page, migrations) {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/api\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: FAVORIS }));
    await page.route(/\/api\/me\/read-chapters(\?|$)/, (r) => r.fulfill({ json: { 'op-m': ['a', 'b', 'c'] } }));
    await page.route(/\/api\/me\/progress(\?|$)/, (r) => r.fulfill({ json: { 'op-m': { chapter: '42', updatedAt: new Date().toISOString() } } }));
    await page.route(/\/api\/me\/migrate$/, (r) => { migrations.push(r.request().postDataJSON()); return r.fulfill({ json: { ok: true, id: 'mig' + migrations.length } }); });
}

test('deux groupes côte à côte, le plus avancé choisi par défaut, fusion en lot', async ({ page }) => {
    const migrations = [];
    await preparer(page, migrations);
    await page.goto('/doublons.html');
    const groupes = page.locator('.db-groupe');
    await expect(groupes).toHaveCount(2);
    // One Piece : MangaDex (chapitre 42, trois lus) est en tête et choisi.
    const op = groupes.filter({ hasText: 'ONE PIECE' });
    await expect(op.locator('.db-carte').first()).toHaveClass(/on/);
    await expect(op.locator('.db-carte').first()).toContainText('3');
    // Blue Lock : on garde la deuxième source.
    const bl = groupes.filter({ hasText: 'Blue Lock' });
    await bl.locator('.db-carte').nth(1).click();
    await expect(bl.locator('.db-carte').nth(1)).toHaveClass(/on/);
    await expect(page.locator('#dbFusionner')).toHaveText('Fusionner 2 séries');
    await page.locator('#dbFusionner').click();
    await expect(page.locator('#dbEtat')).toContainText('2 séries fusionnées');
    expect(migrations.map((m) => `${m.de.mangaId}→${m.vers.mangaId}`).sort()).toEqual(['bl-w→bl-m', 'op-w→op-m'].sort());
    await expect(page.locator('#dbListe')).toContainText('Aucune série suivie en double');
});

test('un groupe décoché n’est pas fusionné', async ({ page }) => {
    const migrations = [];
    await preparer(page, migrations);
    await page.goto('/doublons.html');
    await expect(page.locator('.db-groupe')).toHaveCount(2);
    await page.locator('.db-groupe').filter({ hasText: 'Blue Lock' }).locator('input[data-groupe]').uncheck();
    await expect(page.locator('#dbTout')).not.toBeChecked();
    await expect(page.locator('#dbFusionner')).toHaveText('Fusionner 1 série');
    await page.locator('#dbFusionner').click();
    await expect(page.locator('#dbEtat')).toContainText('1 série fusionnée');
    expect(migrations).toHaveLength(1);
    await expect(page.locator('.db-groupe')).toHaveCount(1);
});
