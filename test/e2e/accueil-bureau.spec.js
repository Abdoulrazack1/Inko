// UXD-73, UXD-80 : « Reprendre » — la lecture en cours en grand, dans le décor de
// sa couverture ; les suivantes en cartes dessous.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
const { pireContraste } = require('../helpers/fond-reel');
test.use({ serviceWorkers: 'block', viewport: { width: 1280, height: 800 } });
const IMG = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="#2e5b60"/><circle cx="100" cy="80" r="40" fill="#fff"/></svg>')}`;

const boite = (l) => l.boundingBox();
/** L'éventail s'ouvre : on vise une carte une fois en place. */
const ouvert = (page) => page.locator('.rep-une .eventail').evaluate((l) => Promise.all(l.getAnimations({ subtree: true }).map((a) => a.finished)));
async function reprises(page, noms, sansImage = -1) {
    await passerPremierLancement(page, { consentement: true });
    const progres = Object.fromEntries(noms.map((_, i) => ['ab' + i, { chapterId: 'c' + i, chapter: String(i + 1), page: 4, totalPages: 20, source: 'mangadex', updatedAt: new Date(Date.now() - i * 36e5).toISOString() }]));
    await page.route(/\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: noms.map((title, i) => ({ mangaId: 'ab' + i, title, source: 'mangadex', status: 'reading', cover: i === sansImage ? '' : IMG })) }));
    await page.route(/\/me\/progress(\?|$)/, (r) => r.fulfill({ json: progres }));
    await page.route(/\/mangas\/ab\d(\?|$)/, (r) => r.fulfill({ json: { id: 'ab1', title: 'Sans image', cover: '' } }));
    return progres;
}

test('au bureau : la lecture en cours au milieu d’un éventail, quatre cartes dessous', async ({ page }) => {
    await reprises(page, ['Le Passeur de lune et les sept îles du bout du monde', 'Sans image', 'Troisième', 'Quatrième', 'Cinquième', 'Sixième'], 1);
    await page.goto('/accueil.html');
    const une = page.locator('.rep-une'), rangees = page.locator('.rep-ligne');
    await expect(rangees).toHaveCount(4);
    // Cinq couvertures ; celle du milieu, droite et entière, est la lecture en cours.
    const cartes = une.locator('.ev-carte');
    await expect(cartes).toHaveCount(5);
    await expect(cartes.nth(2)).toHaveAttribute('href', /ab0/);
    await expect(cartes.nth(1)).toHaveAttribute('href', /ab2/);   // « Sans image » n'a rien à montrer
    const image = await cartes.nth(2).evaluate((l) => ({ width: l.offsetWidth, height: l.offsetHeight }));
    expect(Math.round(image.width / image.height * 100)).toBe(67);   // une couverture entière, pas une tranche
    // Les quatre cartes tiennent sur une ligne, sous le grand bloc et à sa largeur.
    const [grand, suite] = [await boite(une), await boite(page.locator('.rep-suite'))];
    expect(suite.y).toBeGreaterThan(grand.y + grand.height);
    expect(Math.round(suite.width)).toBe(Math.round(grand.width));
    expect(suite.height).toBeLessThan(110);
    await expect(rangees.first().locator('img')).toHaveCount(0);
    expect(await rangees.first().locator('.rep-couv').evaluate((l) => getComputedStyle(l).backgroundImage)).toContain('radial-gradient');
    // Chaque rangée ouvre SA lecture ; le grand bouton ne change jamais de série.
    await expect(page.getByRole('link', { name: 'Reprendre Troisième Chap. 3 · page 4 / 20' })).toHaveAttribute('href', /ab2/);
    await rangees.nth(1).hover();
    await expect(page.locator('.rep-lire')).toHaveAttribute('href', /ab0/);
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE });
    // « Nouveaux chapitres » commence avant le bas de l'écran.
    expect((await boite(une)).y + (await boite(une)).height).toBeLessThan(500);
    expect((await boite(page.locator('#shelfNew'))).y).toBeLessThan(720);
});

test('le texte se lit sur la couverture la plus claire', async ({ page }) => {
    // Une couverture toute blanche : le pire fond pour un texte blanc.
    const blanc = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="#fff"/></svg>')}`;
    await reprises(page, ['Une couverture blanche']);
    await page.route(/\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: [{ mangaId: 'ab0', title: 'Une couverture blanche et un titre assez long pour aller jusqu’au bord', source: 'mangadex', status: 'reading', cover: blanc }] }));
    for (const [width, height] of [[1280, 800], [768, 1024], [390, 844]]) {
        await page.setViewportSize({ width, height });
        await page.goto('/accueil.html');
        await expect(page.locator('.rep-une .rep-titre')).toBeVisible();
        await page.waitForTimeout(300);
        for (const sel of ['.rep-titre', '.rep-ou', '.rep-quand']) {
            const pire = await pireContraste(page, `.rep-une ${sel}`);
            expect(pire, `${sel} en ${width} px`).toBeGreaterThanOrEqual(4.5);
        }
    }
});

test('au téléphone : le bouton sous le pouce, rien ne déborde', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await reprises(page, ['Le Passeur de lune et les sept îles du bout du monde, édition complète', 'Deuxième']);
    await page.goto('/accueil.html');
    const [bloc, eventail, texte, lire, plus] = await (async () => {
        await expect(page.locator('.rep-lire')).toBeVisible();
        return Promise.all(['.rep-une', '.rep-une .eventail', '.rep-une .rep-texte', '.rep-lire', '.rep-une .df-plus'].map((s) => boite(page.locator(s))));
    })();
    // L'éventail au-dessus du texte, dans un bloc posé dans la marge de la page.
    expect(Math.round(bloc.x)).toBe(16);
    expect(Math.round(bloc.width)).toBe(358);
    expect(eventail.height).toBeGreaterThan(120);
    expect(eventail.y + eventail.height).toBeLessThanOrEqual(texte.y + 1);
    expect(lire.width).toBeGreaterThan(250);
    expect(lire.height).toBeGreaterThanOrEqual(44);
    expect(lire.y + lire.height).toBeLessThan(844 - 64);   // au-dessus de la barre du bas
    expect(plus.width).toBeGreaterThanOrEqual(44);
    await expect(page.locator('.rep-fiche')).toBeHidden();   // elle est derrière « ⋯ »
    // La suite se fait défiler du doigt, sans élargir la page.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    // Le pied de page est une rangée, pas une deuxième page.
    expect((await boite(page.locator('.site-footer'))).height).toBeLessThan(330);
});

test('contraste élevé et mode liseuse : plus d’image sous le texte', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await reprises(page, ['Premier']);
    const fond = () => page.locator('.rep-une .rep-texte').evaluate((l) => { const s = getComputedStyle(l); return [s.backgroundImage, s.backgroundColor, s.color]; });
    const regler = (p) => page.addInitScript((q) => localStorage.setItem('mh_prefs', JSON.stringify({ ...JSON.parse(localStorage.getItem('mh_prefs') || '{}'), ...q })), p);
    await regler({ theme: 'contrast' });
    await page.goto('/accueil.html');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'contrast');
    await expect.poll(fond).toEqual(['none', 'rgb(0, 0, 0)', 'rgb(255, 255, 255)']);
    await regler({ encre: 'oui' });
    await page.goto('/accueil.html');
    await expect.poll(fond).toEqual(['none', 'rgb(255, 255, 255)', 'rgb(0, 0, 0)']);
});

test('« Retirer de Reprendre » s’annule, à la date d’origine', async ({ page }) => {
    const progres = await reprises(page, ['Premier', 'Second']);
    const envois = [];
    await page.route(/\/me\/progress\/ab1$/, (r) => {
        const m = r.request().method();
        envois.push([m, m === 'PUT' ? r.request().postDataJSON() : null]);
        if (m === 'DELETE') { envois.avant = progres.ab1; delete progres.ab1; } else progres.ab1 = envois.avant;
        return r.fulfill({ json: { ok: true } });
    });
    await page.goto('/accueil.html');
    await page.locator('.rep-ligne').hover();
    await page.getByRole('button', { name: 'Autres actions pour « Second »' }).click();
    await page.getByRole('menuitem', { name: 'Retirer de « Reprendre »' }).click();
    await expect(page.locator('.rep-ligne')).toHaveCount(0);
    await page.locator('.undo-bar-action').click();
    await expect(page.locator('.rep-ligne')).toHaveCount(1);
    expect(envois.map(([m]) => m)).toEqual(['DELETE', 'PUT']);
    expect(envois[1][1]).toMatchObject({ chapterId: 'c1', chapter: '2', page: 4, totalPages: 20, source: 'mangadex', clientAt: progres.ab1.updatedAt });
});

test('rien de nouveau : une phrase et son geste, pas un rayon vide', async ({ page }) => {
    await reprises(page, ['Premier']);
    await page.goto('/accueil.html');
    const rayon = page.locator('#shelfNew');
    await expect(rayon).toHaveClass(/shelf--rien/);
    expect((await boite(rayon)).height).toBeLessThan(40);
    await expect(rayon.getByRole('button', { name: 'Vérifier maintenant' })).toBeVisible();
});

test('une seule lecture : la source, puis des œuvres anciennes, complètent l’éventail', async ({ page }) => {
    await reprises(page, ['Premier']);
    await page.route(/\/mangas\/popular|\/popular(\?|$)/, (r) => r.fulfill({ json: { results: [{ id: 'pop0', title: 'Populaire', cover: IMG, source: 'mangadex' }] } }));
    await page.goto('/accueil.html');
    const cartes = page.locator('.rep-une .ev-carte');
    await expect(cartes).toHaveCount(5);
    await expect(cartes.nth(2)).toHaveAttribute('href', /ab0/);
});

test('survoler une carte de l’éventail : le texte et les boutons parlent d’elle, puis reviennent', async ({ page }) => {
    await reprises(page, ['Premier', 'Deuxième', 'Troisième']);
    await page.route(/\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: [...['Premier', 'Deuxième', 'Troisième'].map((title, i) => ({ mangaId: 'ab' + i, title, source: 'mangadex', status: 'reading', cover: IMG })),
        { mangaId: 'neuve', title: 'Jamais ouverte', author: 'Une autrice', source: 'mangadex', status: 'planned', cover: IMG }, { mangaId: 'neuve2', title: 'Autre', source: 'mangadex', status: 'planned', cover: IMG }] }));
    await page.goto('/accueil.html');
    const une = page.locator('.rep-une'), titre = une.locator('.rep-titre'), cartes = une.locator('.ev-carte');
    await expect(cartes).toHaveCount(5);
    await expect(titre).toHaveText('Premier');
    await ouvert(page);
    const haut = (await boite(une)).height;
    const bord = async (i) => { const b = await boite(cartes.nth(i)); return [b.x + (i < 2 ? 20 : b.width - 70), b.y + b.height * .3]; };
    // Une autre lecture : elle se reprend.
    await page.mouse.move(...await bord(1));
    await expect(titre).toHaveText('Deuxième');
    await expect(une.locator('.rep-lire')).toHaveAttribute('href', /ab1/);
    await expect(cartes.nth(1)).toHaveClass(/devant/);
    // La souris va jusqu'au bouton sans que la carte change en route.
    const lire = await boite(une.locator('.rep-lire'));
    await page.mouse.move(lire.x + 20, lire.y + 20, { steps: 4 });
    await page.waitForTimeout(300);
    await expect(titre).toHaveText('Deuxième');
    // Même en y allant lentement, en passant sur la carte du bord.
    const depart = await bord(1);
    await page.mouse.move(...depart);
    for (let i = 1; i <= 40; i++) { await page.mouse.move(depart[0] + (lire.x + 20 - depart[0]) * i / 40, depart[1] + (lire.y + 20 - depart[1]) * i / 40); await page.waitForTimeout(20); }
    await expect(titre).toHaveText('Deuxième');
    // Une série jamais ouverte : sa fiche.
    await page.mouse.move(...await bord(4));
    await expect(titre).toHaveText('Autre');
    await expect(une.locator('.rep-lire')).toHaveText('Voir la fiche');
    expect((await boite(une)).height).toBe(haut);
    // Montée devant, la carte est toujours sous la souris : le clic ouvre la bonne série.
    const [px, py] = await bord(4);
    await page.waitForTimeout(500);
    expect(await page.evaluate(([a, b]) => document.elementFromPoint(a, b)?.closest('.ev-carte')?.classList.contains('devant'), [px, py])).toBe(true);
    // Hors du bloc : retour à la lecture en cours.
    await page.mouse.move(5, 5);
    await expect(titre).toHaveText('Premier');
    await expect(une.getByRole('button', { name: 'Autres actions pour « Premier »' })).toBeVisible();
});

test.describe('au doigt', () => {
    test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
    test('un appui montre la série, le suivant l’ouvre', async ({ page }) => {
        await reprises(page, ['Premier', 'Deuxième', 'Troisième']);
        await page.goto('/accueil.html');
        const cartes = page.locator('.rep-une .ev-carte');
        await expect(cartes).toHaveCount(3);
        await ouvert(page);
        const toucher = async () => { const b = await boite(cartes.nth(0)); await page.touchscreen.tap(b.x + 14, b.y + b.height * .4); };
        await toucher();
        await expect(page.locator('.rep-une .rep-titre')).toHaveText('Deuxième');
        await expect(page).toHaveURL(/accueil/);
        await toucher();
        await expect(page).toHaveURL(/ab1/);
    });
});

test('« Découvrir » : les flèches sont à la hauteur des couvertures et font défiler l’onglet ouvert', async ({ page }) => {
    await reprises(page, ['Premier']);
    const lot = (p) => ({ results: Array.from({ length: 20 }, (_, i) => ({ id: p + i, title: `${p} ${i}`, cover: IMG, source: 'mangadex' })) });
    await page.route(/\/popular(\?|$)/, (r) => r.fulfill({ json: lot('pop') }));
    await page.route(/\/latest(\?|$)/, (r) => r.fulfill({ json: lot('nou') }));
    await page.goto('/accueil.html');
    const rayon = page.locator('#shelfDecouvrir'), suivant = rayon.locator('.shelf-arrow--next');
    for (const [onglet, rangee] of [['Populaire', '#shelfPopularTrack'], ['Dernières sorties', '#shelfLatestTrack']]) {
        await page.getByRole('tab', { name: onglet }).click();
        const piste = page.locator(rangee);
        await expect(piste.locator('.shelf-cover').first()).toBeVisible();
        await rayon.hover();
        const couv = await boite(piste.locator('.shelf-cover').first());
        await expect.poll(async () => Math.abs((await boite(suivant)).y - couv.y)).toBeLessThan(3);
        await suivant.click();
        await expect.poll(() => piste.evaluate((l) => l.scrollLeft)).toBeGreaterThan(200);
    }
});

test('la base du PC revient : la page repart sans « Réessayer »', async ({ page }) => {
    await reprises(page, ['Premier']);
    let arretee = true;
    await page.route(/\/me\/progress(\?|$)/, (r) => (arretee ? r.fulfill({ status: 503, json: { error: 'Le serveur ne joint pas sa base de données.', code: 'DB_UNAVAILABLE' } }) : r.fallback()));
    await page.route(/\/api\/health/, (r) => r.fulfill(arretee ? { status: 503, json: { ok: false, db: 'down' } } : { json: { ok: true, db: 'up' } }));
    await page.goto('/accueil.html');
    await expect(page.locator('#homeContinue [role="alert"]')).toBeVisible();
    arretee = false;
    await expect(page.locator('.rep-une .rep-titre')).toHaveText('Premier', { timeout: 12000 });
});
