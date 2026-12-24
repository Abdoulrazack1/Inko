// UXD-85 — un signe et une teinte par genre, et la police qui les trace.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { signes, SORTIE } = require('../../../scripts/build/gen-signes');

const fenetre = {};
new Function('window', fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'genres.js'), 'utf8'))(fenetre);
const G = fenetre.MHGenres;

/** Les points de code qu'une police woff2 sait tracer (table cmap, format 4). */
function caracteres(fichier) {
    const b = fs.readFileSync(fichier);
    assert.equal(b.toString('latin1', 0, 4), 'wOF2');
    const n = b.readUInt16BE(12), compresse = b.readUInt32BE(20);
    let p = 48;
    const base128 = () => { let v = 0, o; do { o = b[p++]; v = v * 128 + (o & 127); } while (o & 128); return v; };
    const tables = [];
    for (let i = 0; i < n; i++) {
        const f = b[p++], id = f & 63, version = f >> 6;
        // 0 = cmap, 10 = glyf, 11 = loca, 63 = nom écrit en clair (indices de la norme WOFF2).
        if (id === 63) p += 4;
        const longueur = base128();
        const transformee = id === 10 || id === 11 ? version !== 3 : version !== 0;
        tables.push({ id, taille: transformee ? base128() : longueur });
    }
    const donnees = zlib.brotliDecompressSync(b.subarray(p, p + compresse));
    let debut = 0;
    for (const t of tables) { if (t.id === 0) break; debut += t.taille; }
    const c = donnees.subarray(debut), vus = new Set();
    for (let i = 0; i < c.readUInt16BE(2); i++) {
        const s = c.subarray(c.readUInt32BE(4 + i * 8 + 4));
        if (s.readUInt16BE(0) !== 4) continue;
        const segments = s.readUInt16BE(6) / 2;
        for (let k = 0; k < segments; k++) {
            const fin = s.readUInt16BE(14 + k * 2), deb = s.readUInt16BE(16 + segments * 2 + k * 2);
            for (let u = deb; u <= fin && u !== 0xffff; u++) vus.add(String.fromCharCode(u));
        }
    }
    return vus;
}

test('le même genre, écrit autrement, garde son signe et sa teinte', () => {
    for (const [a, b] of [['Sci-fi', 'Science-fiction'], ['Slice of Life', 'Tranche de vie'], ['Comédie', 'Comedy'], ['ROMANCE', 'romance '], ['Mystère', 'Policier']]) {
        assert.deepEqual(G.de(a), G.de(b), `${a} / ${b}`);
        assert.notEqual(G.de(a).signe, '読', a);
    }
});

test('un genre inconnu a une teinte stable et le signe « lire »', () => {
    const a = G.de('Genre jamais vu');
    assert.equal(a.signe, '読');
    assert.ok(a.teinte >= 0 && a.teinte < 360);
    assert.deepEqual(a, G.de('genre jamais vu'));
    assert.doesNotThrow(() => G.de(undefined));
});

test('les plus courants d’abord, mais dans l’ordre de la source', () => {
    const l = ['Action', 'Xuanhuan', 'Bidule', 'Romance', 'Supernatural'].map((name) => ({ name }));
    assert.deepEqual(G.choisir(l, 3).map((g) => g.name), ['Action', 'Romance', 'Supernatural']);
    assert.deepEqual(G.choisir(l, 18), l);
});

test('la police livrée trace tous les signes, et rien d’autre', () => {
    const vus = caracteres(SORTIE);
    const manquants = [...signes()].filter((s) => !vus.has(s));
    assert.deepEqual(manquants, [], 'relancer scripts/build/gen-signes.js');
    assert.ok(vus.size <= signes().length + 3, `${vus.size} caractères pour ${signes().length} signes`);
    // Un demi-Ko par signe : la police entière en ferait des milliers.
    assert.ok(fs.statSync(SORTIE).size < signes().length * 600, 'la police pèse trop pour ses signes');
});

test('en français, un genre anglais se lit en français ; les autres restent tels quels', () => {
    fenetre.MH = { lang: 'fr' };
    assert.deepEqual(['Slice of Life', 'Comedy', 'Sci-Fi', 'MARTIAL ARTS', 'Isekai', 'Aventure', 'Genre inconnu', ''].map(G.nom),
        ['Tranche de vie', 'Comédie', 'Science-fiction', 'Arts martiaux', 'Isekai', 'Aventure', 'Genre inconnu', '']);
    // Une seconde fois ne change rien : le catalogue repeint un bouton à partir du nom affiché.
    assert.equal(G.nom(G.nom('Drama')), 'Drame');
    // Le signe et la teinte sont ceux du même genre, dans les deux langues.
    for (const [en, fr] of [['Comedy', 'Comédie'], ['Sci-Fi', 'Science-fiction'], ['Tragedy', 'Tragédie']]) assert.equal(G.de(en).signe, G.de(fr).signe, en);
    fenetre.MH = { lang: 'en' };
    assert.equal(G.nom('Comedy'), 'Comedy');
    delete fenetre.MH;
});
