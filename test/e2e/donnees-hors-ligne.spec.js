// DL-10 : serveur éteint, la bibliothèque, les notes, les listes et les
// statistiques montrent ce qu'elles savaient, gestes en attente compris, et
// tout repart quand il revient. Contenus créés puis effacés ici.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');

const ID = 'dl10-essai', TITRE = 'Série gardée hors ligne', MOT = 'Note gardée hors ligne';

test.describe('serveur injoignable', () => {
    test.use({ serviceWorkers: 'block' });

    test('notes, listes et statistiques restent lisibles, les gestes repartent', async ({ page }) => {
        await passerPremierLancement(page, { consentement: true });
        await page.goto('/notes.html');
        await page.waitForFunction(() => window.API?.isLoggedIn?.() && window.MH?.charger);
        const liste = await page.evaluate(async ([id, titre, mot]) => {
            const l = await window.API.me.createList({ name: 'Liste hors ligne' });
            await window.API.me.addToList(l.id, id, { title: titre, source: 'weebcentral' });
            await window.API.me.addNote({ mangaId: id, mangaTitle: titre, body: mot });
            return l.id;
        }, [ID, TITRE, MOT]);
        const garde = (chemin) => page.waitForFunction((c) => new Promise((ok) => {
            const o = indexedDB.open('inko-derniers');
            o.onsuccess = () => {
                const b = o.result;
                if (!b.objectStoreNames.contains('r')) { b.close(); ok(false); return; }
                const d = b.transaction('r').objectStore('r').getAllKeys();
                d.onsuccess = () => { b.close(); ok(d.result.some((k) => k.endsWith(c))); };
            };
        }), chemin);
        try {
            await page.goto('/notes.html');
            await expect(page.locator('main')).toContainText(MOT);
            // La copie s'écrit quand la page est au repos : la quitter avant la perdait.
            await garde('|/me/notes');
            await page.goto('/collections.html');
            await expect(page.locator('main')).toContainText('Liste hors ligne');
            await garde('|/me/lists');
            await page.goto('/stats.html');
            await garde('|/me/stats');

            await page.route(/\/api\//, (r) => r.abort());
            await page.goto('/collections.html');
            await expect(page.locator('main')).toContainText('Liste hors ligne', { timeout: 20000 });
            await expect(page.locator('#mh-hors-ligne')).toContainText('Dernière mise à jour :');

            // Sortir une série de la liste, écrire une note : gardés, et visibles.
            const vu = await page.evaluate(async ([l, id]) => {
                const a = await window.API.me.removeFromList(l, id);
                await window.API.me.addNote({ mangaId: id, mangaTitle: 'x', body: 'Écrite sans serveur' });
                const listes = await window.API.me.lists(), notes = await window.API.me.notes({ limit: 50 }).catch(() => null);
                return { attente: a.enAttente, reste: listes.find((x) => x.id === l).items.length, notes: notes?.notes[0]?.body };
            }, [liste, ID]);
            expect(vu.attente).toBe(true);
            expect(vu.reste).toBe(0);
            await page.goto('/notes.html');
            await expect(page.locator('main')).toContainText('Écrite sans serveur', { timeout: 20000 });
            await expect(page.locator('main')).toContainText(MOT);

            await page.unroute(/\/api\//);
            await page.goto('/notes.html');
            await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('inko_offline_queue_v1') || '[]').length), { timeout: 20000 }).toBe(0);
            const apres = await page.evaluate(async ([l]) => {
                const [listes, notes] = await Promise.all([window.API.me.lists(), window.API.me.notes({ limit: 50 })]);
                return { reste: listes.find((x) => x.id === l).items.length, notes: notes.notes.map((n) => n.body) };
            }, [liste]);
            expect(apres.reste).toBe(0);
            expect(apres.notes).toContain('Écrite sans serveur');
        } finally {
            await page.unroute(/\/api\//).catch(() => {});
            await page.evaluate(async ([l, id]) => {
                const { notes } = await window.API.me.notes({ manga: id });
                for (const n of notes) await window.API.me.removeNote(n.id);
                await window.API.me.deleteList(l);
            }, [liste, ID]);
        }
    });
});

test.describe('sans réseau du tout', () => {
    test.use({ serviceWorkers: 'allow' });

    test('une page ouverte avec un paramètre s’ouvre, pas la page de repli', async ({ page, context }) => {
        await passerPremierLancement(page, { consentement: true });
        await page.goto('/accueil.html');
        await page.evaluate(() => navigator.serviceWorker.ready.then(() => new Promise((ok) => {
            if (navigator.serviceWorker.controller) ok(true); else navigator.serviceWorker.addEventListener('controllerchange', () => ok(true));
        })));
        await context.setOffline(true);
        try {
            await page.goto('/recherche.html?q=vent');
            await expect(page.locator('main')).toBeVisible();
            expect(await page.locator('#offRetry').count()).toBe(0);
            await expect(page).toHaveTitle(/recherche/i);
        } finally { await context.setOffline(false); }
    });
});
