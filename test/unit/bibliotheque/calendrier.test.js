// DEC-01 — ce qui est paru, ce qui est attendu, et le fichier pour l'agenda.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { evenements, jours, ics, cle } = require('../../helpers/dom').loadScripts(['calendrier.js'], {}).MHCalendrier;

const MARDI = new Date(2026, 11, 1, 14);
const serie = (plus) => ({ mangaId: 'a', source: 's', title: 'Kaze', latestAt: new Date(2026, 10, 27, 9).toISOString(), lastChapter: 12, rythme: 'hebdo', rythmeJours: 7, ...plus });
const dates = (m, type) => [...m].filter(([, l]) => l.some((e) => e.type === type)).map(([k]) => k).sort();

test('une série régulière : la sortie connue, puis une estimation par rythme sur trois mois', () => {
    const m = evenements([serie()], MARDI);
    assert.deepStrictEqual(dates(m, 'sorti'), ['2026-11-27']);
    const e = dates(m, 'estime');
    assert.deepStrictEqual(e.slice(0, 3), ['2026-12-04', '2026-12-11', '2026-12-18']);
    assert.ok(e.at(-1) <= '2027-03-03' && e.length === 13);
    assert.strictEqual(m.get('2026-12-04')[0].chapitre, 13, 'le prochain chapitre se devine');
    assert.strictEqual(m.get('2026-12-11')[0].chapitre, null, 'pas ceux d’après');
});

test('rien n’est inventé : rythme irrégulier, série finie, abandonnée ou jamais vérifiée', () => {
    for (const p of [{ rythme: 'irregulier' }, { rythme: null }, { status: 'completed' }, { status: 'dropped' }]) {
        assert.strictEqual(dates(evenements([serie(p)], MARDI), 'estime').length, 0, JSON.stringify(p));
    }
    assert.strictEqual(evenements([serie({ latestAt: null })], MARDI).size, 0);
});

test('un chapitre en retard est dit attendu ; au-delà d’un rythme, la série est tenue pour en pause', () => {
    const m = evenements([serie({ latestAt: new Date(2026, 10, 21, 9).toISOString() })], MARDI);
    assert.deepStrictEqual(dates(m, 'attendu'), ['2026-11-28']);
    assert.strictEqual(dates(m, 'estime')[0], '2026-12-05');
    assert.deepStrictEqual(dates(evenements([serie({ latestAt: new Date(2026, 10, 10, 9).toISOString() })], MARDI), 'estime'), []);
});

test('le mois affiche des semaines entières, du lundi au dimanche', () => {
    const l = jours(MARDI, 'mois');
    assert.strictEqual(l.length % 7, 0);
    assert.deepStrictEqual([cle(l[0]), cle(l.at(-1))], ['2026-11-30', '2027-01-03']);
    assert.deepStrictEqual([...jours(new Date(2026, 11, 6), 'semaine')].map(cle).filter((_, i) => i % 6 === 0), ['2026-11-30', '2026-12-06']);
});

test('l’agenda : seulement ce qui vient, texte échappé, lignes pliées à 75 octets', () => {
    const t = ics(evenements([serie({ title: 'Été, hiver ; ' + 'é'.repeat(60) })], MARDI), MARDI, 'https://inko.exemple/');
    assert.match(t, /^BEGIN:VCALENDAR\r\nVERSION:2\.0\r\n/);
    assert.strictEqual(t.match(/BEGIN:VEVENT/g).length, 13);
    assert.match(t, /DTSTART;VALUE=DATE:20261204\r\nDTEND;VALUE=DATE:20261205/);
    assert.doesNotMatch(t, /20261127/);
    assert.match(t, /SUMMARY:Été\\, hiver \\; /);
    assert.ok(t.split('\r\n').every((x) => Buffer.byteLength(x) <= 75));
    assert.match(t.replace(/\r\n /g, ''), /chap\. 13 : sortie probable/);
});
