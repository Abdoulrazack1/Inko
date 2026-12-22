// CNF-08 : mode strict — aucune requête directe depuis l'appareil.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 1280, height: 900 } });

test('activé depuis les Paramètres : la page se recharge et le navigateur bloque toute sortie', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/parametres.html#contenu');
    expect(await page.locator('meta[data-mh-strict]').count()).toBe(0);
    await Promise.all([page.waitForEvent('load'), page.locator('#segStrict button[data-val="1"]').click()]);
    await expect(page.locator('meta[data-mh-strict]')).toHaveCount(1);
    await expect(page.locator('#segStrict button[data-val="1"]')).toHaveClass(/active/);

    const r = await page.evaluate(async () => {
        const violations = [];
        document.addEventListener('securitypolicyviolation', (e) => violations.push(e.blockedURI));
        let externe = 'parti';
        try { await fetch('https://exemple.invalid/x'); } catch (e) { externe = 'bloqué'; }
        let local = 'bloqué';
        try { local = (await fetch('/api/health')).ok ? 'ok' : 'erreur'; } catch (e) { /* bloqué */ }
        let anilist = null;
        try { await window.AniList.me(); } catch (e) { anilist = e.code || e.message; }
        await new Promise((res) => setTimeout(res, 100));
        return { externe, local, violations, anilist, permis: window.MH.sortieDirecte('YouTube') };
    });
    expect(r.externe).toBe('bloqué');
    expect(r.local).toBe('ok');
    expect(r.violations.join(' ')).toContain('exemple.invalid');
    expect(r.anilist).toBe('MODE_STRICT');
    expect(r.permis).toBe(false);
    await expect(page.locator('.toast, [role="status"]').filter({ hasText: 'Mode strict : YouTube' }).first()).toBeVisible();

    // Et on en sort de la même façon.
    await Promise.all([page.waitForEvent('load'), page.locator('#segStrict button[data-val="0"]').click()]);
    expect(await page.locator('meta[data-mh-strict]').count()).toBe(0);
});

test('la vérification des mises à jour ne part pas vers GitHub', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.addInitScript(() => localStorage.setItem('inko_mode_strict', '1'));
    let github = 0;
    await page.route('https://api.github.com/**', (r) => { github++; return r.abort(); });
    // En développement, le hub n'a pas de version : on lui en prête une.
    await page.route('**/api/health', (r) => r.fulfill({ json: { ok: true, version: '2.9.0' } }));
    await page.goto('/parametres.html#contenu');
    const v = await page.evaluate(async () => (window.MH?.appUpdates?.check ? window.MH.appUpdates.check({ forcer: true }) : null));
    expect(v.echec).toContain('Mode strict');
    expect(github).toBe(0);
});
