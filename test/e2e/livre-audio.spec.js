// FMT-08 : un livre audio s'importe, s'écoute et se reprend. Le son est un vrai
// MP3 de silence ; les fichiers d'essai sont retirés à la fin.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
const { bloquantes } = require('../helpers/axe');
const { mp3, IMAGE } = require('../helpers/livre-audio');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

const fichier = (name, o) => ({ name, mimeType: 'audio/mpeg', buffer: mp3(o) });
const etat = (page) => page.evaluate(() => window.MH.ecoute.etat());
async function importer(page, fichiers) {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/import.html');
    await page.locator('#imFile').setInputFiles(fichiers);
    await expect(page.locator('.im-q-item.ok')).toHaveCount(fichiers.length, { timeout: 30000 });
}
const oublier = (page, mot) => page.evaluate(async (m) => {
    const l = await window.API.local.list();
    for (const x of (l.items || l)) if (`${x.title} ${x.meta?.serie}`.includes(m)) await window.API.local.remove(x.id);
}, mot).catch(() => {});

for (const [nom, width, height] of /** @type {[string, number, number][]} */ ([['bureau', 1280, 800], ['téléphone', 390, 844]])) {
    test(`un livre et ses chapitres : écouter, sauter, régler, reprendre : ${nom}`, async ({ page }) => {
        test.setTimeout(90000);
        await page.setViewportSize({ width, height });
        const titre = `Le phare ${nom}`;
        try {
            await importer(page, [fichier('phare.mp3', { secondes: 300, image: IMAGE, chapitres: [[0, 'Prologue'], [60, 'La lettre'], [200, 'Marée haute']], textes: { TIT2: titre, TPE1: 'Élise Marchand', TCOM: 'Paul Renaud' } })]);
            const carte = page.locator('.im-item', { hasText: titre });
            await expect(carte.locator('.im-sub')).toHaveText('5 min');
            await carte.locator('.im-title').click();
            await expect(page.getByRole('heading', { level: 1, name: titre })).toBeVisible();
            await expect(page.locator('.ec-voix')).toHaveText('Lu par Paul Renaud');
            await expect(page.locator('.ec-nom')).toHaveText(['Prologue', 'La lettre', 'Marée haute']);
            expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
            const { nombre, rapport } = await bloquantes(page);
            expect(nombre, rapport).toBe(0);

            // Un chapitre se touche et se joue ; les boutons sautent de trente secondes.
            await page.locator('[data-ch="1"]').click();
            await expect(page.locator('#ecChap')).toHaveText('La lettre');
            await expect.poll(async () => (await etat(page)).temps, { message: 'le son avance' }).toBeGreaterThan(60.3);
            await expect(page.locator('#ecJouer')).toHaveAttribute('aria-label', 'Pause');
            await page.getByRole('button', { name: 'Avancer de 30 secondes' }).click();
            await expect.poll(async () => (await etat(page)).temps).toBeGreaterThan(90);

            await page.locator('#ecVitesse').click();
            await page.locator('.mh-feuille.ouverte [data-v="1.5"]').click();
            await expect(page.locator('.mh-feuille [data-v="1.5"]')).toHaveAttribute('aria-pressed', 'true');
            await page.keyboard.press('Escape');
            await expect(page.locator('.mh-feuille')).toHaveCount(0);
            await expect(page.locator('#ecVitesseV')).toHaveText('1,5×');

            // Le minuteur « fin du chapitre » arrête tout au chapitre suivant.
            await page.locator('#ecMinuteur').click();
            await page.locator('.mh-feuille.ouverte [data-min="fin"]').click();
            await expect(page.locator('#ecMinuteurV')).toHaveText('Fin du chapitre');
            await page.locator('#ecCurseur').evaluate((c) => { c.value = String(Number(c.max) - 1); c.dispatchEvent(new Event('input')); c.dispatchEvent(new Event('change')); });
            await expect(page.locator('#ecJouer')).toHaveAttribute('aria-label', 'Écouter', { timeout: 15000 });
            await expect(page.locator('#ecMinuteurV')).toHaveText('Minuteur');
            const arret = (await etat(page)).temps;
            expect(arret).toBeGreaterThan(199);
            expect(arret).toBeLessThan(203);

            // Rouvert : au même endroit, à la même vitesse ; la bibliothèque le sait.
            await page.reload();
            await expect(page.locator('#ecChap')).toHaveText('Marée haute');
            expect(Math.abs((await etat(page)).temps - arret)).toBeLessThan(1);
            await expect(page.locator('#ecVitesseV')).toHaveText('1,5×');
            await page.goto('/import.html');
            await expect(page.locator('.im-reprise')).toContainText('67 % écouté');
            await expect(page.locator('.im-reprise .btn')).toHaveText('Continuer l’écoute');
        } finally { await oublier(page, titre); }
    });
}

test('un livre en plusieurs MP3 : une carte, les parties s’enchaînent', async ({ page }) => {
    test.setTimeout(90000);
    const livre = 'Contes essai';
    try {
        await importer(page, ['La clé', 'Le renard', 'Le puits'].map((t, i) => fichier(`0${i + 1}.mp3`, { secondes: 8, textes: { TIT2: t, TALB: livre, TRCK: `${i + 1}/3` } })));
        const carte = page.locator('.im-item', { hasText: livre });
        await expect(carte).toHaveCount(1);
        await carte.locator('.im-title').click();
        await expect(page.locator('.ec-nom')).toHaveText(['La clé', 'Le renard', 'Le puits']);
        await expect(page.locator('#ecChap')).toHaveText('La clé');
        await page.locator('#ecCurseur').evaluate((c) => { c.value = '7'; c.dispatchEvent(new Event('change')); });
        await page.locator('#ecJouer').click();
        // La fin de la première ouvre la deuxième, qui joue.
        await expect(page.locator('#ecChap')).toHaveText('Le renard', { timeout: 20000 });
        await expect.poll(async () => (await etat(page)).temps).toBeGreaterThan(0.3);
        await expect(page.locator('#ecJouer')).toHaveAttribute('aria-label', 'Pause');
        // Le clavier : pause, puis la partie d'avant, restée en pause.
        await page.locator('h1').first().click();
        await page.keyboard.press('k');
        await expect(page.locator('#ecJouer')).toHaveAttribute('aria-label', 'Écouter');
        await page.keyboard.press('p');
        await expect(page.locator('#ecChap')).toHaveText('La clé');

        // Tout le livre se supprime d'un coup.
        await page.goto('/import.html');
        await page.getByRole('button', { name: `Autres actions pour ${livre}` }).click();
        await page.getByRole('menuitem', { name: 'Supprimer' }).click();
        await page.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click();
        await expect(carte).toHaveCount(0);
    } finally { await oublier(page, livre); }
});

test('un livre retiré, ou un fichier qui se lit : la page le dit ou y mène', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/ecouter.html?id=987654');
    await expect(page.getByRole('heading', { name: 'Livre introuvable' })).toBeVisible();
    await expect(page.locator('#ecPage').getByRole('link', { name: 'Mes fichiers' })).toHaveAttribute('href', 'import.html');
});
