// UXD-04 — le lecteur de musique suit les thèmes de l'app. Son panneau était
// sombre partout, avec ses propres couleurs : aucun contrôle ne le regardait.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
const { bloquantes } = require('../helpers/axe');

test.use({ serviceWorkers: 'block' });

const STATIONS = [
    { name: 'Radio Encre', country: 'France', tags: 'jazz,calme', url: 'https://exemple.test/1' },
    { name: 'Kissa FM', country: 'Japan', tags: 'jazz,vinyl', url: 'https://exemple.test/2' },
];

async function sansFaute(page) {
    const r = await bloquantes(page);
    expect(r.nombre, r.rapport).toBe(0);
}

/** Ouvre le lecteur sans jamais toucher au réseau : la lecture est simulée. */
async function ouvrir(page, theme) {
    await figer(page, theme);
    await page.route('**/stations/search**', (r) => r.fulfill({ json: STATIONS }));
    await page.addInitScript(() => {
        HTMLMediaElement.prototype.play = function () { this.dispatchEvent(new Event('play')); return Promise.resolve(); };
    });
    await page.goto('/bibliotheque.html', { waitUntil: 'domcontentloaded' });
    await page.locator('#btnMusic').click();
    await expect(page.locator('#inko-music.pret.open')).toBeVisible();
}

for (const theme of ['light', 'dark', 'contrast']) {
    test(`le lecteur de musique se lit en thème ${theme}`, async ({ page }) => {
        await ouvrir(page, theme);
        await page.getByRole('button', { name: /^Pluie/ }).click();
        await page.getByRole('button', { name: '30 min' }).click();
        await expect(page.locator('#im-reste')).toHaveText('Arrêt dans 30 min');
        await sansFaute(page);

        await page.getByRole('tab', { name: 'Stations' }).press('ArrowRight');
        await expect(page.getByRole('tab', { name: 'Radio' })).toBeFocused();
        await page.locator('#inko-music').getByRole('button', { name: 'jazz', exact: true }).click();
        await page.getByRole('button', { name: 'Garder Kissa FM' }).click();
        await expect(page.getByRole('button', { name: 'Retirer Kissa FM' })).toHaveAttribute('aria-pressed', 'true');
        await sansFaute(page);
    });
}

test('au téléphone, la barre repliée laisse la place au titre', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 760 });
    await ouvrir(page, 'light');
    await page.getByRole('button', { name: /^Lofi/ }).click();
    const barre = page.locator('#inko-music .im-boite');
    await expect(page.locator('#im-mute')).toBeVisible();
    await page.locator('#im-exp').click();
    await expect(page.locator('#im-mute')).toBeHidden();
    await expect(page.locator('#im-pp')).toBeVisible();

    // Le titre tient en entier, et la barre se pose au-dessus des onglets.
    expect(await page.locator('#im-t').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    const [b, o] = [await barre.boundingBox(), await page.locator('.mobile-nav').boundingBox()];
    expect(b.y + b.height).toBeLessThanOrEqual(o.y);

    await page.locator('#im-exp').click();
    await page.locator('#im-min').click();
    await expect(page.locator('#im-pill')).toBeVisible();
    await expect(barre).toBeHidden();
    await page.locator('#im-pill').click();
    await expect(barre).toBeVisible();
});
