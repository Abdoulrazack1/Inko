// HUB-05 : lire, filtrer et exporter le journal du serveur.
'use strict';
const fs = require('fs');
const { test, expect } = require('@playwright/test');
test.use({ serviceWorkers: 'block', viewport: { width: 375, height: 800 } });

test('le journal se lit, se filtre et s’exporte sans rien de personnel', async ({ page }) => {
    test.setTimeout(60000);
    const demandes = [];
    await page.addInitScript(() => { localStorage.setItem('inko_tour_done', '1'); localStorage.setItem('mh_eula_v2', '1'); });
    await page.route(/\/api\/instance\/journal/, (r) => {
        demandes.push(new URL(r.request().url()).searchParams.get('niveau'));
        return r.fulfill({ json: { lignes: [
            { t: '2026-12-14T10:00:00Z', niveau: 'erreur', message: 'Dossier C:\\Users\\ines\\Inko illisible <b>x</b>', route: '/api/local', methode: 'GET', statut: 500, ms: 12.5, rid: 'ab12cd', user: 1 },
            { t: '2026-12-14T09:00:00Z', niveau: 'avert', route: '/api/mangas/:id', methode: 'GET', statut: 404, ms: 3, rid: 'ef34ab', user: 1 },
        ] } });
    });
    await page.goto('/parametres.html#hub');
    const carte = page.locator('#journalServeurCard');
    await expect(carte).toBeVisible({ timeout: 20000 });
    expect(demandes).toEqual([]);                    // fermé : rien n'est demandé
    await carte.locator('summary').click();
    const lignes = page.locator('#jsListe li');
    await expect(lignes).toHaveCount(2);
    expect(demandes).toEqual(['avert']);
    await expect(lignes.first()).toContainText('<b>x</b>');   // échappé
    await page.fill('#jsRecherche', 'ab12cd');
    await expect(lignes).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (process.env.INKO_CAPTURE) await carte.screenshot({ path: process.env.INKO_CAPTURE });
    const [fichier] = await Promise.all([page.waitForEvent('download'), page.click('#jsExporter')]);
    const texte = fs.readFileSync(await fichier.path(), 'utf8');
    expect(texte).toContain('ab12cd');
    expect(texte).not.toMatch(/ines|"user"|ef34ab/);
});

test('sur le vrai serveur, « Tout » montre les requêtes', async ({ page }) => {
    await page.addInitScript(() => { localStorage.setItem('inko_tour_done', '1'); localStorage.setItem('mh_eula_v2', '1'); });
    await page.goto('/parametres.html#hub');
    await page.locator('#journalServeurCard summary').click({ timeout: 20000 });
    await page.selectOption('#jsNiveau', 'debug');
    await expect(page.locator('#jsErreur [role="alert"]')).toHaveCount(0);
    await expect(page.locator('#jsListe')).not.toHaveAttribute('aria-busy', 'true');
});
