// DS-12 : la page « Système de style » — composants, jetons, contrôle, dans les cinq thèmes.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
const { bloquantes } = require('../helpers/axe');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

const ouvrir = async (page, ancre = '') => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/systeme.html' + ancre);
    await expect(page.locator('#syFaits li')).toHaveCount(4);
};
const tab = (page, name) => page.locator('#syVues').getByRole('tab', { name });

test('les cinq thèmes : lisibles, sans débordement, et rien n’est gardé', async ({ page }) => {
    test.setTimeout(90000);
    await ouvrir(page);
    const avant = await page.locator('html').getAttribute('data-theme');
    for (const nom of ['Clair', 'Sombre', 'Noir', 'Contraste', 'Liseuse']) {
        const b = page.locator('#syThemes').getByRole('button', { name: nom });
        await b.click();
        await expect(b).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('#syThemes [aria-pressed="true"]')).toHaveCount(1);
        const { nombre, rapport } = await bloquantes(page);
        expect(nombre, `${nom}\n${rapport}`).toBe(0);
        for (const largeur of [1280, 390]) {
            await page.setViewportSize({ width: largeur, height: 844 });
            expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${nom} à ${largeur} px`).toBeLessThanOrEqual(0);
        }
        await page.setViewportSize({ width: 1280, height: 844 });
    }
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', avant);
    await expect(page.locator('html')).not.toHaveAttribute('data-encre', /.*/);
});

test('trois vues au clavier, un filtre, et aucun jeton appelé dans le vide', async ({ page }) => {
    await ouvrir(page);
    await expect(page.locator('#syComposants')).toBeVisible();
    await tab(page, 'Composants').focus();
    await page.keyboard.press('ArrowRight');
    await expect(tab(page, 'Jetons')).toBeFocused();
    await expect(page.locator('#syComposants')).toBeHidden();

    await page.getByRole('searchbox', { name: 'Filtrer les jetons' }).fill('élévations');
    await expect(page.locator('.sy-fam:visible h2')).toHaveText(['Élévations']);
    await page.getByRole('searchbox', { name: 'Filtrer les jetons' }).fill('introuvable');
    await expect(page.locator('#syRien')).toBeVisible();

    await page.goto('/systeme.html#controle');
    await page.reload();
    await expect(tab(page, /Contrôle/)).toHaveAttribute('aria-selected', 'true');
    // Un jeton appelé et défini nulle part est un défaut : la page le dit, l'essai l'arrête.
    await expect(page.locator('.sy-ctl').first()).toContainText('appelés, définis nulle part');
    await expect(page.locator('.sy-ctl').first().locator('li')).toHaveText([]);
});

test('le code se copie, et les gestes montrés sont les vrais', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await ouvrir(page, '#boutons');
    await page.locator('#boutons').getByRole('button', { name: 'Neutre' }).click();
    await expect(page.locator('.toast')).toHaveText('Code copié');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('<button type="button" class="btn btn-secondary">Comparer</button>');

    const essayer = (nom) => page.getByRole('button', { name: `Essayer : ${nom}` });
    await essayer('Question').click();
    await expect(page.getByRole('dialog', { name: 'Retirer cette série ?' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(essayer('Question')).toBeFocused();
    await essayer('Menu').click();
    await expect(page.getByRole('menuitemcheckbox', { name: 'Épinglée' })).toBeVisible();
    await page.keyboard.press('Escape');
    await essayer('Feuille').click();
    await expect(page.getByRole('dialog', { name: 'Trier' })).toBeVisible();
});
