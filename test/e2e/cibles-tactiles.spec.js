// ============================================================
// test/e2e/cibles-tactiles.spec.js — viser au doigt
// ------------------------------------------------------------
// WCAG 2.2 pose un plancher de 24 × 24 px pour une cible (critère 2.5.8,
// niveau AA), sauf espacement suffisant ou texte en ligne.
//
// Relevé sur l'accueil en 375 px, avant correction : 10 des 60 contrôles
// interactifs étaient sous ce plancher. Le plus net : les pastilles de la
// visite guidée, **22 × 7 px** — sept pixels de haut, à viser au pouce.
//
// Ce fichier mesure de la géométrie, pas des couleurs. C'est délibéré :
// `getBoundingClientRect` ne dépend ni de la pile de peinture, ni du
// défilement, ni des dégradés — les quatre sources de faux positifs qui ont
// fait renoncer à élargir `contraste.spec.js`. Un rectangle est un rectangle.
'use strict';

const { test, expect } = require('@playwright/test');
const { toutesRubriques } = require('../helpers/e2e');

const EULA_KEY = 'mh_eula_v2';
const TOUR_KEY = 'inko_tour_done';

test('les pastilles de la visite guidée se visent au doigt', async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 375, height: 812 });
    // L'EULA est acceptée mais PAS la visite : c'est elle qu'on vient mesurer.
    await page.addInitScript((e) => {
        try { localStorage.setItem(e, '1'); localStorage.removeItem('inko_tour_done'); } catch (err) { /* noop */ }
    }, EULA_KEY);
    await page.goto('/accueil.html', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(3000);

    const pastilles = page.locator('.itr-dot');
    const n = await pastilles.count();
    expect(n, 'la visite guidée doit être affichée, sinon ce test ne mesure rien').toBeGreaterThan(1);

    const boites = [];
    for (let i = 0; i < n; i++) boites.push(await pastilles.nth(i).boundingBox());

    // 1. Le plancher WCAG 2.2 AA.
    for (const [i, b] of boites.entries()) {
        expect(Math.round(b.width), `pastille ${i + 1} : largeur`).toBeGreaterThanOrEqual(24);
        expect(Math.round(b.height), `pastille ${i + 1} : hauteur`).toBeGreaterThanOrEqual(24);
    }

    // 2. Et surtout : les zones ne doivent pas se CHEVAUCHER. Agrandir des
    //    cibles voisines sans les espacer ferait activer la troisième en
    //    visant la deuxième — une cible qui se trompe de destination est pire
    //    qu'une cible trop petite.
    for (let i = 1; i < boites.length; i++) {
        expect(Math.round(boites[i].x),
            `la pastille ${i + 1} ne doit pas mordre sur la ${i}`)
            .toBeGreaterThanOrEqual(Math.round(boites[i - 1].x + boites[i - 1].width));
    }

    // 3. Le visuel n'a pas changé : seule la cible a grandi.
    //    Le point est dessiné à part : au doigt, les boutons ont une taille
    //    minimale, et les pastilles devenaient de gros carrés gris (MOB-15).
    const peint = await pastilles.last().evaluate((el) => ({
        bouton: getComputedStyle(el).backgroundColor,
        point: ['width', 'height'].map((c) => getComputedStyle(el, '::before')[c]),
    }));
    expect(peint.bouton, 'le bouton lui-même ne se peint pas').toBe('rgba(0, 0, 0, 0)');
    expect(peint.point, 'la pastille reste visuellement de 7 px').toEqual(['7px', '7px']);

    // 4. Cliquer la dernière mène bien à la dernière étape.
    await pastilles.nth(n - 1).click();
    await page.waitForTimeout(300);
    const active = await page.locator('.itr-dot.on').getAttribute('data-i');
    expect(active, 'le clic doit activer la pastille visée').toBe(String(n - 1));
});

test('recensement des cibles sous le plancher WCAG 2.2', async ({ page }) => {
    // Non bloquant : donne l'état réel sans transformer chaque lien en ligne
    // — que le critère exempte — en échec de CI.
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.addInitScript(([e, t]) => {
        try { localStorage.setItem(e, '1'); localStorage.setItem(t, '1'); } catch (err) { /* noop */ }
    }, [EULA_KEY, TOUR_KEY]);
    await page.goto('/accueil.html', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(3000);

    const petites = await page.evaluate(() => {
        const SEL = 'a[href], button, input:not([type=hidden]), select, textarea, [role="button"]';
        return [...document.querySelectorAll(SEL)].filter(el => {
            const cs = getComputedStyle(el);
            if (cs.display === 'none' || cs.visibility === 'hidden') return false;
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && (r.width < 24 || r.height < 24);
        }).map(el => {
            const r = el.getBoundingClientRect();
            return `${(el.className || '').toString().split(' ')[0] || el.tagName}`
                + ` ${Math.round(r.width)}×${Math.round(r.height)}`;
        });
    });
    console.log('Cibles sous 24×24 sur /accueil.html en 375 px :\n  '
        + (petites.join('\n  ') || 'aucune'));
});

// ── A11-05 : 44 px au doigt, partout ────────────────────────
// La zone étendue (::after, global.css) ne suffit pas toujours : un champ n'en
// a pas, une rangée qui défile la rogne, une voisine trop proche la prend.
// On vise donc pour de vrai : le centre de chaque contrôle, et quatre points à
// 20 px autour (ou à son bord, s'il est plus grand). Chaque point doit tomber
// sur le contrôle visé, ou sur son libellé.
//
// Ce qui ne compte pas : un lien dans une phrase (exempté par WCAG), un
// contrôle masqué ou recouvert (son centre ne le touche pas), et un point qui
// tombe sur une barre fixe qui ne le contient pas (la barre du bas, une
// astuce) — c'est une question de défilement, pas de taille.
const PAGES_DOIGT = ['accueil', 'catalogue', 'recherche', 'bibliotheque', 'parametres', 'sources',
    'notifications', 'stats', 'profil', 'collections', 'historique', 'downloads'];
const { figer } = require('../helpers/donnees-figees');
test.describe('au doigt', () => {
    test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    for (const nom of PAGES_DOIGT) {
        test(`${nom} : chaque contrôle se vise sur 44 px`, async ({ page }) => {
            await page.addInitScript(([e, t]) => {
                try { localStorage.setItem(e, '1'); localStorage.setItem(t, '1'); localStorage.setItem('inko_consent', '1'); } catch (err) { /* noop */ }
            }, [EULA_KEY, TOUR_KEY]);
            await page.goto(`/${nom}.html`, { waitUntil: 'domcontentloaded' });
            await toutesRubriques(page);
            await page.waitForTimeout(2500);
            const rates = await ratesAuDoigt(page);
            expect(rates, `contrôles qui se ratent au doigt sur ${nom}.html :\n  ${rates.join('\n  ')}`).toEqual([]);
        });
    }

    // La bibliothèque vide n'a pas de carte : on la remplit.
    for (const vue of ['grid', 'list', 'table', 'dos']) {
        test(`bibliothèque remplie, vue ${vue} : chaque contrôle se vise sur 44 px`, async ({ page }) => {
            await figer(page, 'dark');
            await page.goto('/bibliotheque.html');
            await page.evaluate((v) => window.Storage.setPref('libView', v), vue);
            await page.reload();
            await expect(page.locator({ grid: '.lib2-grid', list: '.lib2-list', table: '.lib2-table', dos: '.lib2-etagere' }[vue])).toBeVisible();
            await expect(page.locator('#libGrid [data-manga-id]')).toHaveCount(6);
            await page.waitForTimeout(600);
            expect(await ratesAuDoigt(page)).toEqual([]);
        });
    }

    test('« ⋯ » sur une carte ouvre ses actions : épingler, puis retirer', async ({ page }) => {
        await figer(page, 'dark');
        await page.goto('/bibliotheque.html');
        const carte = page.locator('.lib2-card').nth(2);
        await carte.getByRole('button', { name: 'Actions' }).tap();
        const menu = page.getByRole('menu');
        await expect(menu.getByRole('menuitem', { name: 'Retirer de ma bibliothèque' })).toBeVisible();
        await menu.getByRole('menuitem', { name: 'Épingler en haut' }).tap();
        await expect(page.locator('.lib2-card').first().locator('.lib2-pin.on')).toBeVisible();
    });
});

async function ratesAuDoigt(page) {
    return page.evaluate(() => {
        const SEL = 'a[href], button, input:not([type=hidden]), select, textarea, [role="button"], summary, [role="tab"], [role="switch"]';
        const vw = innerWidth, vh = innerHeight;
        const out = [];
        for (const el of document.querySelectorAll(SEL)) {
            const cs = getComputedStyle(el);
            if (cs.display === 'none' || cs.visibility === 'hidden' || cs.pointerEvents === 'none' || el.closest('[inert],[aria-hidden="true"]')) continue;
            if (el.tagName === 'A' && cs.display === 'inline' && el.closest('p')) continue;   // lien dans une phrase
            const b = el.getBoundingClientRect();
            if (!b.width || !b.height || b.top < 0 || b.bottom > vh || b.left < 0 || b.right > vw) continue;
            if (b.width >= 44 && b.height >= 44) continue;
            const lab = el.labels && el.labels[0];
            const sien = (h) => h && (h === el || el.contains(h) || (lab && (h === lab || lab.contains(h))));
            const surBarre = (h) => {
                for (let n = h; n && n !== document.body; n = n.parentElement) {
                    const p = getComputedStyle(n).position;
                    if (p === 'fixed' || p === 'sticky') return !n.contains(el);
                }
                return false;
            };
            const cx = b.left + b.width / 2, cy = b.top + b.height / 2;
            if (!sien(document.elementFromPoint(cx, cy))) continue;   // masqué ou recouvert
            const dx = Math.max(b.width / 2, 22) - 2, dy = Math.max(b.height / 2, 22) - 2;
            const manques = [[cx - dx, cy, 'gauche'], [cx + dx, cy, 'droite'], [cx, cy - dy, 'haut'], [cx, cy + dy, 'bas']]
                .filter(([x, y]) => x >= 0 && y >= 0 && x < vw && y < vh)
                .map(([x, y, cote]) => [document.elementFromPoint(x, y), cote])
                .filter(([h]) => h && !sien(h) && !surBarre(h))
                .map(([h, cote]) => `${cote} → ${h.tagName.toLowerCase()}.${String(h.className || '').split(' ')[0]}`);
            if (manques.length) {
                const libelle = (el.getAttribute('aria-label') || el.textContent || el.title || el.name || '').trim().replace(/\s+/g, ' ').slice(0, 30);
                out.push(`${el.tagName.toLowerCase()}.${String(el.className || '').split(' ')[0]} « ${libelle} » ${Math.round(b.width)}×${Math.round(b.height)} : ${manques.join(', ')}`);
            }
        }
        return out;
    });
}
