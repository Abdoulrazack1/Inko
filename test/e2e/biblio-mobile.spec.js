// UXD-14 : au téléphone, une seule rangée d'outils avant les couvertures.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 360, height: 740 }, hasTouch: true });

test('couverture visible d’emblée, tri et sélection rangés, retour à la barre complète', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    const favs = Array.from({ length: 8 }, (_, i) => ({ mangaId: 'bm' + i, title: 'Série ' + (8 - i), source: i % 2 ? 'mangadex' : 'novelbin', status: i % 3 ? 'reading' : 'planned', cover: '', category: i % 2 ? 'Action' : 'Calme' }));
    await page.route(/\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: favs }));
    await page.goto('/bibliotheque.html');
    const carte = page.locator('.lib2-card').first();
    await expect(carte).toBeVisible();

    // La première couverture tient entière au-dessus de la barre du bas.
    const haut = async () => (await carte.boundingBox()).y;
    await expect.poll(haut).toBeLessThan(330);
    const barre = page.locator('#tabLibrary > .lib2-toolbar');
    expect((await barre.boundingBox()).height).toBeLessThanOrEqual(48);
    await expect(page.getByRole('heading', { level: 1, name: 'Ma bibliothèque' })).toHaveCount(1);
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE });

    const filtrer = page.getByRole('button', { name: 'Trier et filtrer' });
    await filtrer.click();
    const panneau = page.getByRole('dialog', { name: 'Trier et filtrer' });
    await expect(panneau.locator('.lib-filter-label').first()).toHaveText('Trier');
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE.replace('.png', '-2.png') });
    await panneau.locator('#libSort').selectOption('title');
    await expect(carte).toContainText('Série 1');
    await panneau.getByRole('button', { name: 'Vue liste' }).click();
    await expect(page.locator('#libGrid')).toHaveClass(/lib2-list/);
    await panneau.getByRole('button', { name: 'Vue grille' }).click();
    await panneau.getByRole('button', { name: 'Voir les séries' }).click();
    await expect(panneau).toHaveCount(0);
    await expect(filtrer).toHaveAttribute('aria-expanded', 'false');

    // « ⋯ » s'ouvre aussi en feuille, que le bouton retour ferme.
    const actions = page.getByRole('dialog', { name: 'Actions' });
    await page.locator('#btnLibMore').click();
    await expect(actions.getByRole('menuitem', { name: 'Gérer les catégories…' })).toBeVisible();
    await page.goBack();
    await expect(actions).toHaveCount(0);
    // Une action referme la feuille, puis ouvre la sienne.
    await page.locator('#btnLibMore').click();
    await actions.getByRole('menuitem', { name: 'Gérer les catégories…' }).click();
    await expect(actions).toHaveCount(0);
    await expect(page.locator('#catAddInput')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#catAddInput')).toHaveCount(0);

    await expect(page.locator('.lib-etat #btnLibRefresh')).toBeVisible();   // à portée, sans menu
    await page.locator('#btnLibMore').click();
    await page.locator('#libMoreMenu #btnLibSelect').click();
    await expect(actions).toHaveCount(0);
    await expect(page.locator('#libBulkBar')).toBeVisible();
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE.replace('.png', '-3.png') });
    // UXD-77 : elle prend la place de la barre du bas, cinq actions sans défiler.
    const cinq = page.locator('#bulkActions button').filter({ visible: true });
    await expect(cinq).toHaveText(['Marquer lu', 'Télécharger', 'Liste', 'Retirer', 'Plus']);
    expect(await cinq.evaluateAll((l) => l.every((b) => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }))).toBe(true);
    await expect(cinq.first()).toHaveAttribute('aria-disabled', 'true');
    await page.locator('#bulkAll').click();
    await expect(cinq.first()).toHaveAttribute('aria-disabled', 'false');
    // Ce qui n'a pas la place dans la barre est derrière « Plus ».
    await cinq.last().click();
    await expect(page.getByRole('menuitem')).toHaveText(['Ranger dans une catégorie', 'Changer le statut', 'Étiquettes', 'Exporter en tableau', 'Changer de source']);
    await page.keyboard.press('Escape');
    await page.locator('#bulkCancel').click();
    await expect(page.locator('#libBulkBar')).toBeHidden();

    // Écran élargi : chaque outil reprend sa place, dans l'ordre, avec sa valeur.
    await page.setViewportSize({ width: 1000, height: 740 });
    await expect(page.locator('#libFilterPanel #libSort')).toHaveCount(0);
    expect(await barre.evaluate((b) => [...b.querySelectorAll('#libSearch,#btnLibFilters,#libSort,#libGroup,#libViewToggle,#btnLibSelect,#btnLibMore')].map((x) => x.id)))
        .toEqual(['libSearch', 'btnLibFilters', 'libSort', 'libGroup', 'libViewToggle', 'btnLibSelect', 'btnLibMore']);
    await expect(page.locator('#libSort')).toHaveValue('title');
    await expect(page.getByRole('button', { name: 'Filtres' })).toBeVisible();
});
