// ROM-17 : « C'est qui, déjà ? » Le carnet des personnages, relevé en lisant.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
const { bloquantes } = require('../helpers/axe');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

const ID = 'carnet-e2e';
const VIDE = '<p>La pluie tombait sans bruit sur les toits de la vallée, et personne ne songeait à sortir.</p>'.repeat(30);
const TEXTES = {
    1: '<p>La porte s’ouvrit. « Te voilà enfin », dit Orlane Vasseur en posant sa lampe. Derrière elle, maître Corvin hocha la tête.</p><p>Le vieux maître Corvin n’avait pas quitté Hautmarche depuis dix ans.</p><p>« Il faut partir », répondit Orlane Vasseur.</p>',
    2: '<p>Ils marchèrent jusqu’au soir. À la nuit, ils arrivèrent à Hautmarche. « C’est ici », murmura Corvin.</p><p>Puis Orlane sourit, et la ville de Hautmarche ferma ses portes.</p>',
    3: `<p>Au matin, Orlane demanda son cheval.</p>${VIDE}<p>« Je suis ton frère », dit alors Bastien Vasseur. Tous regardèrent Bastien Vasseur sans un mot.</p>`,
    4: '<p>Longtemps après, Corvin mourut. On enterra Corvin à Hautmarche, dit Orlane.</p>',
};
/** Les réglages du compte, tenus ici : l'essai ne laisse rien derrière lui. */
async function reglages(page) {
    const gardes = {};
    await page.route(/\/me\/settings(\?|$)/, (r) => { if (r.request().method() === 'PUT') Object.assign(gardes, r.request().postDataJSON()); return r.fulfill({ json: gardes }); });
    return gardes;
}
async function ouvrir(page, n) {
    await page.route(new RegExp(`/mangas/${ID}(\\?|$)`), (r) => r.fulfill({ json: { id: ID, title: 'La porte de Hautmarche', genres: [], authors: [], cover: '', status: 'ongoing', langs: ['fr'] } }));
    await page.route(new RegExp(`/mangas/${ID}/chapters`), (r) => r.fulfill({ json: { results: [4, 3, 2, 1].map((c) => ({ id: `ca-${c}`, chapter: c, title: `Chapitre ${c}`, lang: 'fr' })), total: 4 } }));
    await page.route(/\/chapters\/ca-\d\/text/, (r) => { const c = r.request().url().match(/ca-(\d)/)[1]; return r.fulfill({ json: { title: `Chapitre ${c}`, content: TEXTES[c] } }); });
    await page.goto(`/lecture.html?manga=${ID}&chapter=ca-${n}&source=novelbin`);
    await expect(page.locator('#novelContent h1')).toHaveText(`Chapitre ${n}`);
}
const carnet = (page) => page.getByRole('dialog', { name: 'Personnages' });
async function ouvrirCarnet(page) {
    await page.locator('#btnNovelPlus').click();
    await page.getByRole('menuitem', { name: 'Personnages' }).click();
    await expect(carnet(page)).toBeVisible();
}
const releves = (page) => page.evaluate(() => new Promise((ok) => {
    const r = indexedDB.open('inko-personnages', 1);
    r.onupgradeneeded = () => { r.transaction.abort(); ok(0); };
    r.onerror = () => ok(0);
    r.onsuccess = () => { const q = r.result.transaction('chapitres').objectStore('chapitres').count(); q.onsuccess = () => { r.result.close(); ok(q.result); }; };
}));

test('le carnet dit qui est qui, sans rien montrer de la suite, et retient ce qu’on corrige', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    const compte = await reglages(page);
    await ouvrir(page, 3);
    await expect.poll(() => releves(page)).toBe(1);

    // Rien des chapitres d'avant n'est connu : on les parcourt d'un geste. La fin de celui-ci reste cachée.
    await ouvrirCarnet(page);
    const c = carnet(page);
    await expect(c.getByText('Bastien')).toHaveCount(0);
    await expect(c).toContainText('2 chapitres d’avant n’ont pas encore été relevés.');
    await c.getByRole('button', { name: 'Les parcourir' }).click();
    await expect(c.getByRole('button', { name: /^Orlane Vasseur Chapitre 3/ })).toBeVisible();
    await expect(c.getByRole('button', { name: /Corvin Chapitre 2/ })).toBeVisible();
    await expect(c.getByText('Bastien')).toHaveCount(0);
    await expect(c.getByText('chapitres d’avant')).toHaveCount(0);
    const a11y = await bloquantes(page);
    expect(a11y.nombre, a11y.rapport).toBe(0);

    await c.getByRole('button', { name: /^Lieux/ }).click();
    await expect(c.getByRole('button', { name: /^Hautmarche/ })).toBeVisible();
    await c.getByRole('button', { name: /^Personnages/ }).click();

    // La fiche : la première phrase, la dernière, une note.
    await c.getByRole('button', { name: /^Orlane Vasseur/ }).click();
    await expect(c).toContainText('Aussi : Orlane');
    await expect(c).toContainText('Dans 3 des 3 chapitres relevés');
    await expect(c.getByRole('button', { name: /^La première fois · Chapitre 1/ })).toContainText('dit Orlane Vasseur en posant sa lampe');
    await expect(c.getByRole('button', { name: /^La dernière fois · Chapitre 3/ })).toContainText('Orlane demanda son cheval');
    await c.getByLabel('Ma note').fill('La gardienne de la lampe');
    const fiche = await bloquantes(page);
    expect(fiche.nombre, fiche.rapport).toBe(0);
    await c.getByRole('button', { name: 'Retour à la liste' }).click();
    await expect(c.getByRole('button', { name: /^Orlane Vasseur/ })).toContainText('La gardienne de la lampe');

    // Retirer, puis changer d'avis.
    await c.getByRole('button', { name: /Corvin/ }).click();
    await c.getByRole('button', { name: 'Retirer du carnet' }).click();
    await expect(c.getByRole('button', { name: /Corvin/ })).toHaveCount(0);
    await page.locator('#mh-bandeau').getByRole('button', { name: 'Annuler' }).click();
    await expect(c.getByRole('button', { name: /Corvin/ })).toBeVisible();

    // Toucher une phrase y mène.
    await c.getByRole('button', { name: /^Orlane Vasseur/ }).click();
    await c.getByRole('button', { name: /^La première fois/ }).click();
    await expect(page.locator('#novelContent h1')).toHaveText('Chapitre 1');
    await expect(page.locator('.nv-repere')).toContainText('Orlane Vasseur en posant sa lampe');

    // Revenu au chapitre 1, on ne sait plus rien des suivants ; la note, elle, est restée.
    await ouvrirCarnet(page);
    await expect(c.getByRole('button', { name: /^Orlane Vasseur/ })).toContainText('La gardienne de la lampe');
    await expect(c.getByText('Chapitre 3')).toHaveCount(0);
    // La note suit le compte ; Corvin, remis dans le carnet, n'y a rien laissé.
    expect(JSON.parse(compte.carnetPersonnages)).toEqual({ [`novelbin/${ID}`]: { 'Orlane Vasseur': { note: 'La gardienne de la lampe' } } });
});

test('« Qui est-ce ? » depuis le texte, et rien n’est écrit en lecture privée', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await reglages(page);
    await page.addInitScript(() => sessionStorage.setItem('inko_incognito', '1'));
    await ouvrir(page, 2);
    const choisir = (mot) => page.evaluate((m) => {
        const it = document.createTreeWalker(document.getElementById('novelContent'), 4);
        for (let n = it.nextNode(); n; n = it.nextNode()) {
            const i = n.nodeValue.indexOf(m);
            if (i < 0 || n.parentElement.closest('h1')) continue;
            const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + m.length);
            getSelection().removeAllRanges(); getSelection().addRange(r);
            document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
            return;
        }
    }, mot);
    await choisir('Corvin');
    await page.locator('.novel-sel-bar').getByRole('button', { name: 'Qui est-ce ?' }).click();
    await expect(carnet(page).getByRole('heading', { name: 'Corvin' })).toBeVisible();
    await expect(carnet(page)).toContainText('« C’est ici », murmura Corvin.');
    await page.keyboard.press('Escape');
    await expect(carnet(page)).toHaveCount(0);

    // Un nom que les règles n'ont pas vu s'ajoute à la main.
    await choisir('Ils');
    await page.locator('.novel-sel-bar').getByRole('button', { name: 'Qui est-ce ?' }).click();
    await expect(carnet(page)).toContainText('Ce nom n’est pas encore dans le carnet');
    await carnet(page).getByRole('button', { name: 'L’ajouter' }).click();
    await expect(carnet(page)).toContainText('Ils marchèrent jusqu’au soir.');
    expect(await releves(page)).toBe(0);
});
