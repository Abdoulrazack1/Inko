// STA-09 : plusieurs objectifs, chacun avec sa mesure, sa période et son type.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', timezoneId: 'Europe/Paris' });

test('statistiques : ajouter, suivre et retirer des objectifs', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/stats.html');
    await page.waitForFunction(() => window.API?.isLoggedIn?.());
    // Repartir d'une liste vide, même si un essai précédent a échoué en route.
    await page.evaluate(async () => {
        await API.me.markChapter({ mangaId: 'so-1', chapterId: 'so-c1', chapter: '1', source: 'mangadex' });
        await UserData.ready?.(); UserData.setGoal({ liste: [] });
        await new Promise((ok) => setTimeout(ok, 1200));
    });
    await page.reload();
    const bloc = page.locator('#stObjectifs');
    await expect(bloc.locator('.so-vide')).toBeVisible();

    const ajouter = async (mesure, periode, cible, format) => {
        await bloc.getByRole('button', { name: 'Ajouter un objectif' }).click();
        const f = page.locator('.so-form');
        await f.locator('[name="mesure"]').selectOption(mesure);
        await f.locator('[name="periode"]').selectOption(periode);
        if (format) await f.locator('[name="format"]').selectOption(format);
        await f.locator('[name="cible"]').fill(String(cible));
        if (mesure === 'heures') {
            await expect(f.locator('.so-format')).toBeHidden();
            await expect(f.locator('.so-aide')).toBeVisible();
        }
        await page.getByRole('button', { name: 'Ajouter', exact: true }).click();
        await expect(f).toHaveCount(0);
    };
    // La base de test est partagée : on part de ce qu'elle compte déjà ce mois-ci.
    const n = await page.evaluate(async () => { const b = MHStatsObjectifs.bornes('mois'); return (await API.me.statsPeriode(b.du, b.au)).chapitres; });
    expect(n).toBeGreaterThan(0);
    await ajouter('chapitres', 'mois', n + 5);
    await expect(bloc.locator('.so-objectif')).toHaveText(new RegExp(`^\\s*${n} / ${n + 5} chapitres ce mois-ci\\s*Retirer`));
    await ajouter('chapitres', 'annee', 2, 'roman');
    await expect(bloc.locator('.so-objectif').nth(1)).toHaveText(/\d+ \/ 2 chapitres en romans cette année/);
    await ajouter('heures', 'semaine', 4);
    await expect(bloc.locator('.so-objectif').nth(2)).toContainText('heures cette semaine');
    await ajouter('chapitres', 'semaine', 1);
    await expect(bloc.locator('.so-objectif').nth(3)).toHaveText(/\d+ \/ 1 chapitre cette semaine · atteint/);
    // Le même objectif deux fois : refusé, la feuille reste ouverte.
    await bloc.getByRole('button', { name: 'Ajouter un objectif' }).click();
    await page.locator('.so-form [name="cible"]').fill('9');
    await page.getByRole('button', { name: 'Ajouter', exact: true }).click();
    await expect(page.locator('.so-form')).toBeVisible();
    await page.getByRole('button', { name: 'Annuler', exact: true }).click();
    await expect(page.locator('.so-form')).toHaveCount(0);

    await bloc.locator('.so-retirer').first().click();
    await expect(bloc.locator('.so-objectif')).toHaveCount(3);
    await page.locator('#mh-bandeau').getByRole('button', { name: 'Annuler' }).click();
    await expect(bloc.locator('.so-objectif')).toHaveCount(4);
    // Suit le compte : toujours là après rechargement.
    await page.reload();
    await expect(bloc.locator('.so-objectif')).toHaveCount(4);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (process.env.INKO_CAPTURE) { await bloc.scrollIntoViewIfNeeded(); await page.screenshot({ path: process.env.INKO_CAPTURE }); }

    await page.evaluate(async () => {
        UserData.setGoal({ liste: [] }); await API.me.deleteHistoryEntry('so-1');
        await new Promise((ok) => setTimeout(ok, 1200));
    });
});
