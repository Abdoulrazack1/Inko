// FMT-09 : les fiches proposées pour un livre importé. Les trois services sont simulés.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const F = require('../lib/fiches-proposees');
const CP = require('../lib/controle-parental');
const C = require('../lib/suivi/commun');

const ANILIST = { data: { Page: { media: [
    { id: 9, format: 'MANGA', title: { english: 'Berserk Gaiden' }, coverImage: {} },
    { id: 30002, format: 'MANGA', title: { romaji: 'Berserk', native: 'ベルセルク' }, synonyms: ['Berserk: The Prototype'], startDate: { year: 1989 },
        genres: ['Action', 'Fantasy'], description: 'Guts &amp; <i>Griffith</i>.<br><br>Une <b>épée</b>.<script>alert(1)</script>',
        coverImage: { extraLarge: 'https://s4.anilist.co/file/berserk.jpg' },
        staff: { edges: [{ role: 'Story & Art', node: { name: { full: 'Kentarou Miura' } } }, { role: 'Assistant (art)', node: { name: { full: 'Autre' } } }] } },
    { id: 77, format: 'MANGA', isAdult: true, title: { english: 'Pour adultes' }, coverImage: { large: 'https://ailleurs.example/x.jpg' } },
] } } };
const MU = { results: [{ record: { series_id: 51, title: 'Berserk', year: '1989', image: { url: { original: 'https://cdn.mangaupdates.com/b.jpg' } } } },
    { record: { series_id: 52, title: 'Bersekr Zéro', year: '2001', genres: [{ genre: 'Drama' }] } }] };
const OL = { docs: [{ key: '/works/OL1W', title: 'Berserk', author_name: ['A. B.'], first_publish_year: 1990, cover_i: 12, subject: ['Fantasy', 'series:berserk', 'nyt:x=2010'],
    editions: { docs: [{ title: 'Berserk, l’édition', cover_i: 34 }] } }, { key: '/authors/OL2A', title: 'Pas une œuvre' }] };
function service(vus, pannes = []) {
    return async (o, nom) => {
        vus.push([nom, o]);
        if (pannes.includes(nom)) throw new Error('coupé');
        if (nom === 'AniList') return ANILIST;
        if (nom === 'Open Library') return o.url.includes('/works/') ? { description: { value: 'Un **résumé**.' } } : OL;
        return o.url.endsWith('/search') ? MU : { series_id: 52, title: 'Bersekr Zéro', url: 'https://www.mangaupdates.com/series/x', authors: [{ name: 'MIURA Kentarou' }],
            publishers: [{ type: 'Original', publisher_name: 'Hakusensha' }], description: 'Texte' };
    };
}
const reponse = () => ({ c: 200, status(c) { this.c = c; return this; }, json(b) { this.b = b; } });

test('le bon titre devant, un doublon une seule fois, le texte sans balise', async () => {
    F._cache.clear?.();
    const vus = [];
    const { propositions: p, muets } = await F.chercher('berserk', {}, service(vus));
    assert.deepEqual(muets, []);
    assert.deepEqual(p.map((f) => [f.source, f.titre]), [['AniList', 'Berserk'], ['Open Library', 'Berserk, l’édition'], ['AniList', 'Berserk Gaiden'], ['AniList', 'Pour adultes'], ['MangaUpdates', 'Bersekr Zéro']]);
    const b = p[0];
    assert.deepEqual([b.auteurs, b.annee, b.genres, b.site], [['Kentarou Miura'], 1989, ['Action', 'Fantasy'], 'https://anilist.co/manga/30002']);
    assert.equal(b.resume, 'Guts & Griffith.\n\nUne épée.alert(1)');
    assert.equal(p.find((f) => f.id === '77').couverture, null, 'une image d’un autre site est écartée');
    assert.deepEqual([p[1].id, p[1].couverture, p[1].genres], ['OL1W', 'https://covers.openlibrary.org/b/id/34-L.jpg', ['Fantasy']]);
    // Seul le titre part.
    assert.deepEqual(vus.map(([n, o]) => [n, o.corps?.search || o.corps?.variables.s || o.params.q]), [['AniList', 'berserk'], ['MangaUpdates', 'berserk'], ['Open Library', 'berserk']]);
    await F.chercher('Berserk', {}, service(vus));
    assert.equal(vus.length, 3, 'la réponse est gardée');
});

test('pour un livre, Open Library passe devant', async () => {
    const { propositions: p } = await F.chercher('Berserk', { livre: true }, service([]));
    assert.equal(p[0].source, 'Open Library');
});

test('un service muet est nommé, et redemandé la fois suivante', async () => {
    const vus = [];
    const r = await F.chercher('Berserk deux', {}, service(vus, ['AniList']));
    assert.deepEqual(r.muets, ['AniList']);
    assert.ok(r.propositions.some((f) => f.source === 'MangaUpdates'));
    await F.chercher('Berserk deux', {}, service(vus));
    assert.equal(vus.length, 6);
});

test('le détail complète la fiche choisie ; un identifiant étrange ne part pas', async () => {
    const vus = [];
    const mu = await F.SERVICES.mangaupdates.detail('52', service(vus));
    assert.deepEqual([mu.auteurs, mu.editeur, mu.complete], [['MIURA Kentarou'], 'Hakusensha', true]);
    assert.equal((await F.SERVICES.openlibrary.detail('OL1W', service(vus))).resume, 'Un résumé.');
    assert.equal(await F.SERVICES.openlibrary.detail('../admin', service(vus)), null);
    assert.equal(await F.SERVICES.mangaupdates.detail('1/../2', service(vus)), null);
    assert.equal(vus.length, 2);
});

test('les routes : titre exigé, tous muets, service inconnu, profil enfant protégé', async (t) => {
    const http = C.requete.http, de = CP.de;
    t.after(() => { C.requete.http = http; CP.de = de; });
    const res = reponse();
    await F.servir({ query: { titre: ' !! ' }, user: { id: 1 } }, res);
    assert.equal(res.c, 400);
    C.requete.http = async () => { throw new Error('coupé'); };
    const muets = reponse();
    await F.servir({ query: { titre: 'Zzz' }, user: { id: 1 } }, muets);
    assert.deepEqual([muets.c, muets.b.code], [502, 'FICHES_INDISPONIBLES']);
    C.requete.http = async (o) => ({ status: 200, data: /anilist/.test(o.url) ? ANILIST : { results: [], docs: [] } });
    CP.de = async () => ({ classification: 'enfant' });
    const enfant = reponse();
    await F.servir({ query: { titre: 'Enfant' }, user: { id: 1 } }, enfant);
    assert.deepEqual(enfant.b.propositions.map((f) => f.titre), ['Berserk Gaiden', 'Berserk']);
    for (const service of ['constructor', 'anilist', '']) {
        const r = reponse();
        await F.servirDetail({ query: { service, id: '1' }, user: { id: 1 } }, r);
        assert.equal(r.c, 400);
    }
});
