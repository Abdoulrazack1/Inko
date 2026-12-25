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

test('en grand texte sur petit écran, aucun mot ne se coupe', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 740 });
    await figer(page, 'light');
    await page.addInitScript(() => addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '150%'; }));
    await page.goto('/downloads.html', { waitUntil: 'load' });
    await page.evaluate(() => window.Downloads.downloadText({ mangaId: 'ile', mangaTitle: 'L’île', chapterId: 'ile-1', chapterNum: 1, chapterTitle: '', source: 'gutenberg', cover: '' }, '<p>Texte.</p>'));
    await page.reload();
    const titre = page.locator('#dlStorage strong');
    await expect(titre).toHaveText('1 chapitre');
    expect(await titre.evaluate((e) => e.getClientRects().length && e.offsetHeight < 2 * parseFloat(getComputedStyle(e).lineHeight || '40') || e.offsetHeight)).toBe(true);
    await expect.poll(() => page.locator('.mnav-label').evaluateAll((l) => l.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent))).toEqual([]);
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

// DL-06 : dans l'application Android, on choisit où vont les chapitres. Le
// téléphone est faux, la page est la vraie : dl-fond.js n'existe que dans l'APK.
test('Android : choisir un dossier, y déplacer les chapitres, savoir quand il a disparu', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await figer(page, 'light');
    await page.addInitScript(() => {
        const lu = () => JSON.parse(sessionStorage.getItem('faux-dossier') || '{"choisi":false}');
        const mettre = (d) => { sessionStorage.setItem('faux-dossier', JSON.stringify(d)); return d; };
        window.Capacitor = { isNativePlatform: () => true, Plugins: { InkoFond: {
            addListener() {}, demarrer: async () => {}, effacer: async () => {}, pause: async () => {}, ordonner: async () => {},
            etat: async () => ({ travaux: [], actif: false, libre: 9e9 }), verifier: async () => ({ manquantes: 0 }),
            dossier: async () => lu(), renoncerDossier: async () => mettre({ choisi: false }),
            choisirDossier: async () => (window.__annule ? { ...lu(), annule: true } : mettre({ choisi: true, nom: 'Lectures', carte: true })),
            ranger: async ({ nom, total }) => (window.__plein && nom === 'd2' ? { fichiers: ['file:///x'], octets: 7, range: false }
                : { fichiers: Array.from({ length: total }, (_, i) => `cbz:${nom}/${i}`), octets: 7, range: true }),
        } } };
    });
    await page.addInitScript({ path: 'web/assets/js/dl-fond.js' });
    await page.goto('/downloads.html', { waitUntil: 'load' });
    await page.evaluate(async () => {
        for (const n of [1, 2]) await window.Downloads.adopter({ chapterId: 'c' + n, mangaId: 'ref-0', chapterNum: n, mangaTitle: 'Le Passeur de lune' }, { urls: ['https://img.test/1.webp'], fichiers: ['file:///x'], octets: 7e6, absentes: 0, dossier: 'd' + n });
    });
    await page.reload({ waitUntil: 'load' });
    const z = page.locator('#dlDossier');
    await expect(z).toContainText('Dans l’application');
    await expect(z.getByRole('button', { name: 'Déplacer' })).toHaveCount(0);

    await page.evaluate(() => { window.__annule = true; });
    await z.getByRole('button', { name: 'Choisir un dossier' }).click();
    await expect(z).toContainText('Dans l’application');       // revenir en arrière ne change rien
    await page.evaluate(() => { window.__annule = false; window.__plein = true; });
    await z.getByRole('button', { name: 'Choisir un dossier' }).click();
    await expect(z).toContainText('Lectures');
    await expect(z).toContainText('sur la carte mémoire');
    await expect(z.getByRole('button', { name: 'Changer de dossier' })).toBeFocused();

    // Le deuxième ne passe pas : le premier est sorti, le deuxième reste, et on peut recommencer.
    await z.getByRole('button', { name: 'Déplacer' }).click();
    await expect(page.locator('#mh-toasts')).toContainText('Le dossier est plein');
    await expect(z).toContainText('1 chapitre à déplacer');
    expect(await page.evaluate(async () => (await window.Downloads.list()).map((c) => [c.chapterId, !!c.range, c.fichiers[0]]).sort()))
        .toEqual([['c1', true, 'cbz:d1/0'], ['c2', false, 'file:///x']]);
    await page.evaluate(() => { window.__plein = false; });
    await z.getByRole('button', { name: 'Déplacer' }).click();
    await expect(z.getByRole('button', { name: 'Déplacer' })).toHaveCount(0);

    // La carte est retirée : c'est dit, et rien ne propose d'y déplacer quoi que ce soit.
    await page.evaluate(() => sessionStorage.setItem('faux-dossier', JSON.stringify({ choisi: true, carte: true })));
    await page.reload({ waitUntil: 'load' });
    await expect(z).toContainText('Dossier introuvable');
    await z.getByRole('button', { name: 'Garder dans l’application' }).click();
    await expect(z).toContainText('Choisis un dossier');
});

test('hors de l’application Android, rien ne parle de dossier', async ({ page }) => {
    await figer(page, 'light');
    await page.goto('/downloads.html', { waitUntil: 'load' });
    await expect(page.locator('#dlDossier')).toBeHidden();
});

// MBW-08 : Tab fait le tour de la page et passe par chaque commande visible.
for (const [nom, largeur] of [['PC', 1440], ['téléphone', 360]]) test(`${nom} : tout ce qui se voit s’atteint au clavier, page vide ou remplie`, async ({ page }) => {
    await page.setViewportSize({ width: largeur, height: 900 });
    await figer(page, 'dark');
    /** Les commandes visibles que Tab n'atteint pas. Un groupe de boutons radio n'est qu'un arrêt. */
    const oubliees = async () => {
        await page.evaluate(() => {
            document.querySelectorAll('[data-vu]').forEach((e) => e.removeAttribute('data-vu'));
            addEventListener('focusin', (e) => e.target.setAttribute('data-vu', ''), true);
            document.activeElement?.blur();
            const m = document.querySelector('main'); m.setAttribute('tabindex', '-1'); m.focus();
        });
        const combien = await page.locator('main :is(a[href], button, input, select, summary, [role="button"], [role="switch"])').count();
        for (let i = 0; i < combien + 5; i++) await page.keyboard.press('Tab');
        return page.evaluate(() => [...document.querySelectorAll('main :is(a[href], button, input, select, summary, [role="button"], [role="switch"], [role="tab"])')]
            .filter((e) => e.checkVisibility?.({ visibilityProperty: true }) && !e.matches(':disabled, [data-vu], input[type="hidden"], input[type="file"]') && e.getBoundingClientRect().width > 1)
            .filter((e) => !(e.type === 'radio' && document.querySelector(`[name="${e.name}"][data-vu]`)))
            .map((e) => `${e.tagName} ${e.id || e.className} « ${(e.getAttribute('aria-label') || e.textContent).trim().slice(0, 40)} »`));
    };
    await page.goto('/downloads.html', { waitUntil: 'load' });
    await page.locator('#dlRegles').evaluate((d) => { if (d instanceof HTMLDetailsElement) d.open = true; });
    expect(await oubliees()).toEqual([]);

    await page.evaluate(async () => {
        for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) await window.Downloads.downloadText({ mangaId: n < 4 ? 'ile' : 'serie-' + n, mangaTitle: 'Série ' + n, chapterId: 'ile-' + n, chapterNum: n, chapterTitle: '', source: 'gutenberg', cover: '' }, '<p>Texte.</p>');
    });
    await page.reload();
    await page.locator('.dl-gtitle button').first().click();
    expect(await oubliees()).toEqual([]);
    // La file en pause, et la sélection ouverte.
    await page.evaluate(() => localStorage.setItem('inko_dl_file_v1', JSON.stringify({ pause: true, items: [1, 2].map((n) => ({ chapterId: 'f' + n, mangaId: 'm1', chapterNum: n, mangaTitle: 'Le Passeur de lune', source: 'mangadex', cover: '', echecs: 0 })) })));
    await page.reload();
    await expect(page.locator('#dlQueue')).toContainText('Le Passeur de lune');
    await page.locator('#dlChoisir').click();
    expect(await oubliees()).toEqual([]);
});
