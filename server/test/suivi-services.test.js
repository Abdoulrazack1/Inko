// SUI-01 / SUI-02 : chaque service de suivi parle la même langue qu'Inko.
// Aucun appel réseau : les réponses des services sont simulées.
'use strict';
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const C = require('../lib/suivi/commun');

let appels = [];
function simuler(reponses) {
    appels = [];
    C.requete.http = async (o) => {
        appels.push(o);
        const cle = `${o.method} ${o.url}`;
        const r = typeof reponses === 'function' ? reponses(o) : (reponses[cle] ?? reponses[o.url]);
        if (r === undefined) return { status: 404, data: {} };
        return r && typeof r.status === 'number' && 'data' in r ? r : { status: 200, data: r };
    };
}
afterEach(() => { delete C.requete.http; });

test('les conversions : notes, dates, entrées venues d’Inko', () => {
    assert.equal(C.versEchelle(7.5, 20), 15);
    assert.equal(C.versEchelle(0, 100), null);
    assert.equal(C.depuisEchelle(85, 100), 8.5);
    assert.equal(C.jour('2026-03-04T10:00:00Z'), '2026-03-04');
    assert.equal(C.jour({ year: 2025, month: 2, day: 9 }), '2025-02-09');
    assert.deepEqual(C.entreeValide({ statut: 'reading', chapitre: '12', note: 14, debut: '', inconnu: 1 }), { statut: 'reading', chapitre: 12, note: 10, debut: null });
    assert.throws(() => C.entreeValide({ statut: 'lu' }), /Statut inconnu/);
});

test('une réponse 401 demande de reconnecter ; un 5xx est une panne du service, dite comme telle', async () => {
    simuler({ 'GET https://x/a': { status: 401, data: {} }, 'GET https://x/b': { status: 503, data: {} } });
    await assert.rejects(C.requete({ url: 'https://x/a' }, 'Kitsu'), (e) => e.code === 'RECONNECTER' && e.status === 409);
    await assert.rejects(C.requete({ url: 'https://x/b' }, 'Kitsu'), (e) => e.code === 'DISTANT' && e.upstream === true);
    C.requete.http = async () => { throw new Error('ECONNRESET'); };
    await assert.rejects(C.requete({ url: 'https://x/c' }, 'Kitsu'), /injoignable/);
    assert.match(C.AGENT, /^Inko\/\d/);
});

test('MangaUpdates : connexion, lecture et écriture dans la bonne liste', async () => {
    const MU = require('../lib/suivi/mangaupdates');
    simuler({
        'PUT https://api.mangaupdates.com/v1/account/login': { context: { session_token: 'tok', uid: 42 } },
        'GET https://api.mangaupdates.com/v1/lists/series/77': { list_id: 4, status: { chapter: 30, volume: 3 } },
        'GET https://api.mangaupdates.com/v1/series/77/rating': { rating: 8.5 },
        'POST https://api.mangaupdates.com/v1/lists/series/update': {},
        'PUT https://api.mangaupdates.com/v1/series/77/rating': {},
    });
    const s = await MU.connecter({ identifiant: 'lina', motDePasse: 'x' });
    assert.deepEqual(s, { jeton: 'tok', compte: { id: '42', nom: 'lina' } });
    assert.deepEqual(await MU.lire(s, '77'), { statut: 'paused', chapitre: 30, volume: 3, note: 8.5, debut: null, fin: null, relectures: null });
    await MU.ecrire(s, '77', { statut: 'completed', chapitre: 31, note: 9 });
    const maj = appels.find((a) => a.url.endsWith('/lists/series/update'));
    assert.deepEqual(maj.data, [{ series: { id: 77 }, list_id: 2, status: { chapter: 31, volume: 3 } }]);
    assert.equal(maj.headers.Authorization, 'Bearer tok');
    assert.deepEqual(appels.find((a) => a.method === 'PUT' && a.url.endsWith('/rating')).data, { rating: 9 });
});

test('Kitsu : note sur 20, dates et relectures ; création quand la série n’est pas encore suivie', async () => {
    const K = require('../lib/suivi/kitsu');
    simuler((o) => {
        if (o.url.endsWith('/oauth/token')) return { access_token: 'a', refresh_token: 'r', expires_in: 3600 };
        if (o.url.endsWith('/users')) return { data: [{ id: '9', attributes: { name: 'Lina' } }] };
        if (o.url.endsWith('/library-entries') && o.method === 'GET') return { data: [] };
        if (o.url.endsWith('/library-entries') && o.method === 'POST') return { data: {} };
        return undefined;
    });
    const s = await K.connecter({ identifiant: 'l@x.test', motDePasse: 'x' });
    assert.equal(s.compte.id, '9');
    assert.equal(s.rafraichir, 'r');
    await K.ecrire(s, '55', { statut: 'paused', chapitre: 4, note: 7, debut: '2026-01-02', relectures: 1 });
    const post = appels.find((a) => a.method === 'POST' && a.url.endsWith('/library-entries'));
    assert.equal(post.headers['Content-Type'], 'application/vnd.api+json');
    assert.deepEqual(post.data.data.attributes, { status: 'on_hold', progress: 4, ratingTwenty: 14, startedAt: '2026-01-02T00:00:00.000Z', reconsumeCount: 1 });
    assert.deepEqual(post.data.data.relationships.media.data, { type: 'manga', id: '55' });
});

test('Bangumi : jeton personnel, collection des livres, progression à part', async () => {
    const B = require('../lib/suivi/bangumi');
    simuler((o) => {
        if (o.url.endsWith('/v0/me')) return { username: 'lina', nickname: 'Lina' };
        if (o.url.includes('/v0/users/lina/collections/12')) return { type: 3, ep_status: 5, vol_status: 1, rate: 8 };
        if (o.method === 'PATCH') return {};
        return undefined;
    });
    const s = await B.connecter({ jeton: 'bgm' });
    assert.deepEqual(s.compte, { id: 'lina', nom: 'Lina' });
    assert.deepEqual(await B.lire(s, '12'), { statut: 'reading', chapitre: 5, volume: 1, note: 8, debut: null, fin: null, relectures: null });
    await B.ecrire(s, '12', { statut: 'completed', chapitre: 20 });
    const patchs = appels.filter((a) => a.method === 'PATCH').map((a) => a.data);
    assert.deepEqual(patchs, [{ type: 2 }, { ep_status: 20 }]);
});

test('MangaBaka : jeton « mb- » dans x-api-key, états acceptés à l’écriture, note sur 100', async () => {
    const M = require('../lib/suivi/mangabaka');
    await assert.rejects(M.connecter({ jeton: 'abc' }), /commence par « mb- »/);
    simuler((o) => {
        if (o.url.endsWith('/my/profile')) return { data: { id: 3, username: 'lina' } };
        if (o.url.endsWith('/my/library/8') && o.method === 'GET') return { data: { state: 'on_hold', progress_chapter: 2, rating: 70 } };
        if (o.method === 'PATCH') return {};
        return undefined;
    });
    const s = await M.connecter({ jeton: 'mb-123' });
    assert.equal(appels[0].headers['x-api-key'], 'mb-123');
    assert.equal((await M.lire(s, '8')).statut, 'paused');
    assert.equal((await M.lire(s, '8')).note, 7);
    await M.ecrire(s, '8', { statut: 'planned', note: 9 });
    assert.deepEqual(appels.find((a) => a.method === 'PATCH').data, { state: 'plan_to_read', rating: 90 });
});

test('MyAnimeList : autorisation PKCE, échange du code, écriture en formulaire', async () => {
    const MAL = require('../lib/suivi/myanimelist');
    const url = new URL(MAL.autoriser({ client: { id: 'cid' }, etat: 'e1', defi: 'v'.repeat(64), redirection: 'http://hub.local/suivi-retour.html' }));
    assert.equal(url.origin + url.pathname, 'https://myanimelist.net/v1/oauth2/authorize');
    assert.equal(url.searchParams.get('code_challenge_method'), 'plain');
    assert.equal(url.searchParams.get('code_challenge'), 'v'.repeat(64));
    simuler((o) => {
        if (o.url.endsWith('/oauth2/token')) return { access_token: 'a', refresh_token: 'r', expires_in: 100 };
        if (o.url.endsWith('/users/@me')) return { id: 5, name: 'lina' };
        if (o.url.endsWith('/manga/3') && o.method === 'GET') return { my_list_status: { status: 'plan_to_read', num_chapters_read: 0, score: 0 } };
        if (o.method === 'PATCH') return {};
        return undefined;
    });
    const s = await MAL.connecter({ code: 'c', verificateur: 'v'.repeat(64), redirection: 'http://hub.local/suivi-retour.html', client: { id: 'cid' } });
    const echange = appels[0].data;
    assert.equal(echange.get('code_verifier'), 'v'.repeat(64));
    assert.equal(echange.get('client_secret'), null, 'pas de secret : il n’est pas envoyé');
    assert.equal(s.compte.nom, 'lina');
    assert.equal((await MAL.lire(s, '3')).statut, 'planned');
    await MAL.ecrire(s, '3', { statut: 'reading', chapitre: 12, fin: null });
    const f = appels.find((a) => a.method === 'PATCH').data;
    assert.equal(f.toString(), 'status=reading&num_chapters_read=12&finish_date=');
});

test('Shikimori : application du hub, taux de lecture créés puis modifiés', async () => {
    const SH = require('../lib/suivi/shikimori');
    let existe = false;
    simuler((o) => {
        if (o.url.endsWith('/oauth/token')) return { access_token: 'a', refresh_token: 'r', expires_in: 100 };
        if (o.url.endsWith('/api/users/whoami')) return { id: 11, nickname: 'Lina' };
        if (o.url.endsWith('/api/v2/user_rates') && o.method === 'GET') return existe ? [{ id: 900, status: 'watching', chapters: 3 }] : [];
        if (o.method === 'POST' || o.method === 'PATCH') { existe = true; return {}; }
        return undefined;
    });
    const s = await SH.connecter({ code: 'c', redirection: 'http://hub.local/suivi-retour.html', client: { id: 'cid', secret: 'sec' } });
    await SH.ecrire(s, '70', { statut: 'paused', chapitre: 3 });
    assert.deepEqual(appels.find((a) => a.method === 'POST' && a.url.endsWith('user_rates')).data.user_rate,
        { status: 'on_hold', chapters: 3, user_id: 11, target_id: 70, target_type: 'Manga' });
    await SH.ecrire(s, '70', { chapitre: 4 });
    assert.ok(appels.find((a) => a.method === 'PATCH' && a.url.endsWith('/user_rates/900')));
});

test('le registre : six services, chacun avec la même interface', () => {
    const S = require('../lib/suivi');
    assert.deepEqual(S.ADAPTATEURS.map((a) => a.id), ['myanimelist', 'mangaupdates', 'kitsu', 'shikimori', 'bangumi', 'mangabaka']);
    for (const a of S.ADAPTATEURS) {
        for (const f of ['connecter', 'chercher', 'lire', 'ecrire', 'liste']) assert.equal(typeof a[f], 'function', `${a.id}.${f}`);
        assert.ok(['motdepasse', 'jeton', 'oauth'].includes(a.connexion), a.id);
        assert.ok(a.capacites.includes('statut') && a.capacites.every((c) => C.CHAMPS.includes(c)), a.id);
        if (a.connexion === 'oauth') assert.equal(typeof a.autoriser, 'function', a.id);
    }
});
