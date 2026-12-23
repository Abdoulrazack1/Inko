// STA-10 : garder un mot en lisant, le revoir dans le Journal. De bout en
// bout sur le vrai serveur ; les mots d'essai sont retirés.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
const { bloquantes } = require('../helpers/axe');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

const ID = 'mots-e2e';
const PHRASE = 'Il eut un sourire zinzoline, puis rangea la lettre.';
const LIVRE = `<p>Rien ne bougeait. ${PHRASE} Le vent tomba.</p>` + '<p>Le jour déclinait lentement dans la vallée.</p>'.repeat(30);

const nettoyer = (page) => page.evaluate(async () => {
    await window.API.ready;
    for (const m of (await window.API.me.mots()).mots) await window.API.me.retirerMot(m);
}).catch(() => {});
const jour = (n) => { const d = new Date(Date.now() + n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const garder = (page, mots) => page.evaluate(async (l) => { for (const m of l) await window.API.me.garderMot({ langue: 'fr', ...m }); }, mots);

test('dans un roman : garder un mot avec sa phrase et son sens', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.route(new RegExp(`/mangas/${ID}(\\?|$)`), (r) => r.fulfill({ json: { id: ID, title: 'Le Passeur', genres: [], authors: [], cover: '', status: 'ongoing', langs: ['fr'] } }));
    await page.route(new RegExp(`/mangas/${ID}/chapters`), (r) => r.fulfill({ json: { results: [{ id: 'mo-c1', chapter: '1', title: 'La lettre', lang: 'fr' }], total: 1 } }));
    await page.route(/\/chapters\/mo-c1\/text/, (r) => r.fulfill({ json: { title: 'La lettre', content: LIVRE } }));
    await page.goto(`/lecture.html?manga=${ID}&chapter=mo-c1&source=novelbin`);
    await expect(page.locator('#novelContent')).toContainText('zinzoline');
    await nettoyer(page);
    try {
        await page.evaluate(() => {
            const n = document.querySelector('#novelContent p').firstChild, i = n.nodeValue.indexOf('zinzoline');
            const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 'zinzoline,'.length);
            const s = getSelection(); s.removeAllRanges(); s.addRange(r);
        });
        const barre = page.locator('#novelSelBar');
        await barre.getByRole('button', { name: 'Garder ce mot' }).click();
        await expect(barre.locator('.sel-mot')).toHaveText('zinzoline');
        await expect(barre.locator('.sel-extrait')).toHaveText(PHRASE);
        await barre.getByLabel('Son sens').fill('Entre le violet et le rouge.');
        await barre.getByRole('button', { name: 'Garder' }).click();
        await expect(barre).toHaveCount(0);
        const { mots } = await page.evaluate(() => window.API.me.mots());
        expect(mots).toHaveLength(1);
        expect(mots[0]).toMatchObject({ mot: 'zinzoline', langue: 'fr', phrase: PHRASE, definition: 'Entre le violet et le rouge.', titre: 'Le Passeur', chapterId: 'mo-c1', chapitre: 1, etape: 0, du: jour(1) });
    } finally { await nettoyer(page); }
});

test('la phrase d’un mot : celle qui le contient, pas le paragraphe', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/notes.html');
    await page.evaluate(() => MH.charger('assets/js/surlignages.js'));
    const phrase = (texte, mot) => page.evaluate(([t, m]) => {
        const p = document.createElement('p'); p.textContent = t; document.body.append(p);
        const r = document.createRange(), i = t.indexOf(m); r.setStart(p.firstChild, i); r.setEnd(p.firstChild, i + m.length);
        const s = window.MHSurlignages.phraseAutour(r); p.remove(); return s;
    }, [texte, mot]);
    expect(await phrase('Un. « Où vas-tu ? » demanda-t-elle. Trois.', 'vas')).toBe('« Où vas-tu ?');
    expect(await phrase('Le prix : 3.50 francs la livre. Suite.', 'francs')).toBe('Le prix : 3.50 francs la livre.');
    expect(await phrase('Sans point final', 'point')).toBe('Sans point final');
    expect(await phrase('猫が好き。犬も好き。', '犬')).toBe('犬も好き。');
    expect(await page.evaluate(() => ['« chafouin »,', 'au fur et à mesure', 'a priori'].map(window.MHSurlignages.motDe))).toEqual(['chafouin', '', 'a priori']);
});

test('réviser au clavier : un mot oublié revient, les autres reculent', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/notes.html');
    await nettoyer(page);
    try {
        await garder(page, [{ mot: 'vélin', definition: 'Peau de veau très fine.', phrase: 'Une feuille de vélin.', du: jour(-2) }, { mot: 'chafouin', du: jour(-1), etape: 1 }, { mot: 'serein', definition: 'Humidité du soir.', du: jour(5), etape: 3 }]);
        await page.goto('/notes.html');
        await expect(page.locator('#jrMotsN')).toHaveText('2');
        await page.getByRole('button', { name: 'Mots' }).click();
        await expect(page.getByRole('heading', { name: '2 mots à revoir' })).toBeVisible();
        await expect(page.locator('.mt-affiche')).toContainText('Un autre revient dans 5 jours.');
        await expect(page.locator('#jrStats')).toHaveText('3 mots gardés');
        await expect(page.locator('.mt-mot h3')).toHaveText(['vélin', 'chafouin', 'serein']);
        expect(await bloquantes(page)).toMatchObject({ nombre: 0 });

        await page.getByRole('button', { name: 'Réviser' }).click();
        const ecran = page.getByRole('dialog', { name: 'Révision' });
        await expect(ecran.getByRole('heading', { name: 'vélin' })).toBeVisible();
        await expect(ecran).not.toContainText('Peau de veau');
        await page.keyboard.press('1');                 // rien tant que la carte n'est pas retournée
        await page.keyboard.press('Space');
        await expect(ecran).toContainText('Peau de veau très fine.');
        await expect(ecran.locator('[data-reponse]')).toHaveText(['Oubliéaujourd’hui', 'Sudemain', 'Faciledans 3 jours']);
        expect(await bloquantes(page)).toMatchObject({ nombre: 0 });
        await page.keyboard.press('1');
        await expect(ecran.getByRole('heading', { name: 'chafouin' })).toBeVisible();
        await page.keyboard.press('Space');
        // Sans sens, on l'écrit sans quitter la révision.
        await ecran.getByRole('button', { name: 'Écrire son sens' }).click();
        await page.getByLabel('Son sens').fill('Rusé et sournois.');
        await page.getByRole('button', { name: 'Enregistrer' }).click();
        await expect(ecran).toContainText('Rusé et sournois.');
        await expect(page.locator('.mh-feuille')).toHaveCount(0);
        await page.keyboard.press('3');
        await expect(ecran.getByRole('heading', { name: 'vélin' })).toBeVisible();
        await page.keyboard.press('Space');
        await page.keyboard.press('Space');             // l'espace enchaîne : « Su »
        await expect(ecran.getByRole('heading', { name: '2 mots revus' })).toBeVisible();
        await expect(ecran).toContainText('1 sur 2 du premier coup.');
        await ecran.getByRole('button', { name: 'Terminer' }).click();
        await expect(ecran).toHaveCount(0);
        await expect(page.getByRole('heading', { name: 'Rien à revoir aujourd’hui' })).toBeVisible();
        await expect(page.locator('#jrMotsN')).toBeHidden();
        const { mots } = await page.evaluate(() => window.API.me.mots());
        expect(Object.fromEntries(mots.map((m) => [m.mot, [m.etape, m.du]]))).toEqual({ 'vélin': [1, jour(1)], chafouin: [3, jour(7)], serein: [3, jour(5)] });
    } finally { await nettoyer(page); }
});

test.describe('au téléphone', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
    test('ajouter un mot à la main, le supprimer puis revenir en arrière', async ({ page }) => {
        await passerPremierLancement(page, { consentement: true });
        await page.goto('/notes.html?vue=mots');
        await nettoyer(page);
        try {
            await page.goto('/notes.html?vue=mots');
            await expect(page.getByRole('heading', { name: 'Aucun mot gardé' })).toBeVisible();
            await page.locator('.mh-etat-vide').getByRole('button', { name: 'Ajouter un mot' }).tap();
            await page.getByLabel('Mot', { exact: true }).fill('forlorn');
            await page.locator('.mh-feuille').getByLabel('Langue').selectOption('en');   // le pied de page a la sienne
            await page.getByRole('button', { name: 'Enregistrer' }).tap();
            const ligne = page.locator('.mt-mot', { hasText: 'forlorn' });
            await expect(ligne).toContainText('demain');
            await expect(page.locator('.mh-feuille')).toHaveCount(0);
            expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
            await ligne.getByRole('button', { name: 'Actions sur « forlorn »' }).tap();
            await page.getByRole('menuitem', { name: 'Supprimer' }).tap();
            await expect(ligne).toHaveCount(0);
            await page.locator('.undo-bar-action').tap();
            await expect(ligne).toHaveCount(1);
            expect((await page.evaluate(() => window.API.me.mots())).mots[0]).toMatchObject({ mot: 'forlorn', langue: 'en', etape: 0 });
        } finally { await nettoyer(page); }
    });
});
