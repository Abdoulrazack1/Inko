// lib/suivi/kitsu.js — Kitsu (JSON:API, connexion par mot de passe OAuth).
// Kitsu publie lui-même l'identifiant client de ses applications : aucune clé
// à demander. Le mot de passe ouvre la session ; le jeton se rafraîchit.
'use strict';
const C = require('./commun');
const BASE = 'https://kitsu.app/api/edge';
const JETON = 'https://kitsu.app/api/oauth/token';
const NOM = 'Kitsu';
// Valeurs PUBLIQUES, données par la documentation de Kitsu à toute
// application : elles n'ouvrent rien sans l'identifiant et le mot de passe de
// la personne. D'où l'exception pour l'analyse de secrets.
const CLIENT = {
    id: 'dd031b32d2f56c990b1425efe6c42ad847e7fe3ab46bf1299f05ecd856bdb7dd', // gitleaks:allow
    secret: '54d7307928f63414defd96399fc31ba847961ceaecef3a5fd93144e960c0e151', // gitleaks:allow
};
const STATUTS = { current: 'reading', completed: 'completed', planned: 'planned', on_hold: 'paused', dropped: 'dropped' };
const VERS = C.inverser(STATUTS);
const JSONAPI = { 'Content-Type': 'application/vnd.api+json', Accept: 'application/vnd.api+json' };

const req = (o, s) => C.requete({ ...o, url: BASE + o.url, entetes: { ...JSONAPI, ...(s ? { Authorization: 'Bearer ' + s.jeton } : {}) } }, NOM);

function jetons(r) {
    if (!r || !r.access_token) throw new C.ErreurSuivi('IDENTIFIANTS', 'Kitsu a refusé ces identifiants.');
    return { jeton: r.access_token, rafraichir: r.refresh_token || null, expire: r.expires_in ? Date.now() + r.expires_in * 1000 : null };
}
const entree = (a) => ({
    statut: C.traduire(STATUTS, a.status, 'reading'),
    chapitre: C.entier(a.progress), volume: C.entier(a.volumesOwned),
    note: C.depuisEchelle(a.ratingTwenty, 20), debut: C.jour(a.startedAt), fin: C.jour(a.finishedAt),
    relectures: C.entier(a.reconsumeCount),
});

module.exports = {
    id: 'kitsu', nom: NOM, site: 'https://kitsu.app',
    connexion: 'motdepasse',
    capacites: ['statut', 'chapitre', 'volume', 'note', 'debut', 'fin', 'relectures'],
    async connecter({ identifiant, motDePasse }) {
        if (!identifiant || !motDePasse) throw new C.ErreurSuivi('ENTREE', 'Adresse e-mail et mot de passe Kitsu requis.');
        const t = jetons(await C.requete({ methode: 'POST', url: JETON, auth: false, corps: {
            grant_type: 'password', username: identifiant, password: motDePasse, client_id: CLIENT.id, client_secret: CLIENT.secret,
        } }, NOM));
        const moi = await req({ url: '/users', params: { 'filter[self]': 'true' } }, t);
        const u = moi && moi.data && moi.data[0];
        if (!u) throw new C.ErreurSuivi('IDENTIFIANTS', 'Kitsu n’a pas rendu de compte.');
        return { ...t, compte: { id: String(u.id), nom: (u.attributes && (u.attributes.name || u.attributes.slug)) || identifiant } };
    },
    async rafraichir(s) {
        if (!s.rafraichir) throw new C.ErreurSuivi('RECONNECTER', 'Kitsu ne reconnaît plus la connexion : reconnecte le compte.', 409);
        return jetons(await C.requete({ methode: 'POST', url: JETON, auth: false, corps: {
            grant_type: 'refresh_token', refresh_token: s.rafraichir, client_id: CLIENT.id, client_secret: CLIENT.secret,
        } }, NOM));
    },
    async chercher(titre) {
        const r = await req({ url: '/manga', params: { 'filter[text]': titre, 'page[limit]': 10 } });
        return ((r && r.data) || []).map(x => ({
            id: String(x.id), titre: (x.attributes && (x.attributes.canonicalTitle || (x.attributes.titles && x.attributes.titles.en))) || '',
            annee: x.attributes && x.attributes.startDate ? Number(String(x.attributes.startDate).slice(0, 4)) : null,
            url: x.attributes && x.attributes.slug ? `https://kitsu.app/manga/${x.attributes.slug}` : null,
            couverture: (x.attributes && x.attributes.posterImage && x.attributes.posterImage.small) || null,
        }));
    },
    async _brute(s, id) {
        const r = await req({ url: '/library-entries', params: { 'filter[userId]': s.compte.id, 'filter[mangaId]': id, 'filter[kind]': 'manga' } }, s);
        return (r && r.data && r.data[0]) || null;
    },
    async lire(s, id) {
        const x = await this._brute(s, id);
        return x ? entree(x.attributes || {}) : null;
    },
    async ecrire(s, id, e) {
        const x = await this._brute(s, id);
        const a = {};
        if (e.statut !== undefined) a.status = VERS[e.statut];
        if (e.chapitre !== undefined) a.progress = e.chapitre ?? 0;
        if (e.volume !== undefined) a.volumesOwned = e.volume ?? 0;
        if (e.note !== undefined) a.ratingTwenty = C.versEchelle(e.note, 20) && Math.max(2, C.versEchelle(e.note, 20));
        if (e.debut !== undefined) a.startedAt = e.debut ? e.debut + 'T00:00:00.000Z' : null;
        if (e.fin !== undefined) a.finishedAt = e.fin ? e.fin + 'T00:00:00.000Z' : null;
        if (e.relectures !== undefined) a.reconsumeCount = e.relectures ?? 0;
        if (x) {
            await req({ methode: 'PATCH', url: `/library-entries/${encodeURIComponent(x.id)}`, corps: { data: { id: x.id, type: 'libraryEntries', attributes: a } } }, s);
        } else {
            if (!a.status) a.status = 'current';
            await req({ methode: 'POST', url: '/library-entries', corps: { data: { type: 'libraryEntries', attributes: a, relationships: {
                user: { data: { type: 'users', id: s.compte.id } }, media: { data: { type: 'manga', id: String(id) } },
            } } } }, s);
        }
    },
    async liste(s) {
        const tout = [];
        let url = '/library-entries';
        let params = { 'filter[userId]': s.compte.id, 'filter[kind]': 'manga', include: 'manga', 'page[limit]': 500 };
        for (let i = 0; i < 40 && url; i++) {
            const r = await req({ url, params }, s);
            const titres = Object.fromEntries(((r && r.included) || []).map(m => [m.id, m.attributes && m.attributes.canonicalTitle]));
            for (const x of (r && r.data) || []) {
                const mid = x.relationships && x.relationships.manga && x.relationships.manga.data && x.relationships.manga.data.id;
                if (mid) tout.push({ id: String(mid), titre: titres[mid] || '', entree: entree(x.attributes || {}) });
            }
            const suivant = r && r.links && r.links.next;
            url = suivant && suivant.startsWith(BASE) ? suivant.slice(BASE.length) : null;
            params = undefined;
        }
        return tout;
    },
    STATUTS,
};
