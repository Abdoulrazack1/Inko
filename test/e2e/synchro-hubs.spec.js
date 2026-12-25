// SAU-09 : relier un deuxième hub depuis les Paramètres. Le vrai travail entre
// deux hubs est éprouvé par server/test/synchro-hubs.db.test.js ; ici, l'écran.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
const { bloquantes } = require('../helpers/axe');
test.use({ serviceWorkers: 'block' });

const LIEN = { relie: true, url: 'http://192.168.1.20:8080', compte: 'alix', erreur: null, reussiLe: new Date().toISOString() };

test('relier, lire le bilan, refuser puis accepter un grand retrait, arrêter', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    let etat = { relie: false };
    const demandes = [];
    await page.route('**/api/me/synchro/lien**', async (route) => {
        const r = route.request(), corps = r.postDataJSON?.();
        if (r.method() !== 'GET') demandes.push([r.method(), new URL(r.url()).pathname.split('/synchro/')[1], corps]);
        if (r.method() === 'DELETE') etat = { relie: false };
        else if (r.method() === 'POST' && r.url().endsWith('/passage')) {
            etat = corps.force ? { ...LIEN, bilan: { recus: 0, envoyes: 0, retires: 40, laissees: 0, nombreConflits: 0, conflits: [] } }
                : { ...LIEN, bilan: { arret: { ici: 0, labas: 40 } }, erreur: 'Beaucoup de suppressions d’un coup : rien n’a été fait.' };
        } else if (r.method() === 'POST') {
            if (corps.jeton === 'faux') return route.fulfill({ status: 502, json: { error: 'L’autre hub refuse ce jeton : il est faux, expiré ou révoqué.' } });
            etat = { ...LIEN, bilan: { recus: 12, envoyes: 3, retires: 0, laissees: 0, nombreConflits: 1, conflits: [{ table: 'favorites', titre: 'Le phare', garde: 'labas' }] } };
        }
        return route.fulfill({ json: etat });
    });
    await page.goto('/parametres.html#hub');
    const carte = page.locator('#cardSynchroHubs');
    await carte.getByRole('button', { name: 'Relier' }).click();
    await expect(carte.getByRole('alert')).toHaveText('Indique l’adresse de l’autre hub.');
    await expect(carte.getByLabel('Adresse de l’autre hub')).toBeFocused();
    await carte.getByLabel('Adresse de l’autre hub').fill('192.168.1.20:8080');
    await carte.getByLabel('Jeton créé là-bas').fill('faux');
    await carte.getByRole('button', { name: 'Relier' }).click();
    await expect(carte.getByRole('alert')).toContainText('refuse ce jeton');
    await carte.getByLabel('Jeton créé là-bas').fill('inko_pat_bon');
    await carte.getByRole('button', { name: 'Relier' }).click();
    await expect(carte).toContainText('Relié au compte alix');
    await expect(carte.locator('.synchro-faits')).toContainText('12reçus ici3envoyés là-bas');
    await carte.getByText('1 changé des deux côtés').click();
    await expect(carte).toContainText('Le phare · version de l’autre hub gardée');
    if (process.env.INKO_CAPTURE) await carte.screenshot({ path: process.env.INKO_CAPTURE + '-1.png' });
    await carte.getByRole('button', { name: 'Synchroniser maintenant' }).click();
    await expect(carte).toContainText('retirerait 40 éléments sur l’autre hub. Rien n’a été fait.');
    const axe = await bloquantes(page);
    expect(axe.nombre, axe.rapport).toBe(0);
    if (process.env.INKO_CAPTURE) await carte.screenshot({ path: process.env.INKO_CAPTURE + '-2.png' });
    await carte.getByRole('button', { name: 'Retirer quand même' }).click();
    await expect(carte.locator('.synchro-faits')).toContainText('40retirés');
    await carte.getByRole('button', { name: 'Ne plus synchroniser' }).click();
    await page.getByRole('button', { name: 'Arrêter', exact: true }).click();
    await expect(carte.getByRole('button', { name: 'Relier' })).toBeVisible();
    expect(demandes.map((d) => d[0] + ' ' + d[1])).toEqual(['POST lien', 'POST lien', 'POST lien/passage', 'POST lien/passage', 'DELETE lien']);
});
