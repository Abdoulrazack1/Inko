// MAJ-06 — le flux RSS et l'agenda ICS, sans base.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { rss, ics, prochaineSortie, plier, absolu } = require('../controllers/flux.controller');
const JOUR = 86400000;

test('RSS : un item par nouveauté, liens absolus, texte échappé', () => {
    const x = rss({ base: 'http://hub:8088', utilisateur: 'Lu<cie', notifs: [
        { id: 7, title: 'One & Piece — Ch. 1100', body: 'Nouveau <b>chapitre</b>', link: 'chapitre.html?manga=op&chapter=c1', created_at: '2026-12-01T10:00:00Z' },
        { id: 8, title: null, body: null, link: null, created_at: 'invalide' },
    ] });
    assert.match(x, /^<\?xml version="1.0" encoding="UTF-8"\?>\n<rss version="2.0">/);
    assert.match(x, /<title>Nouveautés Inko de Lu&lt;cie<\/title>/);
    assert.match(x, /<title>One &amp; Piece — Ch\. 1100<\/title>/);
    assert.match(x, /<link>http:\/\/hub:8088\/chapitre\.html\?manga=op&amp;chapter=c1<\/link>/);
    assert.match(x, /<guid isPermaLink="false">inko-notif-7<\/guid>/);
    assert.match(x, /<pubDate>Tue, 01 Dec 2026 10:00:00 GMT<\/pubDate>/);
    assert.match(x, /<description>Nouveau &lt;b&gt;chapitre&lt;\/b&gt;<\/description>/);
    assert.match(x, /<title>Nouveau chapitre<\/title>\s*<link>http:\/\/hub:8088\/nouveautes\.html<\/link>/);
    assert.strictEqual(absolu('http://h', 'https://ailleurs/x'), 'https://ailleurs/x');
    assert.strictEqual(absolu('http://h', '/serie.html'), 'http://h/serie.html');
});

test('prochaine sortie : rythme régulier seulement, glissée si manquée, bornée à deux mois', () => {
    const now = Date.UTC(2026, 11, 17);
    const f = (rythme, jours, ilYa) => ({ rythme, rythme_jours: jours, latest_at: new Date(now - ilYa * JOUR) });
    assert.strictEqual(prochaineSortie(f('hebdo', 7, 3), now).getTime(), now + 4 * JOUR);
    // Dernière sortie il y a 30 jours au rythme hebdo : la date glisse jusqu'à la semaine passée au plus.
    const g = prochaineSortie(f('hebdo', 7, 30), now).getTime();
    assert.ok(g >= now - 7 * JOUR && g < now + 7 * JOUR);
    assert.strictEqual(prochaineSortie(f('irregulier', 7, 3), now), null);
    assert.strictEqual(prochaineSortie(f('arret', null, 3), now), null);
    assert.strictEqual(prochaineSortie({ rythme: 'mensuel', rythme_jours: 30, latest_at: null }, now), null);
    assert.strictEqual(prochaineSortie(f('mensuel', 90, 1), now), null);
});

test('ICS : un événement en journée entière par série à rythme régulier, lignes pliées', () => {
    const now = Date.UTC(2026, 11, 17, 9);
    const x = ics({ base: 'http://hub:8088', utilisateur: 'Lucie', maintenant: now, favoris: [
        { manga_id: 'op', source: 'mangadex', title: 'One Piece, le retour; épisode', rythme: 'hebdo', rythme_jours: 7, latest_at: new Date(Date.UTC(2026, 11, 14)) },
        { manga_id: 'x', source: 's', title: 'Irrégulière', rythme: 'irregulier', rythme_jours: 9, latest_at: new Date(now) },
    ] });
    assert.ok(x.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'));
    assert.ok(x.endsWith('END:VCALENDAR\r\n'));
    assert.strictEqual((x.match(/BEGIN:VEVENT/g) || []).length, 1);
    assert.match(x, /DTSTART;VALUE=DATE:20261221\r\nDTEND;VALUE=DATE:20261222/);
    assert.match(x, /SUMMARY:One Piece\\, le retour\\; épisode : sortie probable/);
    assert.match(x, /UID:inko-mangadex-op-20261221/);
    for (const l of x.split('\r\n')) assert.ok(Buffer.byteLength(l) <= 75, l);
    assert.strictEqual(plier('a'.repeat(80)), 'a'.repeat(75) + '\r\n ' + 'a'.repeat(5));
    // Un caractère multioctet n'est jamais coupé.
    for (const l of plier('é'.repeat(60)).split('\r\n')) assert.ok(!l.includes('\uFFFD'));
});
