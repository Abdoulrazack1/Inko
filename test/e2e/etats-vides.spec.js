// DS-07 : chaque écran vide dit quoi faire ensuite, et offre la sortie.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

async function serie(page, chapitres) {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/sources\/[^/]+\/mangas\/vide-e2e(\?|$)/, (r) => r.fulfill({ json: { id: 'vide-e2e', title: 'Série sans chapitre', description: '', genres: [], authors: [], cover: '' } }));
    await page.route(/\/mangas\/vide-e2e\/chapters/, (r) => r.fulfill({ json: { results: chapitres, total: chapitres.length } }));
    await page.goto('/serie.html?id=vide-e2e&source=mangadex');
}

test('une série sans chapitre mène ailleurs', async ({ page }) => {
    await serie(page, []);
    const apercu = page.locator('#apercuChapsList');
    await expect(apercu.getByText('Aucun chapitre sur cette source')).toBeVisible();
    await expect(apercu.getByRole('link', { name: 'Chercher ce titre ailleurs' })).toHaveAttribute('href', /recherche\.html\?q=S%C3%A9rie%20sans%20chapitre/);
    await page.locator('[data-tab="chapitres"]').click();
    await expect(page.locator('#chapsList').getByRole('button', { name: 'Réessayer' })).toBeVisible();
});

test('un filtre qui ne trouve rien se retire en un clic', async ({ page }) => {
    await serie(page, [{ id: 'e1', chapter: 1, title: 'Un', lang: 'fr' }, { id: 'e2', chapter: 2, title: 'Deux', lang: 'fr' }]);
    await page.locator('[data-tab="chapitres"]').click();
    await page.locator('#chapSearch').fill('999');
    await expect(page.locator('#chapsList')).toContainText('Aucun chapitre ne correspond à « 999 »');
    await page.getByRole('button', { name: 'Voir tous les chapitres' }).click();
    await expect(page.locator('#chapsList .chapter-row')).toHaveCount(2);
    await expect(page.locator('#chapSearch')).toHaveValue('');
});

test('la cloche vide dit d’où viendront les notifications', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/notifications(\?|$)/, (r) => r.fulfill({ json: { items: [], unread: 0 } }));
    await page.goto('/bibliotheque.html');
    const cloche = page.locator('#btnNotif');
    test.skip(!(await cloche.count()), 'cloche réservée aux comptes connectés');
    await cloche.click();
    const dd = page.locator('#notifDropdown');
    await expect(dd.getByText('Aucune notification')).toBeVisible();
    await expect(dd.getByRole('link', { name: 'Ma bibliothèque' })).toBeVisible();
});

test('la palette sans résultat propose de chercher dans les sources', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/bibliotheque.html');
    await page.evaluate(() => window.MH.openCommandPalette());
    await page.locator('#cmdInput').fill('zzqxwv');
    await expect(page.getByRole('link', { name: 'Chercher « zzqxwv » dans les sources' })).toHaveAttribute('href', 'recherche.html?q=zzqxwv');
});
