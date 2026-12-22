// SUI-07 : les listes de lecture de Goodreads, Hardcover, Open Library et StoryGraph.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const { window } = new JSDOM('');
const charger = (nom) => new Function('window', 'document', 'DOMParser',   // eslint-disable-line no-new-func
    fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', nom), 'utf8'))(window, undefined, window.DOMParser);
['csv.js', 'listes-livres.js', 'import-listes.js'].forEach(charger);
const { lireExport } = window.MH.importListes, L = window.MH.listesLivres;

const GOODREADS = `Book Id,Title,Author,Author l-f,Additional Authors,ISBN,ISBN13,My Rating,Average Rating,Publisher,Binding,Number of Pages,Year Published,Original Publication Year,Date Read,Date Added,Bookshelves,Bookshelves with positions,Exclusive Shelf,My Review,Spoiler,Private Notes,Read Count,Owned Copies
1,"Frankenstein: The 1818 Text","Mary Wollstonecraft Shelley","Shelley, Mary Wollstonecraft",,"=""0143131842""","=""9780143131847""",5,3.90,Penguin,Paperback,260,2018,1818,2026/03/09,2025/12/01,,,read,"Un choc.<br/><br/>""Je serai avec toi."", dit-il.",,,2,0
2,"The Fellowship of the Ring (The Lord of the Rings, #1)","J.R.R. Tolkien","Tolkien, J.R.R.",,"=""""","=""""",0,4.40,Mariner,Paperback,423,2012,1954,,2026/01/15,to-read,to-read (#1),to-read,,,,0,0
3,"Berserk, Vol. 1 (Berserk, #1)","Kentaro Miura","Miura, Kentaro",,,,4,4.5,Dark Horse,Paperback,224,2003,1990,2026/02/01,2026/02/01,,,read,,,,1,0
4,"Berserk, Vol. 2 (Berserk, #2)","Kentaro Miura","Miura, Kentaro",,,,0,4.5,Dark Horse,Paperback,240,2004,1991,,2026/02/01,,,currently-reading,,,,0,0
5,"Ulysses","James Joyce","Joyce, James",,,,0,3.7,Vintage,Paperback,783,1990,1922,,2026/02/01,did-not-finish,,did-not-finish,,,,0,0
`;

test('Goodreads : étagère, note sur 5, dates, avis et relectures', () => {
    const { format, entrees } = lireExport(GOODREADS);
    assert.equal(format, 'Goodreads');
    assert.equal(entrees.length, 4, 'les deux tomes de Berserk font une seule série');
    const [frankenstein, anneau, berserk, ulysse] = entrees;
    assert.deepEqual([frankenstein.statut, frankenstein.note, frankenstein.fin, frankenstein.luLe, frankenstein.relectures, frankenstein.auteur],
        ['completed', 10, '2026-03-09', '2026-03-09', 1, 'shelley']);
    assert.equal(frankenstein.avis, 'Un choc.\n\n"Je serai avec toi.", dit-il.');
    assert.equal(anneau.titre, 'The Fellowship of the Ring', 'la série entre parenthèses n’est pas le titre');
    assert.deepEqual([anneau.statut, anneau.note, anneau.chapitres], ['planned', null, 0]);
    assert.deepEqual([berserk.titre, berserk.tomes, berserk.statut, berserk.livre], ['Berserk', 2, 'reading', undefined]);
    assert.equal(ulysse.statut, 'dropped');
});

test('Hardcover : demi-points, dates de début et de fin, livres sans statut laissés', () => {
    const { format, entrees } = lireExport(`Hardcover Book ID,Hardcover Edition ID,Title,Series,Author,ISBN 13,Status,Date Started,Date Finished,Rating,Review,Date Added
10,11,Dracula,,Bram Stoker,9780141439846,Read,2026-04-01,2026-04-20,3.5,,2026-03-01
12,13,Emma,,Jane Austen,,Currently Reading,2026-05-01,,,,2026-05-01
14,15,Ignoré,,X,,None,,,,,2026-05-01
16,17,Middlemarch,,George Eliot,,Paused,,,,,2026-05-01`);
    assert.equal(format, 'Hardcover');
    assert.deepEqual(entrees.map((e) => [e.titre, e.statut, e.note, e.debut, e.fin]), [
        ['Dracula', 'completed', 7, '2026-04-01', '2026-04-20'], ['Emma', 'reading', null, '2026-05-01', ''], ['Middlemarch', 'paused', null, '', '']]);
});

test('Open Library et StoryGraph sont reconnus à leurs colonnes', () => {
    const ol = lireExport(`Work ID,Title,Authors,First Publish Year,Edition ID,Bookshelf,My Ratings
OL1W,Candide,Voltaire | Un traducteur,1759,OL1M,Already Read,4
OL2W,Germinal,Émile Zola,1885,,Want to Read,`);
    assert.equal(ol.format, 'Open Library');
    assert.deepEqual(ol.entrees.map((e) => [e.titre, e.auteur, e.statut, e.note, e.luLe]), [['Candide', 'voltaire', 'completed', 8, ''], ['Germinal', 'zola', 'planned', null, '']]);
    const sg = lireExport(`Title,Authors,Contributors,ISBN/UID,Format,Read Status,Date Added,Last Date Read,Dates Read,Read Count,Star Rating,Review
Persuasion,"Jane Austen, Gillian Beer",,,paperback,read,2026/01/02,2026/02/03,2026/01/10-2026/02/03,1,4.25,<div>Doux.</div>`);
    assert.equal(sg.format, 'StoryGraph');
    assert.deepEqual([sg.entrees[0].auteur, sg.entrees[0].note, sg.entrees[0].fin, sg.entrees[0].avis], ['austen', 9, '2026-02-03', 'Doux.']);
});

test('un livre n’est reconnu que si le titre ET l’auteur correspondent', () => {
    const e = lireExport(GOODREADS).entrees[0];
    const oui = { title: 'Frankenstein; Or, The Modern Prometheus', author: 'Shelley, Mary Wollstonecraft' };
    assert.ok(L.memeTitre(e, oui) && L.memeAuteur(e, oui));
    assert.equal(L.memeAuteur(e, { title: 'Frankenstein', author: 'Dean Koontz' }), false);
    assert.equal(L.memeAuteur(e, { title: 'Frankenstein', author: '' }), null, 'sans auteur, on ne sait pas');
    assert.equal(L.memeTitre(e, { title: 'Frankenstein Unbound' }), false);
    assert.equal(L.jour('2026/2/31'), '', 'un jour qui n’existe pas');
});

test('un CSV quelconque n’est pas pris pour une liste de livres', () => {
    assert.throws(() => lireExport('titre;statut\nNana;lu'), /Format non reconnu/);
    assert.deepEqual([...window.MH.lireCsv('﻿a\tb\n"x\ny"\t"d""e"\n\n')].map((l) => [...l]), [['a', 'b'], ['x\ny', 'd"e']]);
});
