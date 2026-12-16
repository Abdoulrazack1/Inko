// lib/suivi/shikimori.js — Shikimori (OAuth 2, application du hub).
// L'administrateur enregistre une application sur Shikimori et saisit son
// identifiant et son secret dans Paramètres. Notes sur 10 ; pas de dates.
'use strict';
const C = require('./commun');
const SITE = 'https://shikimori.io';
const NOM = 'Shikimori';
const STATUTS = { watching: 'reading', rewatching: 'reading', completed: 'completed', planned: 'planned', on_hold: 'paused', dropped: 'dropped' };
const VERS = { reading: 'watching', completed: 'completed', planned: 'planned', paused: 'on_hold', dropped: 'dropped' };

const req = (o, s) => C.requete({ ...o, url: SITE + o.url, entetes: s ? { Authorization: 'Bearer ' + s.jeton } : {} }, NOM);
const entree = (r) => ({
    statut: C.traduire(STATUTS, r.status, 'reading'), chapitre: C.entier(r.chapters), volume: C.entier(r.volumes),
    note: r.score ? C.nombre(r.score) : null, debut: null, fin: null, relectures: C.entier(r.rewatches),
});
function jetons(r) {
    if (!r || !r.access_token) throw new C.ErreurSuivi('IDENTIFIANTS', 'Shikimori n’a pas accordé l’accès.');
    return { jeton: r.access_token, rafraichir: r.refresh_token || null, expire: r.expires_in ? Date.now() + r.expires_in * 1000 : null };
}

module.exports = {
    id: 'shikimori', nom: NOM, site: SITE,
    connexion: 'oauth', pkce: false,
    capacites: ['statut', 'chapitre', 'volume', 'note', 'relectures'],
    autoriser({ client, etat, redirection }) {
        const q = new URLSearchParams({ client_id: client.id, redirect_uri: redirection, response_type: 'code', scope: 'user_rates', state: etat });
        return `${SITE}/oauth/authorize?${q}`;
    },
    async connecter({ code, redirection, client }) {
        const t = jetons(await C.requete({ methode: 'POST', url: `${SITE}/oauth/token`, auth: false, corps: {
            grant_type: 'authorization_code', client_id: client.id, client_secret: client.secret, code, redirect_uri: redirection,
        } }, NOM));
        const moi = await req({ url: '/api/users/whoami' }, t);
        if (!moi || !moi.id) throw new C.ErreurSuivi('IDENTIFIANTS', 'Shikimori n’a pas rendu de compte.');
        return { ...t, compte: { id: String(moi.id), nom: moi.nickname || NOM } };
    },
    async rafraichir(s, { client }) {
        if (!s.rafraichir) throw new C.ErreurSuivi('RECONNECTER', 'Shikimori ne reconnaît plus la connexion : reconnecte le compte.', 409);
        return jetons(await C.requete({ methode: 'POST', url: `${SITE}/oauth/token`, auth: false, corps: {
            grant_type: 'refresh_token', client_id: client.id, client_secret: client.secret, refresh_token: s.rafraichir,
        } }, NOM));
    },
    async chercher(titre) {
        const r = await req({ url: '/api/mangas', params: { search: titre, limit: 10 } });
        return (Array.isArray(r) ? r : []).map(x => ({
            id: String(x.id), titre: x.name || x.russian || '', annee: x.aired_on ? Number(String(x.aired_on).slice(0, 4)) : null,
            url: x.url ? SITE + x.url : null, couverture: x.image && x.image.preview ? SITE + x.image.preview : null,
        }));
    },
    async _brute(s, id) {
        const r = await req({ url: '/api/v2/user_rates', params: { user_id: s.compte.id, target_id: id, target_type: 'Manga' } }, s);
        return (Array.isArray(r) && r[0]) || null;
    },
    async lire(s, id) { const r = await this._brute(s, id); return r ? entree(r) : null; },
    async ecrire(s, id, e) {
        const u = {};
        if (e.statut !== undefined) u.status = VERS[e.statut];
        if (e.chapitre !== undefined) u.chapters = e.chapitre ?? 0;
        if (e.volume !== undefined) u.volumes = e.volume ?? 0;
        if (e.note !== undefined) u.score = e.note == null ? 0 : Math.round(e.note);
        if (e.relectures !== undefined) u.rewatches = e.relectures ?? 0;
        const r = await this._brute(s, id);
        if (r) await req({ methode: 'PATCH', url: `/api/v2/user_rates/${encodeURIComponent(r.id)}`, corps: { user_rate: u } }, s);
        else await req({ methode: 'POST', url: '/api/v2/user_rates', corps: { user_rate: { status: 'watching', ...u, user_id: Number(s.compte.id), target_id: Number(id), target_type: 'Manga' } } }, s);
    },
    async liste(s) {
        const r = await req({ url: '/api/v2/user_rates', params: { user_id: s.compte.id, target_type: 'Manga' } }, s);
        const lignes = Array.isArray(r) ? r : [];
        // Les taux ne portent pas le titre : la liste des mangas du compte le donne.
        const titres = {};
        for (let page = 1; page <= 20; page++) {
            const m = await req({ url: `/api/users/${encodeURIComponent(s.compte.id)}/manga_rates`, params: { limit: 5000, page } }, s).catch(() => []);
            for (const x of Array.isArray(m) ? m : []) if (x.manga) titres[x.manga.id] = x.manga.name;
            if (!Array.isArray(m) || m.length < 5000) break;
        }
        return lignes.map(x => ({ id: String(x.target_id), titre: titres[x.target_id] || '', entree: entree(x) }));
    },
    STATUTS,
};
