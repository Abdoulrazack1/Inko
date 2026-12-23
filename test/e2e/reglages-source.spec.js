// SRC-04 : réglages propres à chaque source, déclarés par l'extension.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

test.afterEach(async ({ request }) => {
    // Ne rien laisser derrière : retour aux valeurs par défaut.
    const jeton = await request.post('/api/auth/local').then((r) => r.json()).then((j) => j.token).catch(() => null);
    if (jeton) await request.put('/api/extensions/mangadex/reglages', { data: { langues: '', qualite: 'data', _frequence: '' }, headers: { Authorization: `Bearer ${jeton}` } });
});

test('la feuille montre les réglages déclarés par la source, et les garde', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.goto('/sources.html');
    const carte = page.locator('.source-card[data-id="mangadex"]'), fiche = page.getByRole('dialog', { name: 'MangaDex', exact: true });
    await carte.getByRole('button', { name: 'MangaDex', exact: true }).click();
    await fiche.getByRole('button', { name: 'Réglages' }).click();
    const feuille = page.getByRole('dialog', { name: 'Réglages de MangaDex' });
    await expect(feuille).toBeVisible();
    await expect(feuille.getByLabel('Langues des chapitres')).toHaveValue('');
    await expect(feuille.getByText('Remplace, pour MangaDex seulement')).toBeVisible();
    await feuille.getByLabel('Langues des chapitres').selectOption({ label: 'Anglais' });
    await feuille.getByLabel('Qualité des images').selectOption({ label: 'Allégée' });
    await feuille.getByLabel('Vérifier les nouveaux chapitres').selectOption({ label: 'Une fois par semaine au plus' });
    await feuille.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(feuille).toBeHidden();
    await expect(page.locator('.toast').last()).toContainText('Réglages de MangaDex enregistrés');

    const r = await (await page.request.get('/api/extensions/mangadex/reglages')).json();
    expect(r.valeurs).toEqual({ langues: 'en', qualite: 'data-saver', _frequence: '168' });

    // Rouverte, elle montre ce qui est en vigueur.
    await fiche.getByRole('button', { name: 'Réglages' }).click();
    const encore = page.getByRole('dialog', { name: 'Réglages de MangaDex' });
    await expect(encore.getByLabel('Qualité des images')).toHaveValue('data-saver');
    await expect(encore.getByLabel('Vérifier les nouveaux chapitres')).toHaveValue('168');
});

test('une valeur qui n’est pas proposée est refusée par le hub', async ({ request }) => {
    const jeton = await request.post('/api/auth/local').then((r) => r.json()).then((j) => j.token);
    const r = await request.put('/api/extensions/mangadex/reglages', { data: { qualite: 'enorme' }, headers: { Authorization: `Bearer ${jeton}` } });
    expect(r.status()).toBe(400);
    expect((await r.json()).error).toContain('Qualité des images');
});
