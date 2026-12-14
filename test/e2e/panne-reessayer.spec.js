// DS-01 : quand le serveur tombe, chaque page le dit et propose de réessayer.
const { test, expect } = require('@playwright/test');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

const PAGES = ['accueil', 'bibliotheque', 'catalogue', 'recherche?q=naruto', 'serie?id=x&source=weebcentral',
    'chapitre?manga=x&chapter=c&source=weebcentral', 'notifications', 'profil', 'collections', 'collection-detail?id=1',
    'liste?id=1', 'notes', 'stats', 'import', 'u?u=Lecteur', 'comparer?manga=x&chapter=c&source=weebcentral'];

async function preparer(page, etat) {
    await page.addInitScript(() => { localStorage.setItem('inko_tour_done', '1'); localStorage.setItem('mh_eula_v2', '1'); });
    await page.goto('/accueil.html', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.API?.isLoggedIn?.(), null, { timeout: 15000 });
    await page.route(/\/api\//, (r) => (!etat.panne || /auth\/|health|config|version/.test(r.request().url()) ? r.fallback() : r.fulfill({ status: 500, json: { error: 'panne' } })));
}
const bouton = (page) => page.getByRole('button', { name: 'Réessayer' }).filter({ visible: true });

test('toutes les pages proposent de réessayer', async ({ page }) => {
    test.setTimeout(240000);
    await preparer(page, { panne: true });
    for (const p of PAGES) {
        const [nom, q] = p.split('?');
        await page.goto(`/${nom}.html${q ? '?' + q : ''}`, { waitUntil: 'domcontentloaded' });
        await expect(bouton(page).first(), nom).toBeVisible({ timeout: 20000 });
    }
});

test('profil : un seul bandeau, rien de faux, et tout revient d’un geste', async ({ page }) => {
    test.setTimeout(90000);
    const etat = { panne: true };
    await preparer(page, etat);
    await page.goto('/profil.html', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.profil-pas-charge').first()).toBeAttached();
    await expect(page.locator('#profilPanne')).toHaveCount(1);
    await expect(page.locator('#lastReadEmpty')).toBeHidden();
    if (process.env.INKO_CAPTURE) { await page.waitForTimeout(1500); await page.screenshot({ path: process.env.INKO_CAPTURE, fullPage: true }); }
    etat.panne = false;
    await bouton(page).first().click();
    await expect(page.locator('#profilPanne')).toHaveCount(0);
    await expect(page.locator('.profil-pas-charge')).toHaveCount(0);
    await expect(page.locator('#heatmap .heatmap-cell').first()).toBeAttached();
});
