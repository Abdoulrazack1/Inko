// SRC-13 : installer le moteur, ajouter un dépôt, choisir une extension, et la
// retrouver dans le catalogue. Le moteur est simulé ; le serveur Suwayomi est un
// faux, mais tout ce qui est entre lui et l'écran est le vrai hub.
const { test, expect } = require('@playwright/test');
const http = require('http');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });
test.describe.configure({ mode: 'serial' });

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFklEQVR4nGP4z8DwHx9mGBoK/uPHAL6SP8FB8yNgAAAAAElFTkSuQmCC', 'base64');
let srv, url, depots, paquets, reglages;
const paquet = (pkgName, name, lang, contentWarning = 'SAFE') => ({ pkgName, name, lang, contentWarning, versionName: '1.4.2', iconUrl: `/api/v1/extension/icon/${pkgName}`, isInstalled: false, hasUpdate: false, isObsolete: false, storeIndexUrl: 'https://depot.exemple/index.pb' });
test.beforeAll(async () => {
    srv = http.createServer((q, r) => {
        if (/\/icon\//.test(q.url)) { r.writeHead(200, { 'content-type': 'image/png' }); return r.end(PNG); }
        let corps = ''; q.on('data', (d) => { corps += d; });
        q.on('end', () => {
            const { query, variables: x } = JSON.parse(corps || '{}');
            let data = { sources: { nodes: paquets.filter((p) => p.isInstalled).map((p) => ({ id: String(paquets.indexOf(p) + 1), displayName: p.name, lang: p.lang, supportsLatest: true, contentWarning: p.contentWarning, extension: { pkgName: p.pkgName } })) } }, errors;
            if (/addExtensionStore/.test(query)) { if (/depot\.exemple|keiyoushi/.test(x.i.indexUrl)) { depots.push({ name: /keiyoushi/.test(x.i.indexUrl) ? 'Catalogue' : 'Dépôt d’essai', indexUrl: x.i.indexUrl, signingKey: 'ab' }); data = { addExtensionStore: {} }; } else errors = [{ message: 'HTTP 404' }]; }
            else if (/removeExtensionStore/.test(query)) { depots = depots.filter((s) => s.indexUrl !== x.i.indexUrl); data = { removeExtensionStore: {} }; }
            else if (/fetchExtensions/.test(query)) data = { fetchExtensions: { extensions: depots.length ? paquets : [], extensionStores: depots } };
            else if (/updateExtensions/.test(query)) { const l = paquets.filter((p) => x.i.ids.includes(p.pkgName)); l.forEach((p) => { p.isInstalled = !!x.i.patch.install; }); data = { updateExtensions: { extensions: l } }; }
            else if (/updateSourcePreference/.test(query)) { const c = x.i.change, p = reglages[c.position]; if (c.listState) p.texte = c.listState; if (c.multiSelectState) p.liste = c.multiSelectState; data = { updateSourcePreference: { preferences: reglages } }; }
            else if (/preferences \{/.test(query)) data = { source: { preferences: reglages } };
            else if (/extensions \{/.test(query)) data = { extensions: { nodes: depots.length ? paquets : [] }, extensionStores: { nodes: depots } };
            r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify({ data, errors }));
        });
    });
    await new Promise((f) => srv.listen(0, '127.0.0.1', f));
    url = `http://127.0.0.1:${srv.address().port}`;
});
test.beforeEach(() => {
    depots = [];
    const commun = { visible: true, enabled: true, summary: '' };
    reglages = [
        { __typename: 'ListPreference', key: 'qualite', title: 'Qualité', ...commun, texte: 'hd', texteDefaut: 'hd', entries: ['Haute', 'Basse'], entryValues: ['hd', 'sd'] },
        { __typename: 'MultiSelectListPreference', key: 'langues', title: 'Langues', ...commun, liste: ['fr'], listeDefaut: [], entries: ['Français', 'English'], entryValues: ['fr', 'en'] },
        { __typename: 'EditTextPreference', key: 'adresse', title: 'Adresse du site', ...commun, summary: 'Laisse vide pour l’adresse habituelle', texte: '', texteDefaut: '' },
    ];
    paquets = [paquet('ext.fr.un', 'Bédéthèque d’essai', 'fr'), paquet('ext.de.deux', 'Ein Verlag', 'de'), paquet('ext.all.trois', 'Partout', 'all', 'MIXED'),
        ...Array.from({ length: 80 }, (_, i) => paquet(`ext.en.n${i}`, `Site ${i}`, 'en'))];
});
test.afterAll(() => new Promise((f) => srv.close(f)));
test.afterEach(({ page }) => page.evaluate(async () => { for (const s of await API.sources.serveurs()) await API.sources.serveurRetirer(s.id); }));
const capture = async (page, nom) => { if (process.env.INKO_CAPTURE) await page.screenshot({ path: `${process.env.INKO_CAPTURE}${nom}.png` }); };

for (const [ecran, viewport] of Object.entries({ ordinateur: { width: 1280, height: 860 }, telephone: { width: 390, height: 844 } })) {
    test(`${ecran} : du moteur à la source dans le catalogue`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await passerPremierLancement(page, { consentement: true });
        await page.goto('/sources.html');
        const id = await page.evaluate(async (u) => { await API.ready; return (await API.sources.serveurAjouter({ type: 'suwayomi', url: u, nom: 'Moteur', sources: [] })).serveur.id; }, url);
        let phase = 'absent', lectures = 0;
        await page.route('**/api/instance/moteur-mihon', async (r) => {
            if (r.request().method() === 'POST') { expect(r.request().postDataJSON()).toEqual({ action: 'installer' }); phase = 'telechargement'; }
            else if (phase === 'telechargement' && ++lectures > 2) phase = 'pret';
            await r.fulfill({ json: { possible: true, taille: 343828201, version: 'v2', phase, recu: 120000000, erreur: '', serveur: phase === 'pret' ? id : null } });
        });
        await page.goto('/sources.html');
        const zone = page.locator('#mihon');
        await expect(zone).toContainText('328 Mo à télécharger');
        await capture(page, `mihon-${ecran}-0`);
        // La liste reste en tête ; un bouton mène aux extensions, plus bas.
        await page.getByRole('button', { name: 'Plus de sources' }).click();
        await expect(zone).toBeInViewport({ ratio: 0.9 });
        await capture(page, `mihon-${ecran}-1`);
        await zone.getByRole('button', { name: 'Installer' }).click();
        await expect(zone.getByRole('status')).toHaveText('Téléchargement : 114 Mo sur 328');
        await expect(zone.getByRole('progressbar')).toBeVisible();

        // La suite s'ouvre d'elle-même. Rien n'est ajouté d'office : le catalogue est proposé.
        const feuille = page.getByRole('dialog', { name: 'Extensions' });
        await expect(feuille).toBeVisible();
        const liste = feuille.locator('.mihon-liste li');
        const commun = feuille.getByRole('button', { name: 'Ajouter le catalogue' });
        await expect(feuille.locator('.mihon-etat')).toContainText('Ajoute le catalogue');
        expect(depots).toEqual([]);
        await capture(page, `mihon-${ecran}-3`);
        await commun.click();
        await expect(liste).toHaveCount(60);
        await expect(commun).toBeHidden();
        await feuille.locator('.mihon-depots summary').click();
        await feuille.getByRole('button', { name: 'Retirer Catalogue' }).click();
        await expect(liste).toHaveCount(0);
        await expect(commun).toBeVisible();
        await feuille.getByLabel('Adresse du dépôt').fill('https://ailleurs.exemple/');
        await feuille.getByRole('button', { name: 'Ajouter', exact: true }).click();
        await expect(feuille.getByRole('alert')).toContainText('Aucun dépôt d’extensions Mihon');
        await feuille.getByLabel('Adresse du dépôt').fill('https://depot.exemple/index.pb');
        await page.keyboard.press('Enter');
        await expect(liste).toHaveCount(60);
        await expect(feuille.locator('.mihon-etat')).toHaveText('83 extensions');
        // Les icônes viennent du moteur, par le hub.
        await expect.poll(() => liste.locator('img').first().evaluate((i) => i.naturalWidth)).toBeGreaterThan(0);
        await feuille.getByRole('button', { name: 'Afficher la suite' }).click();
        await expect(liste).toHaveCount(83);
        await capture(page, `mihon-${ecran}-2`);
        await feuille.getByLabel('Chercher une extension').fill('bedetheque');
        await expect(liste).toHaveCount(1);
        await feuille.getByRole('button', { name: 'Installer Bédéthèque d’essai' }).click();
        await expect(feuille.getByRole('button', { name: 'Retirer Bédéthèque d’essai' })).toBeVisible();
        // Rien ne dépasse de l'écran.
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.mihon-feuille *')].every((e) => e.getBoundingClientRect().right <= innerWidth + 1))).toBe(true);
        await feuille.getByRole('button', { name: 'Terminer' }).click();
        await expect(feuille).toBeHidden();
        await expect(page.locator('#sourcesGrid .source-card', { hasText: 'Bédéthèque d’essai' })).toHaveCount(1);

        // C30 : ses propres réglages sont dans la feuille « Réglages » de la source.
        await page.getByRole('button', { name: 'Bédéthèque d’essai', exact: true }).click();
        const fiche = page.getByRole('dialog', { name: 'Bédéthèque d’essai', exact: true });
        await fiche.getByRole('button', { name: 'Réglages' }).click();
        const propres = page.getByRole('dialog', { name: 'Réglages de Bédéthèque d’essai' });
        await expect(propres.getByRole('group', { name: 'Langues' }).getByLabel('Français')).toBeChecked();
        await propres.getByLabel('Qualité').selectOption({ label: 'Basse' });
        await propres.getByRole('group', { name: 'Langues' }).getByLabel('English').check();
        await capture(page, `mihon-${ecran}-4`);
        await propres.getByRole('button', { name: 'Enregistrer' }).click();
        await expect(propres).toBeHidden();
        expect([reglages[0].texte, reglages[1].liste, reglages[2].texte]).toEqual(['sd', ['fr', 'en'], '']);
        await fiche.getByRole('button', { name: 'Fermer' }).click();

        // Un Suwayomi connecté à la main se gère de la même façon.
        await page.locator('#serveurs').getByRole('button', { name: 'Extensions de Moteur' }).click();
        await feuille.getByRole('button', { name: 'Retirer Bédéthèque d’essai' }).click();
        await expect(feuille.getByRole('button', { name: 'Installer Bédéthèque d’essai' })).toBeVisible();
        await expect(page.locator('#sourcesGrid')).not.toContainText('Bédéthèque');
    });
}

test('un hub qui ne peut pas lancer le moteur le dit, et une panne se réessaie', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    let reponse = { possible: false, taille: 0, version: 'v2', phase: 'absent', recu: 0, erreur: '', serveur: null };
    await page.route('**/api/instance/moteur-mihon', (r) => r.fulfill({ json: reponse }));
    await page.goto('/sources.html');
    await expect(page.locator('#mihonDetail')).toContainText('Connecte un serveur Suwayomi');
    await expect(page.locator('#mihonActions button')).toHaveCount(0);
    reponse = { ...reponse, possible: true, phase: 'erreur', erreur: 'Le téléchargement s’est interrompu.' };
    await page.reload();
    await expect(page.locator('#mihonDetail')).toHaveText('Le téléchargement s’est interrompu.');
    await expect(page.locator('#mihonActions').getByRole('button', { name: 'Réessayer' })).toBeVisible();
});
