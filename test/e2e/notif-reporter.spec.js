// MAJ-07 : reporter une notification (elle revient plus tard) et l'archiver
// (elle reste sous « Archivées »). Le serveur est éprouvé à part
// (server/test/notif-reporter.db.test.js) : ici, la page et ses gestes.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

test('reporter, archiver, puis remettre une notification', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    const notif = (id, titre) => ({ id, type: 'new_chapter', title: titre, body: titre + ' · Chap. 2', link: '/serie.html?id=x', read: false, at: new Date().toISOString(), count: 1, archivedAt: null });
    let liste = [notif(1, 'Première'), notif(2, 'Deuxième')], archives = [];
    const demandes = [];
    await page.route(/\/me\/notifications(\?|$)/, (r) => {
        const arch = new URL(r.request().url()).searchParams.get('archives') === '1';
        const items = arch ? archives : liste;
        r.fulfill({ json: { items, total: items.length, unread: liste.filter((n) => !n.read).length } });
    });
    await page.route(/\/me\/notifications\/\d+\/(reporter|archive)$/, (r) => {
        const [, id, quoi] = r.request().url().match(/notifications\/(\d+)\/(\w+)$/);
        const corps = r.request().postDataJSON();
        demandes.push([quoi, +id, corps]);
        const n = [...liste, ...archives].find((x) => x.id === +id);
        liste = liste.filter((x) => x.id !== +id); archives = archives.filter((x) => x.id !== +id);
        if (quoi === 'archive') (corps.archive ? archives : liste).push({ ...n, read: corps.archive || n.read, archivedAt: corps.archive ? new Date().toISOString() : null });
        r.fulfill({ json: { ok: true } });
    });
    await page.goto('/notifications.html');
    const lignes = page.locator('.nt-ligne');
    await expect(lignes).toHaveCount(2);

    // Plus tard : la feuille propose les durées, la ligne s'en va.
    await lignes.first().getByRole('button', { name: 'Me la rappeler plus tard' }).click();
    await page.getByRole('button', { name: 'Dans 3 heures' }).click();
    await expect(lignes).toHaveCount(1);
    expect(demandes[0]).toEqual(['reporter', 1, { heures: 3 }]);

    // Archiver : la ligne passe sous « Archivées », et le bandeau peut annuler.
    await lignes.first().getByRole('button', { name: 'Archiver' }).click();
    await expect(page.locator('#mh-bandeau')).toContainText('Notification archivée');
    await expect(lignes).toHaveCount(0);
    await page.locator('.nt-pill[data-f="archives"]').click();
    await expect(lignes).toHaveCount(1);
    await expect(lignes.first()).toContainText('Deuxième');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await lignes.first().getByRole('button', { name: 'Remettre' }).click();
    await expect(lignes).toHaveCount(0);
    await page.locator('.nt-pill[data-f="all"]').click();
    await expect(lignes).toHaveCount(1);
    expect(demandes.slice(1)).toEqual([['archive', 2, { archive: true }], ['archive', 2, { archive: false }]]);
});

// UXD-48 : par jour, les gestes dans la carte, les réglages à côté au PC.
test('la liste se lit par jour et passe avant les réglages', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await passerPremierLancement(page, { consentement: true });
    const midi = new Date(); midi.setHours(0, 0, 1, 0);
    const n = (id, jours, read) => ({ id, type: 'new_chapter', title: 'Nouveau chapitre', body: 'Série ' + id, link: '/serie.html?id=x', read, at: new Date(midi.getTime() - jours * 864e5).toISOString(), count: 1, archivedAt: null });
    const items = [n(1, 0, false), n(2, 0, true), n(3, 1, true), n(4, 6, true)];
    await page.route(/\/me\/notifications(\?|$)/, (r) => r.fulfill({ json: { items, total: 4, unread: 1 } }));
    await page.goto('/notifications.html');
    await expect(page.locator('.nt-jour')).toHaveText(['Aujourd’hui', 'Hier', 'Plus tôt']);
    await expect(page.locator('.nt-ligne.unread')).toHaveCount(1);
    await expect(page.locator('#ntPrefs')).toBeVisible();
    const b = (s) => page.locator(s).first().boundingBox();
    const [carte, geste, prefs] = [await b('.nt-ligne'), await b('.nt-geste'), await b('#ntPrefs')];
    expect(geste.x).toBeGreaterThan(carte.x);
    expect(geste.y + geste.height).toBeLessThanOrEqual(carte.y + carte.height);
    expect(prefs.x).toBeGreaterThan(carte.x + carte.width);
    // Écran plus étroit : dessous, jamais devant.
    await page.setViewportSize({ width: 900, height: 900 });
    expect((await b('#ntPrefs')).y).toBeGreaterThan((await page.locator('.nt-ligne').last().boundingBox()).y);
});
