'use strict';
// CPT-05 : passer le hub sur invitation, créer un lien, créer un compte avec,
// puis fermer et rouvrir. La suite tourne en mode local : seule la réponse
// « instance à plusieurs comptes » est simulée côté administrateur, et la
// connexion automatique est refusée côté personne invitée.
const crypto = require('crypto');
const { test, expect } = require('@playwright/test');
const { ouvrir } = require('../helpers/e2e');

test.use({ serviceWorkers: 'block' });

test('inviter par lien : un compte créé, le lien ne resert pas, puis fermer et rouvrir', async ({ page, browser }) => {
    test.setTimeout(60000);
    await page.route('**/api/auth/providers', (q) => q.fulfill({ json: { motDePasse: true } }));
    await ouvrir(page, '/parametres.html#hub');
    const bloc = page.locator('#modInscriptions');
    await expect(bloc.locator('[data-mode="ouvertes"]')).toHaveAttribute('aria-pressed', 'true');
    await bloc.locator('[data-mode="invitation"]').click();
    await expect(bloc.locator('[data-mode="invitation"]')).toHaveAttribute('aria-pressed', 'true');
    await bloc.locator('[name="note"]').fill('Pour le test');
    await bloc.getByRole('button', { name: 'Créer un lien d’invitation' }).click();
    const champLien = bloc.locator('.inv-lien input');
    await expect(champLien).toHaveValue(/connexion\.html\?invitation=.+#inscription$/);
    const lien = await champLien.inputValue();
    await expect(bloc.locator('.inv-liste li').first()).toContainText('Pour le test · en attente');

    // La personne invitée, sur un autre appareil : pas de connexion automatique.
    const ctx = await browser.newContext({ serviceWorkers: 'block' });
    const invite = await ctx.newPage();
    await invite.addInitScript(() => { localStorage.setItem('mh_eula_v2', '1'); localStorage.setItem('inko_tour_done', '1'); });
    await invite.route('**/api/auth/local', (q) => q.fulfill({ status: 403, json: { error: 'non' } }));
    await invite.goto(lien);
    const form = invite.locator('#cxInscription');
    await expect(form).toBeVisible();
    await expect(form.locator('[name="invitation"]')).toHaveValue(new URL(lien).searchParams.get('invitation'));
    const nom = 'Invite' + Date.now().toString(36);
    const mdp = 'Phrase-' + crypto.randomBytes(12).toString('hex');
    await form.locator('[name="username"]').fill(nom);
    await form.locator('[name="email"]').fill(nom.toLowerCase() + '@exemple.test');
    await form.locator('[name="password"]').fill(mdp);
    await form.getByRole('button', { name: 'Créer mon compte' }).click();
    await expect(invite).toHaveURL(/accueil\.html/);
    await invite.waitForFunction(() => window.API?.isLoggedIn?.());
    await invite.evaluate((m) => window.API.auth.deleteAccount(m), mdp);

    // Le même lien ne sert plus, et la page le dit.
    await invite.goto(lien);
    await expect(invite.locator('#cxInscription .cx-erreur')).toContainText('déjà servi');

    await page.reload();
    await expect(bloc.locator('.inv-liste li').first()).toContainText('utilisée');

    // Fermé : l'onglet de création disparaît.
    await bloc.locator('[data-mode="fermees"]').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Fermer' }).click();
    await expect(bloc.locator('[data-mode="fermees"]')).toHaveAttribute('aria-pressed', 'true');
    await invite.goto('/connexion.html');
    await expect(invite.locator('#cxOngletInscription')).toBeHidden();
    await expect(invite.locator('#cxConnexion .cx-ok')).toContainText('fermée');
    await ctx.close();

    await bloc.locator('[data-mode="ouvertes"]').click();
    await expect(bloc.locator('[data-mode="ouvertes"]')).toHaveAttribute('aria-pressed', 'true');
    // Les invitations du test ne restent pas en base.
    for (const id of await bloc.locator('[data-invitation]').evaluateAll((l) => l.map((x) => x.dataset.invitation))) {
        await page.evaluate((i) => API.admin.retirerInvitation(i).catch(() => null), id);
    }
});
