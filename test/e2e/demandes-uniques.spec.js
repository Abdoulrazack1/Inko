// C47 : une page qui s'ouvre ne demande pas deux fois la même chose au serveur.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block' });

for (const page_ of ['accueil.html', 'profil.html', 'parametres.html', 'sources.html', 'serie.html?id=ref-0&source=weebcentral'])
    test('aucune demande en double : ' + page_.split('?')[0], async ({ page }) => {
        const vues = new Map();
        await figer(page, 'dark');
        // Une demande partie avant l'ouverture de la session est refusée puis rejouée : seules comptent les réponses reçues.
        page.on('response', (r) => {
            const u = new URL(r.url());
            if (r.ok() && r.request().method() === 'GET' && u.pathname.startsWith('/api/')) vues.set(u.pathname + u.search, (vues.get(u.pathname + u.search) || 0) + 1);
        });
        await page.goto('/' + page_);
        await page.waitForLoadState('networkidle');
        expect(vues.size).toBeGreaterThan(3);
        expect([...vues].filter(([, n]) => n > 1)).toEqual([]);
    });
