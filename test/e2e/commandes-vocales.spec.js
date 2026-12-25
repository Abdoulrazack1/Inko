// A11-09 : « page suivante », « reprendre ». La reconnaissance du navigateur
// est remplacée : `__dire('…')` est ce qu'elle a entendu.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
const { figer } = require('../helpers/donnees-figees');
test.use({ serviceWorkers: 'block' });

/** @param {'available'|'downloadable'|'unavailable'} etat */
async function fausseVoix(page, { etat = 'available', refus = false, allumee = false } = {}) {
    await page.addInitScript(({ etat, refus, allumee }) => {
        const demandes = window.__demandes = [];
        let enCours = null;
        class SpeechRecognition extends EventTarget {
            start() {
                demandes.push(['start', this.lang, this.processLocally]);
                setTimeout(() => {
                    if (refus) { this.onerror?.({ error: 'not-allowed' }); this.onend?.(); return; }
                    enCours = this; this.onstart?.();
                }, 0);
            }
            stop() { enCours = null; setTimeout(() => this.onend?.(), 0); }
            abort() { this.stop(); }
            static async available(o) { demandes.push(['available', o.langs[0], o.processLocally]); return etat; }
            static async install(o) { demandes.push(['install', o.langs[0], o.processLocally]); return true; }
        }
        window.SpeechRecognition = SpeechRecognition;
        window.__dire = (texte) => enCours?.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: texte }], { isFinal: true })] });
        window.__ecoute = () => !!enCours;
        if (allumee && !sessionStorage.getItem('posee')) { localStorage.setItem('inko_commandes_voix', '1'); sessionStorage.setItem('posee', '1'); }
    }, { etat, refus, allumee });
}

test('le réglage : langue téléchargée au besoin, micro essayé, jamais de service en ligne', async ({ page }) => {
    await fausseVoix(page, { etat: 'downloadable' });
    await figer(page, 'light');
    await page.goto('/parametres.html#lecture');
    const choix = page.getByRole('checkbox', { name: 'Commandes vocales' });
    await choix.scrollIntoViewIfNeeded();
    await choix.check();
    await expect(page.locator('#mh-toasts').filter({ hasText: 'Commandes vocales prêtes' })).toBeVisible();
    await expect(choix).toBeChecked();
    await expect(page.locator('#segCommandesVoixAide')).toContainText('Ta voix reste sur cet appareil');
    expect(await page.evaluate(() => localStorage.getItem('inko_commandes_voix'))).toBe('1');
    const demandes = await page.evaluate(() => window.__demandes);
    expect(demandes.map((d) => d[0]).slice(-3)).toEqual(['available', 'install', 'start']);
    expect(demandes.every((d) => d[1] === 'fr-FR' && d[2] === true)).toBe(true);
    // L'essai suffit : Paramètres n'écoute pas.
    await expect.poll(() => page.evaluate(() => window.__ecoute())).toBe(false);
    await expect(page.locator('.cv-temoin')).toHaveCount(0);
    await choix.uncheck();
    expect(await page.evaluate(() => localStorage.getItem('inko_commandes_voix'))).toBeNull();
});

test('micro refusé ou langue absente : l’interrupteur revient, et on sait pourquoi', async ({ page }) => {
    await fausseVoix(page, { refus: true });
    await figer(page, 'light');
    await page.goto('/parametres.html#lecture');
    const choix = page.getByRole('checkbox', { name: 'Commandes vocales' });
    await choix.click();
    await expect(page.locator('#mh-toasts').filter({ hasText: 'Le micro est refusé' })).toBeVisible();
    await expect(choix).not.toBeChecked();
    expect(await page.evaluate(() => localStorage.getItem('inko_commandes_voix'))).toBeNull();
});

test('sans reconnaissance sur l’appareil, le réglage n’apparaît pas', async ({ page }) => {
    await page.addInitScript(() => { delete window.SpeechRecognition; });
    await figer(page, 'light');
    await page.goto('/parametres.html#lecture');
    await expect(page.locator('#segDir')).toBeVisible();
    await expect(page.locator('#rowCommandesVoix')).toBeHidden();
});

test('l’API est là mais pas la reconnaissance (application Windows) : le réglage n’apparaît pas', async ({ page }) => {
    await fausseVoix(page, { etat: 'unavailable' });
    await figer(page, 'light');
    await page.goto('/parametres.html#lecture');
    await expect(page.locator('#segDir')).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.__demandes.length)).toBeGreaterThan(0);
    await expect(page.locator('#rowCommandesVoix')).toBeHidden();
});

test('dans le lecteur : la page suivante suit l’histoire, même de droite à gauche', async ({ page }) => {
    await fausseVoix(page, { allumee: true });
    await figer(page, 'light');
    await page.addInitScript(() => localStorage.setItem('mh_reader_settings', JSON.stringify({ direction: 'rtl', mode: 'page' })));
    await page.goto('/chapitre.html?manga=ref-0&chapter=c2&source=weebcentral&page=1');
    const numero = page.locator('.page-counter-badge strong').first();
    await expect(numero).toHaveText('1');
    const temoin = page.locator('.cv-temoin');
    await expect(temoin).toContainText('J’écoute');
    await page.evaluate(() => window.__dire('Page suivante.'));
    await expect(numero).toHaveText('2');
    await expect(temoin).toContainText('Page suivante');
    await page.evaluate(() => window.__dire('page précédente'));
    await expect(numero).toHaveText('1');
    // Une conversation n'est pas une commande.
    await page.evaluate(() => window.__dire('on mange quoi ce soir la page suivante est drôle'));
    await expect(numero).toHaveText('1');
    // Le témoin arrête tout, et le geste s'annule.
    await temoin.click();
    await expect(temoin).toHaveCount(0);
    expect(await page.evaluate(() => [window.__ecoute(), localStorage.getItem('inko_commandes_voix')])).toEqual([false, null]);
    await page.getByRole('button', { name: 'Reprendre l’écoute' }).click();
    await expect(temoin).toBeVisible();
    // Un changement de chapitre : la page d'après écoute aussi.
    await page.evaluate(() => window.__dire('chapitre suivant'));
    await expect(page).toHaveURL(/chapter=c3/);
    await expect(page.locator('.cv-temoin')).toBeVisible();
});

test('sur l’accueil, « reprendre » ouvre la dernière lecture', async ({ page }) => {
    await fausseVoix(page, { allumee: true });
    await passerPremierLancement(page, { consentement: true });
    await figer(page, 'light');
    await page.goto('/accueil.html');
    await expect(page.locator('.cv-temoin')).toBeVisible();
    await page.evaluate(() => window.__dire('reprendre'));
    await expect(page).toHaveURL(/chapitre\.html\?/);
});
