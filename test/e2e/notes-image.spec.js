// STA-08 : une image dans une note, depuis le lecteur puis dans le journal. Tout est simulé.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

const planche = '<svg xmlns="http://www.w3.org/2000/svg" width="700" height="1000"><rect width="700" height="1000" fill="#8cf"/></svg>';

/** Un journal en mémoire : ce que le serveur range et rend. */
async function journal(page) {
    const notes = [], images = new Map(), envois = [];
    await page.route(/\/api\/me\/notes(\/|\?|$)/, (r) => {
        const q = r.request(), id = +(/notes\/(\d+)/.exec(q.url()) || [])[1], corps = q.postDataJSON();
        if (/\/stats/.test(q.url())) return r.fulfill({ json: { total: notes.length, series: 1, moods: {} } });
        if (/\/image$/.test(q.url())) return r.fulfill({ json: { image: images.get(id) || null } });
        if (q.method() === 'GET') return r.fulfill({ json: { notes, total: notes.length } });
        envois.push({ methode: q.method(), corps });
        let n = notes.find((x) => x.id === id);
        if (q.method() === 'DELETE') { notes.splice(notes.indexOf(n), 1); return r.fulfill({ json: { ok: true, image: images.get(id) } }); }
        if (!n) { n = { id: envois.length, kind: 'note', pinned: false, createdAt: new Date().toISOString() }; notes.unshift(n); }
        const { image, ...reste } = corps;
        Object.assign(n, reste);
        if (image !== undefined) { images.set(n.id, image); n.image = !!image; }
        return r.fulfill({ json: { ok: true, note: n } });
    });
    return { notes, envois };
}

test('noter une page avec sa capture, la revoir dans le journal, revenir à la page', async ({ page }) => {
    test.setTimeout(90000);
    await passerPremierLancement(page, { consentement: true });
    const { notes, envois } = await journal(page);
    await page.route(/\/api\/.*\/chapters\/[^/]+\/pages/, (r) => r.fulfill({ json: { pages: [1, 2, 3].map((n) => ({ url: `https://ici.invalid/${n}.jpg` })) } }));
    await page.route(/\/api\/.*\/mangas\/[^/]+\/chapters/, (r) => r.fulfill({ json: { results: [{ id: 'c1', chapter: '1' }] } }));
    await page.route(/\/api\/.*\/mangas\/m-img(\?|$)/, (r) => r.fulfill({ json: { id: 'm-img', title: 'Série image', tags: [], langs: [], cover: '' } }));
    await page.route(/\.invalid/, (r) => r.fulfill({ body: planche, contentType: 'image/svg+xml' }));
    await page.goto('/chapitre.html?manga=m-img&chapter=c1&source=weebcentral&page=2');
    await page.evaluate(() => window.API.ready);
    await page.locator('[data-mode="page"]').first().evaluate((b) => b.click());
    const img = page.locator('.reader-page-img[data-idx="1"]');
    await expect(img).toHaveClass(/loaded/);

    // Le menu de la planche ouvre la note, la capture déjà prise.
    const b = await img.boundingBox();
    await page.mouse.click(b.x + b.width / 2, Math.max(b.y, 0) + 200, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Noter cette page' }).click();
    const panneau = page.locator('.notes-panel'), apercu = panneau.locator('.note-apercu img');
    await expect(apercu).toHaveAttribute('src', /^data:image\/jpeg;base64,/);
    await expect(panneau.locator('#notesCtx')).toContainText('page 2');
    if (process.env.INKO_CAPTURE) { await page.waitForTimeout(400); await page.screenshot({ path: process.env.INKO_CAPTURE }); }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await panneau.locator('#notesSave').click();
    await expect(panneau.locator('.note-image img')).toBeVisible();
    await expect(apercu).toBeHidden();
    expect(envois[0].corps).toMatchObject({ mangaId: 'm-img', chapterId: 'c1', page: 2, body: '' });

    // Au journal : la même image, qui ramène à la page. Changer le texte n'y touche pas.
    await page.goto('/notes.html');
    const carte = page.locator('.jr-note');
    const geste = async (nom) => { await carte.getByRole('button', { name: 'Actions sur cette note' }).click(); await page.getByRole('menuitem', { name: nom }).click(); };
    await expect(carte.locator('.note-image img')).toBeVisible();
    await expect(carte.locator('.note-image')).toHaveAttribute('href', /chapitre\.html\?manga=m-img&chapter=c1&source=weebcentral&page=2$/);
    if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE + '-journal.png' });
    await geste('Modifier');
    await page.locator('#jrEdTexte').fill('Quelle page !');
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect.poll(() => envois.length).toBe(2);
    expect(envois[1].corps.image).toBeUndefined();

    // Supprimer puis annuler rend la note avec son image.
    await geste('Supprimer');
    await page.getByRole('button', { name: 'Annuler' }).click();
    await expect.poll(() => envois.length).toBe(4);
    expect(envois[3].corps.image).toMatch(/^data:image\/jpeg/);

    // Retirer l'image d'une note qui a un texte.
    await geste('Modifier');
    await page.getByRole('button', { name: 'Retirer l’image' }).click();
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect.poll(() => envois.length).toBe(5);
    expect(envois[4].corps.image).toBeNull();
    await expect(carte.locator('.note-image')).toHaveCount(0);
    expect(notes).toHaveLength(1);
});
