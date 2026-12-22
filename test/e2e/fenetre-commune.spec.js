// DS-04 : une seule fenêtre modale. Chaque fenêtre a un nom, le focus y
// entre et y reste, Échap ferme, et le focus revient au bouton qui l'a ouverte.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

/** Tab dix fois : le focus ne quitte jamais le dialogue. */
async function tabResteDedans(page, dialogue) {
    for (let i = 0; i < 10; i++) {
        await page.keyboard.press(i % 3 === 2 ? 'Shift+Tab' : 'Tab');
        expect(await dialogue.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    }
}

for (const [nom, width, height] of [['téléphone', 390, 844], ['bureau', 1280, 800]]) {
    test('« Nouvelle liste » est un vrai dialogue : ' + nom, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await passerPremierLancement(page, { consentement: true });
        await page.route(/\/me\/lists(\?|$)/, (r) => (r.request().method() === 'GET' ? r.fulfill({ json: [] }) : r.continue()));
        await page.goto('/collections.html');
        // Sans aucune liste, il n'y a que l'invitation du milieu ; le bouton du haut
        // se cache quand la réponse arrive, et le focus ne pourrait pas lui revenir.
        const bouton = page.locator('#listsState [data-vide-act]');
        await expect(page.locator('#btnNewList')).toBeHidden();
        await bouton.focus();
        await page.keyboard.press('Enter');
        const dialogue = page.getByRole('dialog', { name: 'Nouvelle liste' });
        await expect(dialogue).toBeVisible();
        await expect(page.locator('#listName')).toBeFocused();
        await tabResteDedans(page, dialogue);
        await page.keyboard.press('Escape');
        await expect(dialogue).toBeHidden();
        await expect(bouton).toBeFocused();
        // Elle se rouvre, avec ses champs.
        await bouton.click();
        await expect(dialogue).toBeVisible();
        await page.locator('#listName').fill('Essai');
        await page.locator('#listCancel').click();
        await expect(dialogue).toBeHidden();
    });
}

test('une confirmation porte un nom, et Échap vaut « Annuler »', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/bibliotheque.html');
    await page.evaluate(() => { window.__r = window.MH.confirm('Vider la corbeille ?', { danger: true }); });
    const sansTitre = page.getByRole('dialog', { name: 'Vider la corbeille ?' });
    await expect(sansTitre).toBeVisible();
    await tabResteDedans(page, sansTitre);
    await page.keyboard.press('Escape');
    await expect(sansTitre).toBeHidden();
    expect(await page.evaluate(() => window.__r)).toBe(false);

    await page.evaluate(() => { window.__r = window.MH.prompt('Nom de la liste', { title: 'Renommer' }); });
    const avecTitre = page.getByRole('dialog', { name: 'Renommer' });
    await expect(avecTitre.locator('input')).toBeFocused();
    await page.keyboard.type('Shōnen');
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => window.__r)).toBe('Shōnen');
    await expect(avecTitre).toBeHidden();
});
