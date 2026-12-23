// UXD-84 : la même affiche sur mon profil et sur un profil public, lisible quelle que soit la couverture.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
const { pireContraste } = require('../helpers/fond-reel');
const { bloquantes } = require('../helpers/axe');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

const oeuvre = (i) => ({ mangaId: 'ref-' + i, source: 'weebcentral', title: 'Œuvre ' + i, cover: `https://couvertures.invalid/${i}.jpg?a=1&b=l'encre` });
const PROFIL = {
    username: 'Mirabelle', avatar: 'M', bio: 'Je lis surtout des histoires de mer, de pluie et de chats. '.repeat(2), memberSince: '2025-03-02T10:00:00Z',
    isOwner: false, preview: false, sections: { stats: true, lists: true, library: false, pins: true },
    stats: { chapters: 1284, series: 47, favorites: 63, ratings: 12, streak: 9 },
    badges: [{ id: 'first', name: 'Première page', icon: '📖' }, { id: 'inconnu', name: 'Un succès de demain', icon: '🎁' }],
    pins: [1, 0, 4].map(oeuvre),
    lists: [{ id: 1, name: 'Pour les soirs de pluie', description: 'Calme, lent.', items: 12, covers: [1, 2, 3].map((i) => oeuvre(i).cover) }, { id: 2, name: 'Vide', items: 0, covers: [] }],
    library: null,
};
const BLANCHE = (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450"><rect width="300" height="450" fill="#fff"/></svg>' });

async function ouvrir(page, profil, theme = 'light', avant = null) {
    await figer(page, theme);
    if (avant) await avant();
    await page.route(/\/users\/profile\//, (r) => r.fulfill({ json: { ...PROFIL, ...profil } }));
    await page.goto('/u.html?u=Mirabelle');
    await expect(page.locator('.profil-hero .profil-name')).toHaveText('Mirabelle');
}

test('un profil public montre les couvertures, les listes et les succès, sans emoji', async ({ page }) => {
    await ouvrir(page, {});
    await expect(page.locator('.up-couvs li')).toHaveCount(3);
    await expect(page.locator('.up-liste').first()).toContainText('12 séries');
    await expect(page.locator('.up-liste').first().locator('.up-pile img')).toHaveCount(3);
    await expect(page.locator('.up-succes li')).toHaveCount(2);
    expect(await page.locator('main').evaluate((m) => m.innerText.match(/[\u{1F000}-\u{1FAFF}]/gu) || [])).toEqual([]);
    // Une adresse d'image avec « & » et « ' » arrive entière.
    const src = await page.locator('.up-couv img').first().getAttribute('src');
    expect(decodeURIComponent(src)).toContain("?a=1&b=l'encre");
    const { nombre, rapport } = await bloquantes(page);
    expect(nombre, rapport).toBe(0);
});

test('une couverture toute blanche : le nom, la bio et les chiffres se lisent', async ({ page }) => {
    await ouvrir(page, {}, 'light', () => page.route(/\/api\/img\?|\.invalid\//, BLANCHE));
    for (const [width, height] of [[1280, 800], [768, 1024], [390, 844]]) {
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(300);
        for (const sel of ['.profil-name', '.profil-since', '.profil-bio', '.profil-stat:last-child .profil-stat-num', '.profil-stat:last-child .profil-stat-label'])
            expect(await pireContraste(page, sel), `${sel} en ${width} px`).toBeGreaterThanOrEqual(4.5);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width} px`).toBe(true);
    }
});

test('mon profil : la dernière lecture fait le décor, et tout se lit dessus', async ({ page }) => {
    await figer(page, 'light');
    await page.route(/\/api\/img\?|\.invalid\//, BLANCHE);
    for (const [width, height] of [[1280, 800], [390, 844]]) {
        await page.setViewportSize({ width, height });
        await page.goto('/profil.html');
        await expect(page.locator('#profilDecor img')).toHaveCount(1);
        await expect(page.locator('.profil-level')).not.toBeEmpty();
        await page.waitForTimeout(300);
        for (const sel of ['.profil-name', '.profil-level', '.profil-handle', '.profil-stat:last-child .profil-stat-label', '#lienProfilPublic'])
            expect(await pireContraste(page, sel), `${sel} en ${width} px`).toBeGreaterThanOrEqual(4.5);
    }
});

for (const [nom, prefs, fond, encre] of /** @type {[string, object, string, string][]} */ ([['contraste élevé', { theme: 'contrast' }, 'rgb(0, 0, 0)', 'rgb(255, 255, 255)'], ['mode liseuse', { encre: 'oui' }, 'rgb(255, 255, 255)', 'rgb(0, 0, 0)']])) test(`${nom} : pas d’image sous le texte`, async ({ page }) => {
    await page.addInitScript((p) => localStorage.setItem('mh_prefs', JSON.stringify(p)), prefs);
    await ouvrir(page, {}, nom === 'mode liseuse' ? 'light' : 'contrast', () => page.addInitScript((p) => localStorage.setItem('mh_prefs', JSON.stringify({ ...JSON.parse(localStorage.getItem('mh_prefs') || '{}'), ...p })), prefs));
    await expect(page.locator('.decor img')).toBeHidden();
    await expect(page.locator('.profil-hero')).toHaveCSS('background-color', fond);
    await expect(page.locator('.profil-name')).toHaveCSS('color', encre);
});

test('privé, vide, aperçu : chaque cas le dit', async ({ page }) => {
    await ouvrir(page, { hidden: true, bio: null, stats: null, pins: undefined, lists: undefined, badges: [], preview: true });
    await expect(page.locator('.up-apercu')).toContainText('Aperçu public');
    await expect(page.getByRole('heading', { name: 'Ce profil est privé' })).toBeVisible();
    await page.unroute(/\/users\/profile\//);
    await page.route(/\/users\/profile\//, (r) => r.fulfill({ json: { ...PROFIL, stats: null, badges: [], pins: [], lists: [] } }));
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Rien à montrer pour l’instant' })).toBeVisible();
    await page.unroute(/\/users\/profile\//);
    await page.route(/\/users\/profile\//, (r) => r.fulfill({ json: { ...PROFIL, isOwner: true } }));
    await page.reload();
    await expect(page.getByRole('switch', { name: 'Toute ma bibliothèque' })).not.toBeChecked();
    await expect(page.getByRole('link', { name: 'Mon profil', exact: true })).toBeVisible();
});

// UXD-115 : chez soi, on compose sa vitrine et on règle ce que les autres voient, sans changer de page.
test('ma vitrine : je choisis mes séries dans l’ordre, elles ouvrent le profil', async ({ page }) => {
    await page.route(/\/api\/me\/settings/, (r) => (r.request().method() === 'GET' ? r.fulfill({ json: {} }) : r.fulfill({ json: { ok: true } })));
    await ouvrir(page, { isOwner: true, pins: [], lists: [] });
    await expect(page.locator('.vt-vide .ev-carte')).toHaveCount(5);
    await expect(page.getByRole('link', { name: /Partager une liste/ })).toBeVisible();
    await page.getByRole('button', { name: 'Choisir mes séries' }).click();
    const fenetre = page.getByRole('dialog', { name: 'Choisir mes séries' });
    const serie = (nom) => fenetre.getByRole('button', { name: nom });
    await serie('Atelier Yoru').click();
    await serie('Le Passeur de lune').click();
    await serie('Kaze no Uta').click();
    await serie('Atelier Yoru').click();
    await expect(serie('Le Passeur de lune')).toHaveAttribute('aria-pressed', 'true');
    await expect(fenetre.getByRole('status')).toHaveText('2 séries en vitrine');
    const { nombre, rapport } = await bloquantes(page);
    expect(nombre, rapport).toBe(0);
    const envoi = page.waitForRequest((r) => /\/me\/settings/.test(r.url()) && r.method() !== 'GET');
    await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.locator('.up-couvs .up-titre')).toHaveText(['Le Passeur de lune', 'Kaze no Uta']);
    expect((await envoi).postDataJSON().userdata.pins).toEqual(['weebcentral:ref-0', 'weebcentral:ref-1']);
    await expect(page.getByRole('button', { name: 'Modifier ma vitrine' })).toBeFocused();
});

test('ce que les autres voient se règle sur place, et un profil privé éteint le reste', async ({ page }) => {
    /** @type {any} */ let reglages = { privacy: { showStats: true } };
    await page.route(/\/api\/me\/settings/, (r) => {
        if (r.request().method() !== 'GET') reglages = { ...reglages, ...r.request().postDataJSON() };
        return r.fulfill({ json: reglages });
    });
    await figer(page, 'light');
    await page.route(/\/users\/profile\//, (r) => r.fulfill({ json: { ...PROFIL, isOwner: true, private: !!reglages.privacy.privateProfile, sections: { ...PROFIL.sections, stats: reglages.privacy.showStats }, stats: reglages.privacy.showStats ? PROFIL.stats : null, badges: reglages.privacy.showStats ? PROFIL.badges : [] } }));
    await page.goto('/u.html?u=Mirabelle');
    await expect(page.locator('.profil-stat')).toHaveCount(4);
    await page.getByRole('switch', { name: 'Chiffres et succès' }).click();
    await expect(page.locator('.profil-stat')).toHaveCount(0);
    expect(reglages.privacy.showStats).toBe(false);
    await expect(page.getByRole('switch', { name: 'Chiffres et succès' })).toBeFocused();
    await page.getByRole('switch', { name: /Profil privé/ }).click();
    await expect(page.locator('.vt-ligne.est-eteinte')).toHaveCount(4);
    await expect(page.getByRole('switch', { name: 'Séries en vitrine' })).toBeDisabled();
    expect(reglages.privacy).toEqual({ showStats: false, privateProfile: true });
});
