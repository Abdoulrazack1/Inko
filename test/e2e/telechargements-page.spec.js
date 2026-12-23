// La page Téléchargements : la liste d'abord, les réglages à côté.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');

test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

test('PC : la liste à gauche, les réglages à droite, visibles sans défiler', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await figer(page, 'dark');
    await page.goto('/downloads.html', { waitUntil: 'load' });
    const [liste, regl] = await Promise.all(['.dl-principal', '.dl-reglages'].map((s) => page.locator(s).boundingBox()));
    expect(regl.x).toBeGreaterThan(liste.x + liste.width);
    expect(Math.abs(regl.y - liste.y)).toBeLessThanOrEqual(2);
    expect(regl.y + regl.height).toBeLessThanOrEqual(900);
});

test('téléphone : la liste passe avant les réglages, rien ne déborde', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await figer(page, 'light');
    await page.goto('/downloads.html', { waitUntil: 'load' });
    const [liste, regl] = await Promise.all(['#dlBody', '.dl-reglages'].map((s) => page.locator(s).boundingBox()));
    expect(liste.y).toBeLessThan(regl.y);
    await page.locator('#dlRegles summary').click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('un réglage se change au clavier, comme une case', async ({ page }) => {
    await figer(page, 'light');
    await page.goto('/downloads.html', { waitUntil: 'load' });
    const c = page.getByRole('checkbox', { name: /Préparer les prochains chapitres/ });
    const avant = await c.isChecked();
    await c.focus();
    await page.keyboard.press('Space');
    expect(await c.isChecked()).toBe(!avant);
});

// UXD-67 : une rangée par série, ses chapitres repliés, et le chapitre à lire à portée.
// Les copies sont de vraies copies, gardées dans la base du navigateur de l'essai.
test('chaque série dit son titre, son poids, et propose le chapitre suivant', async ({ page }) => {
    await figer(page, 'dark');
    await page.route(/\/api\/me\/progress(\?|$)/, (r) => r.fulfill({ json: { voyage: { chapter: '2', page: 20, total: 20 } } }));
    await page.goto('/downloads.html', { waitUntil: 'load' });
    await page.evaluate(async () => {
        const garder = (mangaId, mangaTitle, n, t) => window.Downloads.downloadText({ mangaId, mangaTitle, chapterId: `${mangaId}-${n}`, chapterNum: n, chapterTitle: t, source: 'gutenberg', cover: '' }, '<p>Texte.</p>');
        for (const n of [3, 1, 2]) await garder('voyage', 'Le <i>grand</i> voyage', n, n === 3 ? 'La mer' : '');
        await garder('ile', 'L’île', 7, '');
    });
    await page.reload();
    const serie = page.locator('.dl-group', { hasText: 'voyage' });
    await expect(page.locator('#dlStorage')).toContainText('4 chapitres · 2 séries');
    // Le titre, pas l'identifiant interne ; et le texte tel quel.
    await expect(serie.locator('.dl-gnom')).toHaveText('Le <i>grand</i> voyage');
    await expect(serie.locator('.dl-gcount')).toHaveText('3 chapitres');
    // Le chapitre 2 est fini : on propose le 3.
    await expect(serie.getByRole('link', { name: /^Lire Le <i>grand<\/i> voyage, Chap\. 3$/ })).toHaveAttribute('href', /voyage-3/);
    await expect(serie.locator('.dl-chap').first()).toBeHidden();
    const deplier = serie.getByRole('button', { name: /3 chapitres/ });
    await deplier.click();
    await expect(deplier).toHaveAttribute('aria-expanded', 'true');
    await expect(serie.locator('.dl-chap .grow')).toHaveText([/Chapitre 1/, /Chapitre 2/, /Chapitre 3\s*La mer/]);
    // Supprimer un chapitre redessine la page sans refermer la série.
    await serie.getByRole('button', { name: 'Supprimer le téléchargement de Chapitre 1' }).click();
    await expect(serie.locator('.dl-chap')).toHaveCount(2);
    await expect(serie.locator('.dl-chap').first()).toBeVisible();

    await page.getByRole('button', { name: 'Autres actions' }).click();
    await page.getByRole('menuitem', { name: 'Tout supprimer' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Tout supprimer' }).click();
    await expect(page.getByText('Rien n’est encore téléchargé')).toBeVisible();
});

test('une file en cours : la page n’annonce pas « rien » en dessous', async ({ page }) => {
    await figer(page, 'light');
    await page.addInitScript(() => localStorage.setItem('inko_dl_file_v1', JSON.stringify({ pause: true, items: [{ chapterId: 'c1', mangaId: 'm1', chapterNum: 1, mangaTitle: 'Le Passeur de lune', source: 'mangadex', cover: '', echecs: 0 }] })));
    await page.goto('/downloads.html', { waitUntil: 'load' });
    await expect(page.getByRole('heading', { name: 'File d’attente' })).toBeVisible();
    await expect(page.locator('#dlBody .spinner-inline')).toHaveCount(0);
    await expect(page.locator('.mh-etat-vide')).toHaveCount(0);
});

// CPT-15 : sur un hub partagé, l'administrateur peut limiter les chapitres gardés par jour.
test('la limite du jour se lit, et la file attend demain sans rien perdre', async ({ page }) => {
    await figer(page, 'light');
    await page.route(/\/api\/me\/telechargements$/, (r) => (r.request().method() === 'POST'
        ? r.fulfill({ status: 429, json: { limite: 20, faits: 20, code: 'QUOTA_TELECHARGEMENTS', error: 'Ta limite du jour est atteinte (20). La suite part demain.' } })
        : r.fulfill({ json: { limite: 20, faits: 20 } })));
    await page.route(/\/chapters\/[^/]+\/pages/, (r) => r.fulfill({ json: { pages: [{ url: '/assets/img/icon-192.png' }] } }));
    await page.goto('/downloads.html', { waitUntil: 'load' });
    await expect(page.locator('#dlJournee')).toHaveText('20 sur 20 chapitres téléchargés aujourd’hui, la limite de ton compte.');
    await page.evaluate(() => window.DlFile.ajouter([{ chapterId: 'q1', mangaId: 'm', chapterNum: 1, mangaTitle: 'Kaze no Uta', source: 'mangadex' }]));
    await expect(page.locator('.dl-attente')).toHaveText('Limite du jour atteinte. La suite part demain.');
    await expect(page.locator('#dlqForcer')).toHaveCount(0);
    await expect(page.locator('.df-rangee')).toHaveCount(1);
    await expect(page.locator('.df-rangee.rate')).toHaveCount(0);
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE });
});
