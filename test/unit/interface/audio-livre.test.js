// FMT-08 : ce qu'un M4B et un MP3 disent d'eux-mêmes, et ce qu'on en garde.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const A = require('../../../web/assets/js/audio-livre.js');
const { mp3, m4b, IMAGE } = require('../../helpers/livre-audio');

const lire = (octets, options) => A.lireBlob(new Blob([octets]), options);
const CHAPITRES = [[0, 'Prologue'], [20, 'L’été d’avant'], [45, 'Épilogue']];
const ATTENDUS = [{ debut: 0, titre: 'Prologue' }, { debut: 20, titre: 'L’été d’avant' }, { debut: 45, titre: 'Épilogue' }];

test('un M4B : titre, auteur, lecteur, durée, chapitres d’une piste de texte et couverture', async () => {
    const a = await lire(m4b({ duree: 60, chapitres: CHAPITRES, image: IMAGE, libres: { SERIES: 'Les pins', 'SERIES-PART': '2' },
        textes: { '©nam': 'Le Vent', '©ART': 'Élise Marchand, Jean Roy', '©nrt': 'Paul Renaud', '©day': '2019-04-02', '©gen': 'Roman', desc: 'Un phare.' } }), { image: true });
    assert.deepStrictEqual(a.chapitres, ATTENDUS);
    assert.strictEqual(a.duree, 60);
    assert.deepStrictEqual([a.titre, a.auteurs, a.narrateurs, a.annee, a.genres, a.resume], ['Le Vent', ['Élise Marchand', 'Jean Roy'], ['Paul Renaud'], 2019, ['Roman'], 'Un phare.']);
    assert.strictEqual(a.pochette.mime, 'image/png');
    assert.strictEqual(Buffer.compare(Buffer.from(a.pochette.octets), IMAGE), 0);
    const f = A.fiche(a, 'x.m4b');
    assert.deepStrictEqual([f.titre, f.serie, f.tome, f.duree, f.piste], ['Le Vent', 'Les pins', '2', 60, undefined]);
});

test('un M4B aux chapitres façon Nero ; sans demander l’image, on sait qu’elle est là', async () => {
    const a = await lire(m4b({ duree: 60, chapitres: CHAPITRES, nero: true, image: IMAGE }));
    assert.deepStrictEqual(a.chapitres, ATTENDUS);
    assert.deepStrictEqual(a.pochette, { mime: 'image/png' });
});

test('un MP3 : étiquette ID3, chapitres, couverture, durée comptée sur les trames', async () => {
    const a = await lire(mp3({ secondes: 60, chapitres: CHAPITRES, image: IMAGE, textes: { TIT2: 'La lettre', TALB: 'Le Vent', TPE1: 'Élise Marchand', TRCK: '3/12', TPOS: '2/2' } }), { image: true });
    assert.deepStrictEqual(a.chapitres, ATTENDUS);
    assert.ok(Math.abs(a.duree - 60) < 0.5, String(a.duree));
    assert.deepStrictEqual([a.titre, a.livre, a.auteurs, a.piste], ['La lettre', 'Le Vent', ['Élise Marchand'], '1003']);
    assert.strictEqual(a.pochette.octets.length, IMAGE.length);
});

test('un livre en MP3 est une série de parties, même sans étiquette', async () => {
    const f = A.fiche(await lire(mp3({ textes: { TIT2: 'La lettre', TALB: 'Le Vent', TRCK: '3' } })), '03.mp3');
    assert.deepStrictEqual([f.serie, f.piste, f.titre], ['Le Vent', '3', 'La lettre']);
    const nu = await lire(mp3());
    assert.deepStrictEqual(['Dune/01 - Arrakis.mp3', 'Dune/CD2 07.mp3', 'Dune/Chapitre 12.mp3'].map((c) => { const g = A.fiche(nu, c); return [g.serie, g.piste, g.titre]; }),
        [['Dune', '1', '01 - Arrakis'], ['Dune', '7', 'CD2 07'], ['Dune', '12', 'Chapitre 12']]);
    // Seul et sans numéro : un livre d'une pièce.
    const seul = A.fiche(nu, 'Le Horla.mp3');
    assert.deepStrictEqual([seul.serie, seul.piste, seul.titre], [undefined, undefined, 'Le Horla']);
});

test('un demi-giga ne se charge pas pour connaître son titre', async () => {
    const octets = m4b({ textes: { '©nam': 'Long' }, chapitres: CHAPITRES });
    // Une boîte de remplissage de 40 Mo entre l'en-tête et la suite.
    const vide = Buffer.alloc(8); vide.writeUInt32BE(40 * 1024 * 1024); vide.write('free', 4);
    const blob = new Blob([octets.subarray(0, 24), vide, Buffer.alloc(40 * 1024 * 1024 - 8), octets.subarray(24)]);
    let lus = 0;
    const tranche = blob.slice.bind(blob);
    blob.slice = (a, b) => { lus += Math.min(b, blob.size) - a; return tranche(a, b); };
    const a = await A.lireBlob(blob);
    assert.strictEqual(a.titre, 'Long');
    assert.ok(lus < 256 * 1024, `${lus} octets lus`);
});

test('ni M4B ni MP3, ou abîmé : une erreur claire, jamais une boucle', async () => {
    await assert.rejects(lire(Buffer.from('PK\x03\x04 rien à écouter')), /ni un M4B ni un MP3/);
    await assert.rejects(lire(m4b().subarray(0, 60)), /incomplet/);
    // Des tailles menteuses, partout où l'analyse en lit une.
    const bon = m4b({ chapitres: CHAPITRES, textes: { '©nam': 'X' } });
    for (let i = 24; i < bon.length; i += 7) {
        const mauvais = Buffer.from(bon);
        mauvais.fill(0xFF, i, i + 4);
        try { const a = await lire(mauvais); assert.ok(!a.chapitres || a.chapitres.length <= 1500); } catch (e) { assert.match(e.message, /incomplet/); }
    }
    const etiquette = mp3({ textes: { TIT2: 'X' }, chapitres: CHAPITRES });
    for (let i = 10; i < 200; i += 3) { const m = Buffer.from(etiquette); m.fill(0xFF, i, i + 3); await lire(m); }
});

test('le format se lit dans les octets, pas dans le nom', () => {
    assert.strictEqual(A.genreDe(m4b()), 'm4b');
    assert.strictEqual(A.genreDe(mp3()), 'mp3');
    assert.strictEqual(A.genreDe(mp3({ textes: { TIT2: 'x' } })), 'mp3');
    assert.strictEqual(A.genreDe(Buffer.from('%PDF-1.7 .....')), null);
});
