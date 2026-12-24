// ============================================================
// anilist-seul.test.js — le téléphone sans PC rend ce que rendrait le hub (MBM-07, MBM-08)
// ------------------------------------------------------------
// Les deux côtés reçoivent la même réponse d'AniList, de MangaDex ou de
// MangaUpdates : ce qu'ils en font doit être identique, à la lettre.
// ============================================================
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const T = require('../lib/tendances'), COUV = require('../lib/couvertures-tomes'), ED = require('../lib/edition'), P = require('../lib/parcours');

const CODE = fs.readFileSync(path.join(__dirname, '..', '..', 'web', 'assets', 'js', 'anilist-seul.js'), 'utf8');
/** Un téléphone : `reseau(url, corps)` rend la réponse, ou un nombre pour un refus. */
function telephone(reseau, { natif = true, strict = false } = {}) {
    const demandes = [], reserve = {};
    const jouer = async (url, corps) => { demandes.push({ url, corps }); const r = await reseau(url, corps); return typeof r === 'number' ? { status: r, data: {} } : { status: 200, data: r }; };
    const sessionStorage = new Proxy(reserve, { get: (o, k) => ({ getItem: (c) => o[c] ?? null, setItem: (c, v) => { o[c] = String(v); }, removeItem: (c) => { delete o[c]; } })[k] });
    const window = { MH: { modeStrict: () => strict } };
    if (natif) window.Capacitor = { Plugins: { CapacitorHttp: { request: (o) => jouer(o.url, o.data) } } };
    const fetch = async (url, o = {}) => {
        if (url === 'assets/parcours.json') return { json: async () => P.PARCOURS };
        const r = await jouer(url, o.body && JSON.parse(o.body));
        return { status: r.status, json: async () => r.data };
    };
    vm.runInNewContext(CODE, { window, sessionStorage, fetch, URLSearchParams, AbortController, setTimeout, clearTimeout, console });
    const lire = async (chemin) => { const [p, q] = chemin.split('?'); return JSON.parse(JSON.stringify(await window.InkoAnilistSeul.repondre(p, new URLSearchParams(q)))); };
    return { lire, demandes, brut: window.InkoAnilistSeul };
}
const requete = (reponse) => async ({ url, params, corps }) => (typeof reponse === 'function' ? reponse(url + (params ? '?' + new URLSearchParams(params) : ''), corps) : reponse);

const media = (id, o = {}) => ({ id, isAdult: false, format: 'MANGA', status: 'RELEASING', chapters: null, averageScore: 84, genres: ['Action', 'Drama', 'Mystery', 'Sports'],
    title: { romaji: 'Kaze no <b>Uta</b>', english: 'Song &amp; Wind', native: '風の歌' }, synonyms: ['Song &amp; Wind', ''], startDate: { year: 2026, month: 9, day: 3 },
    coverImage: { extraLarge: 'https://s4.anilist.co/x.jpg', large: null }, ...o });

test('les tendances ont la forme du hub', async () => {
    const data = { montent: { media: [media(1), media(2, { title: {}, synonyms: [] })] }, nouvelles: { media: [media(3, { format: 'NOVEL', status: 'FINISHED', averageScore: 0, coverImage: { large: 'https://ailleurs.test/x.jpg' }, startDate: { year: 2026 } })] } };
    T._cache.clear?.();
    const ici = telephone(() => ({ data }));
    assert.deepEqual(await ici.lire('/tendances?genre=roman'), await T.listes('roman', new Date(), requete({ data })));
    assert.match(ici.demandes[0].corps.query, /format: NOVEL/);
    await ici.lire('/tendances?genre=roman');
    assert.equal(ici.demandes.length, 1, 'une page rouverte ne redemande rien');
    await ici.lire('/tendances?genre=toString');
    assert.doesNotMatch(ici.demandes[1].corps.query, /undefined|function/);
});

test('la saison ne garde que des œuvres à lire', async () => {
    const lien = (relationType, node) => ({ relationType, node: { type: 'MANGA', ...node } });
    const data = { Page: { media: [
        { id: 1, format: 'TV', startDate: { year: 2027, month: 1, day: 4 }, nextAiringEpisode: { episode: 3, airingAt: 1800000000 }, relations: { edges: [lien('ADAPTATION', media(9)), lien('SOURCE', media(8))] } },
        { id: 2, format: 'MOVIE', relations: { edges: [lien('SOURCE', media(8))] } }, { id: 3, relations: { edges: [lien('SIDE_STORY', media(7))] } }, { id: 4 }] } };
    const ici = telephone(() => ({ data }));
    const r = await ici.lire('/tendances/saison?saison=WINTER&annee=2027');
    assert.deepEqual(r.oeuvres, T.adaptations(data.Page.media));
    assert.equal(r.oeuvres.length, 1);
    await assert.rejects(ici.lire('/tendances/saison?saison=WINTER&annee=1900'), /hors du calendrier/);
});

test('illustration et séries proches ne coûtent qu’une demande', async () => {
    const Media = { id: 5, title: { romaji: 'Kaze' }, bannerImage: 'b.jpg', coverImage: { large: 'l.jpg' }, recommendations: { nodes: [
        { mediaRecommendation: { id: 6, isAdult: true, title: { romaji: 'Umi', english: 'Sea' }, coverImage: { large: 'u.jpg' } } }, { mediaRecommendation: null }, { mediaRecommendation: { id: 7, title: {} } }] } };
    const ici = telephone(() => ({ data: { Media } }));
    const [art, proches] = await Promise.all([ici.lire('/artwork?title=Kaze'), ici.lire('/anilist/similar?title=kaze')]);
    assert.deepEqual(art, { id: 5, banner: 'b.jpg', cover: 'l.jpg', title: 'Kaze' });
    assert.deepEqual(proches.items, [{ id: 6, title: 'Umi', titres: ['Umi', 'Sea'], cover: 'u.jpg', contentRating: 'adult' }]);
    assert.equal(ici.demandes.length, 1);
    const muet = telephone(() => 429);
    assert.deepEqual(await muet.lire('/anilist/similar?title=Kaze'), { items: [] }, 'une fiche ne tombe pas avec AniList');
    await muet.lire('/anilist/similar?title=Kaze');
    assert.equal(muet.demandes.length, 2, 'une panne ne se garde pas');
    const inconnue = telephone(() => 404);
    assert.equal((await inconnue.lire('/artwork?title=Rien')).banner, null);
    await inconnue.lire('/anilist/similar?title=Rien');
    assert.equal(inconnue.demandes.length, 1, 'un titre inconnu se retient');
});

test('les couvertures des tomes sont celles que rangerait le hub', async () => {
    const id = '0f0f0f0f-1111-4222-8333-444444444444';
    const lignes = [['2', 'fr', 'b.jpg'], ['1', 'ja', 'a.png'], ['1', 'ja', 'a2.png'], [null, 'en', 'affiche.jpg'], ['3', 'fr', '../../x.jpg']].map(([volume, locale, fileName]) => ({ attributes: { volume, locale, fileName } }));
    const reseau = (url) => (url.includes('/cover') ? { data: lignes } : { data: [{ id: 'pas-un-id', attributes: { title: { en: 'Kaze no Uta' } } }, { id, attributes: { title: { en: 'Autre' }, altTitles: [{ fr: 'Kaze no uta !' }] } }] });
    const ici = telephone(reseau);
    assert.deepEqual(await ici.lire('/fiche/couvertures?source=weebcentral&id=1&titre=Kaze%20no%20Uta'), await COUV.chercher({ titre: 'Kaze no Uta' }, requete(reseau)));
    await ici.lire(`/fiche/couvertures?source=mangadex&id=${id}`);
    assert.ok(ici.demandes.at(-1).url.includes(id));
});

test('l’édition ne prend jamais l’œuvre d’un autre titre', async () => {
    const serie = { title: 'Kaze no Uta', associated: [{ title: 'Le chant du vent' }], authors: [{ type: 'Author', name: 'A. &amp; B.' }, { type: 'Artist', name: 'C.' }], publishers: [{ type: 'Original', publisher_name: 'Maison' }], publications: [{ publication_name: 'Revue' }], url: 'https://www.mangaupdates.com/series/1' };
    const reseau = (url, corps) => (corps ? { results: [{ record: { series_id: 2 }, hit_title: 'Autre' }, { record: { series_id: 1 }, hit_title: 'Kaze no uta' }] } : url.endsWith('/1') ? serie : { title: 'Autre' });
    const ici = telephone(reseau);
    assert.deepEqual((await ici.lire('/fiche/edition?titre=Le%20Chant%20du%20Vent')).fiche, await ED.chercher('Le Chant du Vent', requete(reseau)));
    assert.deepEqual(await ici.lire('/fiche/edition?titre=Inconnu'), { fiche: null });
});

test('les parcours prennent leurs couvertures', async () => {
    const p = P.PARCOURS[0], data = { o0: { media: [{ coverImage: { large: 'https://s4.anilist.co/p.jpg' } }] }, o1: { media: [{ coverImage: { large: 'https://ailleurs.test/p.jpg' } }] } };
    const ici = telephone(() => ({ data }));
    P._cache.clear?.();
    assert.deepEqual((await ici.lire(`/parcours/${p.id}/couvertures`)).couvertures, await P.couvertures(p.id, requete({ data })));
    assert.deepEqual(ici.demandes[0].corps, P.demande(p.oeuvres));
    await assert.rejects(ici.lire('/parcours/inconnu/couvertures'), /inconnu/);
});

test('rien ne part en mode strict, et une panne se dit', async () => {
    const strict = telephone(() => { throw new Error('ne doit pas partir'); }, { strict: true });
    await assert.rejects(strict.lire('/tendances'), /Mode strict/);
    assert.equal(strict.demandes.length, 0);
    await assert.rejects(telephone(() => { throw new Error('Failed to fetch'); }, { natif: false }).lire('/tendances'), /AniList ne répond pas pour le moment/);
    await assert.rejects(telephone(() => 429, { natif: false }).lire('/tendances'), /limite les demandes/);
    assert.equal(telephone(() => 0).brut.repondre('/autre', new URLSearchParams()), undefined);
});
