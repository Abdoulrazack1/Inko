// ROM-01 : surligner en couleur, annoter, retrouver, exporter — dans un roman
// en ligne et dans un livre importé. Les notes d'essai sont retirées.
const fs = require('fs');
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

const ID = 'surlignages-e2e';
const A = 'Le vent se leva sur la plaine immense.', B = 'Elle reprit sa route vers le nord.', C = 'Au col, un feu brûlait encore.';
const REMPLIR = '<p>Rien ne bougeait dans la vallée, et le jour déclinait lentement.</p>'.repeat(40);

async function simuler(page) {
    await passerPremierLancement(page, { consentement: true });
    await page.route(new RegExp(`/mangas/${ID}(\\?|$)`), (r) => r.fulfill({ json: { id: ID, title: 'La Traversée', genres: [], authors: [], cover: '', status: 'ongoing', langs: ['fr'] } }));
    await page.route(new RegExp(`/mangas/${ID}/chapters`), (r) => r.fulfill({ json: { results: [{ id: 'su-c2', chapter: '2', title: 'Le col', lang: 'fr' }, { id: 'su-c1', chapter: '1', title: 'La plaine', lang: 'fr' }], total: 2 } }));
    await page.route(/\/chapters\/su-c1\/text/, (r) => r.fulfill({ json: { title: 'La plaine', content: `<p>${A}</p><p>${B}</p>${REMPLIR}` } }));
    await page.route(/\/chapters\/su-c2\/text/, (r) => r.fulfill({ json: { title: 'Le col', content: `${REMPLIR}<p>${C}</p>${REMPLIR}` } }));
}
const ouvrir = async (page, chapitre, texte) => {
    await page.goto(`/lecture.html?manga=${ID}&chapter=${chapitre}&source=novelbin`);
    await expect(page.locator('#novelContent')).toContainText(texte);
};
const selectionner = (page, texte, zone = '#novelContent') => page.evaluate(([t, z]) => {
    const p = [...document.querySelectorAll(z + ' p')].find((x) => x.textContent.includes(t));
    p.scrollIntoView({ block: 'center' });
    const n = p.firstChild, i = n.nodeValue.indexOf(t);
    const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + t.length);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
}, [texte, zone]);
const teintes = (page) => page.evaluate(() => Object.fromEntries(['jaune', 'vert', 'bleu', 'rose', 'note'].map((c) => [c, [...(CSS.highlights.get('inko-cite-' + c) || [])].map(String).join('|')]).filter(([, t]) => t)));
// Le défilement (page qui se recale, passage ramené au milieu) referme la barre : on retouche.
const toucher = (page, texte) => expect(async () => {
    if (await page.locator('#novelSelBar').count()) return;
    const [x, y] = await page.evaluate((t) => { const e = [...document.querySelectorAll('#novelContent p, #lrText p')].find((z) => z.textContent.includes(t)); e.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = document.createRange(); r.selectNodeContents(e); const b = r.getClientRects()[0]; return [b.left + 30, b.top + b.height / 2]; }, texte);
    await page.mouse.click(x, y);
    await expect(page.locator('#novelSelBar')).toBeVisible({ timeout: 500 });
    await page.waitForTimeout(250);
    await expect(page.locator('#novelSelBar')).toBeVisible({ timeout: 100 });
}).toPass({ timeout: 10000 });
const nettoyer = (page, id) => page.evaluate(async (m) => { for (const n of (await window.API.me.notes({ manga: m })).notes || []) await window.API.me.removeNote(n.id); }, id).catch(() => {});

test('surligner, changer de couleur, annoter, retrouver d’un autre chapitre, exporter', async ({ page }) => {
    test.setTimeout(60000);
    await simuler(page);
    await ouvrir(page, 'su-c1', A);
    const barre = page.locator('#novelSelBar'), couleur = (nom) => barre.getByRole('button', { name: 'Surligner en ' + nom });
    try {
        await selectionner(page, A);
        await couleur('bleu').click();
        await expect.poll(() => teintes(page)).toEqual({ bleu: A });

        // Un clic sur le passage : sa couleur, une annotation. Les touches du lecteur se taisent.
        await toucher(page, A);
        await expect(couleur('bleu')).toHaveAttribute('aria-pressed', 'true');
        await couleur('rose').click();
        await expect.poll(() => teintes(page)).toEqual({ rose: A });
        await toucher(page, A);
        await barre.getByRole('button', { name: 'Annoter' }).click();
        await page.keyboard.type('Le souffle du départ, à relire.');
        await barre.getByRole('button', { name: 'Enregistrer' }).click();
        await expect(barre).toHaveCount(0);
        await expect.poll(() => teintes(page)).toEqual({ rose: A, note: A });
        await toucher(page, A);
        await expect(barre).toContainText('Le souffle du départ, à relire.');
        if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE + 'passage.png' });
        await page.keyboard.press('Escape');
        await expect(barre).toHaveCount(0);

        // La dernière couleur sert pour la suivante : une annotation depuis la sélection.
        await ouvrir(page, 'su-c2', 'Rien ne bougeait');
        await selectionner(page, C);
        await barre.getByRole('button', { name: 'Annoter' }).click();
        await expect(couleur('rose')).toHaveAttribute('aria-pressed', 'true');
        await couleur('jaune').click();
        await barre.getByRole('textbox', { name: 'Annotation' }).fill('Qui l’a allumé ?');
        await page.keyboard.press('Control+Enter');
        await expect.poll(() => teintes(page)).toEqual({ jaune: C, note: C });

        // La liste, dans l'ordre du livre ; un filtre ; l'export ; et retour au passage.
        await ouvrir(page, 'su-c1', A);
        await page.locator('#btnNovelPlus').click();
        await page.getByRole('menuitem', { name: 'Mes passages surlignés' }).click();
        const liste = page.getByRole('dialog', { name: 'Passages' });
        await expect(liste.locator('h3')).toHaveText(['La plaine', 'Le col']);
        await expect(liste.locator('.passage > span')).toHaveText([A, C]);
        await liste.getByRole('button', { name: 'Rose' }).click();
        await expect(liste.locator('.passage > span')).toHaveText([A]);
        await liste.getByRole('button', { name: 'Rose' }).click();
        const [fichier] = await Promise.all([page.waitForEvent('download'), liste.getByRole('button', { name: 'Exporter en Markdown' }).click()]);
        expect(fichier.suggestedFilename()).toBe('La Traversée.md');
        expect(fs.readFileSync(await fichier.path(), 'utf8')).toBe(`# La Traversée\n\n## La plaine\n\n> ${A}\n\nLe souffle du départ, à relire.\n\n## Le col\n\n> ${C}\n\nQui l’a allumé ?\n`);
        if (process.env.INKO_CAPTURE) await page.screenshot({ path: process.env.INKO_CAPTURE + 'liste.png' });
        await liste.locator('.passage', { hasText: C }).click();
        await expect(page).toHaveURL(/chapter=su-c2.*passage=/);
        await expect(page.locator('#novelContent p', { hasText: C })).toBeInViewport();

        // Effacer, puis revenir dessus.
        await toucher(page, C);
        await barre.getByRole('button', { name: 'Effacer' }).click();
        await expect.poll(() => teintes(page)).toEqual({});
        await page.getByRole('button', { name: 'Annuler' }).click();
        await expect.poll(() => teintes(page)).toEqual({ jaune: C, note: C });

        // Le journal garde la couleur et ramène au passage.
        await page.goto('/notes.html');
        const note = page.locator('.jr-note', { hasText: C });
        await expect(note.locator('.jr-citation')).toHaveAttribute('data-couleur', 'jaune');
        await expect(note.locator('.jr-note-loc')).toHaveAttribute('href', /lecture\.html\?.*passage=\d+/);
    } finally { await nettoyer(page, ID); }
});

test('un livre importé : le même surligneur, et le journal ramène au livre', async ({ page }) => {
    test.setTimeout(60000);
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/import.html');
    const plein = 'Rien ne bougeait dans la vallée, et le jour déclinait lentement.\n\n'.repeat(40);
    await page.locator('#imFile').setInputFiles([{ name: 'surlignage.md', mimeType: 'text/markdown', buffer: Buffer.from(`# Livre à surligner\n\n## La plaine\n\n${A}\n\n${plein}## Le col\n\n${plein}${C}\n\n${plein}`) }]);
    await expect(page.locator('.im-q-item.ok')).toHaveCount(1, { timeout: 30000 });
    const id = await page.evaluate(async () => { const l = await window.API.local.list(); return (l.items || l).find((x) => (x.title || '').includes('Livre à surligner')).id; });
    try {
        await page.goto(`/localreader.html?id=${encodeURIComponent(id)}&type=epub`);
        await page.locator('#lrChapters').selectOption('1');
        await expect(page.locator('#lrText')).toContainText(C);
        await selectionner(page, C, '#lrText');
        await page.locator('#novelSelBar').getByRole('button', { name: 'Surligner en vert' }).click();
        await expect.poll(() => teintes(page)).toEqual({ vert: C });
        await page.goto('/notes.html');
        const lien = page.locator('.jr-note', { hasText: C }).locator('.jr-note-loc');
        await lien.click();
        await expect(page).toHaveURL(new RegExp(`localreader\\.html\\?id=${id}&type=epub&passage=`));
        await expect(page.locator('#lrChapters')).toHaveValue('1');
        await expect(page.locator('#lrText p', { hasText: C })).toBeInViewport();
        await expect.poll(() => teintes(page)).toEqual({ vert: C });
        // Et depuis la liste du livre.
        await page.locator('#btnPrevChap').click();
        await page.getByRole('button', { name: 'Mes passages surlignés' }).click();
        await page.getByRole('dialog', { name: 'Passages' }).locator('.passage').click();
        await expect(page.locator('#lrText p', { hasText: C })).toBeInViewport();
        // Effacé, puis rendu.
        await expect(page.locator('#passages')).toHaveCount(0);
        await toucher(page, C);
        await page.locator('#novelSelBar').getByRole('button', { name: 'Effacer' }).click();
        await expect.poll(() => teintes(page)).toEqual({});
        await page.getByRole('button', { name: 'Annuler' }).click();
        await expect.poll(() => teintes(page)).toEqual({ vert: C });
    } finally {
        await nettoyer(page, 'fichier:' + id);
        await page.evaluate((i) => window.API.local.remove(i), id).catch(() => {});
    }
});
