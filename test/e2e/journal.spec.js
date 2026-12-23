// UXD-71 : le journal se lit comme un carnet, au téléphone comme sur PC.
// Les notes sont simulées : rien n'est écrit dans le compte de test.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');
const { bloquantes } = require('../helpers/axe');
test.use({ serviceWorkers: 'block' });

const NOTES = [
    { id: 'n1', mangaId: 'ref-0', source: 'mangadex', mangaTitle: 'La Tour des brumes et des vents contraires', chapterId: 'c42', chapterNum: 42, page: 3, body: 'Tout change. #théorie', kind: 'note', mood: 'wow', createdAt: '2026-12-01T09:00:00Z' },
    { id: 'n2', mangaId: 'ref-1', source: 'mangadex', mangaTitle: 'Kaze no Uta', chapterId: 'c12', chapterNum: 12, page: 1, body: 'Le vent ne demande jamais la route.', kind: 'citation', couleur: 'jaune', mood: 'cry', createdAt: '2026-11-30T09:00:00Z' },
    { id: 'n3', mangaId: 'ref-0', source: 'mangadex', mangaTitle: 'La Tour des brumes et des vents contraires', chapterNum: 40, body: 'Et si c’était son frère ?', kind: 'reflexion', mood: 'think', pinned: true, createdAt: '2026-11-12T09:00:00Z' },
];

async function ouvrir(page, notes, theme = 'light') {
    await figer(page, theme);
    let base = structuredClone(notes);
    await page.route(/\/me\/notes\/stats/, (r) => r.fulfill({ json: { total: base.length, series: new Set(base.map((n) => n.mangaId)).size, moods: {} } }));
    await page.route(/\/me\/notes(\?|$)/, (r) => r.fulfill({ json: { notes: base, total: base.length } }));
    await page.route(/\/me\/notes\/n\d$/, (r) => {
        const id = r.request().url().split('/').pop();
        if (r.request().method() === 'DELETE') base = base.filter((n) => n.id !== id);
        return r.fulfill({ json: { ok: true, note: { ...base.find((n) => n.id === id), ...r.request().postDataJSON() } } });
    });
    await page.route(/\/me\/journal\/activite/, (r) => r.fulfill({ json: { jours: [] } }));
    await page.goto('/notes.html');
}

test('des lectures sans note : jamais « Ton journal est vide » en passant', async ({ page }) => {
    await ouvrir(page, []);
    // Les lectures répondent après les notes : c'est là que la page se vidait.
    await page.route(/\/me\/journal\/activite/, async (r) => {
        await new Promise((k) => setTimeout(k, 900));
        await r.fulfill({ json: { jours: [{ jour: '2026-12-01', series: [{ mangaId: 'ref-0', source: 'mangadex', titre: 'Kaze no Uta', chapitres: [12], n: 1 }] }] } });
    });
    await page.addInitScript(() => {
        window.vuVide = false;
        new MutationObserver(() => { if (document.getElementById('jrSearch')?.hidden) window.vuVide = true; }).observe(document, { childList: true, subtree: true, attributes: true });
    });
    await page.goto('/notes.html');
    await expect(page.locator('.jr-astuce')).toBeVisible();
    expect(await page.evaluate(() => window.vuVide)).toBe(false);
    await expect(page.locator('#jrSearch')).toBeVisible();
});

test.describe('au téléphone', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    test('le titre d’une série tient sur sa ligne, les filtres viennent dans une feuille', async ({ page }) => {
        await ouvrir(page, NOTES);
        await expect(page.locator('#jrStats')).toHaveText('3 notes sur 2 séries');
        const titre = page.locator('.jr-note-serie').first();
        // Il s'écrivait une lettre par ligne, à côté des dates et des boutons.
        expect((await titre.boundingBox()).height).toBeLessThan(50);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

        await expect(page.locator('#jrFiltres')).toBeHidden();
        await page.getByRole('button', { name: 'Filtres' }).tap();
        const feuille = page.locator('.mh-feuille');
        await feuille.getByRole('button', { name: /^Émouvant/ }).tap();
        await expect(feuille.getByRole('button', { name: /^Émouvant/ })).toHaveAttribute('aria-pressed', 'true');
        await page.goBack();
        await expect(feuille).toHaveCount(0);
        await expect(page.locator('.jr-note')).toHaveCount(1);
        await expect(page.getByRole('button', { name: 'Filtres (1)' })).toBeVisible();
        await expect(page.locator('#jrResultat')).toContainText('1 sur 3');
        await page.getByRole('button', { name: 'Tout afficher' }).tap();
        await expect(page.locator('.jr-note')).toHaveCount(3);
    });
});

test('sur PC : le jour en marge, les filtres à droite, les gestes d’une note dans son menu', async ({ page }) => {
    await ouvrir(page, NOTES);
    await expect(page.locator('.jour-titre').nth(1)).toHaveText(/1\s*déc\.\s*Aujourd’hui/);
    await expect(page.locator('.jour-titre').nth(2)).toHaveText(/30\s*nov\.\s*Hier/);
    await expect(page.locator('#jrFiltres')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Filtres' })).toBeHidden();

    // Un #tag, dans le texte ou dans la liste, montre la même chose.
    await page.locator('.jr-tag').click();
    await expect(page.locator('.jr-note')).toHaveCount(1);
    const tag = page.getByRole('group', { name: 'Filtrer par tag' }).getByRole('button', { name: /#théorie/ });
    await expect(tag).toHaveAttribute('aria-pressed', 'true');
    await tag.click();
    await expect(page.locator('.jr-note')).toHaveCount(3);

    // Une note épinglée est en tête ; désépinglée, elle retourne à son jour.
    const note = page.locator('.jr-note', { hasText: 'son frère' });
    await expect(page.locator('.jr-pinned .jr-note')).toHaveCount(1);
    await note.getByRole('button', { name: 'Actions sur cette note' }).click();
    await page.getByRole('menuitem', { name: 'Désépingler' }).click();
    await expect(page.locator('.jr-pinned')).toHaveCount(0);
    await expect(page.locator('.jour').last()).toContainText('son frère');

    // Par série : une fois chacune, sous sa couverture.
    await page.getByRole('button', { name: 'Par série' }).click();
    await expect(page.locator('.jr-group')).toHaveCount(2);
    await expect(page.locator('.jr-group').first().locator('.jr-note')).toHaveCount(2);

    await page.locator('#jrSearch').fill('introuvable');
    await expect(page.getByRole('heading', { name: 'Rien pour « introuvable »' })).toBeVisible();
    await page.getByRole('button', { name: 'Tout afficher' }).click();
    await expect(page.locator('.jr-note')).toHaveCount(3);
});

test('un journal vide ne montre qu’un geste : écrire', async ({ page }) => {
    await ouvrir(page, []);
    await expect(page.getByRole('heading', { name: 'Ton journal est vide' })).toBeVisible();
    // Il ne reste que les onglets : les mots gardés ont leur propre vue.
    await expect(page.locator('#jrSearch')).toBeHidden();
    await expect(page.locator('#jrOutils > button:visible')).toHaveCount(0);
    await expect(page.locator('main .btn-primary:visible')).toHaveCount(1);
    await page.getByRole('button', { name: 'Écrire une entrée' }).click();
    await expect(page.locator('#jrEdSerie')).toBeFocused();
    // Le texte vient juste après la série, avant le type et l'humeur.
    const y = async (s) => (await page.locator(s).first().boundingBox()).y;
    expect(await y('#jrEdTexte')).toBeLessThan(await y('.jr-ed-seg'));
});

// UXD-116 : le mois en couvertures.
const LU = (jour, ...ids) => ({ jour, series: ids.map((i, k) => ({ mangaId: 'ref-' + i, source: 'mangadex', titre: 'Série ' + i, cover: null, chapitres: 5 - k, de: 1, a: 5 - k })) });
async function ouvrirMois(page, appels = []) {
    await ouvrir(page, NOTES);
    await page.route(/\/me\/journal\/activite/, (r) => {
        const jours = Number(new URL(r.request().url()).searchParams.get('jours'));
        appels.push(jours);
        return r.fulfill({ json: { jours: [LU('2026-12-01', 0), LU('2026-11-30', 1, 0, 2), LU('2026-11-05', 1), ...(jours > 90 ? [LU('2026-02-14', 3)] : [])] } });
    });
    await page.goto('/notes.html?vue=mois');
    await expect(page.locator('.jm')).toBeVisible();
}

test('le mois : une couverture par jour lu, le jour s’ouvre, on remonte jusqu’à un an', async ({ page }) => {
    const appels = [];
    await ouvrirMois(page, appels);
    const titre = page.locator('#jmTitre');
    await expect(titre).toHaveText('décembre');
    await expect(page.locator('.jm-jour[data-quand="auj"] .jm-num')).toHaveText('1');
    await expect(page.getByRole('button', { name: 'Mois suivant' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Filtres' })).toBeHidden();

    await page.getByRole('button', { name: 'Mois précédent' }).click();
    await expect(titre).toHaveText('novembre');
    // Le geste se répète au clavier : le bouton garde la main.
    await expect(page.getByRole('button', { name: 'Mois précédent' })).toBeFocused();
    await expect(page.locator('.jm-jour button')).toHaveCount(3);   // deux jours lus, un jour avec une note seule
    await expect(page.locator('.jm-chiffres dd')).toHaveText(['2', '17', '2']);
    await expect(page.locator('.jm-series li')).toHaveCount(3);
    await expect(page.locator('.jm-series b').first()).toHaveText('Série 1');

    await page.getByRole('button', { name: /^lundi 30 novembre : Série 1, 2 autres séries, 1 note$/ }).click();
    const feuille = page.getByRole('dialog', { name: 'Lundi 30 novembre' });
    await expect(feuille.locator('.jr-lu-item')).toHaveCount(3);
    await expect(feuille).toContainText('Le vent ne demande jamais la route.');
    await expect(page.locator('.mh-feuille.ouverte')).toBeVisible();   // le clavier n'y entre qu'une fois montée
    await page.keyboard.press('Escape');
    await expect(feuille).toHaveCount(0);

    // Au-delà de trois mois, le reste de l'année est demandé une fois.
    for (let k = 0; k < 10; k++) await page.getByRole('button', { name: 'Mois précédent' }).click();
    await expect(titre).toHaveText('janvier');
    await expect(page.getByRole('button', { name: 'Mois précédent' })).toBeDisabled();
    expect(appels.filter((j) => j === 365)).toHaveLength(1);
    await page.getByRole('button', { name: 'Mois suivant' }).click();
    await expect(page.locator('.jm-jour button')).toHaveCount(1);
    await page.getByRole('button', { name: 'Ce mois-ci' }).click();
    await expect(titre).toHaveText('décembre');
});

test('le mois au téléphone : sept colonnes sans déborder, et rien d’inaccessible', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await ouvrirMois(page);
    await page.getByRole('button', { name: 'Mois précédent' }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const b = await page.locator('.jm-jour button').first().boundingBox();
    expect(Math.min(b.width, b.height)).toBeGreaterThanOrEqual(42);
    const axe = await bloquantes(page);
    expect(axe.nombre, axe.rapport).toBe(0);
});
