// DEC-13 : les parcours de lecture, AniList simulé.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const P = require('../lib/parcours');
const CP = require('../lib/controle-parental');
const C = require('../lib/suivi/commun');

const LANGUES = ['', '_en', '_es', '_de', '_it', '_pt'];

test('la liste : des clés uniques, une phrase dans chaque langue, une année plausible', () => {
    const cles = P.PARCOURS.flatMap((p) => p.oeuvres.map((o) => o.cle)), ids = P.PARCOURS.map((p) => p.id);
    assert.equal(new Set(cles).size, cles.length);
    assert.equal(new Set(ids).size, ids.length);
    for (const p of P.PARCOURS) {
        assert.match(p.id, /^[a-z]+$/);
        assert.ok(p.signe[0].length === 1 && p.signe[1] >= 0 && p.signe[1] < 360, p.id);
        for (const c of LANGUES.flatMap((l) => ['titre' + l, 'sous' + l])) assert.ok(p[c] && p[c].length <= 90, `${p.id}.${c}`);
        assert.ok(p.oeuvres.length >= 5 && p.oeuvres.length <= 8, p.id);
        for (const o of p.oeuvres) {
            for (const c of ['titre', 'de', ...LANGUES.map((l) => 'dit' + l)]) assert.ok(o[c] && o[c].length <= 90, `${o.cle}.${c}`);
            assert.ok(o.an > 1960 && o.an < 2027, o.cle);
            assert.ok([undefined, 'suggestive', 'adult'].includes(o.note), o.cle);
        }
    }
});

test('un profil enfant ne voit pas les œuvres pour public averti, ni un parcours qui n’a plus rien', () => {
    const cles = (r) => P.permis(r).flatMap((p) => p.oeuvres.map((o) => o.cle));
    assert.ok(cles(null).includes('berserk') && cles(null).includes('monster'));
    const ado = cles({ classification: 'ado' }), enfant = cles({ classification: 'enfant' });
    assert.ok(!ado.includes('berserk') && ado.includes('monster'));
    assert.ok(!enfant.includes('monster') && enfant.includes('conan'));
    assert.ok(!P.permis({ classification: 'enfant' }).some((p) => p.id === 'frissons'), 'sept œuvres dures : plus de parcours');
});

test('une seule demande pour tout le parcours, bornée par l’année, gardée ensuite', async (t) => {
    t.after(() => P._cache.clear?.());
    const vus = [];
    const service = async (o) => {
        vus.push(o.corps);
        return { data: { o0: { media: [{ coverImage: { extraLarge: 'https://s4.anilist.co/1.jpg' } }] }, o1: { media: [{ coverImage: { large: 'http://ailleurs/x.jpg' } }] }, o2: { media: [] } } };
    };
    assert.deepEqual(await P.couvertures('romans', service), { spice: 'https://s4.anilist.co/1.jpg' });
    await P.couvertures('romans', service);
    assert.equal(vus.length, 1);
    assert.equal(vus[0].variables.q0, 'Ookami to Koushinryou');
    assert.match(vus[0].query, /search: \$q0, format: NOVEL, startDate_greater: 20041231, startDate_lesser: 20080101/);
    await assert.rejects(P.couvertures('sagas', async () => ({})), /AniList/);
});

test('les routes : liste filtrée, parcours inconnu, panne dite', async (t) => {
    const http = C.requete.http, de = CP.de;
    t.after(() => { C.requete.http = http; CP.de = de; P._cache.clear?.(); });
    CP.de = async () => ({ classification: 'enfant' });
    const rep = () => ({ c: 200, status(c) { this.c = c; return this; }, json(b) { this.b = b; return this; } });
    const appel = async (f, params = {}) => { const r = rep(); await f({ params, user: { id: 1 } }, r); return r; };
    assert.ok((await appel(P.servir)).b.parcours.every((p) => p.oeuvres.every((o) => !o.note)));
    C.requete.http = async () => ({ status: 200, data: { data: { o0: { media: [{ coverImage: { extraLarge: 'https://s4.anilist.co/2.jpg' } }] }, o5: { media: [{ coverImage: { extraLarge: 'https://s4.anilist.co/3.jpg' } }] } } } });
    assert.deepEqual((await appel(P.servirCouvertures, { id: 'fantasy' })).b.couvertures, { fma: 'https://s4.anilist.co/2.jpg' }, 'ni l’image d’une œuvre cachée');
    for (const id of ['frissons', 'constructor']) assert.equal((await appel(P.servirCouvertures, { id })).c, 404, id);
    C.requete.http = async () => { throw new Error('coupé'); };
    const panne = await appel(P.servirCouvertures, { id: 'sport' });
    assert.ok(panne.c >= 500);
    assert.equal(panne.b.code, 'COUVERTURES_INDISPONIBLES');
});
