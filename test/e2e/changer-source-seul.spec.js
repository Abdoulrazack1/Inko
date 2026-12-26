// MBM-04 : sans PC, une série passe d'une source à l'autre avec tout ce qui la suit, et peut revenir.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
const fs = require('fs'), path = require('path');
const js = (f) => fs.readFileSync(path.join(__dirname, '..', '..', 'web', 'assets', 'js', f), 'utf8');
test.use({ serviceWorkers: 'block', viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });

test('changer de source sans PC, puis revenir en arrière', async ({ page }) => {
    await figer(page, 'dark');
    await page.goto('/systeme.html');
    // Le magasin du téléphone et deux sources factices, sur la page d'un navigateur.
    await page.evaluate(() => {
        const ch = (id, n) => Array.from({ length: n }, (_, i) => ({ id: `${id}-${n - i}`, chapter: String(n - i) }));
        const src = (id, name, l) => ({ id, name, type: 'manga', capabilities: ['search'], search: async () => ({ results: l }), chapters: async (m) => ({ results: ch(m, 3) }) });
        const liste = [src('vieille', 'Vieille source', []), src('neuve', 'Neuve', [{ id: 'n1', title: 'Le Passeur de lune' }, { id: 'n2', title: 'Tout autre chose' }])];
        Object.assign(window, { INKO_SOURCES_EMBARQUEES: { pret: Promise.resolve(), liste, parId: (id) => liste.find((s) => s.id === id) || null } });
        delete window.INKO_HUB;
    });
    await page.addScriptTag({ content: js('moi-local.js') });
    await page.evaluate(async () => {
        const M = window.INKO_MOI_LOCAL;
        M.repondre('POST', '/me/favorites', { mangaId: 'v1', title: 'Le Passeur de lune', source: 'vieille' });
        M.repondre('POST', '/me/read-chapters/bulk', { mangaId: 'v1', chapters: [1, 2, 8].map((n) => ({ chapterId: 'v1-' + n, chapter: n })) });
        const r = (m) => (c, b) => M.repondre(m, c, b);
        window.API.migrate = { candidats: (s, i, t) => r('GET')(`/me/migrate/candidats?source=${s}&mangaId=${i}&titre=${encodeURIComponent(t)}`),
            lancer: (b) => r('POST')('/me/migrate', b), annuler: (i) => r('POST')(`/me/migrate/${i}/annuler`), annulables: () => r('GET')('/me/migrate') };
        await window.MH.charger('assets/js/migration.js');
        window.MH.ouvrirMigration('vieille', 'v1', 'Le Passeur de lune');
    });
    const f = page.getByRole('dialog');
    await expect(f).toContainText('3 chapitres lus');
    await expect(f.locator('.migr-cand').first()).toContainText('Même titre');
    await expect(f.locator('.migr-cand').last()).toContainText('Autre titre');
    await expect(f.getByRole('button', { name: 'Changer', exact: true })).toBeDisabled();
    if (process.env.PHOTO) await page.screenshot({ path: '/tmp/m1.png' });
    expect(await f.locator('.migr-garder label').evaluateAll((l) => Math.min(...l.map((e) => e.getBoundingClientRect().height)))).toBeGreaterThanOrEqual(44);
    if (process.env.PHOTO) await page.screenshot({ path: '/tmp/m1.png' });
    await f.locator('.migr-cand').first().click();
    await f.getByRole('button', { name: 'Changer', exact: true }).click();
    const fin = page.getByRole('dialog').filter({ hasText: 'C’est fait' });
    await expect(fin).toContainText('se lit maintenant sur Neuve');
    await expect(fin).toContainText('2 chapitres lus retrouvés.');
    await expect(fin).toContainText('1 chapitre lu n’existe pas ici : 8.');
    if (process.env.PHOTO) await page.screenshot({ path: '/tmp/m2.png' });
    const ids = () => page.evaluate(() => JSON.parse(localStorage.getItem('inko_moi_local')).favorites.map((x) => x.source + '/' + x.mangaId));
    expect(await ids()).toEqual(['neuve/n1']);
    await page.getByRole('button', { name: 'Revenir en arrière' }).click();
    await expect.poll(ids).toEqual(['vieille/v1']);
});
