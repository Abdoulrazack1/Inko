// ============================================================
// test/e2e/lien-direct.spec.js — arriver sur une page par son lien (ROB-08)
// ------------------------------------------------------------
// Un favori du navigateur, un lien partagé, un raccourci de l'écran d'accueil :
// la page s'ouvre avant la session, qui arrive une seconde après sur une
// machine lente. Aucune page ne doit répondre « Connecte-toi » (ni « Ce profil
// est privé » à son propriétaire) à quelqu'un qui l'est un instant plus tard.
// ============================================================
'use strict';

const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');

test.use({ serviceWorkers: 'block', locale: 'fr-FR', timezoneId: 'Europe/Paris', reducedMotion: 'reduce' });

const PAGES = ['accueil', 'bibliotheque', 'calendrier', 'catalogue', 'collections', 'collection-detail.html?id=1', 'demenager', 'doublons',
    'downloads', 'historique', 'import', 'ecouter.html?id=1', 'notes', 'notifications', 'parametres', 'profil', 'serie.html?id=ref-0&source=weebcentral',
    'sources', 'stats', 'suivi', 'tendances', 'parcours', 'clubs', 'tomes', 'u.html?u=Lecteur'];
const REFUS = /Connecte-toi|Connexion requise|Session expirée|Ce profil est privé/i;

const adresse = (p) => `/${p.includes('.html') ? p : `${p}.html`}`;

/** Ouvre la page avec une session qui met une seconde à venir, puis attend qu'elle soit là. */
async function arriver(page, chemin) {
    await figer(page, 'light');
    await page.route(/\/auth\/local/, async (r) => { await new Promise((ok) => setTimeout(ok, 1000)); await r.continue(); });
    await page.goto(adresse(chemin), { waitUntil: 'domcontentloaded' });
    await page.evaluate(async () => { await window.API.ready; });
    await expect.poll(() => page.evaluate(() => window.API.isLoggedIn())).toBe(true);
}

for (const p of PAGES) test(`${p} s’ouvre par son lien, sans demander de se connecter`, async ({ page }) => {
    await arriver(page, p);
    await page.waitForTimeout(500);   // le temps que la page peigne ce qu'elle a reçu
    const texte = await page.locator('main').first().innerText();
    expect(texte.trim().length, 'la page n’est pas vide').toBeGreaterThan(20);
    expect(texte).not.toMatch(REFUS);
});

test('une liste partagée ouverte par son lien propose de la suivre', async ({ page }) => {
    await arriver(page, 'liste.html?id=9');
    await expect(page.locator('#plSuivre')).toBeVisible();
});
