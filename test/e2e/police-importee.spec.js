// ROM-05 : importer sa propre police dans le lecteur de romans.
const path = require('path');
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 1280, height: 800 } });

const ID = 'police-importee-e2e';
const POLICE = path.join(__dirname, '..', '..', 'web', 'assets', 'font', 'bitter-500-4xpPDk.woff2');
test('importer une police, la garder, refuser ce qui n’en est pas une, la retirer', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route(new RegExp(`/mangas/${ID}(\\?|$)`), (r) => r.fulfill({ json: { id: ID, title: 'Roman', genres: [], authors: [], cover: '', status: 'ongoing' } }));
    await page.route(new RegExp(`/mangas/${ID}/chapters`), (r) => r.fulfill({ json: { results: [{ id: 'pi-c1', chapter: '1', title: 'Chapitre 1' }], total: 1 } }));
    await page.route(/\/chapters\/pi-c1\/text/, (r) => r.fulfill({ json: { title: 'Chapitre 1', content: '<p>Une police à moi, pour lire mieux.</p>' } }));
    await page.goto(`/lecture.html?manga=${ID}&chapter=pi-c1&source=novelbin`);
    const texte = page.locator('#novelContent');
    await expect(texte).toContainText('Une police à moi');
    const police = () => page.evaluate(() => getComputedStyle(document.getElementById('novelWrap')).getPropertyValue('--novel-font'));

    await page.keyboard.press('s');
    const panneau = page.locator('#novelSettings');
    // Un fichier qui n'est pas une police est refusé, avec un message.
    await panneau.locator('#nsPoliceFichier').setInputFiles({ name: 'faux.ttf', mimeType: 'font/ttf', buffer: Buffer.from('pas une police') });
    await expect(page.getByText('n’est pas une police')).toBeVisible();
    await expect(panneau.locator('[data-key="font"] [data-val="perso"]')).toHaveCount(0);

    await panneau.locator('#nsPoliceFichier').setInputFiles(POLICE);
    const choix = page.locator('#novelSettings [data-key="font"] [data-val="perso"]');
    await expect(choix).toHaveText('bitter 500 4xpPDk');
    await expect(choix).toHaveClass(/on/);
    expect(await police()).toContain('InkoPolicePerso');
    expect(await page.evaluate(() => [...document.fonts].some((f) => f.family.replace(/"/g, '') === 'InkoPolicePerso' && f.status === 'loaded'))).toBe(true);

    // Gardée sur l'appareil : toujours là à l'ouverture suivante.
    await page.reload();
    await expect(texte).toContainText('Une police à moi');
    await expect.poll(() => page.evaluate(() => [...document.fonts].some((f) => f.family.replace(/"/g, '') === 'InkoPolicePerso'))).toBe(true);
    expect(await police()).toContain('InkoPolicePerso');

    await page.keyboard.press('s');
    await page.locator('#nsPoliceRetirer').click();
    await expect(page.locator('#novelSettings [data-key="font"] [data-val="perso"]')).toHaveCount(0);
    await expect(page.locator('#novelSettings [data-key="font"] [data-val="serif"]')).toHaveClass(/on/);
    expect(await police()).toContain('Bitter');
    await page.evaluate(() => new Promise((ok) => { const r = indexedDB.deleteDatabase('inko-polices'); r.onsuccess = r.onerror = ok; }));
});
