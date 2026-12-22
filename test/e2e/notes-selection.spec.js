// PAGE-09 : le journal se filtre par date (mois où l'on a écrit) et
// plusieurs notes se choisissent pour être exportées ou supprimées ensemble.
// Les notes sont simulées : rien n'est écrit dans le compte de test.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

const ilYa = (jours) => new Date(Date.now() - jours * 864e5).toISOString();
const NOTES = [
    { id: 'n1', mangaId: 'ns-a', source: 'mangadex', mangaTitle: 'Série A', body: 'Récente', createdAt: ilYa(1), kind: 'note' },
    { id: 'n2', mangaId: 'ns-a', source: 'mangadex', mangaTitle: 'Série A', body: 'Du mois passé', createdAt: ilYa(20), kind: 'note' },
    { id: 'n3', mangaId: 'ns-b', source: 'mangadex', mangaTitle: 'Série B', body: 'Ancienne', createdAt: ilYa(400), kind: 'citation' },
];

test('filtrer par date, choisir des notes, les exporter puis les supprimer', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    const supprimees = [];
    await page.route(/\/me\/notes\/stats/, (r) => r.fulfill({ json: { total: 3, moods: {} } }));
    await page.route(/\/me\/notes(\?|$)/, (r) => r.fulfill({ json: { notes: NOTES, total: NOTES.length } }));
    await page.route(/\/me\/notes\/n\d$/, (r) => {
        if (r.request().method() !== 'DELETE') return r.fallback();
        supprimees.push(r.request().url().split('/').pop());
        return r.fulfill({ json: { ok: true } });
    });
    await page.goto('/notes.html');
    await page.locator('.jr-vue[data-vue="series"]').click();
    await expect(page.locator('.jr-note')).toHaveCount(3);

    // Date : 7 derniers jours, puis le mois de la note ancienne.
    const date = page.locator('#jrFiltreDate');
    await date.selectOption('j7');
    await expect(page.locator('.jr-note')).toHaveCount(1);
    await expect(page.locator('.jr-note')).toContainText('Récente');
    const mois = NOTES[2].createdAt.slice(0, 7);
    await date.selectOption(mois);
    await expect(page.locator('.jr-note')).toHaveCount(1);
    await expect(page.locator('.jr-note')).toContainText('Ancienne');
    await page.locator('#jrFiltresRaz').click();
    await expect(page.locator('.jr-note')).toHaveCount(3);

    // Sélection : deux notes cochées, exportées, puis supprimées.
    await page.getByRole('button', { name: 'Plus d’actions' }).click();
    await page.getByRole('menuitemcheckbox', { name: 'Choisir des notes' }).click();
    await expect(page.locator('#jrSelBar')).toBeVisible();
    await expect(page.locator('#jrSelExport')).toBeDisabled();
    await page.locator('[data-coche="n1"]').check();
    await page.locator('[data-coche="n3"]').check();
    await expect(page.locator('#jrSelN')).toHaveText('2 notes sélectionnées');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#jrSelExport').click()]);
    const md = await (await dl.createReadStream()).toArray().then((b) => Buffer.concat(b).toString('utf8'));
    expect(md).toContain('2 note(s)');
    expect(md).toContain('> Récente');
    expect(md).toContain('> Ancienne');
    expect(md).not.toContain('Du mois passé');

    await page.locator('#jrSelSuppr').click();
    await page.locator('.mh-modal').getByRole('button', { name: 'Supprimer' }).click();
    await expect(page.locator('.jr-note')).toHaveCount(1);
    expect(supprimees.sort()).toEqual(['n1', 'n3']);
    await expect(page.locator('#jrSelN')).toHaveText('Aucune note sélectionnée');

    // « Tout sélectionner » porte sur les notes affichées ; « Terminer » sort du mode.
    await page.locator('#jrSelTout').click();
    await expect(page.locator('#jrSelN')).toHaveText('1 note sélectionnée');
    await page.locator('#jrSelFin').click();
    await expect(page.locator('#jrSelBar')).toBeHidden();
    await expect(page.locator('.jr-note-coche')).toHaveCount(0);
});
