// CNF-11 : « Effacer mes traces » vide ce que l'appareil garde de la lecture
// et laisse la bibliothèque, les téléchargements et les réglages.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

test('effacer les traces de l’appareil, garder le reste', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/parametres.html#donnees');
    await page.evaluate(async () => {
        localStorage.setItem('inko_pos_fine', '{"a":1}');
        localStorage.setItem('inko_verif:mangadex:42', '1');
        localStorage.setItem('inko_tts_reprise', '{}');
        localStorage.setItem('inko_lib_mirror', '{"garde":true}');
        const c = await caches.open('inko-test-covers'); await c.put('/x.jpg', new Response('x'));
        const o = await caches.open('inko-offline'); await o.put('/chap.jpg', new Response('y'));
    });
    await page.locator('#btnTraces').click();
    const feuille = page.getByRole('dialog', { name: 'Effacer mes traces' });
    await expect(feuille.locator('[data-trace="appareil"]')).toBeChecked();
    await expect(feuille.locator('[data-trace="historique"]')).not.toBeChecked();
    await feuille.getByRole('button', { name: 'Effacer' }).click();
    await expect(feuille).toBeHidden();
    const reste = await page.evaluate(async () => ({
        cles: ['inko_pos_fine', 'inko_verif:mangadex:42', 'inko_tts_reprise', 'inko_lib_mirror'].map((k) => localStorage.getItem(k) !== null),
        caches: await caches.keys(),
    }));
    expect(reste.cles).toEqual([false, false, false, true]);
    expect(reste.caches).toContain('inko-offline');
    expect(reste.caches).not.toContain('inko-test-covers');
    await page.evaluate(() => caches.delete('inko-offline'));
});
