// M27 : les livres audio de LibriVox. Internet Archive n'est jamais contacté :
// le hub est remplacé ici par ses réponses, et le relais du son a ses propres
// tests (server/test/livres-audio.test.js).
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
const { bloquantes } = require('../helpers/axe');
const { mp3, IMAGE } = require('../helpers/livre-audio');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

const LIVRES = Array.from({ length: 5 }, (_, i) => ({ id: `phare${i}_librivox`, titre: ['Le phare du bout du monde', 'Vingt mille lieues sous les mers', 'Candide', 'Germinal', 'Le Horla'][i], auteurs: [['Jules Verne'], ['Jules Verne'], ['Voltaire'], ['Émile Zola'], ['Guy de Maupassant']][i], langue: 'fr', duree: 5400 * (i + 1), pochette: `https://archive.org/services/img/phare${i}_librivox` }));
async function brancher(page, vus) {
    const son = mp3({ secondes: 90 });
    await page.route('**/api/img?u=https%3A%2F%2Farchive.org%2F**', (r) => r.fulfill({ contentType: 'image/png', body: IMAGE }));
    await page.route(/\/api\/livres-audio(\?|\/)/, (r) => {
        const u = new URL(r.request().url()), chemin = u.pathname.split('/livres-audio')[1];
        vus.push(chemin + u.search);
        if (chemin.startsWith('/flux/')) {
            const m = /bytes=(\d+)-(\d*)/.exec(r.request().headers().range || '');
            if (!m) return r.fulfill({ contentType: 'audio/mpeg', headers: { 'Accept-Ranges': 'bytes' }, body: son });
            const de = Number(m[1]), a = m[2] ? Math.min(Number(m[2]), son.length - 1) : son.length - 1;
            return r.fulfill({ status: 206, contentType: 'audio/mpeg', headers: { 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${de}-${a}/${son.length}` }, body: son.subarray(de, a + 1) });
        }
        if (chemin === '/perdu') return r.fulfill({ status: 404, json: { error: 'Ce livre audio n’est pas chez LibriVox.' } });
        if (chemin) return r.fulfill({ json: { ...LIVRES[0], resume: 'Trois gardiens, une île.\nEt des pirates.', page: 'https://archive.org/details/phare0_librivox', duree: 270, parties: ['Le vent', 'La tempête', 'La fin'].map((titre, i) => ({ titre, duree: 90, flux: `/livres-audio/flux/jeton/${i}` })) } });
        const q = u.searchParams.get('q'), livres = q ? LIVRES.filter((l) => l.titre.toLowerCase().includes(q)) : LIVRES;
        return r.fulfill({ json: { livres, total: livres.length, encore: false } });
    });
}

for (const [nom, width, height] of /** @type {[string, number, number][]} */ ([['bureau', 1280, 800], ['téléphone', 390, 844]])) {
    test(`chercher un livre audio, l’écouter, le reprendre : ${nom}`, async ({ page }) => {
        test.setTimeout(60000);
        const vus = [];
        await page.setViewportSize({ width, height });
        await passerPremierLancement(page, { consentement: true });
        await brancher(page, vus);
        await page.goto('/import.html');
        await page.getByRole('link', { name: 'Livres audio gratuits' }).click();
        await expect(page.locator('#ecGrille .ec-carte')).toHaveCount(5);
        expect(vus[0]).toBe('?q=&langue=fr&page=1');
        await expect(page.locator('#ecCompte')).toHaveText('5 livres audio');
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        const { nombre, rapport } = await bloquantes(page);
        expect(nombre, rapport).toBe(0);

        if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE + nom + '.png' });
        // Un auteur d'un appui, et tout le catalogue d'un second.
        const piste = page.locator('#ecPistes').getByRole('button', { name: 'Jules Verne' });
        await piste.click();
        await expect.poll(() => vus[vus.length - 1]).toBe('?q=Jules+Verne&langue=fr&page=1');
        await expect(piste).toHaveAttribute('aria-pressed', 'true');
        await expect(piste).toBeFocused();
        await piste.click();
        await expect(page.locator('#ecGrille .ec-carte')).toHaveCount(5);

        await page.locator('#ecMots').fill('introuvable');
        await expect(page.getByText('Aucun livre audio trouvé')).toBeVisible();
        await page.locator('#ecMots').fill('phare');
        await expect(page.locator('#ecGrille .ec-carte')).toHaveCount(1);
        await expect(page).toHaveURL(/q=phare&langue=fr/);

        // La deuxième partie, à la quarantième seconde ; aucune adresse de hub à importer.
        await page.locator('#ecGrille .ec-carte').click();
        await expect(page.getByRole('heading', { level: 1, name: 'Le phare du bout du monde' })).toBeVisible();
        await expect(page.locator('.ec-nom')).toHaveText(['Le vent', 'La tempête', 'La fin']);
        await expect(page.locator('.ec-propos')).toContainText('Trois gardiens, une île.');
        await page.locator('[data-ch="1"]').click();
        await expect.poll(() => page.evaluate(() => window.MH.ecoute.etat().temps)).toBeGreaterThan(0.3);
        await page.getByRole('button', { name: 'Avancer de 30 secondes' }).click();
        await page.locator('#ecJouer').click();
        await expect(page.locator('#ecJouer')).toHaveAttribute('aria-label', 'Écouter');
        const la = await page.evaluate(() => window.MH.ecoute.etat());
        expect(la.ici).toBe(1);
        expect(la.temps).toBeGreaterThan(30);

        await page.goto('/ecouter.html');
        const reprise = page.locator('#ecEnCours .ec-carte', { hasText: 'Le phare du bout du monde' });
        await expect(reprise).toContainText(/4\d % écouté/);
        await reprise.click();
        await expect(page.locator('#ecChap')).toHaveText('La tempête');
        const apres = await page.evaluate(() => window.MH.ecoute.etat());
        expect(apres.ici).toBe(1);
        expect(Math.abs(apres.temps - la.temps)).toBeLessThan(1.5);
        await page.evaluate(() => { localStorage.removeItem('inko_lr_progress_v1'); return window.API.me.saveSettings({ localReaderProgress: {} }); });
    });
}

test('un livre retiré de LibriVox le dit, et ramène au catalogue', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await brancher(page, []);
    await page.goto('/ecouter.html?livre=perdu');
    await expect(page.getByRole('heading', { name: 'Livre introuvable' })).toBeVisible();
    await page.getByRole('link', { name: 'Livres audio gratuits' }).click();
    await expect(page.locator('#ecGrille .ec-carte')).toHaveCount(5);
});
