// INT-05 : les formes et les décisions de la synchronisation Kobo (lib/kobo.js).
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const K = require('../lib/kobo');

const U = (n) => `00000000-0000-5000-a000-${String(n).padStart(12, '0')}`;
const livre = (n, plus = {}) => ({ uuid: U(n), id: n, empreinte: 'a', etatLe: 0, ...plus });
const recu = (n, plus = {}) => ({ uuid: U(n), empreinte: 'a', lot: 1, retire: 0, etat_le: 0, ...plus });

test('le jeton de synchronisation : rendu tel quel, refusé s’il vient d’ailleurs', () => {
    assert.strictEqual(K.lireJeton(K.ecrireJeton(3, 7), 3, 9), 7);
    assert.strictEqual(K.lireJeton(K.ecrireJeton(4, 7), 3, 9), 0, 'une autre liseuse');
    assert.strictEqual(K.lireJeton(K.ecrireJeton(3, 12), 3, 9), 0, 'un lot jamais envoyé');
    for (const faux of [undefined, '', 'eyJ', 'bnVsbA==', Buffer.from('{"inko":1,"acces":3,"lot":"7"}').toString('base64')]) assert.strictEqual(K.lireJeton(faux, 3, 9), 0);
});

test('ce qui part : neuf, changé, page avancée, retiré', () => {
    const c = K.comparer([livre(1), livre(2, { empreinte: 'b' }), livre(3, { etatLe: 9 }), livre(4)], [recu(1), recu(2), recu(3), recu(5)], 1);
    assert.deepStrictEqual(c.envois.map((e) => [e.quoi, e.uuid]), [['change', U(2)], ['lecture', U(3)], ['nouveau', U(4)], ['retire', U(5)]]);
});

test('un lot perdu en route repart, une liseuse remise à zéro reçoit tout', () => {
    assert.deepStrictEqual(K.comparer([livre(1)], [recu(1, { lot: 2 })], 1).envois.map((e) => e.quoi), ['nouveau']);
    assert.deepStrictEqual(K.comparer([livre(1), livre(2)], [recu(1), recu(2, { retire: 2 })], 0).envois.map((e) => e.quoi), ['nouveau', 'nouveau']);
});

test('un livre effacé sur la liseuse n’y revient pas ; un retrait reçu s’oublie', () => {
    assert.deepStrictEqual(K.comparer([livre(1)], [recu(1, { retire: 2 })], 1), { envois: [], oublier: [] });
    assert.deepStrictEqual(K.comparer([], [recu(1, { retire: 1 })], 1), { envois: [], oublier: [U(1)] });
    assert.deepStrictEqual(K.comparer([], [recu(1, { retire: 1, lot: 2 })], 1).envois.map((e) => e.quoi), ['retire']);
});

test('l’identifiant d’un livre ne bouge pas et n’est qu’à un compte', () => {
    const l = { id: 5, created_at: new Date(1e12) };
    assert.match(K.uuidDe(1, l), K.UUID);
    assert.strictEqual(K.uuidDe(1, l), K.uuidDe(1, { ...l, title: 'autre' }));
    assert.notStrictEqual(K.uuidDe(1, l), K.uuidDe(2, l));
});

test('la partie du livre nommée par la liseuse', () => {
    const parties = ['OEBPS/a.xhtml', 'OEBPS/texte/ch 2.xhtml', 'OEBPS/texte/ch3.xhtml'];
    assert.strictEqual(K.rangDe('OEBPS/a.xhtml', parties), 0);
    assert.strictEqual(K.rangDe('OEBPS!texte/ch%202.xhtml#kobo.1.1', parties), 1);
    assert.strictEqual(K.rangDe('texte/ch3.xhtml', parties), 2);
    assert.strictEqual(K.rangDe('h3.xhtml', parties), -1);
    assert.strictEqual(K.rangDe('%E0%', parties), -1);
    assert.strictEqual(K.rangDe('', parties), -1);
});

test('un état reçu : la page, la fin, et ce qui ne dit rien', () => {
    const p = ['a', 'b', 'c', 'd'], t = Date.parse('2026-01-02T00:00:00Z');
    const etat = (m, Status) => ({ CurrentBookmark: { LastModified: '2026-01-01T00:00:00Z', ...m }, StatusInfo: { Status } });
    assert.deepStrictEqual(K.lireEtat(etat({ ProgressPercent: 60, Location: { Source: 'c' } }, 'Reading'), p, t), { part: 0.6, rang: 2, le: Date.parse('2026-01-01T00:00:00Z') });
    assert.strictEqual(K.lireEtat(etat({ ProgressPercent: 60 }, 'Reading'), p, t).rang, 2, 'sans emplacement : d’après la part lue');
    assert.strictEqual(K.lireEtat(etat({ ProgressPercent: 97 }, 'Finished'), p, t).part, 1);
    assert.strictEqual(K.lireEtat(etat({ Location: { Source: 'b' } }, 'Reading'), p, t).part, 0.25);
    assert.strictEqual(K.lireEtat(etat({ ProgressPercent: 0 }, 'ReadyToRead'), p, t), null);
    assert.strictEqual(K.lireEtat({}, p, t), null);
    const demain = { CurrentBookmark: { ProgressPercent: 10, LastModified: '2030-01-01T00:00:00Z' } };
    assert.strictEqual(K.lireEtat(demain, p, t).le, t, 'une horloge en avance ne bloque pas la suite');
});

test('la fiche : titre, auteurs, série et adresse du fichier', () => {
    const f = K.fiche({ uuid: U(1), title: 'Le Horla', size: 1234, created_at: new Date(0), meta: JSON.stringify({ auteurs: ['Guy de Maupassant'], serie: 'Contes', tome: '2', langue: 'fr-FR', editeur: 'Ollendorff' }) }, 'http://hub:3001/api/kobo/x');
    assert.strictEqual(f.Title, 'Le Horla');
    assert.deepStrictEqual(f.ContributorRoles, [{ Name: 'Guy de Maupassant' }]);
    assert.deepStrictEqual([f.Series.Name, f.Series.Number, f.Language, f.Publisher.Name], ['Contes', 2, 'fr', 'Ollendorff']);
    assert.deepStrictEqual(f.DownloadUrls[0], { Format: 'EPUB3', Size: 1234, Url: `http://hub:3001/api/kobo/x/livre/${U(1)}.epub`, Platform: 'Generic' });
    assert.strictEqual(K.fiche({ uuid: U(1), title: 'x', meta: 'pas du JSON', created_at: 0 }, 'http://h').Series, undefined);
});

test('rien ne part chez Kobo : toutes les adresses rendues sont celles d’Inko', () => {
    for (const [cle, v] of Object.entries(K.ressources('http://hub:3001/api/kobo/x'))) assert.ok(v === 'False' || v.startsWith('http://hub:3001'), cle + ' : ' + v);
});
