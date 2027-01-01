// Les listes partagées, sans PC (MOB-33) : lire par le lien, suivre, copier.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const CODE = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'listes-seul.js'), 'utf8');

const LIEN = 'http://192.168.1.20:8088/liste.html?id=12';
const AUTEUR = { id: 12, name: 'À lire cet été', description: 'Du frais', owner: 'Nora', aMoi: true, suivie: null, items: [
    { id: 7, source: 'mangadex', title: 'Yotsuba', cover: 'http://192.168.1.20:8088/api/img?u=https%3A%2F%2Fmangadex.org%2Fc.jpg&r=x' },
    { id: 'b', source: 'gallica', title: 'Zadig', cover: 'javascript:alert(1)' }] };

function telephone(reponse, { strict = false, place = true } = {}) {
    const demandes = [], s = { lists: [], listesSuivies: undefined };
    const w = { URL, crypto: globalThis.crypto, MH: { modeStrict: () => strict }, INKO_MOI_LOCAL: { ABSENT: 'absent' },
        Capacitor: { Plugins: { CapacitorHttp: { request: async (q) => { demandes.push(q.url); return reponse(q); } } } } };
    w.window = w;
    vm.runInNewContext(CODE, w);
    const L = w.InkoListesSeul;
    const appel = (method, chemin, corps) => L.repondre(method, chemin.split('/').filter(Boolean), corps, s, () => place);
    return { L, s, demandes, appel, id: encodeURIComponent(LIEN) };
}
const bonne = () => ({ status: 200, data: AUTEUR });
const pareil = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));

test('le lien se retrouve dans un texte collé, et rien d’autre ne passe', () => {
    const { L } = telephone(bonne);
    assert.equal(L.adresse(`Regarde : ${LIEN}&x=1 !`), LIEN);
    assert.equal(L.adresse('https://inko.exemple.fr/lire/liste?id=3'), 'https://inko.exemple.fr/lire/liste.html?id=3');
    for (const t of ['', '12', 'https://x.fr/serie.html?id=3', 'https://x.fr/liste.html', 'https://x.fr/liste.html?id=../a', 'http://a:b@x.fr/liste.html?id=1', 'file:///liste.html?id=1']) assert.equal(L.adresse(t), null, t);
});

test('la liste vient du PC de son auteur, et ses couvertures de leur site', async () => {
    const t = telephone(bonne), l = await t.appel('GET', '/lists/' + t.id);
    pareil(t.demandes, ['http://192.168.1.20:8088/api/lists/12']);
    assert.equal(l.name, 'À lire cet été');
    assert.equal(l.aMoi, false);
    pareil(l.items.map((x) => x.cover), ['https://mangadex.org/c.jpg', null]);
});

test('une liste suivie se relit quand le PC de son auteur est éteint', async () => {
    let allume = true;
    const t = telephone(() => { if (!allume) throw new Error('éteint'); return bonne(); });
    await t.appel('PUT', '/me/listes-suivies/' + t.id);
    pareil((await t.appel('GET', '/me/listes-suivies')).map((x) => [x.id, x.owner, x.items, x.couvertures.length]), [[LIEN, 'Nora', 2, 2]]);
    allume = false;
    const l = await t.appel('GET', '/lists/' + t.id);
    assert.ok(l.copieDu && l.suivie);
    assert.equal(l.items.length, 2);
    await t.appel('DELETE', '/me/listes-suivies/' + t.id);
    await assert.rejects(t.appel('GET', '/lists/' + t.id), /ne répond pas/);
});

test('copier et fusionner font une liste à soi, sans doublon', async () => {
    const t = telephone(bonne);
    t.s.lists = [{ id: 'x1', items: [{ mangaId: 'b', title: 'Zadig' }, { mangaId: 'c', title: 'Candide' }] }];
    const r = await t.appel('POST', '/me/lists/copier', { depuis: [LIEN, 'x1'], name: ' Tout ' });
    assert.equal(r.count, 3);
    pareil([t.s.lists[0].name, t.s.lists[0].isPublic, t.s.lists[0].items.map((x) => x.mangaId)], ['Tout', false, ['7', 'b', 'c']]);
});

test('une liste retirée, une page qui n’est pas Inko, le mode strict et la place manquante se disent', async () => {
    const lire = (t) => t.appel('GET', '/lists/' + t.id);
    await assert.rejects(lire(telephone(() => ({ status: 404, data: {} }))), (e) => e.status === 404);
    await assert.rejects(lire(telephone(() => ({ status: 200, data: '<html>' }))), /ne mène pas à une liste/);
    const strict = telephone(bonne, { strict: true });
    await assert.rejects(lire(strict), /Mode strict/);
    assert.equal(strict.demandes.length, 0);
    const plein = telephone(bonne, { place: false });
    await assert.rejects(plein.appel('PUT', '/me/listes-suivies/' + plein.id), /assez de place/);
    assert.equal(plein.s.listesSuivies.length, 0);
});

test('sans PC, une liste intelligente se remplit selon ses règles', async () => {
    const t = telephone(bonne), il = (j) => new Date(Date.now() - j * 864e5).toISOString();
    Object.assign(t.s, {
        favorites: [
            { mangaId: 'a', source: 'mangadex', title: 'A', unreadCount: 12, addedAt: il(3), etiquettes: ['prêté'] },
            { mangaId: 'b', source: 'gallica', title: 'B', unreadCount: 2, addedAt: il(1), category: 'Été' },
            { mangaId: 'c', source: 'gallica', title: 'C', status: 'planned', addedAt: il(2) }],
        library: { a: { status: 'reading' }, b: { status: 'reading' } },
        progress: { a: { updatedAt: il(2) }, b: { updatedAt: il(45) } },
        ratings: { b: { rating: 10 }, a: { rating: 9 } },
    });
    const ids = async (rules) => (await t.appel('POST', '/me/lists/apercu', { rules })).items.map((x) => x.id);
    pareil(await ids({ status: ['reading'], nonLusMin: 10 }), ['a']);
    pareil(await ids({ status: ['reading'], inactifJours: 30 }), ['b']);
    pareil(await ids({ minRating: 5 }), ['b']);
    pareil(await ids({ minRating: 4 }), ['b', 'a']);
    pareil(await ids({ status: ['planned'] }), ['c']);
    pareil(await ids({ etiquette: 'prêté' }), ['a']);
    pareil(await ids({ source: 'gallica', category: 'Été' }), ['b']);
    // Suivies d'un cœur, sans statut : « En cours » si elle est commencée, rien sinon.
    t.s.favorites.push({ mangaId: 'd', title: 'D', unreadCount: 231, addedAt: il(5) }, { mangaId: 'e', title: 'E', unreadCount: 50, addedAt: il(6) });
    t.s.progress.d = { updatedAt: il(1) };
    pareil(await ids({ status: ['reading'], nonLusMin: 10 }), ['a', 'd']);
    pareil(await ids({ status: ['planned'] }), ['c']);
    const [ordinaire, pleine] = t.L.remplir([{ id: 1, rules: null, items: [{ id: 'z' }] }, { id: 2, rules: { minRating: 5 }, items: [] }], t.s);
    pareil(ordinaire.items, [{ id: 'z' }]);
    assert.equal(pleine.smart, true);
    pareil(pleine.mangaIds, ['b']);
});
