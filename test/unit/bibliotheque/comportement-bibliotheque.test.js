// TST-01 — la bibliothèque, cliquée pour de vrai.
// La page entière tourne dans jsdom face à un serveur simulé : on clique, on
// regarde l'écran et ce qui est parti au serveur. Aucun test ne lit le source.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ouvrirPage } = require('../../helpers/page');

const SESSION = { token: 't', user: { id: 1, username: 'lectrice' } };
const series = (n) => Array.from({ length: n }, (_, i) => ({ mangaId: `m${i + 1}`, title: `Série ${i + 1}`, source: 'mangadex', status: 'reading', cover: '' }));
const miroir = (n) => ({ at: Date.now() - 3600e3, favs: series(n) });
const coupe = () => { throw new TypeError('Failed to fetch'); };

/** Ouvre la bibliothèque avec `n` séries ; `sup` ajoute ou remplace des routes. */
async function ouvrir(t, n, sup = {}, local = {}) {
    const p = await ouvrirPage('bibliotheque.html', {
        local: { mh_session: SESSION, ...local },
        routes: { 'GET /health': { ok: true }, 'GET /auth/me': { user: SESSION.user }, 'GET /me/favorites': series(n), 'GET /me/progress': {}, 'GET /me/read-chapters': {}, 'GET /me/settings': {}, 'GET /me/bookmarks': [], ...sup },
    });
    t.after(p.fermer);
    p.cartes = () => [...p.w.document.querySelectorAll('#libGrid [data-manga-id]')].map((c) => c.dataset.mangaId);
    p.gardees = () => (JSON.parse(p.w.localStorage.getItem('inko_lib_mirror') || '{"favs":[]}').favs || []).map((f) => f.mangaId);
    p.envois = (m, debut) => p.appels.filter((a) => a.methode === m && a.chemin.startsWith(debut));
    p.choisir = async (...ids) => {
        p.$('#btnLibSelect').click();
        for (const id of ids) p.$(`#libGrid [data-manga-id="${id}"]`).click();
    };
    p.repondre = async (acte) => { (await p.attendre(() => p.$(`.mh-modal [data-act="${acte}"]`), 'la boîte de confirmation')).click(); };
    return p;
}

test('les séries s’affichent et sont gardées sur l’appareil', async (t) => {
    const p = await ouvrir(t, 3);
    await p.attendre(() => p.cartes().length === 3, 'trois cartes');
    assert.deepEqual(p.gardees(), ['m1', 'm2', 'm3']);
});

test('serveur éteint : la copie de l’appareil s’affiche', async (t) => {
    const p = await ouvrir(t, 0, { 'GET /me/favorites': coupe }, { inko_lib_mirror: miroir(5) });
    await p.attendre(() => p.cartes().length === 5 || /Série 5/.test(p.texte('#main')), 'les cinq séries gardées');
    assert.equal(p.gardees().length, 5);
});

test('9 novembre : le serveur rend une liste vide, la copie de 495 séries survit', async (t) => {
    const p = await ouvrir(t, 0, {}, { inko_lib_mirror: miroir(495) });
    await p.attendre(() => p.envois('GET', '/me/favorites').length, 'la lecture des favoris');
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(p.gardees().length, 495);
});

test('retirer deux séries : une seule requête, écran et copie à jour', async (t) => {
    const p = await ouvrir(t, 4, { 'POST /me/favorites/remove': { ok: true, lot: 'L1' }, 'DELETE /me/favorites': { ok: true, lot: 'L1' }, '*': (c, chemin) => (/favorites/.test(chemin) ? { ok: true, lot: 'L1' } : { statut: 404 }) });
    await p.attendre(() => p.cartes().length === 4, 'quatre cartes');
    await p.choisir('m1', 'm3');
    p.$('[data-lot="retirer"]').click();
    await p.repondre('ok');
    await p.attendre(() => p.cartes().length === 2, 'deux cartes restantes');
    assert.deepEqual(p.cartes().sort(), ['m2', 'm4']);
    assert.deepEqual(p.gardees().sort(), ['m2', 'm4']);
    const lots = p.appels.filter((a) => /favorites/.test(a.chemin) && a.methode !== 'GET');
    assert.equal(lots.length, 1, JSON.stringify(lots));
    assert.deepEqual([...(lots[0].corps.mangaIds || lots[0].corps.ids)].sort(), ['m1', 'm3']);
});

test('renoncer dans la confirmation ne retire rien', async (t) => {
    const p = await ouvrir(t, 3);
    await p.attendre(() => p.cartes().length === 3, 'trois cartes');
    await p.choisir('m1');
    p.$('[data-lot="retirer"]').click();
    await p.repondre('cancel');
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(p.cartes().length, 3);
    assert.equal(p.appels.filter((a) => /favorites/.test(a.chemin) && a.methode !== 'GET').length, 0);
});

test('tout sélectionner puis retirer : la question dit que c’est TOUTE la bibliothèque', async (t) => {
    const p = await ouvrir(t, 3, { '*': (c, chemin) => (/favorites/.test(chemin) ? { ok: true } : { statut: 404 }) });
    await p.attendre(() => p.cartes().length === 3, 'trois cartes');
    p.$('#btnLibSelect').click(); p.$('#bulkAll').click(); p.$('[data-lot="retirer"]').click();
    await p.attendre(() => p.$('.mh-modal'), 'la boîte de confirmation');
    assert.match(p.texte('.mh-modal'), /TOUTE ta bibliothèque \(3 séries/);
    await p.repondre('ok');
    await p.attendre(() => p.gardees().length === 0, 'la copie vidée, puisque c’est demandé');
});

test('ancien serveur sans retrait groupé : une série en échec reste affichée', async (t) => {
    const p = await ouvrir(t, 3, { 'DELETE /me/favorites/m1': { ok: true }, 'DELETE /me/favorites/m2': { statut: 500 } });
    await p.attendre(() => p.cartes().length === 3, 'trois cartes');
    await p.choisir('m1', 'm2');
    p.$('[data-lot="retirer"]').click();
    await p.repondre('ok');
    await p.attendre(() => p.cartes().length === 2, 'une seule série partie');
    assert.deepEqual(p.cartes().sort(), ['m2', 'm3']);
    assert.match(p.texte('body'), /1 série retirée — 1 en échec/);
});

test('retrait refusé par le serveur : rien ne disparaît', async (t) => {
    const p = await ouvrir(t, 3, { '*': (c, chemin) => (/favorites/.test(chemin) ? { statut: 500, corps: { error: 'base en panne' } } : { statut: 404 }) });
    await p.attendre(() => p.cartes().length === 3, 'trois cartes');
    await p.choisir('m1');
    p.$('[data-lot="retirer"]').click();
    await p.repondre('ok');
    await p.attendre(() => p.envois('POST', '/me/favorites').concat(p.envois('DELETE', '/me/favorites')).length, 'la demande de retrait');
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(p.cartes().length, 3);
    assert.equal(p.gardees().length, 3);
    assert.equal(p.envois('DELETE', '/me/favorites').length, 0, 'un refus n’est pas contourné série par série');
});

test('mettre à jour : le bouton se libère, même quand la vérification échoue', async (t) => {
    const p = await ouvrir(t, 2, { 'POST /me/updates/scan': { statut: 500, corps: { error: 'panne' } } });
    await p.attendre(() => p.cartes().length === 2, 'deux cartes');
    const b = p.$('#btnLibRefresh');
    const repos = b.textContent.trim();
    b.click();
    assert.equal(b.disabled, true, 'un second clic ne relance pas');
    await p.attendre(() => !b.disabled, 'le bouton libéré');
    assert.equal(b.getAttribute('aria-busy'), null);
    assert.equal(b.textContent.trim(), repos);
});

// ── Retrouver vite : vues, index A→Z, clic droit ──
test('enregistrer une vue, la retrouver, la supprimer et annuler', async (t) => {
    const p = await ouvrir(t, 3, { 'PUT /me/settings': {} });
    await p.attendre(() => p.cartes().length === 3, 'trois cartes');
    const tri = p.$('#libSort'); tri.value = 'title'; tri.dispatchEvent(new p.w.Event('change', { bubbles: true }));
    assert.equal(p.$('#libVues').hidden, true, 'rien tant qu’il n’y en a pas');
    p.$('#btnLibVue').click();
    (await p.attendre(() => p.$('.mh-modal input'), 'le nom')).value = 'Par <titre>';
    await p.repondre('ok');
    const puce = await p.attendre(() => p.$('#libVues [data-vue]'), 'la vue');
    assert.equal(puce.textContent, 'Par <titre>');
    assert.ok(puce.classList.contains('on'), 'c’est la vue affichée');
    assert.deepEqual(JSON.parse(JSON.parse(p.w.localStorage.getItem('mh_prefs')).lib_vues), [{ nom: 'Par <titre>', q: 'tri=title', cat: '__all' }]);
    assert.equal(p.envois('PUT', '/me/settings').length > 0, true, 'elle suit le compte');
    p.$('[data-vue-x]').click();
    assert.equal(p.$('#libVues').hidden, true);
    (await p.attendre(() => p.$('.undo-bar button'), 'annuler')).click();
    await p.attendre(() => p.$('#libVues [data-vue]'), 'la vue revenue');
});

test('index A→Z : seulement trié par titre, et il atteint une carte pas encore rendue', async (t) => {
    const favs = Array.from({ length: 130 }, (_, i) => ({ mangaId: `m${i}`, title: `${String.fromCharCode(65 + Math.floor(i / 5))}itre ${i}`, source: 'mangadex', status: 'reading', cover: '' }));
    favs.push({ mangaId: 'z', title: 'Éden', source: 'mangadex', status: 'reading', cover: '' });
    const p = await ouvrir(t, 0, { 'GET /me/favorites': favs });
    await p.attendre(() => p.cartes().length > 10, 'les cartes');
    assert.equal(p.$('#libIndex').hidden, true);
    const tri = p.$('#libSort'); tri.value = 'title'; tri.dispatchEvent(new p.w.Event('change', { bubbles: true }));
    assert.equal(p.$('#libIndex').hidden, false);
    assert.equal(p.$('#libIndex').textContent.trim(), 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'É se range avec E');
    p.$('#libIndex [data-lettre="Z"]').click();
    assert.equal(p.w.document.activeElement.dataset.mangaId, 'm125');
});

test('clic droit sur une carte : le menu ; Maj rend celui du navigateur', async (t) => {
    const p = await ouvrir(t, 2);
    await p.attendre(() => p.cartes().length === 2, 'deux cartes');
    const droit = (shiftKey) => { const e = new p.w.MouseEvent('contextmenu', { bubbles: true, cancelable: true, shiftKey }); p.$('#libGrid .lib2-card').dispatchEvent(e); return e.defaultPrevented; };
    assert.equal(droit(true), false);
    assert.equal(p.$('.mh-contexte'), null);
    assert.equal(droit(false), true);
    await p.attendre(() => p.$('.mh-contexte'), 'le menu');
    assert.match(p.texte('.mh-contexte'), /Ouvrir la série.*nouvel onglet.*Ranger dans une catégorie/s);
});

test('400 séries : seules celles proches de l’écran sont posées, un rafraîchissement garde leurs éléments', async (t) => {
    const p = await ouvrir(t, 400);
    await p.attendre(() => p.$('#libGrid.gf'), 'la grille des grandes bibliothèques');
    const avant = [...p.w.document.querySelectorAll('#libGrid .lib2-card')];
    assert.ok(avant.length > 2 && avant.length < 100, `${avant.length} cartes posées`);
    assert.ok(parseFloat(p.$('#libGrid .gf-cale').style.height) > 50000, 'la cale tient la place des autres');
    p.$('#libSearch').dispatchEvent(new p.w.Event('input', { bubbles: true }));   // même recherche : même liste
    await new Promise((r) => setTimeout(r, 400));
    assert.deepEqual([...p.w.document.querySelectorAll('#libGrid .lib2-card')].map((c, i) => c === avant[i]), avant.map(() => true));
    // Une recherche étroite repasse à la grille simple, et en revient.
    const chercher = (q) => { p.$('#libSearch').value = q; p.$('#libSearch').dispatchEvent(new p.w.Event('input', { bubbles: true })); };
    chercher('Série 39');
    await p.attendre(() => p.cartes().length === 11 && !p.$('.gf-cale'), 'les onze séries 39');
    chercher('');
    await p.attendre(() => p.$('#libGrid.gf') && p.cartes()[0] === 'm1', 'la grande grille');
});

test('grande bibliothèque : si son script ne vient pas, toutes les cartes se posent quand même', async (t) => {
    const p = await ouvrir(t, 340);
    p.w.MH.charger = () => Promise.reject(new Error('hors ligne'));
    delete p.w.MH.grilleFenetre;
    const tri = p.$('#libSort'); tri.value = 'title'; tri.dispatchEvent(new p.w.Event('change', { bubbles: true }));
    await p.attendre(() => p.cartes().length === 340, 'les 340 cartes');
});
