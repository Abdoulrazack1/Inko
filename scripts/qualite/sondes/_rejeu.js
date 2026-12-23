// _rejeu.js — une source rejouée, pour les sondes dont la machine ne joint pas
// les vrais sites : œuvres, chapitres, planches et texte toujours pareils, servis
// au navigateur à la place des réponses du hub. Le compte, lui, reste le vrai
// (celui du serveur jetable).
'use strict';
const { couverture, planche } = require('../../../test/helpers/couvertures-figees');

const TITRES = ['Le Passeur de lune', 'Kaze no Uta', 'Les Encres du Nord', 'Atelier Yoru', 'Minuit à Kanda', 'Sabre de papier', 'La Librairie des brumes', 'Orchidée noire'];
const chapitres = (roman) => Array.from({ length: 12 }, (_, i) => ({ id: `rejeu-${roman ? 'r' : 'c'}${12 - i}`, chapter: String(12 - i), title: `Chapitre ${12 - i}`, lang: 'fr', publishAt: `2026-11-0${1 + i % 9}T10:00:00Z` }));
const serie = (id, source, i) => ({
    id, source, title: TITRES[i % TITRES.length], cover: `https://couvertures.invalid/${i}.jpg`, author: `Autrice ${i + 1}`, authors: [`Autrice ${i + 1}`],
    description: 'Une histoire de référence, toujours la même.', status: i % 2 ? 'completed' : 'ongoing', tags: ['Aventure', 'Drame'], langs: ['fr', 'en'], year: 2020 + (i % 5), type: 'manga',
});
const liste = (source) => TITRES.map((_, i) => serie(`rejeu-${i}`, source, i));
const TEXTE = Array.from({ length: 40 }, (_, i) => `<p>Paragraphe ${i + 1}. Le vent se leva sur la plaine, et le vieux moulin tourna lentement ses ailes au-dessus des champs. Personne ne parla pendant un long moment.</p>`).join('');

/** Ce que les sondes reçoivent d'`oeuvresReelles` quand aucun site ne répond. */
const oeuvres = () => ({
    manga: { source: 'weebcentral', id: 'rejeu-0', titre: TITRES[0], chapitres: chapitres(false), rejouee: true },
    roman: { source: 'novelfull', id: 'rejeu-2', titre: TITRES[2], chapitres: chapitres(true), rejouee: true },
});

/** La réponse rejouée pour cette adresse, ou null si le hub doit répondre lui-même. */
function reponse(adresse) {
    const u = new URL(adresse), p = u.pathname.replace(/^\/api\/v1\//, '/api/');
    if (p === '/api/img') {
        const vise = u.searchParams.get('url') || u.searchParams.get('u') || '', n = +(/\/(\d+)\.jpg/.exec(vise) || [0, 0])[1];
        return /\.invalid\//.test(vise) ? { contentType: 'image/svg+xml', body: /planches/.test(vise) ? planche(n) : couverture(n) } : null;
    }
    const json = (o) => ({ contentType: 'application/json', body: JSON.stringify(o) });
    if (p === '/api/search-all') return json({ query: u.searchParams.get('q') || '', groups: [{ source: 'weebcentral', sourceName: 'Weeb Central', lang: 'en', items: liste('weebcentral') }] });
    const m = /^\/api\/sources\/([^/]+)\/(mangas|chapters)\/(.+)$/.exec(p);
    if (!m) return null;
    const [, source, quoi, reste] = m;
    if (quoi === 'chapters') {
        if (/\/pages$/.test(reste)) return json({ pages: [1, 2, 3, 4, 5, 6].map((n) => ({ url: `https://planches.invalid/${n}.jpg` })) });
        if (/\/text$/.test(reste)) return json({ title: 'Chapitre 1', content: TEXTE });
        return null;
    }
    if (/^(popular|latest|search|random)$/.test(reste)) return json({ results: liste(source), total: TITRES.length });
    if (reste === 'tags') return json({ results: ['Aventure', 'Drame', 'Comédie'].map((n) => ({ id: n, name: n })) });
    const [id, suite] = reste.split('/'), rang = +(/(\d+)$/.exec(id) || [0, 0])[1];
    if (suite === 'chapters') return json({ results: chapitres(source === 'novelfull'), total: 12 });
    return suite ? null : json(serie(decodeURIComponent(id), source, rang));
}

module.exports = { oeuvres, reponse };
