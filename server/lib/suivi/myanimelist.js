// lib/suivi/myanimelist.js — MyAnimeList (API v2, OAuth 2 avec PKCE).
// Pas de clé commune : l'administrateur du hub crée une application MAL
// (gratuite) et en saisit l'identifiant client. Voir docs/guides/aide.md.
'use strict';
const C = require('./commun');
const API = 'https://api.myanimelist.net/v2';
const OAUTH = 'https://myanimelist.net/v1/oauth2';
const NOM = 'MyAnimeList';
const STATUTS = { reading: 'reading', completed: 'completed', plan_to_read: 'planned', on_hold: 'paused', dropped: 'dropped' };
const VERS = C.inverser(STATUTS);
const CHAMPS = 'status,num_chapters_read,num_volumes_read,score,start_date,finish_date,num_times_reread,is_rereading';

const req = (o, s) => C.requete({ ...o, url: API + o.url, entetes: s ? { Authorization: 'Bearer ' + s.jeton } : (o.client ? { 'X-MAL-CLIENT-ID': o.client } : {}) }, NOM);
const formulaire = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)]));
const entree = (l) => ({
    statut: C.traduire(STATUTS, l.status, 'reading'), chapitre: C.entier(l.num_chapters_read), volume: C.entier(l.num_volumes_read),
    note: l.score ? C.nombre(l.score) : null, debut: C.jour(l.start_date), fin: C.jour(l.finish_date), relectures: C.entier(l.num_times_reread),
});
function jetons(r) {
    if (!r || !r.access_token) throw new C.ErreurSuivi('IDENTIFIANTS', 'MyAnimeList n’a pas accordé l’accès.');
    return { jeton: r.access_token, rafraichir: r.refresh_token || null, expire: r.expires_in ? Date.now() + r.expires_in * 1000 : null };
}
const POST_FORM = { 'Content-Type': 'application/x-www-form-urlencoded' };

module.exports = {
    id: 'myanimelist', nom: NOM, site: 'https://myanimelist.net',
    connexion: 'oauth', pkce: true, secretFacultatif: true,
    capacites: ['statut', 'chapitre', 'volume', 'note', 'debut', 'fin', 'relectures'],
    autoriser({ client, etat, defi, redirection }) {
        const q = new URLSearchParams({ response_type: 'code', client_id: client.id, state: etat, code_challenge: defi, code_challenge_method: 'plain', redirect_uri: redirection });
        return `${OAUTH}/authorize?${q}`;
    },
    async connecter({ code, verificateur, redirection, client }) {
        const t = jetons(await C.requete({ methode: 'POST', url: `${OAUTH}/token`, auth: false, entetes: POST_FORM, corps: formulaire({
            client_id: client.id, client_secret: client.secret || undefined, grant_type: 'authorization_code', code, code_verifier: verificateur, redirect_uri: redirection,
        }) }, NOM));
        const moi = await req({ url: '/users/@me' }, t);
        return { ...t, compte: { id: String(moi && moi.id || ''), nom: (moi && moi.name) || NOM } };
    },
    async rafraichir(s, { client }) {
        if (!s.rafraichir) throw new C.ErreurSuivi('RECONNECTER', 'MyAnimeList ne reconnaît plus la connexion : reconnecte le compte.', 409);
        return jetons(await C.requete({ methode: 'POST', url: `${OAUTH}/token`, auth: false, entetes: POST_FORM, corps: formulaire({
            client_id: client.id, client_secret: client.secret || undefined, grant_type: 'refresh_token', refresh_token: s.rafraichir,
        }) }, NOM));
    },
    async chercher(titre, s) {
        const r = await req({ url: '/manga', params: { q: titre.slice(0, 64), limit: 10, fields: 'start_date' } }, s);
        return ((r && r.data) || []).map(x => x.node).filter(Boolean).map(x => ({
            id: String(x.id), titre: x.title, annee: x.start_date ? Number(String(x.start_date).slice(0, 4)) : null,
            url: `https://myanimelist.net/manga/${x.id}`, couverture: (x.main_picture && x.main_picture.medium) || null,
        }));
    },
    async lire(s, id) {
        const r = await req({ url: `/manga/${encodeURIComponent(id)}`, params: { fields: 'my_list_status' }, absentNul: true }, s);
        return r && r.my_list_status ? entree(r.my_list_status) : null;
    },
    async ecrire(s, id, e) {
        const f = {};
        if (e.statut !== undefined) f.status = VERS[e.statut];
        if (e.chapitre !== undefined) f.num_chapters_read = e.chapitre ?? 0;
        if (e.volume !== undefined) f.num_volumes_read = e.volume ?? 0;
        if (e.note !== undefined) f.score = e.note == null ? 0 : Math.round(e.note);
        if (e.debut !== undefined) f.start_date = e.debut || '';
        if (e.fin !== undefined) f.finish_date = e.fin || '';
        if (e.relectures !== undefined) f.num_times_reread = e.relectures ?? 0;
        await req({ methode: 'PATCH', url: `/manga/${encodeURIComponent(id)}/my_list_status`, entetes: POST_FORM, corps: formulaire(f) }, s);
    },
    async liste(s) {
        const tout = [];
        let offset = 0;
        for (let i = 0; i < 20; i++) {
            const r = await req({ url: '/users/@me/mangalist', params: { fields: 'list_status', limit: 1000, offset, nsfw: true } }, s);
            const l = (r && r.data) || [];
            for (const x of l) if (x.node) tout.push({ id: String(x.node.id), titre: x.node.title, entree: entree(x.list_status || {}) });
            if (!(r && r.paging && r.paging.next)) break;
            offset += l.length;
        }
        return tout;
    },
    STATUTS,
};
