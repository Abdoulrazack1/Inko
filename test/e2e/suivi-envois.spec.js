// SUI-06 : la page Services de suivi. Tout envoyer passe par la file du hub ;
// ce qui n'est pas passé dit pourquoi et se rejoue. Les services sont simulés.
const { test, expect } = require('@playwright/test');
const { figer } = require('../helpers/donnees-figees');

test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

const TITRES = ['Le Passeur de lune', 'Kaze no Uta', 'Les Encres du Nord et des vents contraires, une histoire très longue'];
const FAVORIS = TITRES.map((title, i) => ({ mangaId: `s-${i}`, source: 'mangadex', title, status: 'reading', cover: null }));
const ligne = (i, champs, inko, service) => ({ mangaId: `s-${i}`, source: 'mangadex', titre: TITRES[i], distantId: String(i), absent: !service, champs, inko, service });
const envoi = (i, etat, p = {}) => ({ id: i + 1, service: 'kitsu', mangaId: `s-${i}`, source: 'mangadex', titre: TITRES[i], cover: null, etat, essais: 0, erreur: null, dans: 0, envoye: null, le: '2026-12-01T10:00:00Z', ...p });

async function ouvrir(page, { hash = '', envois = [] } = {}) {
    await figer(page, 'light');
    const etat = { envois, recus: [] };
    const json = (motif, corps) => page.route(motif, (r) => r.fulfill({ json: typeof corps === 'function' ? corps(r.request()) : corps }));
    await json(/\/api\/me\/favorites(\?|$)/, FAVORIS);
    await json(/\/api\/me\/suivi$/, { services: [{ id: 'kitsu', nom: 'Kitsu', connexion: 'motdepasse', capacites: ['statut', 'chapitre', 'note'], pret: true, echecs: 0, compte: { nom: 'L', etat: 'ok', auto: true } }] });
    await json(/\/api\/me\/suivi\/liens/, { liens: FAVORIS.map((f, i) => ({ service: 'kitsu', manga_id: f.mangaId, source: 'mangadex', distant_id: String(i) })) });
    await json(/\/suivi\/kitsu\/ecarts/, { champs: ['statut', 'chapitre', 'note'], identiques: 1, nonAssociees: 0, lignes: [
        ligne(0, ['chapitre'], { chapitre: 42 }, { chapitre: 38 }), ligne(2, ['statut', 'note'], { statut: 'completed', note: null }, { statut: 'reading', note: 9 })] });
    await json(/\/suivi\/envois$/, () => ({ envois: etat.envois }));
    await json(/\/suivi\/kitsu\/envoyer/, (q) => { etat.recus.push(q.postDataJSON()); etat.envois = [envoi(0, 'attente'), envoi(2, 'attente')]; return { ajoutees: 2 }; });
    await json(/\/suivi\/envois\/rejouer/, () => { etat.envois = [envoi(1, 'fait', { envoye: { chapitre: 12, statut: 'reading' } })]; return { relances: 1 }; });
    await page.goto('/suivi.html' + hash);
    return etat;
}

test('« Tout envoyer » remplit la file, qui avance sous les yeux', async ({ page }) => {
    const etat = await ouvrir(page);
    await expect(page.locator('.sv-ecart')).toHaveCount(2);
    await expect(page.locator('.sv-ecart').first().locator('[data-garder="service"]')).toBeDisabled();
    await page.getByRole('button', { name: 'Tout envoyer' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Envoyer', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'En attente 2' })).toBeVisible();
    expect(etat.recus[0].series.map((s) => s.mangaId)).toEqual(['s-0', 's-2']);
    etat.envois = [envoi(0, 'fait', { envoye: { chapitre: 42 } }), envoi(2, 'fait', { envoye: {} })];
    await expect(page.getByRole('heading', { name: 'Envoyés 2' })).toBeVisible({ timeout: 9000 });
    await expect(page.getByRole('tab', { name: 'Envois' })).toHaveText('Envois');
});

test('au téléphone, un envoi refusé se rejoue du pouce, sans déborder', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await ouvrir(page, { hash: '#envois', envois: [envoi(1, 'echec', { erreur: 'Kitsu ne répond pas.' }), envoi(2, 'echec', { erreur: 'Kitsu a refusé : cette fiche n’existe plus.' })] });
    const rejouer = page.getByRole('button', { name: `Réessayer : ${TITRES[1]}` });
    const b = await rejouer.boundingBox();
    expect(Math.min(b.width, b.height)).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await rejouer.click();
    await expect(page.locator('.sv-envoi')).toHaveCount(1);
    await expect(page.locator('.sv-envoi')).toHaveText(/Kaze no Uta\s*Chapitre 12 · Statut En cours/);
});
