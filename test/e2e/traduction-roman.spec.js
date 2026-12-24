// ROM-16 : un chapitre traduit à côté de l'original. Le premier essai passe par
// un vrai hub et un faux LibreTranslate ; les autres simulent le hub.
const { test, expect } = require('@playwright/test');
const http = require('http');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

const N = 60;
const phrase = (i) => `Paragraph ${i} of the long valley, where the wind never quite stops.`;
async function roman(page, { moteur = null, traduire } = {}) {
    await passerPremierLancement(page, { consentement: true });
    await page.addInitScript(() => { delete window.Translator; });
    await page.route(/\/mangas\/trad-e2e(\?|$)/, (r) => r.fulfill({ json: { id: 'trad-e2e', title: 'The Long Valley', genres: [], authors: [], cover: '', status: 'ongoing', langs: ['en'] } }));
    await page.route(/\/mangas\/trad-e2e\/chapters/, (r) => r.fulfill({ json: { results: [2, 1].map((n) => ({ id: 'tr-c' + n, chapter: String(n), title: 'Chapter ' + n, lang: 'en' })), total: 2 } }));
    await page.route(/\/chapters\/tr-c\d\/text/, (r) => r.fulfill({ json: { title: 'The valley', content: Array.from({ length: N }, (_, i) => `<p>${phrase(i)}</p>`).join('') } }));
    if (moteur !== null) await page.route(/\/api\/moteurs$/, (r) => r.fulfill({ json: { traduction: moteur && { langues: [{ code: 'en', vers: ['fr'] }, { code: 'fr', vers: ['en'] }], ailleurs: moteur.ailleurs || null } } }));
    if (traduire) await page.route(/\/api\/traduire$/, traduire);
    await page.goto('/lecture.html?manga=trad-e2e&chapter=tr-c1&source=novelbin');
    await expect(page.locator('#novelContent')).toContainText(phrase(N - 1));
}
const enFrancais = (r) => r.fulfill({ json: { textes: r.request().postDataJSON().textes.map((t) => 'FR ' + t) } });
async function ouvrirFeuille(page) {
    await page.locator('#btnNovelPlus').click();
    await page.getByRole('menuitem', { name: 'Traduire le chapitre…' }).click();
    return page.locator('.mh-feuille');
}
const barre = (page) => page.locator('#nvTradBarre');

test('relier un moteur au hub, traduire, puis le retirer', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    const srv = http.createServer((req, res) => {
        let corps = '';
        req.on('data', (d) => { corps += d; });
        req.on('end', () => {
            res.writeHead(200, { 'content-type': 'application/json' });
            if (req.url === '/languages') { res.end(JSON.stringify([{ code: 'en', name: 'English', targets: ['fr'] }, { code: 'fr', name: 'French', targets: ['en'] }])); return; }
            const q = JSON.parse(corps).q;
            res.end(JSON.stringify({ translatedText: Array.isArray(q) ? q.map((t) => 'FR ' + t) : 'FR ' + q }));
        });
    });
    await new Promise((f) => srv.listen(0, '127.0.0.1', f));
    try {
        await passerPremierLancement(page, { consentement: true });
        await page.goto('/parametres.html#cardMoteurs');
        const carte = page.locator('#cardMoteurs');
        await carte.getByRole('button', { name: 'Relier : Traduction' }).click();
        const feuille = page.locator('.mh-feuille');
        await feuille.getByLabel('Adresse').fill('http://127.0.0.1:1');
        await feuille.getByRole('button', { name: 'Relier' }).click();
        await expect(feuille.getByRole('alert')).toContainText('injoignable');
        await feuille.getByLabel('Adresse').fill(`http://127.0.0.1:${/** @type {any} */ (srv.address()).port}`);
        await feuille.getByRole('button', { name: 'Relier' }).click();
        await expect(carte).toContainText('2 langues : anglais, français');

        await roman(page);
        await ouvrirFeuille(page);
        await expect(feuille).toContainText('Traduit par ton hub. Rien ne sort de chez toi.');
        await feuille.getByRole('button', { name: 'Traduire' }).click();
        await expect(barre(page)).toContainText('Traduit : anglais → français');
        await expect(page.locator('.nv-trad')).toHaveCount(N + 1);
        await expect(page.locator('.nv-trad').nth(1)).toHaveText('FR ' + phrase(0));

        // Côte à côte : même ligne, deux colonnes ; l'original n'a pas bougé d'un mot.
        const [a, b] = await page.evaluate(() => { const p = document.querySelector('#novelContent p'), r = (x) => { const { left, right, top } = x.getBoundingClientRect(); return { left, right, top }; }; return [r(p), r(p.nextElementSibling)]; });
        expect(b.left).toBeGreaterThan(a.right);
        expect(Math.abs(a.top - b.top)).toBeLessThan(2);
        await expect(page.locator('#novelContent p').first()).toHaveText(phrase(0));
        // La voix ne lit pas deux fois la même phrase.
        expect(await page.evaluate(() => window.MHVoix.textes(document.getElementById('novelContent')).some((t) => t.startsWith('FR ')))).toBe(false);

        await barre(page).getByRole('button', { name: 'Retirer' }).click();
        await expect(page.locator('.nv-trad, .nv-orig, #nvTradBarre')).toHaveCount(0);
    } finally {
        await page.evaluate(() => window.API.moteurs.retirer('traduction')).catch(() => {});
        await new Promise((f) => { srv.closeAllConnections?.(); srv.close(f); });
    }
});

test('au téléphone : ce qu’on lit d’abord, sans que le texte bouge, puis la suite de la série', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const lots = [];
    await roman(page, { moteur: {}, traduire: async (r) => { lots.push(r.request().postDataJSON().textes); await new Promise((f) => setTimeout(f, 60)); await enFrancais(r); } });
    const cible = page.locator('#novelContent p').nth(40);
    await cible.evaluate((p) => window.scrollTo({ top: p.getBoundingClientRect().top + scrollY - 200, behavior: 'instant' }));
    await page.waitForTimeout(150);
    // Le lecteur range ses barres en descendant : on les ramène pour ouvrir le menu.
    await page.evaluate(() => document.body.classList.remove('lecteur-nu'));
    const avant = await cible.evaluate((p) => p.getBoundingClientRect().top);
    const feuille = await ouvrirFeuille(page);
    await expect(feuille.getByRole('radio', { name: 'Côte à côte' })).toHaveCount(0);
    await feuille.getByRole('switch', { name: 'Traduire aussi les prochains chapitres de cette série' }).check();
    await feuille.getByRole('button', { name: 'Traduire' }).click();
    await expect(barre(page)).toContainText('Traduit :');
    const rang = Number(/\d+/.exec(lots[0][0])[0]);
    expect(rang).toBeGreaterThanOrEqual(35);
    expect(rang).toBeLessThanOrEqual(41);
    expect(lots.flat()).toHaveLength(N + 1);
    const visible = await page.evaluate(() => [...document.querySelectorAll('#novelContent p')].findIndex((p) => p.getBoundingClientRect().bottom > 72));
    expect(Math.abs(visible - rang)).toBeLessThanOrEqual(2);
    expect(Math.abs(await cible.evaluate((p) => p.getBoundingClientRect().top) - avant)).toBeLessThan(420);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

    // Le chapitre suivant se traduit seul ; le premier se rouvre sans moteur.
    lots.length = 0;
    await page.evaluate(() => scrollTo(0, 0));
    await page.goto('/lecture.html?manga=trad-e2e&chapter=tr-c2&source=novelbin');
    await expect(barre(page)).toContainText('Traduit :');
    expect(lots.length).toBeGreaterThan(0);
    lots.length = 0;
    await page.goto('/lecture.html?manga=trad-e2e&chapter=tr-c1&source=novelbin');
    await expect(page.locator('.nv-trad')).toHaveCount(N + 1);
    expect(lots).toHaveLength(0);
});

test('un moteur ailleurs est nommé avant l’envoi ; une coupure se reprend ; sans moteur, on le dit', async ({ page }) => {
    let coupe = true, envois = 0;
    await roman(page, { moteur: { ailleurs: 'traduction.exemple.org' }, traduire: (r) => { envois++; return coupe && envois > 2 ? r.fulfill({ status: 502, json: { error: 'Le moteur met trop de temps à répondre.' } }) : enFrancais(r); } });
    const feuille = await ouvrirFeuille(page);
    await expect(feuille.locator('.nv-trad-moteur')).toContainText('traduction.exemple.org');
    expect(envois).toBe(0);
    await feuille.getByRole('radio', { name: 'Traduction seule' }).check();
    await feuille.getByRole('button', { name: 'Traduire' }).click();
    await expect(barre(page)).toContainText('Le moteur met trop de temps à répondre.');
    const faits = await page.locator('.nv-trad').count();
    expect(faits).toBeGreaterThan(0);
    // Ce qui est traduit remplace à l'écran, le reste se lit encore.
    await expect(page.locator('#novelContent p').first()).toBeHidden();
    await expect(page.locator('#novelContent p').last()).toBeVisible();
    coupe = false; envois = 0;
    await barre(page).getByRole('button', { name: 'Réessayer' }).click();
    await expect(barre(page)).toContainText('Traduit :');
    expect(await page.evaluate(() => window.MHVoix.textes(document.getElementById('novelContent')).every((t) => t.startsWith('FR ')))).toBe(true);

    // Une langue que rien ne connaît : le bouton le dit au lieu d'échouer.
    await barre(page).getByRole('button', { name: 'Régler' }).click();
    await feuille.getByLabel('Vers').selectOption('ja');
    await expect(feuille.locator('.nv-trad-moteur')).toContainText('Rien ne sait traduire');
    await expect(feuille.getByRole('button', { name: 'Enregistrer' })).toBeDisabled();
});
