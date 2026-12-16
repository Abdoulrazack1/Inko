// lib/suivi/mangabaka.js — MangaBaka (API v1, jeton personnel « mb-… »).
// Le jeton se crée dans les réglages du compte MangaBaka. Notes sur 100.
'use strict';
const C = require('./commun');
const BASE = 'https://api.mangabaka.org/v1';
const NOM = 'MangaBaka';
const ETATS = { reading: 'reading', rereading: 'reading', completed: 'completed', plan_to_read: 'planned', considering: 'planned', planned: 'planned', paused: 'paused', on_hold: 'paused', dropped: 'dropped' };
// À l'écriture, MangaBaka refuse `planned` et `on_hold` : seulement ceux-ci.
const VERS = { reading: 'reading', completed: 'completed', planned: 'plan_to_read', paused: 'paused', dropped: 'dropped' };

const req = (o, s) => C.requete({ ...o, url: BASE + o.url, entetes: s ? { 'x-api-key': s.jeton } : {} }, NOM);
const donnees = (r) => (r && (r.data !== undefined ? r.data : r)) || null;
const entree = (x) => ({
    statut: C.traduire(ETATS, x.state, 'reading'), chapitre: C.entier(x.progress_chapter), volume: C.entier(x.progress_volume),
    note: C.depuisEchelle(x.rating, 100), debut: C.jour(x.start_date), fin: C.jour(x.finish_date), relectures: C.entier(x.number_of_rereads),
});

module.exports = {
    id: 'mangabaka', nom: NOM, site: 'https://mangabaka.org',
    connexion: 'jeton', aideJeton: 'https://mangabaka.org/settings',
    capacites: ['statut', 'chapitre', 'volume', 'note'],
    async connecter({ jeton }) {
        if (!jeton || !/^mb-/.test(jeton)) throw new C.ErreurSuivi('ENTREE', 'Le jeton MangaBaka commence par « mb- ».');
        const moi = donnees(await C.requete({ url: BASE + '/my/profile', entetes: { 'x-api-key': jeton }, auth: false }, NOM));
        if (!moi) throw new C.ErreurSuivi('IDENTIFIANTS', 'MangaBaka n’a pas reconnu ce jeton.');
        return { jeton, compte: { id: String(moi.id || moi.username || ''), nom: moi.username || moi.name || 'MangaBaka' } };
    },
    async chercher(titre) {
        const r = donnees(await req({ url: '/series/search', params: { q: titre, limit: 10 } }));
        return (Array.isArray(r) ? r : []).map(x => ({
            id: String(x.id), titre: x.title || x.romanized_title || '', annee: x.year || null,
            url: `https://mangabaka.org/${x.id}`, couverture: (x.cover && (x.cover.small || x.cover.raw && x.cover.raw.url)) || null,
        }));
    },
    async lire(s, id) {
        const x = donnees(await req({ url: `/my/library/${encodeURIComponent(id)}`, absentNul: true }, s));
        return x ? entree(x) : null;
    },
    async ecrire(s, id, e) {
        const corps = {};
        if (e.statut !== undefined) corps.state = VERS[e.statut];
        if (e.chapitre !== undefined) corps.progress_chapter = e.chapitre;
        if (e.volume !== undefined) corps.progress_volume = e.volume;
        if (e.note !== undefined) corps.rating = C.versEchelle(e.note, 100);
        const avant = await this.lire(s, id);
        if (!avant && !corps.state) corps.state = 'reading';
        await req({ methode: avant ? 'PATCH' : 'POST', url: `/my/library/${encodeURIComponent(id)}`, corps }, s);
    },
    async liste(s) {
        const tout = [];
        for (let page = 1; page <= 100; page++) {
            const r = await req({ url: '/my/library', params: { page, limit: 100 } }, s);
            for (const x of (donnees(r) || [])) {
                const sid = x.series_id || (x.series && x.series.id);
                if (sid) tout.push({ id: String(sid), titre: (x.series && x.series.title) || '', entree: entree(x) });
            }
            if (!r || !r.pagination || !r.pagination.next) break;
        }
        return tout;
    },
    ETATS,
};
