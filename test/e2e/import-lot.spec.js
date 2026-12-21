// FMT-10 : renommer ses fichiers importés en lot, puis les exporter.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

test('renommer « Série v01 », annuler, exporter sous ce nom', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    // Pas de sélecteur de dossier ici : l'export passe par les téléchargements.
    await page.addInitScript(() => { delete window.showDirectoryPicker; });
    await page.goto('/import.html');
    await page.waitForFunction(() => window.API?.isLoggedIn?.());
    const ids = await page.evaluate(async () => {
        const r = [];
        for (const t of ['essailot T3', 'essailot Vol 4', 'Essailot seul']) {
            const z = new window.JSZip(); z.file('1.txt', t);
            const b = await z.generateAsync({ type: 'blob' });
            r.push((await window.API.local.upload(new File([b], 'x.cbz'), { title: t })).id);
        }
        return r;
    });
    const titres = () => page.evaluate(async (l) => (await window.API.local.list()).items.filter((i) => l.includes(i.id)).map((i) => i.title).sort(), ids);
    try {
        await page.reload();
        await page.locator('#imLot').click();
        const feuille = page.locator('.mh-feuille');
        // Seulement les fichiers de ce test : le compte peut en avoir d'autres.
        await feuille.locator('#imLotTout').uncheck();
        for (const id of ids) await feuille.locator(`[data-id="${id}"]`).check();
        await expect(feuille.locator('#imLotCompte')).toHaveText('3 fichiers choisis');
        const ligne = (id) => feuille.locator('li', { has: page.locator(`[data-id="${id}"]`) }).locator('.im-lot-apres');
        await expect(ligne(ids[0])).toHaveText('→ essailot v03');
        await expect(ligne(ids[2])).toHaveText('Titre gardé, il manque : série');
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE });

        await feuille.getByRole('button', { name: 'Renommer' }).click();
        await expect(feuille).toHaveCount(0);
        expect(await titres()).toEqual(['Essailot seul', 'essailot v03', 'essailot v04']);
        await page.getByRole('button', { name: 'Annuler' }).last().click();
        await expect.poll(titres).toEqual(['Essailot seul', 'essailot T3', 'essailot Vol 4']);

        await page.locator('#imLot').click();
        await feuille.locator('#imLotTout').uncheck();
        await feuille.locator(`[data-id="${ids[0]}"]`).check();
        await feuille.locator('[data-gabarit]', { hasText: 'Tome 01' }).click();
        const [dl] = await Promise.all([page.waitForEvent('download'), feuille.getByRole('button', { name: 'Exporter' }).click()]);
        expect(dl.suggestedFilename()).toBe('essailot - Tome 03.cbz');
        expect(fs.readFileSync(await dl.path()).subarray(0, 2).toString()).toBe('PK');
        await expect(feuille).toHaveCount(0);
    } finally {
        await page.evaluate(async (l) => { for (const id of l) await window.API.local.remove(id).catch(() => {}); }, ids);
    }
});
