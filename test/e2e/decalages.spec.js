// @ts-check
// ============================================================
// test/e2e/decalages.spec.js — budget de décalage de mise en page (TST-04)
// ------------------------------------------------------------
// Les décalages de 0,4 à 0,8 relevés par l'audit (PER-03) étaient invisibles
// à toute la suite : aucun test ne regardait la page BOUGER. Ils venaient de
// défauts qu'un test de texte ne voit pas — une règle CSS trop spécifique qui
// remettait le lien d'évitement dans le flux, un pied de page qui remontait
// pendant le chargement, des barres insérées par le script après le premier
// rendu.
//
// On mesure ici ce que le navigateur mesure (PerformanceObserver
// « layout-shift », hors interaction) et l'on échoue au-delà de 0,1, le seuil
// « bon » des Web Vitals. Les pages au téléphone sont celles qui tiennent
// déjà le budget ; « accueil » a un reste connu, voulu
// (liste des mises à jour, étagère des nouveautés : contenu qui n'existe que
// s'il y a quelque chose à montrer), suivi à part.
// ============================================================
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
const { figer } = require('../helpers/donnees-figees');

const BUDGET = 0.1;
const COUVERTURE = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'web', 'assets', 'img', 'icon-192.png'));
const BUREAU = ['accueil', 'catalogue', 'bibliotheque', 'sources', 'stats', 'recherche', 'notifications',
    'profil', 'parametres', 'downloads', 'collections', 'notes', 'import', 'connexion', 'confidentialite', 'reference-api', 'aide', 'tendances', 'clubs'];
const TELEPHONE = ['catalogue', 'sources', 'import', 'bibliotheque', 'stats', 'recherche', 'notes', 'profil', 'connexion', 'aide', 'downloads', 'bienvenue', 'collections', 'clubs', 'parametres'];

async function mesurer(page, chemin) {
    await page.addInitScript(() => {
        // @ts-ignore
        window.__cls = 0; window.__pires = [];
        try {
            new PerformanceObserver((l) => {
                for (const e of l.getEntries()) {
                    // @ts-ignore
                    if (e.hadRecentInput) continue;
                    // @ts-ignore
                    window.__cls += e.value;
                    // @ts-ignore
                    const n = (e.sources || []).map((s) => {
                        const el = s.node;
                        if (!el || el.nodeType !== 1) return '?';
                        const nom = (x) => x.tagName.toLowerCase() + (x.id ? '#' + x.id : '') + (typeof x.className === 'string' && x.className ? '.' + x.className.trim().split(/\s+/)[0] : '');
                        // Le parent dit QUELLE image : « img.img-echec » seul ne s'oublie pas.
                        const ou = el.parentElement ? ' dans ' + nom(el.parentElement) : '';
                        return `${nom(el)}${ou} ${Math.round(s.previousRect.y)}→${Math.round(s.currentRect.y)} h${Math.round(s.previousRect.height)}→${Math.round(s.currentRect.height)}`;
                    });
                    // @ts-ignore
                    window.__pires.push(`${Math.round(e.startTime)} ms +${e.value.toFixed(3)} ${n.join(' | ')}`);
                }
            }).observe({ type: 'layout-shift', buffered: true });
        } catch (e) { /* navigateur sans layout-shift */ }
    });
    // Les couvertures viennent de sites tiers : leur délai (ou leur panne)
    // ne doit pas décider du résultat. Chacune reçoit la même petite image,
    // tout de suite — le cas nominal, que les cartes doivent tenir.
    await page.route('**/api/img**', r => r.fulfill({ status: 200, contentType: 'image/png', body: COUVERTURE }));
    // Les polices arrivent après le premier rendu, comme sur une machine lente
    // (et en CI) : sans ce retard, le poste de développement ne voyait rien.
    await page.route('**/*.woff2', async r => { await new Promise(k => setTimeout(k, 150)); await r.continue(); });
    await page.goto(chemin, { waitUntil: 'load' });
    await page.waitForTimeout(3500);
    // @ts-ignore
    return page.evaluate(() => ({ cls: window.__cls, pires: window.__pires }));
}

for (const [nom, largeur, hauteur, pages] of [['bureau', 1920, 1080, BUREAU], ['téléphone', 390, 844, TELEPHONE]]) {
    test.describe(`décalages — ${nom}`, () => {
        test.use({ viewport: { width: /** @type {number} */ (largeur), height: /** @type {number} */ (hauteur) } });
        test.beforeEach(async ({ page }) => {
            await passerPremierLancement(page);
            // Première page d'un navigateur froid : polices et feuilles
            // arrivent en retard et faussent la mesure d'un facteur 5.
            await page.goto('/liste.html', { waitUntil: 'load' });
        });
        for (const p of /** @type {string[]} */ (pages)) {
            test(`${p} reste sous ${BUDGET}`, async ({ page }) => {
                test.setTimeout(60_000);
                const { cls, pires } = await mesurer(page, `/${p}.html`);
                expect(cls, `CLS ${cls.toFixed(3)} sur ${p} (${nom}) :\n  ${pires.join('\n  ')}`).toBeLessThan(BUDGET);
            });
        }
    });
}

const OEUVRES = Array.from({ length: 12 }, (_, i) => ({ id: 900 + i, titre: `Œuvre ${i + 1}`, titres: [`Œuvre ${i + 1}`], couverture: `https://s4.anilist.co/x/${i}.jpg`, genres: ['Action', 'Drame'], type: 'manga', debut: '2026-10-01', anime: null }));
// Une demande qui passe par le service worker échappe à `page.route` : selon
// qu'il s'était installé à temps ou non, la page recevait les réponses des
// essais ou celles du vrai AniList.
test.describe('réponses des essais', () => {
    test.use({ serviceWorkers: 'block' });
    // La fiche et les tendances ont besoin d'œuvres : celles des essais, toujours les mêmes.
    for (const [chemin, quoi] of [['/serie.html?id=ref-0&source=weebcentral', 'la fiche'], ['/tendances.html', 'les tendances']]) test(`au téléphone, ${quoi} ne saute pas en arrivant`, async ({ page }) => {
        await figer(page, 'light');
        await page.setViewportSize({ width: 390, height: 844 });
        await page.route(/\/tendances(\?|$)/, async (r) => { await new Promise((k) => setTimeout(k, 400)); await r.fulfill({ json: { montent: OEUVRES, nouvelles: [] } }); });
        await page.route(/\/tendances\/saison/, async (r) => { await new Promise((k) => setTimeout(k, 600)); await r.fulfill({ json: { oeuvres: OEUVRES } }); });
        const { cls, pires } = await mesurer(page, chemin);
        expect(cls, `CLS ${cls.toFixed(3)} :\n  ${pires.join('\n  ')}`).toBeLessThan(BUDGET);
    });

    // C45 : AniList muet, la page remontait d'un écran entier (0,93 mesuré).
    for (const [nom, l, h] of [['téléphone', 390, 844], ['bureau', 1366, 800]]) test(`les tendances ne sautent pas quand AniList ne répond pas : ${nom}`, async ({ page }) => {
        await figer(page, 'light');
        await page.setViewportSize({ width: l, height: h });
        const muet = (ms) => async (r) => { await new Promise((k) => setTimeout(k, ms)); await r.fulfill({ status: 502, json: { error: 'AniList ne répond pas.' } }); };
        await page.route(/\/tendances(\?|$)/, muet(700));
        await page.route(/\/tendances\/saison/, muet(400));
        const { cls, pires } = await mesurer(page, '/tendances.html');
        await expect(page.locator('#tdPanne [role="alert"]')).toBeVisible();
        await expect(page.locator('.td-parcours')).toBeVisible();
        expect(cls, `CLS ${cls.toFixed(3)} :\n  ${pires.join('\n  ')}`).toBeLessThan(BUDGET);
    });
});

// La police de repli n'a pas la même chasse d'un système à l'autre : sous
// Linux, la barre des sources passait à la ligne, puis élargissait la colonne
// (la grille sautait de cinq à six colonnes). Ici on élargit les lettres au
// lieu de compter sur la machine pour révéler le défaut.
test('catalogue : des puces plus larges ne déplacent ni la recherche ni la grille', async ({ page }) => {
    await passerPremierLancement(page);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/catalogue.html', { waitUntil: 'load' });
    await page.waitForSelector('#sourceBar button');
    const releve = () => page.evaluate(() => {
        const r = (s) => { const b = /** @type {Element} */ (document.querySelector(s)).getBoundingClientRect(); return [b.x, b.y, b.width].map(Math.round); };
        return { recherche: r('.cat-search'), entete: r('.catalogue-header'), grille: r('#resultsGrid') };
    });
    const avant = await releve();
    await page.addStyleTag({ content: '#sourceBar button { letter-spacing: .3em }' });
    expect(await releve()).toEqual(avant);
});

// Les huit filtres se montraient tous, passaient à la ligne, puis disparaissaient
// un à un quand le hub disait lesquels la source sait tenir : la grille sautait.
test('catalogue : aucun filtre ne se montre pour disparaître, ni à la première visite ni ensuite', async ({ page }) => {
    await passerPremierLancement(page);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.route(/\/api\/sources(\?|$)/, async (r) => { await new Promise((k) => setTimeout(k, 500)); await r.continue(); });
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window); w.__vus = [];
        const voir = () => {
            const l = [...document.querySelectorAll('#filtersSidebar > .filter-section')].filter((s) => /** @type {any} */ (s).checkVisibility({ visibilityProperty: true })).map((s) => /** @type {HTMLElement} */ (s).dataset.groupe).join(' ');
            if (document.getElementById('resultsGrid') && l !== w.__vus.at(-1)) w.__vus.push(l);
            requestAnimationFrame(voir);
        };
        requestAnimationFrame(voir);
    });
    const etapes = async () => {
        await expect(page.locator('#filtersSidebar')).not.toHaveAttribute('data-attente');
        await page.waitForTimeout(1200);
        return page.evaluate(() => /** @type {any} */ (window).__vus);
    };
    await page.goto('/catalogue.html', { waitUntil: 'load' });
    const premiere = await etapes();
    const connus = premiere.at(-1);
    expect(connus).toContain('genres');
    expect(premiere).toEqual(['', connus]);
    await page.reload({ waitUntil: 'load' });
    expect(await etapes()).toEqual([connus]);
});

test('bibliothèque : des lettres plus larges ne descendent pas la grille', async ({ page }) => {
    await passerPremierLancement(page);
    await page.setViewportSize({ width: 1920, height: 1080 });
    // Une bibliothèque vide n'a pas de barre d'outils : on en donne une remplie,
    // et on la mesure une fois la grille posée.
    await page.route(/\/api\/me\/favorites(\?|$)/, (r) => r.fulfill({ json: Array.from({ length: 6 }, (_, i) => ({ id: 'd' + i, mangaId: 'd' + i, title: 'Série ' + i, cover: '', source: 'mangadex', status: 'reading', addedAt: '2026-11-01T10:00:00Z' })) }));
    await page.goto('/bibliotheque.html', { waitUntil: 'load' });
    await expect(page.locator('#libGrid .lib2-card').first()).toBeVisible();
    const hauteur = () => page.locator('#tabLibrary > .lib2-toolbar').evaluate((e) => Math.round(e.getBoundingClientRect().height));
    const avant = await hauteur();
    await page.addStyleTag({ content: '.lib2-toolbar * { letter-spacing: .06em }' });
    expect(await hauteur()).toBe(avant);
});
