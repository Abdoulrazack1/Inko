// MAJ-05 : recevoir ses notifications par Discord, Telegram, courriel… Le hub
// est éprouvé à part (server/test/canaux-notif.db.test.js) : ici, la page.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block' });

/** Un hub qui répond : les canaux ajoutés restent, un jeton « faux » est refusé. */
async function hub(page, { courriel = { possible: true, adresse: 'moi@exemple.fr', libre: false }, canaux = [] } = {}) {
    const demandes = [];
    const e = { canaux: [...canaux], courriel, max: 8 };
    await page.route(/\/me\/notifications(\?|$)/, (r) => r.fulfill({ json: { items: [], total: 0, unread: 0 } }));
    await page.route(/\/me\/notif-canaux(\/|$)/, (r) => {
        const req = r.request(), [, id, essai] = /notif-canaux(?:\/(\d+)(\/essai)?)?$/.exec(req.url()), corps = req.postData() ? req.postDataJSON() : null;
        if (req.method() === 'GET') return r.fulfill({ json: e });
        demandes.push([req.method(), id || '', essai ? 'essai' : '', corps]);
        const c = e.canaux.find((x) => String(x.id) === id);
        if (req.method() === 'DELETE') { e.canaux = e.canaux.filter((x) => x !== c); return r.fulfill({ json: { ok: true } }); }
        if (req.method() === 'PUT') { c.actif = corps.actif; return r.fulfill({ json: { canal: c } }); }
        if (essai) { c.erreur = null; return r.fulfill({ json: { canal: c } }); }
        if (corps.jeton === 'faux') return r.fulfill({ status: 400, json: { error: 'Ce n’est pas un jeton de robot Telegram. @BotFather le donne à la création du robot.' } });
        const neuf = { id: 10 + e.canaux.length, type: corps.type, nom: { telegram: 'Telegram', email: 'Courriel' }[corps.type], cible: corps.adresse || 'conversation 42', actif: true, erreur: null };
        e.canaux.push(neuf);
        return r.fulfill({ json: { canal: neuf } });
    });
    return demandes;
}

test('au téléphone : relier Telegram, l’essai refusé se corrige sur place', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await passerPremierLancement(page, { consentement: true });
    const demandes = await hub(page);
    await page.goto('/notifications.html');
    await page.locator('[data-actions-plus]').click();
    await page.getByRole('menuitem', { name: 'Où les recevoir' }).click();
    await page.getByRole('button', { name: 'Ajouter un canal' }).click();
    const f = page.getByRole('dialog', { name: 'Recevoir aussi par' });
    await expect(f.getByLabel('Adresse')).toHaveValue('moi@exemple.fr');
    await f.getByRole('radio', { name: 'Telegram' }).check();
    await f.getByLabel('Jeton du robot').fill('faux');
    await f.getByRole('button', { name: 'Relier' }).click();
    await expect(f.getByRole('alert')).toContainText('@BotFather');
    await f.getByLabel('Jeton du robot').fill('123456:bon');
    await f.getByRole('button', { name: 'Relier' }).click();
    await expect(page.locator('[data-canal]')).toContainText(['Telegram']);
    await expect(page.locator('[data-canal] .nt-canal-detail')).toHaveText('conversation 42');
    expect(demandes.at(-1)).toEqual(['POST', '', '', { type: 'telegram', jeton: '123456:bon', conversation: '' }]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('au PC : un échec se lit, l’essai le lève, la pause et le retrait', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await passerPremierLancement(page, { consentement: true });
    const demandes = await hub(page, { canaux: [{ id: 3, type: 'discord', nom: 'Discord', cible: 'discord.com', actif: true, erreur: 'Discord ne connaît plus ce lien : le webhook a été supprimé.' }] });
    await page.goto('/notifications.html');
    const c = page.locator('[data-canal]');
    await expect(c.locator('.nt-canal-detail')).toHaveClass(/echec/);
    await c.getByRole('button', { name: 'Envoyer un essai par Discord' }).click();
    await expect(c.locator('.nt-canal-detail')).toHaveText('discord.com');
    await c.getByRole('checkbox', { name: 'Recevoir par Discord' }).uncheck();
    await expect(c.locator('.nt-canal-detail')).toHaveText('discord.com · en pause');
    await c.getByRole('button', { name: 'Retirer Discord' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Retirer' }).click();
    await expect(c).toHaveCount(0);
    await expect(page.locator('#ntCanauxAide')).toBeVisible();
    expect(demandes.map((d) => d.slice(0, 3).join(' ').trim())).toEqual(['POST 3 essai', 'PUT 3', 'DELETE 3']);
});

test('sans serveur de courriel, la feuille le dit et ne laisse rien envoyer', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await passerPremierLancement(page, { consentement: true });
    await hub(page, { courriel: { possible: false, adresse: '', libre: false } });
    await page.goto('/notifications.html');
    await page.getByRole('button', { name: 'Ajouter un canal' }).click();
    const f = page.getByRole('dialog', { name: 'Recevoir aussi par' });
    await expect(f.locator('.nt-canal-aide')).toContainText('ne sait pas encore envoyer de courriels');
    await expect(f.getByRole('button', { name: 'Relier' })).toBeDisabled();
    await f.getByRole('radio', { name: 'Discord' }).check();
    await expect(f.getByRole('button', { name: 'Relier' })).toBeEnabled();
});
