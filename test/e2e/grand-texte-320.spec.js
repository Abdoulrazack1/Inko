// MOB-43 : à 320 px avec le texte d'Android à 150 %, rien ne se colle ni ne se recouvre.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', locale: 'fr-FR', viewport: { width: 320, height: 660 }, hasTouch: true, isMobile: true });

const ouvrir = async (page, adresse, avant = async () => {}) => {
    await figer(page, 'dark');
    await avant();
    await page.goto(adresse);
    await page.addStyleTag({ content: 'html { font-size: 24px !important; }' });
};
const boite = (l) => l.evaluate((e) => { const r = document.createRange(); r.selectNodeContents(e); const b = r.getBoundingClientRect(); return { haut: b.top, bas: b.bottom, gauche: b.left, droite: b.right }; });

test('catalogue : le rang ne passe pas sur le titre', async ({ page }) => {
    // Le bloc de tête ne vient qu'avec une vraie page de catalogue.
    const series = Array.from({ length: 24 }, (_, i) => ({ id: 't' + i, title: 'Les saisons du passeur ' + i, cover: `https://couvertures.invalid/${i % 8}.jpg`, author: 'Autrice', status: 'ongoing', year: 2020, tags: [] }));
    await ouvrir(page, '/catalogue.html', () => page.route(/\/api\/.*mangas\/search/, (r) => r.fulfill({ json: { total: 240, results: series } })));
    const carte = page.locator('.ct-une').first();
    await expect(carte.locator('.ct-mot strong')).toBeVisible();
    const [rang, titre] = await Promise.all([carte.locator('b').evaluate((e) => e.getBoundingClientRect().bottom), carte.locator('.ct-mot strong').evaluate((e) => e.getBoundingClientRect().top)]);
    expect(titre).toBeGreaterThanOrEqual(rang);
});

test('« Qui lit ? » : « Profil ouvert » reste au-dessus de l’avatar', async ({ page }) => {
    await page.route('**/api/auth/profils', (r) => r.fulfill({ json: { localMode: false, profils: [
        { id: 1, username: 'Lina', avatar: '🦊', actuel: true }, { id: 2, username: 'Tom', avatar: 'T' }] } }));
    await ouvrir(page, '/profils.html');
    const carte = page.locator('.pf-profil[aria-current="true"]');
    await expect(carte.locator('.pf-actuel')).toBeVisible();
    const [dit, avatar] = await Promise.all([boite(carte.locator('.pf-actuel')), carte.locator('.pf-avatar').evaluate((e) => e.getBoundingClientRect().top)]);
    expect(avatar).toBeGreaterThanOrEqual(dit.bas - 1);
});

test('historique : la date et le total ne se collent pas', async ({ page }) => {
    const lu = (n) => ({ mangaId: 'A', chapterId: 'a' + n, chapitre: n, luLe: Date.parse('2026-12-01T12:00:00+01:00'), titre: 'Série A', cover: null, source: 'mangadex' });
    await ouvrir(page, '/historique.html', () => page.route(/\/api\/me\/history(\?|$)/, (r) => r.fulfill({ json: { lectures: [lu(1), lu(2), lu(3)], suite: null } })));
    const jour = page.locator('.hi-jour').filter({ has: page.locator('.hi-total') }).first();
    await expect(jour).toBeVisible();
    const [date, total] = await Promise.all([boite(jour.locator('.jour-titre')), boite(jour.locator('.hi-total'))]);
    expect(total.gauche >= date.droite + 8 || total.haut >= date.bas - 1).toBe(true);
    expect(await jour.locator('.hi-total').evaluate((e) => e.getClientRects().length)).toBe(1);
});

test('journal et statistiques : ni barre de défilement, ni page plus large que l’écran', async ({ page }) => {
    await ouvrir(page, '/notes.html');
    const vues = page.locator('.jr-vues');
    await expect(vues).toBeVisible();
    expect(await vues.evaluate((e) => [getComputedStyle(e, '::-webkit-scrollbar').display, getComputedStyle(e).overflowY])).toEqual(['none', 'hidden']);
    await page.goto('/stats.html');
    await page.addStyleTag({ content: 'html { font-size: 24px !important; }' });
    await expect(page.locator('.so-ligne').first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
