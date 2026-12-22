// DEC-01 : le calendrier des sorties, au mois et à la semaine. Horloge figée au 1er décembre 2026.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

const serie = (id, title, jour, plus) => ({ mangaId: id, source: 'weebcentral', title, cover: null, status: 'reading', latestAt: `${jour}T10:00:00+01:00`, lastChapter: 41, rythme: 'hebdo', rythmeJours: 7, etiquettes: [], ...plus });
const SERIES = [
    serie('k1', 'Kaze no Uta', '2026-11-27'), serie('k2', 'Le Dernier Phare', '2026-11-27', { lastChapter: 8 }),
    serie('k3', 'Lune de papier', '2026-11-27', { lastChapter: 102 }), serie('k4', 'Sous la neige', '2026-11-27', { lastChapter: 3 }),
    serie('k5', 'Rouge carmin', '2026-11-30', { rythme: 'mensuel', rythmeJours: 30 }), serie('k6', 'Archives', '2026-11-12', { rythme: 'irregulier', rythmeJours: 19 }),
    serie('k7', 'Minuit trente', '2026-11-23'),
];
async function preparer(page, l, h, theme, favs = SERIES) {
    await page.setViewportSize({ width: l, height: h });
    await figer(page, theme);
    await page.route(/\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: favs }));
    await page.goto('/calendrier.html');
}
const debord = (page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const photo = (page, nom) => process.env.INKO_CAPTURE && page.screenshot({ path: `${process.env.INKO_CAPTURE}-${nom}.png`, fullPage: true });

for (const theme of ['dark', 'light']) test(`au PC, le mois : un jour choisi se détaille, thème ${theme}`, async ({ page }) => {
    await preparer(page, 1440, 900, theme);
    await expect(page.locator('#calPeriode')).toHaveText('Décembre 2026');
    await expect(page.locator('.cal-case')).toHaveCount(35);
    await expect(page.locator('.cal-case.auj')).toHaveAttribute('data-jour', '2026-12-01');
    const vendredi = page.getByRole('button', { name: 'vendredi 4 décembre : 4 sorties' });
    await expect(vendredi.locator('.cal-mini')).toHaveCount(3);
    await expect(vendredi.locator('.cal-plus')).toHaveText('+1');
    await vendredi.click();
    const jour = page.locator('#calJour');
    await expect(jour.getByRole('heading')).toHaveText('Vendredi 4 décembre');
    await expect(jour.getByRole('link')).toHaveCount(4);
    await expect(jour.getByRole('link', { name: /Kaze no Uta/ })).toContainText('Chap. 42 · Estimé');
    await expect(jour.getByRole('link', { name: /Kaze no Uta/ })).toHaveAttribute('href', 'serie.html?id=k1&source=weebcentral');
    await photo(page, `mois-${theme}`);
    // Au clavier, d'un jour à l'autre puis d'une semaine à l'autre.
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Enter');
    await expect(jour.getByRole('heading')).toHaveText('Jeudi 10 décembre');
    await expect(jour).toContainText('Rien de prévu');
    await expect(page.locator('[data-jour="2026-12-10"]')).toBeFocused();
    // Le mois d'avant garde ce qui est paru ; « Aujourd'hui » ramène.
    await page.getByRole('button', { name: 'Période précédente' }).click();
    await expect(page.locator('#calPeriode')).toHaveText('Novembre 2026');
    await page.locator('[data-jour="2026-11-12"]').click();
    await expect(jour.getByRole('link', { name: /Archives/ })).toContainText('Chap. 41 · Sorti');
    await page.getByRole('button', { name: 'Aujourd’hui' }).click();
    await expect(page.locator('#calPeriode')).toHaveText('Décembre 2026');
    await expect(page.getByRole('button', { name: 'Aujourd’hui' })).toBeHidden();
    // Trois mois, pas plus : au-delà, on ne sait rien.
    for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Période suivante' }).click();
    await expect(page.getByRole('button', { name: 'Période suivante' })).toBeDisabled();
    expect(await debord(page)).toBeLessThanOrEqual(0);
});

for (const theme of ['light', 'dark']) test(`au téléphone, la semaine d'abord, thème ${theme}`, async ({ page }) => {
    await preparer(page, 390, 844, theme);
    await expect(page.locator('.cal-colonne')).toHaveCount(7);
    await expect(page.locator('.cal-colonne.auj h2')).toContainText('mardi');
    await expect(page.locator('.cal-colonne').nth(4).getByRole('link')).toHaveCount(4);
    await expect(page.locator('.cal-colonne').nth(0)).toContainText('Rouge carmin');
    await expect(page.locator('.cal-colonne').nth(0)).toContainText('En retard');
    await expect(page.locator('.cal-colonne').nth(1)).toContainText('Rien de prévu');
    await photo(page, `sem-m-${theme}`);
    expect(await debord(page)).toBeLessThanOrEqual(0);
    await page.getByRole('button', { name: 'Mois' }).click();
    await page.locator('[data-jour="2026-12-04"]').click();
    await expect(page.locator('#calJour').getByRole('link')).toHaveCount(4);
    await photo(page, `mois-m-${theme}`);
    expect(await debord(page)).toBeLessThanOrEqual(0);
    // La vue choisie est gardée.
    await page.reload();
    await expect(page.locator('.cal-case')).toHaveCount(35);
});

test('la semaine au PC, puis le fichier pour l’agenda', async ({ page }) => {
    await preparer(page, 1280, 900, 'dark');
    await page.getByRole('button', { name: 'Semaine' }).click();
    await expect(page.locator('#calPeriode')).toHaveText(/30 novembre.+6 décembre 2026/);
    await photo(page, 'sem-b');
    await page.getByRole('button', { name: 'Vers mon agenda' }).click();
    const fen = page.getByRole('dialog', { name: 'Vers ton agenda' });
    await expect(fen.getByRole('link', { name: /Un abonnement/ })).toHaveAttribute('href', 'parametres.html#cardFlux');
    await photo(page, 'agenda');
    const [f] = await Promise.all([page.waitForEvent('download'), fen.getByRole('button', { name: /Un fichier/ }).click()]);
    expect(f.suggestedFilename()).toBe('inko-sorties.ics');
    const t = fs.readFileSync(await f.path(), 'utf8');
    expect(t).toContain('SUMMARY:Kaze no Uta\\, chap. 42 : sortie probable');
    expect(t).not.toContain('Archives');
    await expect(fen).toHaveCount(0);
});

test('sans sortie connue, l’écran le dit et mène à la vérification', async ({ page }) => {
    await preparer(page, 390, 844, 'dark', [serie('x', 'Neuve', '2026-11-27', { latestAt: null })]);
    await expect(page.getByText('Aucune sortie à placer')).toBeVisible();
    await page.getByRole('link', { name: 'Vérifier mes séries' }).click();
    await expect(page.locator('.lib2-tab[data-tab="updates"]')).toHaveAttribute('aria-selected', 'true');
});

test('la bibliothèque mène au calendrier depuis « À venir »', async ({ page }) => {
    await preparer(page, 1280, 900, 'light');
    await page.goto('/bibliotheque.html#updates');
    await page.getByRole('link', { name: 'Voir le calendrier' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Calendrier des sorties');
});
