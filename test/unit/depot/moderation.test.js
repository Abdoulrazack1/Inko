'use strict';
// FON-05 : l'administration avait six routes et aucun écran.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'moderation.js'), 'utf8');

const COMPTES = [
    { id: 1, username: 'Moi', email: 'moi@test.local', role: 'admin', banned: false, chaptersRead: 3, comments: 0 },
    { id: 2, username: '<b>Lui</b>', email: 'lui@test.local', role: 'user', banned: false, chaptersRead: 1, comments: 2 },
];
const SIGNALEMENTS = [{ id: 9, commentId: 4, commentText: '<img src=x>', author: 'Lui', reporter: 'Elle', reason: 'spam' }];

async function monter({ role = 'admin', motDePasse = true, confirme = true } = {}) {
    const w = new JSDOM(`<div id="moderationCard" hidden><div id="modSignalements"></div><div id="modRecents"></div><input id="modRecherche"><div id="modComptes"></div></div>`,
        { url: 'http://localhost/', runScripts: 'outside-only' }).window;
    const appels = [], questions = [];
    const noter = (nom) => async (...a) => { appels.push([nom, ...a]); };
    w.MH = { esc: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'), confirm: async (q) => { questions.push(q); return confirme; }, toast() {} };
    w.API = {
        user: { id: 1, role }, auth: { providers: async () => ({ motDePasse }) },
        comments: { recent: async () => [{ id: 5, text: '<b>x</b>', user: 'Elle', mangaId: 'm/1', mangaTitle: 'Titre' }], remove: noter('commentaire') },
        admin: { reports: async () => SIGNALEMENTS, users: async () => COMPTES, setRole: noter('role'), setBan: noter('ban'), resolveReport: noter('signalement') },
    };
    w.eval(SRC);
    await w.MH.moderation.monter();
    return { w, appels, questions, carte: w.document.getElementById('moderationCard') };
}
const tour = () => new Promise((r) => setTimeout(r, 10));

test('la carte ne concerne que l’administrateur d’une instance à plusieurs comptes', async () => {
    assert.equal((await monter()).carte.hidden, false);
    assert.equal((await monter({ role: 'user' })).carte.hidden, true);
    assert.equal((await monter({ motDePasse: false })).carte.hidden, true);
});

test('ni un commentaire ni un pseudo n’injectent de HTML', async () => {
    const { carte } = await monter();
    assert.equal(carte.querySelectorAll('img, b').length, 0);
    assert.match(carte.textContent, /<img src=x>/);
});

test('on ne peut ni se suspendre ni se rétrograder', async () => {
    const { carte } = await monter();
    assert.equal(carte.querySelectorAll('[data-compte="1"] button').length, 0);
    assert.equal(carte.querySelectorAll('[data-compte="2"] button').length, 4);
    // CPT-11 : un compte ordinaire peut devenir un profil enfant.
    assert.ok(carte.querySelector('[data-compte="2"] [data-parental]'));
    // CPT-15 : et recevoir des limites.
    assert.ok(carte.querySelector('[data-compte="2"] [data-quotas]'));
});

test('supprimer, nommer et suspendre demandent confirmation ; ignorer, non', async () => {
    const oui = await monter();
    for (const s of ['[data-action=dismiss]', '[data-signalement] [data-action=delete]', '[data-commentaire] button', '[data-role]', '[data-suspendre]']) {
        oui.carte.querySelector(s).click();
        await tour();
    }
    assert.deepEqual(JSON.parse(JSON.stringify(oui.appels)), [['signalement', '9', 'dismiss'], ['signalement', '9', 'delete'], ['commentaire', 5], ['role', '2', 'admin'], ['ban', '2', true]]);
    assert.equal(oui.questions.length, 4);
    assert.equal(oui.carte.querySelector('[data-commentaire] a').getAttribute('href'), 'serie.html?id=m%2F1');

    const non = await monter({ confirme: false });
    non.carte.querySelector('[data-suspendre]').click();
    await tour();
    assert.equal(non.appels.length, 0);
});
