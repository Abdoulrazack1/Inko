// lib/suivi/mangaupdates.js — MangaUpdates (API v1, identifiant et mot de passe).
// Le mot de passe sert une fois, à ouvrir la session ; seul le jeton est gardé.
'use strict';
const C = require('./commun');
const BASE = 'https://api.mangaupdates.com/v1';
const NOM = 'MangaUpdates';
// Listes standard de MangaUpdates : 0 lecture, 1 envies, 2 terminées, 3 abandonnées, 4 en pause.
const LISTES = { 0: 'reading', 1: 'planned', 2: 'completed', 3: 'dropped', 4: 'paused' };
const VERS_LISTE = C.inverser(LISTES);

const req = (o, s) => C.requete({ ...o, url: BASE + o.url, entetes: s ? { Authorization: 'Bearer ' + s.jeton } : {} }, NOM);

module.exports = {
    id: 'mangaupdates', nom: NOM, site: 'https://www.mangaupdates.com',
    connexion: 'motdepasse',
    capacites: ['statut', 'chapitre', 'volume', 'note'],
    async connecter({ identifiant, motDePasse }) {
        if (!identifiant || !motDePasse) throw new C.ErreurSuivi('ENTREE', 'Identifiant et mot de passe MangaUpdates requis.');
        const r = await req({ methode: 'PUT', url: '/account/login', corps: { username: identifiant, password: motDePasse }, auth: false });
        const ctx = r && r.context;
        if (!ctx || !ctx.session_token) throw new C.ErreurSuivi('IDENTIFIANTS', 'MangaUpdates a refusé ces identifiants.');
        return { jeton: ctx.session_token, compte: { id: String(ctx.uid || ''), nom: identifiant } };
    },
    async chercher(titre) {
        const r = await req({ methode: 'POST', url: '/series/search', corps: { search: titre, perpage: 10 } });
        return ((r && r.results) || []).map(x => x.record).filter(Boolean).map(x => ({
            id: String(x.series_id), titre: x.title, annee: x.year || null, url: x.url || null,
            couverture: (x.image && x.image.url && x.image.url.thumb) || null,
        }));
    },
    async lire(s, id) {
        const r = await req({ url: `/lists/series/${encodeURIComponent(id)}`, absentNul: true }, s);
        if (!r) return null;
        let note = null;
        const n = await req({ url: `/series/${encodeURIComponent(id)}/rating`, absentNul: true }, s).catch(() => null);
        if (n && n.rating != null) note = C.nombre(n.rating);
        return {
            statut: C.traduire(LISTES, r.list_id, 'reading'),
            chapitre: C.entier(r.status && r.status.chapter), volume: C.entier(r.status && r.status.volume),
            note, debut: null, fin: null, relectures: null,
        };
    },
    async ecrire(s, id, e) {
        const avant = await this.lire(s, id);
        const statut = e.statut || (avant && avant.statut) || 'reading';
        const corps = [{
            series: { id: Number(id) }, list_id: Number(VERS_LISTE[statut]),
            status: { chapter: e.chapitre ?? (avant && avant.chapitre) ?? 0, volume: e.volume ?? (avant && avant.volume) ?? 0 },
        }];
        await req({ methode: 'POST', url: avant ? '/lists/series/update' : '/lists/series', corps }, s);
        if (e.note !== undefined) {
            if (e.note == null) await req({ methode: 'DELETE', url: `/series/${encodeURIComponent(id)}/rating`, absentNul: true }, s);
            else await req({ methode: 'PUT', url: `/series/${encodeURIComponent(id)}/rating`, corps: { rating: Math.round(e.note * 10) / 10 } }, s);
        }
    },
    async liste(s) {
        const tout = [];
        for (const lid of Object.keys(LISTES)) {
            for (let page = 1; page <= 20; page++) {
                const r = await req({ methode: 'POST', url: `/lists/${lid}/search`, corps: { page, perpage: 100 } }, s);
                const l = (r && r.results) || [];
                for (const x of l) {
                    const rec = x.record || x;
                    if (!rec.series) continue;
                    tout.push({ id: String(rec.series.id), titre: rec.series.title, entree: {
                        statut: LISTES[lid], chapitre: C.entier(rec.status && rec.status.chapter), volume: C.entier(rec.status && rec.status.volume),
                        note: null, debut: null, fin: null, relectures: null,
                    } });
                }
                if (l.length < 100) break;
            }
        }
        return tout;
    },
    LISTES,
};
