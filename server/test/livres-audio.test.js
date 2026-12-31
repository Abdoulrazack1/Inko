// M27 : LibriVox. Les règles de lecture, puis le hub : où il va, ce qu'il relaie.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { Readable } = require('stream');
const express = require('express');
const R = require('../../web/assets/js/livres-audio-regles.js');
const { _internes: L } = require('../lib/livres-audio');

const objet = (files, metadata = {}) => ({ metadata: { identifier: 'phare_librivox', title: 'Le phare', creator: 'Verne, Jules', language: 'fre', collection: ['librivoxaudio', 'audio_bookspoetry'], ...metadata }, files });
const paire = (base, track, title, length) => [
    { name: `${base}.mp3`, source: 'original', format: 'VBR MP3', title, track, length },
    { name: `${base}.ogg`, source: 'derivative', format: 'Ogg Vorbis', original: `${base}.mp3`, length },
    { name: `${base}_64kb.mp3`, source: 'derivative', format: '64Kbps MP3', original: `${base}.mp3`, title, length: '12:03' },
];

test('la recherche ne laisse rien passer de ce qu’on tape dans la requête', () => {
    const q = new URL(R.adresseRecherche({ q: 'Misérables) OR collection:(tout" Hugo', langue: 'fr', page: 3 })).searchParams;
    assert.equal(q.get('q'), 'collection:librivoxaudio AND language:(fre OR fra OR French) AND (title:misérables OR creator:misérables) AND (title:or OR creator:or) AND (title:collection OR creator:collection) AND (title:tout OR creator:tout) AND (title:hugo OR creator:hugo)');
    assert.equal(q.get('page'), '3');
    const libre = new URL(R.adresseRecherche({ langue: 'constructor', page: 'x' })).searchParams;
    assert.equal(libre.get('q'), 'collection:librivoxaudio');
    assert.equal(libre.get('page'), '1');
});
test('les résultats : auteur à l’endroit, durée, langue ; un identifiant étrange est écarté', () => {
    const r = R.lireRecherche({ response: { numFound: 316, docs: [
        { identifier: 'a_librivox', title: 'Le tour du monde', creator: 'Verne, Jules', language: 'fre', runtime: '8:05:21' },
        { identifier: 'b', title: ['Ruth'], creator: ['Un', 'Deux'], language: 'English', runtime: '14:32' },
        { identifier: '../x', title: 'Non' }, { identifier: 'c' }] } }, 1);
    assert.deepEqual(r.livres.map((l) => [l.id, l.titre, l.auteurs, l.langue, l.duree]), [['a_librivox', 'Le tour du monde', ['Jules Verne'], 'fr', 29121], ['b', 'Ruth', ['Un', 'Deux'], 'en', 872]]);
    assert.equal(r.encore, true);
    assert.throws(() => R.lireRecherche({ erreur: 1 }), /autre chose/);
});
test('un livre : une partie par enregistrement, le fichier léger, l’ordre des pistes', () => {
    const l = R.lireLivre(objet([...paire('t_10', '10/11', '10 - La fin', '600.5'), ...paire('t_02', '2/11', '02 - Le vent', '723.59'),
        { name: 'couv.jpg', source: 'original', format: 'JPEG' }, { name: 'couv_thumb.jpg', source: 'derivative', format: 'JPEG Thumb' }],
    { description: 'Un <em>phare</em> &amp; la mer.<scr<script>ipt><br/><br/>Pour plus d’informations, <a href="x">ici</a>.' }), 'phare_librivox');
    assert.deepEqual(l.parties, [{ fichier: 't_02_64kb.mp3', duree: 724, titre: 'Le vent' }, { fichier: 't_10_64kb.mp3', duree: 601, titre: 'La fin' }]);
    assert.equal(l.duree, 1325);
    assert.equal(l.resume, 'Un phare & la mer.ipt>');
    assert.equal(l.pochette, 'https://archive.org/download/phare_librivox/couv.jpg');
});
test('des pistes sans numéro suivent l’ordre des noms ; un original seul suffit', () => {
    const l = R.lireLivre(objet([{ name: 'p10.mp3', format: 'VBR MP3' }, { name: 'p2.mp3', format: 'VBR MP3', title: '1984' }]), 'phare_librivox');
    assert.deepEqual(l.parties.map((p) => [p.fichier, p.titre]), [['p2.mp3', '1984'], ['p10.mp3', 'Partie 2']]);
    assert.equal(l.pochette, '');
});
test('ce qui n’est pas à LibriVox est refusé', () => {
    assert.throws(() => R.lireLivre({}, 'x'), { status: 404 });
    assert.throws(() => R.lireLivre(objet([], { collection: 'opensource_audio' }), 'phare_librivox'), { status: 404 });
    assert.throws(() => R.lireLivre(objet([{ name: 'a.ogg' }]), 'phare_librivox'), { status: 404 });
});

const rep = (status, headers = {}, corps = '') => ({ status, headers, data: Readable.from([Buffer.from(corps)]) });
test('le hub ne suit une redirection que chez Internet Archive', async () => {
    for (const u of ['http://archive.org/x', 'https://archive.org.pirate.net/', 'https://notarchive.org/', 'https://a@archive.org/', 'https://archive.org:8443/']) assert.equal(L.chezArchive(new URL(u)), false, u);
    const vus = [];
    const appel = async ({ url }) => { vus.push(url); return url.startsWith('https://archive.org/') ? rep(302, { location: 'https://ia800.us.archive.org/f.mp3' }) : rep(200, {}, 'son'); };
    assert.equal((await L.demander('https://archive.org/download/x/f.mp3', { appel })).status, 200);
    assert.deepEqual(vus, ['https://archive.org/download/x/f.mp3', 'https://ia800.us.archive.org/f.mp3']);
    await assert.rejects(L.demander('https://archive.org/x', { appel: async () => rep(302, { location: 'http://127.0.0.1/' }) }), /autre site/);
    await assert.rejects(L.demander('https://archive.org/x', { appel: async () => rep(302, { location: '/x' }) }), /redirections/);
    await assert.rejects(L.demander('https://archive.org/x', { appel: async () => { throw Object.assign(new Error('x'), { code: 'ECONNABORTED' }); } }), { status: 504 });
});
test('une réponse est gardée ; un refus ou une réponse illisible ne l’est pas', async () => {
    L.garde.clear();
    let n = 0;
    const bon = async () => { n++; return rep(200, {}, JSON.stringify(objet([{ name: 'a.mp3' }]))); };
    await assert.rejects(L.livre('phare_librivox', { appel: async () => rep(503) }), { status: 502 });
    await assert.rejects(L.livre('phare_librivox', { appel: async () => rep(200, {}, '<html>') }), /autre chose/);
    await L.livre('phare_librivox', { appel: bon });
    assert.equal((await L.livre('phare_librivox', { appel: bon })).titre, 'Le phare');
    assert.equal(n, 1);
    assert.throws(() => L.livre('../metadata'), { status: 404 });
    L.garde.clear();
});
test('le son est relayé par morceaux, sans rien d’autre du site', async () => {
    const son = Buffer.from('0123456789'), demandes = [];
    const appel = async ({ headers }) => {
        demandes.push(headers);
        const m = /bytes=(\d+)-(\d*)/.exec(headers.Range || '');
        if (!m) return rep(200, { 'content-length': '10' }, son);
        const b = son.subarray(Number(m[1]), m[2] ? Number(m[2]) + 1 : undefined);
        return rep(206, { 'content-length': String(b.length), 'content-range': `bytes ${m[1]}-9/10`, 'content-type': 'text/html', 'set-cookie': 'a=1' }, b);
    };
    const app = express();
    app.get('/', (req, res, next) => L.relayer('https://archive.org/f.mp3', req, res, { appel }).catch(next));
    const s = await new Promise((ok) => { const x = http.createServer(app).listen(0, '127.0.0.1', () => ok(x)); });
    try {
        const r = await fetch(`http://127.0.0.1:${s.address().port}/`, { headers: { Range: 'bytes=4-', Cookie: 'secret=1', Authorization: 'Bearer x' } });
        assert.equal(r.status, 206);
        assert.equal(await r.text(), '456789');
        assert.equal(r.headers.get('content-range'), 'bytes 4-9/10');
        assert.equal(r.headers.get('content-type'), 'audio/mpeg');
        assert.equal(r.headers.get('set-cookie'), null);
        assert.deepEqual(Object.keys(demandes[0]).sort(), ['Accept-Encoding', 'Range', 'User-Agent']);
    } finally { s.close(); }
});
