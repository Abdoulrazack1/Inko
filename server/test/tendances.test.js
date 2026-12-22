// DEC-10 : les tendances, AniList simulé.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const T = require('../lib/tendances');
const CP = require('../lib/controle-parental');
const C = require('../lib/suivi/commun');

const media = (id, o = {}) => ({ type: 'MANGA', id, format: 'MANGA', status: 'RELEASING', title: { romaji: 'Série ' + id }, synonyms: [], genres: ['Action'], averageScore: 84,
    startDate: { year: 2026, month: 11, day: 3 }, coverImage: { extraLarge: `https://s4.anilist.co/${id}.jpg` }, ...o });
const lien = (relationType, node) => ({ relationType, node });
const ANIMES = [
    { id: 1, format: 'TV', startDate: { year: 2027, month: 1, day: 4 }, nextAiringEpisode: { episode: 1, airingAt: 1799020800 }, relations: { edges: [
        lien('SEQUEL', { type: 'ANIME', id: 9 }), lien('ADAPTATION', media(20)), lien('SOURCE', media(10, { title: { english: 'Le <i>Bon</i>', romaji: 'Ii' } }))] } },
    { id: 2, format: 'MOVIE', startDate: { year: 2027 }, relations: { edges: [lien('SOURCE', media(10))] } },
    { id: 3, format: 'TV', startDate: {}, relations: { edges: [lien('PREQUEL', { type: 'ANIME', id: 8 })] } },
    { id: 4, format: 'MOVIE', startDate: { year: 2027, month: 2, day: 1 }, relations: { edges: [lien('SOURCE', media(30, { format: 'NOVEL', genres: ['Hentai'], coverImage: { large: 'http://ailleurs/x.jpg' } }))] } },
];

test('l’œuvre d’origine de chaque anime, une seule fois', () => {
    const l = T.adaptations(ANIMES);
    assert.deepEqual(l.map((o) => o.id), [10, 30]);
    assert.deepEqual([l[0].titre, l[0].titres, l[0].note, l[0].debut], ['Le Bon', ['Le Bon', 'Ii'], 8.4, '2026-11-03']);
    assert.deepEqual(l[0].anime, { debut: '2027-01-04', episode: 1, le: '2027-01-04T00:00:00.000Z', film: false });
    assert.deepEqual([l[1].roman, l[1].couverture, l[1].anime.film], [true, null, true]);
});

test('la saison d’une date', () => {
    assert.deepEqual(['2026-12-31', '2027-01-01', '2027-06-30', '2027-10-01'].map((d) => T.saisonDe(new Date(d)).saison), ['FALL', 'WINTER', 'SPRING', 'FALL']);
});

test('une demande par genre, gardée ; une panne n’est pas retenue', async () => {
    const vus = [];
    const service = async (o) => { vus.push(o.corps); return { data: { montent: { media: [media(1)] }, nouvelles: { media: [media(2), media(3, { title: {} })] } } }; };
    const jour = new Date('2026-12-22T10:00:00Z');
    const r = await T.listes('manhwa', jour, service);
    await T.listes('manhwa', jour, service);
    assert.equal(vus.length, 1);
    assert.match(vus[0].query, /countryOfOrigin: "KR", format_not: NOVEL/);
    assert.deepEqual(vus[0].variables, { depuis: 20260625 });
    assert.deepEqual([r.montent.length, r.nouvelles.length], [1, 1], 'une œuvre sans titre est écartée');
    await assert.rejects(T.listes('roman', jour, async () => { throw new C.ErreurSuivi('DISTANT', 'coupé'); }));
    await T.listes('roman', jour, service);
    assert.match(vus[1].query, /format: NOVEL/);
});

test('les routes : saison du jour par défaut, année bornée, panne dite, profil enfant protégé', async (t) => {
    const http = C.requete.http, de = CP.de;
    t.after(() => { C.requete.http = http; CP.de = de; T._cache.clear?.(); });
    CP.de = async () => ({ classification: 'enfant' });
    const demandes = [];
    C.requete.http = async (o) => { demandes.push(o.data.variables); return { status: 200, data: { data: { Page: { media: ANIMES } } } }; };
    const rep = () => ({ c: 200, status(c) { this.c = c; return this; }, json(b) { this.b = b; } });
    const r = rep();
    await T.servirSaison({ query: { saison: 'constructor' }, user: { id: 1 } }, r);
    const ici = T.saisonDe(new Date());
    assert.deepEqual(demandes, [ici]);
    assert.deepEqual([r.b.saison, r.b.oeuvres.map((o) => o.id)], [ici.saison, [10]]);
    const loin = rep();
    await T.servirSaison({ query: { saison: 'FALL', annee: '9999' }, user: { id: 1 } }, loin);
    assert.equal(loin.c, 400);
    C.requete.http = async () => ({ status: 200, data: { errors: [{}] } });
    const panne = rep();
    await T.servir({ query: { genre: 'manga' }, user: { id: 1 } }, panne);
    assert.deepEqual([panne.c, panne.b.code], [502, 'TENDANCES_INDISPONIBLES']);
});
