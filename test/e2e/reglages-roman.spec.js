// UXD-97 : les réglages d'un roman, en trois volets.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
const { bloquantes } = require('../helpers/axe');
test.use({ serviceWorkers: 'block' });

const ID = 'reglages-roman-e2e';
async function ouvrir(page, largeur) {
    await page.setViewportSize({ width: largeur, height: 800 });
    await figer(page, 'light');
    await page.route(new RegExp(`/mangas/${ID}(\\?|$)`), (r) => r.fulfill({ json: { id: ID, title: 'La Traversée', genres: [], authors: [], cover: '', status: 'ongoing' } }));
    await page.route(new RegExp(`/mangas/${ID}/chapters`), (r) => r.fulfill({ json: { results: [{ id: 'rr-c1', chapter: '1', title: 'La plaine' }], total: 1 } }));
    await page.route(/\/chapters\/rr-c1\/text/, (r) => r.fulfill({ json: { title: 'La plaine', content: '<p>Le vent se leva sur la plaine immense.</p>'.repeat(20) } }));
    await page.goto(`/lecture.html?manga=${ID}&chapter=rr-c1&source=novelbin`);
    await expect(page.locator('#novelContent')).toContainText('Le vent se leva');
    await page.locator('#btnNovelSettings').click();
    return page.getByRole('dialog', { name: 'Réglages de lecture' });
}

for (const l of [1280, 360]) test(`trois volets, au clavier aussi, sans rien qui dépasse (${l} px)`, async ({ page }) => {
    const panneau = await ouvrir(page, l);
    // On entre dans les réglages au clavier, et Échap ramène au bouton.
    await expect(panneau).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(panneau).toHaveCount(0);
    await expect(page.locator('#btnNovelSettings')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(panneau).toBeFocused();
    for (const nom of ['Papier et texte', 'Mise en page', 'Lecture']) {
        await panneau.getByRole('tab', { name: nom }).click();
        await expect(panneau.getByRole('tabpanel')).toHaveCount(1);
        await expect(panneau.getByRole('tabpanel', { name: nom })).toBeVisible();
        const large = await panneau.locator('.rs-corps').evaluate((e) => e.scrollWidth - e.clientWidth);
        expect(large, nom).toBeLessThanOrEqual(0);
        expect((await bloquantes(page)).rapport, nom).toBe('');
    }
    await panneau.getByRole('tab', { name: 'Lecture' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(panneau.getByRole('tab', { name: 'Papier et texte' })).toBeFocused();
    // Le dernier papier s'atteint, même au bout de la rangée du téléphone.
    await panneau.getByRole('button', { name: 'E-ink' }).click();
    await expect(page.locator('#novelWrap')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
});

test('taille, mise en page et mode s’appliquent, et se retrouvent', async ({ page }) => {
    const panneau = await ouvrir(page, 1280);
    const style = (nom) => page.locator('#novelWrap').evaluate((w, n) => w.style.getPropertyValue(n), nom);
    for (let i = 0; i < 3; i++) await panneau.getByRole('button', { name: 'Texte plus grand' }).click();
    await expect(panneau.locator('#nsSizeVal')).toHaveText('20 px');
    expect(await style('--novel-size')).toBe('20px');
    // Au bout, le bouton se dit inactif et ne va pas plus loin.
    const petit = panneau.getByRole('button', { name: 'Texte plus petit' });
    for (let i = 0; i < 7; i++) await petit.click();
    await petit.click({ force: true });
    await expect(panneau.locator('#nsSizeVal')).toHaveText('13 px');
    await expect(petit).toHaveAttribute('aria-disabled', 'true');

    await panneau.getByRole('tab', { name: 'Mise en page' }).click();
    await panneau.getByRole('button', { name: 'Justifié' }).click();
    await panneau.getByRole('switch', { name: 'Couper les mots longs' }).check();
    await panneau.getByLabel('Largeur de colonne').fill('70');
    await expect(panneau.locator('#nsWidthVal')).toHaveText('70 caractères');
    await expect(page.locator('#novelWrap')).toHaveClass(/novel-justifie.*novel-cesure|novel-cesure.*novel-justifie/);

    await panneau.getByRole('tab', { name: 'Lecture' }).click();
    await panneau.getByRole('button', { name: 'Pages' }).click();
    await expect(page.locator('#novelWrap')).toHaveClass(/novel-paged/);

    // Échap ferme ; le même volet se rouvre, avec les choix faits.
    await page.keyboard.press('Escape');
    await expect(panneau).toHaveCount(0);
    await page.locator('#btnNovelSettings').click();
    await expect(panneau.getByRole('tab', { name: 'Lecture' })).toHaveAttribute('aria-selected', 'true');
    await expect(panneau.getByRole('button', { name: 'Pages' })).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await expect(page.locator('#novelWrap')).toHaveClass(/novel-justifie/);
    expect(await style('--novel-width')).toBe('70ch');
});
