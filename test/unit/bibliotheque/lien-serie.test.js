// ============================================================
// test/unit/bibliotheque/lien-serie.test.js — FEA-24 : « Ouvrir dans Inko » depuis un
// lien de série, et le raccourci « Reprendre ».
// ------------------------------------------------------------
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const racine = path.join(__dirname, '..', '..', '..');
const lire = (...p) => fs.readFileSync(path.join(racine, ...p), 'utf8');
function charger() {
    const window = {};
    new Function('window', 'URL', lire('web', 'assets', 'js', 'lien-serie.js'))(window, URL);
    return window.MH.lienSerie;
}

test('les liens des sources connues donnent la série', () => {
    const lienSerie = charger();
    const cas = [
        ['https://mangadex.org/title/a1c7c817-4e59-43b7-9365-09675a149a6f/one-piece', 'mangadex', 'a1c7c817-4e59-43b7-9365-09675a149a6f'],
        ['https://weebcentral.com/series/01J76XYCERXE60T7FKXVCCAQ0H/Berserk', 'weebcentral', '01J76XYCERXE60T7FKXVCCAQ0H'],
        ['https://sushiscan.net/catalogue/vinland-saga/', 'sushiscan', 'vinland-saga'],
        ['https://www.royalroad.com/fiction/21220/mother-of-learning/chapter/301778/1-good-morning-brother', 'royalroad', '21220'],
        ['https://novel-bin.com/b/shadow-slave/chapter-1', 'novelbin', 'shadow-slave'],
        ['https://novelfull.com/the-legendary-mechanic.html', 'novelfull', 'the-legendary-mechanic'],
        ['https://novelfull.com/the-legendary-mechanic/chapter-1.html', 'novelfull', 'the-legendary-mechanic'],
        ['https://chireads.com/category/translatedtales/martial-peak/', 'chireads', 'martial-peak'],
        ['https://www.gutenberg.org/ebooks/17489', 'gutenberg', '17489'],
        ['https://archive.org/details/alicesadventures00carr/page/n5/mode/2up', 'internet-archive', 'alicesadventures00carr'],
        ['https://gallica.bnf.fr/ark:/12148/bpt6k5738219s/f12.item', 'gallica', 'bpt6k5738219s'],
    ];
    for (const [url, source, id] of cas) {
        const r = lienSerie(url);
        assert.ok(r, url);
        assert.deepStrictEqual([r.source, r.id], [source, id], url);
    }
    assert.deepStrictEqual(lienSerie('https://www.gutenberg.org/ebooks/17489').autres, ['gutenberg-fr'],
        'Gutenberg : l’une ou l’autre des deux extensions, selon celle qui est installée');
});

test('le lien est trouvé dans un texte partagé, ponctuation finale ôtée', () => {
    const lienSerie = charger();
    const r = lienSerie('Regarde ça : « Berserk » https://weebcentral.com/series/01J76XYCERXE60T7FKXVCCAQ0H/Berserk).');
    assert.deepStrictEqual([r.source, r.id], ['weebcentral', '01J76XYCERXE60T7FKXVCCAQ0H']);
});

test('ni série ni source connue : null, et la recherche ordinaire reprend la main', () => {
    const lienSerie = charger();
    for (const t of [
        'One Piece',
        'https://www.reddit.com/r/manga/comments/abc/',
        'https://mangadex.org/chapter/0bc12ab4-0000-4000-8000-000000000000',   // chapitre MangaDex : pas d'identifiant de série
        'https://novelfull.com/genre/Action',
        'https://novelfull.com/index.html',
        'https://sushiscan.net/manga/',
        'https://mangadex.org.attaquant.example/title/a1c7c817-4e59-43b7-9365-09675a149a6f',
    ]) assert.strictEqual(lienSerie(t), null, t);
});

test('branchements : recherche, partage PWA, raccourci « Reprendre »', () => {
    const rech = lire('web', 'assets', 'js', 'recherche.js');
    assert.match(rech, /\[params\.get\('url'\), params\.get\('q'\)\]\.find\(v => v && MH\.lienSerie\?\.\(v\)\)/);
    assert.match(rech, /if \(MH\.lienSerie\?\.\(q\)\) \{ ouvrirSiLien\(q\)/, 'coller un lien dans le champ fait pareil');
    const html = lire('web', 'recherche.html');
    assert.ok(html.indexOf('lien-serie.js') > 0 && html.indexOf('lien-serie.js') < html.indexOf('assets/js/recherche.js'));

    const man = JSON.parse(lire('web', 'manifest.webmanifest'));
    assert.deepStrictEqual(man.share_target.params, { title: 'titre', text: 'q', url: 'url' },
        'trois champs séparés : un même nom pour les trois ne gardait que le titre');
    const xml = lire('android', 'app', 'src', 'main', 'res', 'xml', 'shortcuts.xml');
    const android = [...xml.matchAll(/android:value="([^"]+)"/g)].map(m => m[1]);
    const pwa = man.shortcuts.map(s => s.url.replace(/^\//, ''));
    assert.deepStrictEqual(pwa, android, 'mêmes raccourcis, même ordre, dans l’APK et dans la PWA');
    assert.strictEqual(android[0], 'accueil.html?reprendre=1');

    const java = lire('android', 'app', 'src', 'main', 'java', 'app', 'inko', 'mobile', 'RaccourcisPlugin.java');
    const re = new RegExp('^' + /page\.matches\("([^"]+)"\)/.exec(java)[1].replace(/\\\\/g, '\\') + '$');
    assert.ok(android.every(p => re.test(p)), 'chaque raccourci passe le filtre du plugin');
    assert.ok(!re.test('accueil.html?autre=1') && !re.test('https://x/a.html') && !re.test('../a.html'));

    // « Reprendre » s'appuie sur FEA-16 : ?reprendre=1 remplacé (replace, pas
    // href) par la dernière planche — revenir en arrière ne relance pas le lecteur.
    const glob = lire('web', 'assets', 'js', 'global.js');
    assert.match(glob, /get\('reprendre'\) === '1'/);
    assert.match(glob, /location\.replace\(window\.MH\.readerHref\(/);
});
