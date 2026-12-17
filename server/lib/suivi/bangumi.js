// lib/suivi/bangumi.js — Bangumi (API v0, jeton personnel).
// Le jeton se crée sur https://next.bgm.tv/demo/access-token ; aucune
// application à enregistrer. Bangumi range les mangas parmi les livres (type 1).
'use strict';
const C = require('./commun');
const BASE = 'https://api.bgm.tv';
const NOM = 'Bangumi';
// Collections : 1 envie, 2 terminé, 3 en cours, 4 en pause, 5 abandonné.
const TYPES = { 1: 'planned', 2: 'completed', 3: 'reading', 4: 'paused', 5: 'dropped' };
const VERS = C.inverser(TYPES);

const req = (o, s) => C.requete({ ...o, url: BASE + o.url, entetes: s ? { Authorization: 'Bearer ' + s.jeton } : {} }, NOM);
const entree = (c) => ({
    statut: C.traduire(TYPES, c.type, 'reading'), chapitre: C.entier(c.ep_status), volume: C.entier(c.vol_status),
    note: c.rate ? C.nombre(c.rate) : null, debut: null, fin: null, relectures: null,
});

module.exports = {
    id: 'bangumi', nom: NOM, site: 'https://bgm.tv',
    connexion: 'jeton', aideJeton: 'https://next.bgm.tv/demo/access-token',
    capacites: ['statut', 'chapitre', 'volume', 'note'],
    async connecter({ jeton }) {
        if (!jeton) throw new C.ErreurSuivi('ENTREE', 'Colle le jeton créé sur Bangumi.');
        const moi = await C.requete({ url: BASE + '/v0/me', entetes: { Authorization: 'Bearer ' + jeton }, auth: false }, NOM);
        if (!moi || !moi.username) throw new C.ErreurSuivi('IDENTIFIANTS', 'Bangumi n’a pas reconnu ce jeton.');
        return { jeton, compte: { id: String(moi.username), nom: moi.nickname || moi.username } };
    },
    async chercher(titre) {
        const r = await req({ methode: 'POST', url: '/v0/search/subjects', params: { limit: 10 }, corps: { keyword: titre, filter: { type: [1] } } });
        return ((r && r.data) || []).map(x => ({
            id: String(x.id), titre: x.name_cn || x.name || '', annee: x.date ? Number(String(x.date).slice(0, 4)) : null,
            url: `https://bgm.tv/subject/${x.id}`, couverture: (x.images && (x.images.small || x.images.common)) || null,
        }));
    },
    async lire(s, id) {
        const c = await req({ url: `/v0/users/${encodeURIComponent(s.compte.id)}/collections/${encodeURIComponent(id)}`, absentNul: true }, s);
        return c ? entree(c) : null;
    },
    async ecrire(s, id, e) {
        const avant = await this.lire(s, id);
        const corps = {};
        if (e.statut !== undefined || !avant) corps.type = Number(VERS[e.statut || 'reading']);
        if (e.note !== undefined) corps.rate = e.note == null ? 0 : Math.round(e.note);
        if (Object.keys(corps).length) await req({ methode: avant ? 'PATCH' : 'POST', url: `/v0/users/-/collections/${encodeURIComponent(id)}`, corps }, s);
        const prog = {};
        if (e.chapitre !== undefined) prog.ep_status = e.chapitre ?? 0;
        if (e.volume !== undefined) prog.vol_status = e.volume ?? 0;
        if (Object.keys(prog).length) await req({ methode: 'PATCH', url: `/v0/users/-/collections/${encodeURIComponent(id)}`, corps: prog }, s);
    },
    async liste(s) {
        const tout = [];
        for (let offset = 0; offset < 5000; offset += 100) {
            const r = await req({ url: `/v0/users/${encodeURIComponent(s.compte.id)}/collections`, params: { subject_type: 1, limit: 100, offset } }, s);
            const l = (r && r.data) || [];
            for (const c of l) tout.push({ id: String(c.subject_id), titre: (c.subject && (c.subject.name_cn || c.subject.name)) || '', entree: entree(c) });
            if (l.length < 100) break;
        }
        return tout;
    },
    TYPES,
};
