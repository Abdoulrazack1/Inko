// FMT-04 : un dossier entier s'importe, et le relancer reprend sans doublon.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { passerPremierLancement } = require('../helpers/e2e');
const { rar4, tar, planches } = require('../helpers/archives');
test.use({ serviceWorkers: 'block' });

test('dossier avec sous-dossier : les fichiers lisibles entrent, une seconde fois ils sont passés', async ({ page }) => {
    test.setTimeout(90000);
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-dossier-'));
    fs.mkdirSync(path.join(dossier, 'Reprise'));
    fs.writeFileSync(path.join(dossier, 'Reprise', 'Tome 1.cbr'), rar4(planches('Reprise A')));
    fs.writeFileSync(path.join(dossier, 'Reprise', 'Tome 2.cbt'), tar(planches('Reprise B')));
    fs.writeFileSync(path.join(dossier, 'lisez-moi.txt'), 'rien à lire');
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/import.html');
    const file = page.locator('#imQueue');
    const ids = () => page.evaluate(async () => ((await window.API.local.list()).items || [])
        .filter((x) => /^Reprise/.test(x.title)).map((x) => x.id));
    try {
        await page.locator('#imDossier').setInputFiles(dossier);
        await expect(file.locator('.im-q-item.ok')).toHaveCount(2, { timeout: 30000 });
        await expect(file).not.toContainText('lisez-moi');
        await expect(page.locator('.toast').filter({ hasText: '2 importé(s)' }).first()).toContainText('1 ignoré(s), format non lu');
        expect((await ids()).length).toBe(2);

        // L'import s'était arrêté ? On relance le même dossier : rien ne se double.
        await page.reload();
        await page.waitForFunction(() => document.querySelector('#imList .im-item'));
        await page.locator('#imDossier').setInputFiles(dossier);
        await expect(file.locator('.im-q-item.ignore')).toHaveCount(2);
        await expect(file.locator('.im-q-item.ignore').first()).toContainText('Déjà importé');
        expect((await ids()).length).toBe(2);
    } finally {
        await page.evaluate(async () => {
            for (const x of ((await window.API.local.list()).items || [])) if (/^Reprise/.test(x.title)) await window.API.local.remove(x.id);
        }).catch(() => {});
        fs.rmSync(dossier, { recursive: true, force: true });
    }
});
