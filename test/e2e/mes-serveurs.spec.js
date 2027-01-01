// SRC-12 : connecter son propre serveur, du formulaire au lecteur.
const { test, expect } = require('@playwright/test');
const http = require('http');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });
test.describe.configure({ mode: 'serial' });

const { livre } = require('../../server/test/helpers/epub');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFklEQVR4nGP4z8DwHx9mGBoK/uPHAL6SP8FB8yNgAAAAAElFTkSuQmCC', 'base64');
let srv, url, images = 0;
test.beforeAll(async () => {
    const serie = { id: 'S1', name: 'x', booksCount: 1, metadata: { title: 'Série de la maison', status: 'ENDED', genres: [], tags: [], summary: 'Depuis mon serveur.' }, booksMetadata: { authors: [] } };
    srv = http.createServer((q, r) => {
        const { pathname: p } = new URL(q.url, 'http://x');
        const json = (d) => { r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify(d)); };
        let corps = ''; q.on('data', (d) => { corps += d; });
        q.on('end', () => {
            if (p === '/opds') { r.writeHead(200, { 'content-type': 'application/atom+xml' }); return r.end('<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Vingt mille lieues</title><author><name>Jules Verne</name></author><link rel="http://opds-spec.org/acquisition" type="application/epub+zip" href="/verne.epub"/><link rel="http://opds-spec.org/acquisition" type="application/pdf" length="2048" href="/verne.pdf"/></entry><entry><title>Plan du Nautilus</title><author><name>Jules Verne</name></author><link rel="http://opds-spec.org/acquisition" type="application/pdf" href="/verne.pdf"/></entry></feed>'); }
            if (p === '/verne.epub') { r.writeHead(200); return r.end(livre()); }
            if (p === '/api/graphql') return json({ data: { sources: { nodes: [{ id: '11', displayName: 'Un site français', lang: 'fr' }, { id: '12', displayName: 'Ein Verlag', lang: 'de' }] } } });
            if (q.headers['x-api-key'] !== 'bonne-cle') { r.writeHead(401); return r.end(); }
            if (/thumbnail$|pages\/\d$/.test(p)) { images++; r.writeHead(200, { 'content-type': 'image/png' }); return r.end(PNG); }
            if (p === '/api/v1/series/S1') return json(serie);
            if (p === '/api/v1/series/S1/books') return json({ last: true, content: [{ id: 'L1', number: 1, metadata: { title: 'Tome 1', numberSort: 1 }, media: { pagesCount: 2, mediaProfile: 'DIVINA' } }] });
            if (p === '/api/v1/books/L1/pages') return json([{ number: 1, mediaType: 'image/png' }, { number: 2, mediaType: 'image/png' }]);
            json({ totalElements: 1, content: [serie] });
        });
    });
    await new Promise((f) => srv.listen(0, '127.0.0.1', f));
    url = `http://127.0.0.1:${srv.address().port}`;
});
test.afterAll(() => new Promise((f) => srv.close(f)));
// Les serveurs valent pour toute l'instance : ne rien laisser aux autres essais.
// Seule la page Sources sait les retirer (api-extensions.js).
test.afterEach(async ({ page }) => {
    await page.goto('/sources.html');
    await page.evaluate(async () => { await API.ready; for (const s of await API.sources.serveurs()) await API.sources.serveurRetirer(s.id); });
});
const capture = async (page, nom) => { if (process.env.INKO_CAPTURE) await page.screenshot({ path: `${process.env.INKO_CAPTURE}${nom}.png` }); };

test('Komga : une mauvaise clé se corrige sur place, puis la série se lit', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/sources.html');
    const zone = page.locator('#serveurs');
    await zone.getByRole('button', { name: 'Connecter un serveur' }).click();
    const feuille = page.getByRole('dialog', { name: 'Connecter un serveur' });
    await feuille.getByLabel('Adresse').fill(url);
    await feuille.getByLabel('Clé d’API').fill('mauvaise');
    await feuille.getByLabel('Nom affiché').fill('Salon');
    await feuille.getByRole('button', { name: 'Connecter' }).click();
    await expect(feuille.getByRole('alert')).toHaveText('Salon refuse la clé ou le mot de passe.');
    await capture(page, 'feuille');
    await feuille.getByLabel('Clé d’API').fill('bonne-cle');
    await page.keyboard.press('Enter');
    await expect(feuille).toBeHidden();
    await expect(zone.locator('.serveur-nom')).toHaveText('Salon');
    const carte = page.locator('#sourcesGrid .source-card', { hasText: 'Ton serveur Komga.' });
    // Un serveur se retire de « Mes serveurs » : sa fiche ne propose pas de le désinstaller.
    await carte.getByRole('button', { name: 'Salon', exact: true }).click();
    const fiche = page.getByRole('dialog', { name: 'Salon' });
    await expect(fiche.getByRole('button', { name: 'Réglages' })).toBeVisible();
    await expect(fiche.getByRole('button', { name: 'Désinstaller' })).toHaveCount(0);
    await fiche.getByRole('button', { name: 'Fermer' }).click();
    await zone.scrollIntoViewIfNeeded();
    await capture(page, 'liste');

    const id = await carte.getAttribute('data-id');
    await page.goto(`/serie.html?id=${id}-S1&source=${id}`);
    await expect(page.getByRole('heading', { name: 'Série de la maison' }).first()).toBeVisible();
    await page.goto(`/chapitre.html?manga=${id}-S1&chapter=L1&source=${id}`);
    await expect.poll(() => page.evaluate(() => [...document.images].some((i) => /pages%2F1/.test(i.src) && i.naturalWidth === 8))).toBe(true);
    expect(images).toBeGreaterThan(0);
});

test('Suwayomi : ses sources se choisissent, puis le serveur se retire', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/sources.html');
    const zone = page.locator('#serveurs');
    await zone.getByRole('button', { name: 'Connecter un serveur' }).click();
    await page.getByRole('radio', { name: 'Suwayomi' }).check();
    await page.getByLabel('Adresse').fill(url);
    await capture(page, 'telephone');
    await page.getByRole('button', { name: 'Connecter', exact: true }).click();
    const choix = page.getByRole('dialog', { name: 'Sources de ton serveur' });
    await expect(choix.getByRole('checkbox', { name: /français/ })).toBeChecked();
    await expect(choix.getByRole('checkbox', { name: /Verlag/ })).not.toBeChecked();
    await expect(choix.getByRole('status')).toHaveText('1 source choisie');
    await capture(page, 'choix');
    await choix.getByRole('button', { name: 'Terminer' }).click();
    await expect(page.locator('#sourcesGrid .source-card', { hasText: 'Un site français' })).toHaveCount(1);
    await zone.getByRole('button', { name: 'Retirer Suwayomi' }).click();
    await page.locator('[role="dialog"], [role="alertdialog"]').getByRole('button', { name: 'Retirer', exact: true }).click();
    await expect(zone.locator('.serveur')).toHaveCount(0);
    await expect(page.locator('#sourcesGrid')).not.toContainText('Un site français');
});

test('OPDS : un catalogue de livres se connecte, et un livre s’ouvre avec son image', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/sources.html');
    await page.locator('#serveurs').getByRole('button', { name: 'Connecter un serveur' }).click();
    await page.getByRole('radio', { name: 'Livres (OPDS)' }).check();
    await page.getByLabel('Adresse').fill(url + '/opds');
    await page.getByLabel('Nom affiché').fill('Étagère');
    await capture(page, 'opds');
    await page.getByRole('button', { name: 'Connecter', exact: true }).click();
    const carte = page.locator('#sourcesGrid .source-card', { hasText: 'Un catalogue de livres.' });
    await expect(carte).toHaveCount(1);
    const source = await carte.getAttribute('data-id');
    const m = (await page.evaluate((s) => API.mangas.popularFor(s), source)).results[0];
    expect(m.title).toBe('Vingt mille lieues');
    await page.goto(`/serie.html?id=${m.id}&source=${source}`);
    await expect(page.getByRole('heading', { name: 'Vingt mille lieues' }).first()).toBeVisible();
    // Ses fichiers : l'EPUB s'enregistre, ou rejoint « Mes fichiers » sans passer par le disque.
    const fichiers = page.locator('#fichiersBlock');
    await expect(fichiers.locator('li')).toHaveCount(2);
    await expect(fichiers).toContainText('Proposé par ton catalogue Étagère.');
    await fichiers.scrollIntoViewIfNeeded();
    await capture(page, 'opds-fiche');
    const [recu] = await Promise.all([page.waitForEvent('download'), fichiers.getByRole('button', { name: 'Enregistrer, EPUB' }).click()]);
    expect(recu.suggestedFilename()).toBe('Jules Verne - Vingt mille lieues.epub');
    for (const attendu of ['Importé', 'Déjà importé']) {
        await page.goto(`/serie.html?id=${m.id}&source=${source}`);
        await fichiers.getByRole('button', { name: 'Ajouter à mes fichiers, EPUB' }).click();
        await expect(page).toHaveURL(/import\.html/);
        await expect(page.locator('.im-q-state')).toHaveText(attendu);
    }
    await capture(page, 'opds-import');
    await page.evaluate(async () => { const l = await API.local.list(); for (const f of l.items || l) if (/lieues/i.test(f.meta?.fichier || '')) await API.local.remove(f.id); });

    // Par auteur, dans toutes les sources : le catalogue répond, le livre sans EPUB aussi.
    await page.goto('/recherche.html');
    await page.getByRole('group', { name: 'Chercher par' }).getByRole('button', { name: 'Auteur' }).click();
    await page.getByLabel('Rechercher un titre sur toutes les sources').fill('verne');
    await expect(page.locator('.se-card', { hasText: 'Plan du Nautilus' })).toBeVisible({ timeout: 30_000 });
    await expect(page).toHaveURL(/q=verne&by=author/);
    await capture(page, 'recherche-auteur');
    const plan = await page.locator('.se-card', { hasText: 'Plan du Nautilus' }).getAttribute('data-href');
    await page.getByRole('button', { name: 'ISBN' }).click();
    await expect(page.locator('#seResults')).toContainText('Ce n’est pas un ISBN', { timeout: 30_000 });
    // Sans EPUB, rien à lire en ligne : le fichier reste proposé.
    await page.goto('/' + plan);
    await expect(fichiers.getByRole('button', { name: 'Ajouter à mes fichiers, PDF' })).toBeVisible();
    await expect(page.locator('#apercuChapsList')).toContainText('Ce livre se télécharge');
    await capture(page, 'opds-pdf');
    await page.goto(`/lecture.html?manga=${m.id}&chapter=${encodeURIComponent(m.id + ':2')}&source=${source}`);
    await expect(page.locator('#novelContent')).toContainText('Deuxième texte');
    await expect.poll(() => page.locator('#novelContent img').first().evaluate((i) => i.naturalWidth)).toBe(8);
    await capture(page, 'opds-lecture');
});
