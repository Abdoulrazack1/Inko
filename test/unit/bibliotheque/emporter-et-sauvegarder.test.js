// STA-01, PAGE-16, A11-04, SAU-05 : emporter ses données, calmer l'écran, être prévenu.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ouvrirPage } = require('../../helpers/page');

const SESSION = { token: 't', user: { id: 1, username: 'lectrice', role: 'admin' } };
async function ouvrir(t, page, { prefs, routes = {}, user } = {}) {
    const p = await ouvrirPage(page, {
        local: { mh_session: { ...SESSION, user: { ...SESSION.user, ...user } }, mh_source: 'mangadex', ...(prefs ? { mh_prefs: prefs } : {}) },
        routes: {
            'GET /health': { ok: true }, 'GET /auth/me': { user: { ...SESSION.user, ...user } }, 'GET /sources': [{ id: 'mangadex', name: 'MangaDex' }],
            'GET /me/favorites': [], 'GET /me/progress': {}, 'GET /me/read-chapters': {}, 'GET /me/settings': {}, 'GET /me/bookmarks': [],
            'GET /me/events*': [], 'GET /me/stats': { totals: {}, streak: {}, heatmap: {} }, ...routes,
        },
    });
    t.after(p.fermer);
    return p;
}

test('statistiques : une ligne par série, la plus lue d’abord, sans formule exécutable', async (t) => {
    const p = await ouvrir(t, 'stats.html');
    const csv = p.w.MHExports.statsEnCsv(
        [{ mangaId: 'a', title: '=HYPERLINK("x")', source: 's', status: 'reading' }],
        { b: [{ readAt: '2026-02-03T10:00:00Z' }], a: [{ readAt: '2026-03-01T00:00:00Z' }, { readAt: '2026-01-09T00:00:00Z' }] });
    const l = csv.slice(1).split('\r\n');
    assert.equal(csv.charCodeAt(0), 0xFEFF);
    assert.equal(l.length, 3);
    assert.equal(l[1], '"\'=HYPERLINK(""x"")";"s";"reading";"2";"2026-01-09";"2026-03-01"');
    assert.match(l[2], /^"b";/);
    assert.ok(await p.attendre(() => p.$('[data-export="csv"]'), 'le bouton CSV'));
});

test('réglages : l’aller-retour rend l’état, et un fichier ne pose rien d’autre', async (t) => {
    const p = await ouvrir(t, 'parametres.html', { prefs: { theme: 'amoled', readMode: 'double', reader_gris: '1', weeklyGoal: 12, modeInvite: true } });
    const X = p.w.MHExports, f = X.reglages();
    assert.equal(f.reglages.readMode, 'double');
    assert.equal(f.reglages.theme, 'amoled');
    assert.equal('modeInvite' in f.reglages, false, 'prêter l’appareil n’est pas un réglage à emporter');
    const r = X.appliquerReglages({ format: 'inko-reglages', version: 1, reglages: {
        theme: 'light', readMode: 'page', weeklyGoal: 3, modeInvite: true, accent: 'javascript:alert(1)', zoom: { a: 1 }, reader_x: '<img src=x>', inconnu: 1, animations: 'reduites',
    } });
    assert.deepEqual({ ...r.appliques }, { readMode: 'page', weeklyGoal: 3, animations: 'reduites', theme: 'light' });
    assert.deepEqual([...r.refuses].sort(), ['accent', 'inconnu', 'modeInvite', 'reader_x', 'zoom']);
    assert.equal(p.w.document.documentElement.dataset.mouvement, 'reduit', 'appliqué tout de suite');
    assert.ok(X.appliquerReglages({ format: 'inko-apparence' }).erreur);
    assert.ok(X.appliquerReglages(null).erreur);
});

test('animations réduites : posées dès l’ouverture, et le défilement doux devient direct', async (t) => {
    const p = await ouvrir(t, 'parametres.html', { prefs: { animations: 'reduites' } });
    assert.equal(p.w.document.documentElement.dataset.mouvement, 'reduit');
    assert.equal(p.w.MH.mouvementReduit(), true);
    const q = await ouvrir(t, 'parametres.html');
    assert.equal(q.w.document.documentElement.hasAttribute('data-mouvement'), false);
    (await q.attendre(() => q.$('#segAnimations [data-val="reduites"]'), 'le réglage')).click();
    await q.attendre(() => q.w.document.documentElement.dataset.mouvement === 'reduit', 'le choix appliqué');
});

test('sauvegarde trop vieille : l’accueil le dit, le bouton la refait', async (t) => {
    const p = await ouvrir(t, 'accueil.html', { routes: { 'GET /me/backups': { items: [], retard: { jours: 12 } }, 'POST /me/backups': { ok: true, accounts: 1 } } });
    await p.attendre(() => p.$('#homeSauvegarde') && !p.$('#homeSauvegarde').hidden, 'l’alerte');
    assert.match(p.texte('#homeSauvegarde'), /il y a 12 jours/);
    p.$('#homeSauvegarde button').click();
    await p.attendre(() => p.$('#homeSauvegarde').hidden, 'l’alerte partie');
    assert.equal(p.appels.filter((a) => a.methode === 'POST' && a.chemin.startsWith('/me/backups')).length, 1);
});

test('sauvegarde récente, ou compte sans droits : rien à l’accueil', async (t) => {
    const p = await ouvrir(t, 'accueil.html', { routes: { 'GET /me/backups': { items: [], retard: false } } });
    await p.attendre(() => p.appels.some((a) => a.chemin.startsWith('/me/backups')), 'la question posée');
    assert.equal(p.$('#homeSauvegarde').hidden, true);
    const q = await ouvrir(t, 'accueil.html', { user: { role: 'user' } });
    await q.attendre(() => q.appels.some((a) => a.chemin.startsWith('/me/stats')), 'la page chargée');
    assert.equal(q.appels.some((a) => a.chemin.startsWith('/me/backups')), false);
});
