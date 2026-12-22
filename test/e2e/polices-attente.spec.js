// UXD-57 : en attendant nos polices, la page a déjà sa forme définitive.
// On compare la même page sans aucune police téléchargée, puis avec.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

const REPERES = {
    notes: ['.jr-head', '.jr-toolbar'],
    stats: ['.st-head', '#stBody > *:first-child'],
    bibliotheque: ['.lib2-tabs', '.lib2-toolbar', '#libGrid'],
    parametres: ['.titre-page', '.set-wrap'],
};
for (const [l, h] of [[390, 844], [1280, 800]]) for (const [nom, reperes] of Object.entries(REPERES)) {
    test(`${nom}, ${l} px : rien ne bouge quand les polices arrivent`, async ({ browser }) => {
        const releves = [];
        for (const polices of [false, true]) {
            const ctx = await browser.newContext({ viewport: { width: l, height: h }, serviceWorkers: 'block', locale: 'fr-FR' });
            const page = await ctx.newPage();
            await figer(page, 'dark');
            if (!polices) await page.route('**/*.woff2', (r) => r.abort());
            await page.goto(`/${nom}.html`, { waitUntil: 'load' });
            await page.waitForTimeout(1500);
            releves.push(await page.evaluate((sel) => sel.map((s) => {
                const b = document.querySelector(s)?.getBoundingClientRect();
                return b && b.height ? [s, Math.round(b.top), /Grid|wrap|stBody/.test(s) ? 0 : Math.round(b.height)] : [s];
            }), reperes));
            await ctx.close();
        }
        const [sans, avec] = releves;
        for (let i = 0; i < avec.length; i++) for (const k of [1, 2]) {
            expect(Math.abs((sans[i][k] || 0) - (avec[i][k] || 0)), `${avec[i][0]} : ${sans[i]} puis ${avec[i]}`).toBeLessThanOrEqual(3);
        }
    });
}
