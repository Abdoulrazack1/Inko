// SRC-14 : ajouter le catalogue de LNReader, installer une extension d'un clic,
// lire un chapitre, et ajouter une bibliothèque en ligne. Le dépôt est un faux
// et l'extension est écrite ici ; le reste est le vrai hub.
const { test, expect } = require('@playwright/test');
const http = require('http');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });
test.describe.configure({ mode: 'serial' });

const PORT = Number(process.env.E2E_PORT) + 700, BASE = `http://127.0.0.1:${PORT}/`;
const CODE = `exports.default = {
  popularNovels: async (n) => (n > 1 ? [] : [{ name: 'Le Roman d’essai', path: 'roman/un' }]), searchNovels: async () => [],
  parseNovel: async (p) => ({ path: p, name: 'Le Roman d’essai', summary: 'Un résumé.', chapters: [{ name: 'Chapitre 1', path: p + '/1' }] }),
  parseChapter: async () => '<p>Il était une fois une extension.</p>',
};`;
const ext = (id, name, lang) => ({ id, name, lang, site: `https://${id}.invalid/`, version: '1.0.0', url: `${BASE}${id}.js` });
let srv;
test.beforeAll(async () => {
    srv = http.createServer((q, r) => r.end(q.url === '/.dist/plugins.min.json'
        ? JSON.stringify([ext('essai', 'Romans d’essai', 'Français'), ...Array.from({ length: 80 }, (_, i) => ext(`site${i}`, `Site ${i}`, i % 2 ? 'English' : 'Русский'))]) : CODE));
    await new Promise((f) => srv.listen(PORT, '127.0.0.1', f));
});
test.afterAll(() => new Promise((f) => srv.close(f)));
test.afterEach(({ page }) => page.evaluate(async () => {
    for (const x of (await API.sources.romansExtensions()).extensions) if (x.installee) await API.sources.romansAgir(x.id, 'retirer');
    await API.sources.romansCatalogue(false);
}));
const capture = async (page, nom) => { if (process.env.INKO_CAPTURE) await page.screenshot({ path: `${process.env.INKO_CAPTURE}${nom}.png` }); };
const rienNeDepasse = (page, dans) => page.evaluate((s) => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll(`${s} *`)].every((e) => e.getBoundingClientRect().right <= innerWidth + 1), dans);

for (const [ecran, viewport] of Object.entries({ ordinateur: { width: 1280, height: 860 }, telephone: { width: 390, height: 844 } })) {
    test(`${ecran} : du catalogue ajouté au chapitre lu`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await passerPremierLancement(page, { consentement: true });
        await page.goto('/sources.html');
        const zone = page.locator('#romans');
        await expect(zone.locator('#romansDetail')).toContainText('17 langues');
        await zone.scrollIntoViewIfNeeded();
        await capture(page, `romans-${ecran}-0`);
        await zone.getByRole('button', { name: 'Parcourir les extensions de romans' }).click();
        const feuille = page.getByRole('dialog', { name: 'Extensions de romans' }), liste = feuille.locator('.mihon-liste li');
        const ajouter = feuille.getByRole('button', { name: 'Ajouter le catalogue' });
        await expect(ajouter).toBeVisible();
        await expect(liste).toHaveCount(0);   // rien d'office
        await capture(page, `romans-${ecran}-1`);
        await ajouter.click();
        await expect(liste).toHaveCount(60);
        await expect(ajouter).toBeHidden();
        await expect(liste.first()).toContainText('Romans d’essai');   // ma langue d'abord
        await capture(page, `romans-${ecran}-2`);
        expect(await rienNeDepasse(page, '.mihon-feuille')).toBe(true);
        await feuille.getByRole('button', { name: 'Afficher la suite' }).click();
        await expect(liste).toHaveCount(81);
        await feuille.getByLabel('Langue').selectOption('ru');
        await expect(liste).toHaveCount(40);
        await feuille.getByLabel('Langue').selectOption('');
        await feuille.getByRole('button', { name: 'Installer Romans d’essai' }).click();
        await expect(feuille.getByRole('button', { name: 'Retirer Romans d’essai' })).toBeVisible();
        await feuille.getByRole('button', { name: 'Terminer' }).click();
        await expect(feuille).toBeHidden();
        await expect(zone.locator('#romansDetail')).toHaveText('1 extension dans ton catalogue.');
        await expect(page.locator('#sourcesGrid .source-card', { hasText: 'Romans d’essai' })).toHaveCount(1);

        const texte = await page.evaluate(async () => {
            const lire = async (u) => (await fetch('/api' + u, { credentials: 'include' })).json();
            const m = (await lire('/sources/lnr-essai/mangas/popular?limit=5')).results[0];
            const c = await lire(`/mangas/${m.id}/chapters?source=lnr-essai`);
            const ch = (c.results || c.chapters || c)[0];
            return { titre: m.title, chapitre: ch.title, contenu: (await lire(`/chapters/${ch.id}/text?source=lnr-essai`)).content };
        });
        expect(texte).toEqual({ titre: 'Le Roman d’essai', chapitre: 'Chapitre 1', contenu: '<p>Il était une fois une extension.</p>' });
    });
}

test('une bibliothèque en ligne s’ajoute d’un clic, une fois', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    const serveurs = [];
    await page.route('**/api/instance/serveurs', async (r) => {
        if (r.request().method() === 'POST') {
            const s = r.request().postDataJSON();
            expect(s).toEqual({ type: 'opds', nom: 'Ebooks libres et gratuits', url: 'https://www.ebooksgratuits.com/opds/' });
            serveurs.push({ id: 'srv000001', type: 'opds', typeNom: 'Livres (OPDS)', nom: s.nom, url: 'https://www.ebooksgratuits.com/opds', utilisateur: '', sources: 0 });
            return r.fulfill({ json: { serveur: serveurs[0] } });
        }
        return r.fulfill({ json: { serveurs } });
    });
    await page.goto('/sources.html');
    const zone = page.locator('#bibliotheques');
    await expect(zone.getByRole('listitem')).toHaveCount(2);
    await zone.getByRole('button', { name: 'Ajouter Ebooks libres et gratuits' }).click();
    await expect(zone.getByRole('listitem').first()).toContainText('Ajoutée');
    await expect(page.locator('#serveursListe')).toContainText('Ebooks libres et gratuits');
    await capture(page, 'bibliotheques');
});
