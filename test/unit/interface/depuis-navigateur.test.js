// INT-07 : « Ouvrir dans Inko » — ce que l'extension et le favori lisent d'une page.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const WEB = path.join(__dirname, '..', '..', '..', 'web');
const lire = (...p) => fs.readFileSync(path.join(WEB, ...p), 'utf8');
const PAGE = lire('assets', 'navigateur', 'page.js');

/** page.js exécuté dans la page, comme le fait l'extension. */
function lirePage(html, url) {
    const { window } = new JSDOM(html, { url, runScripts: 'outside-only' });
    return window.eval(PAGE);
}

test('le titre de l’œuvre, sans l’habillage du site', () => {
    for (const [attendu, url, tete] of [
        ['Sousou no Frieren', 'https://myanimelist.net/manga/126287/Sousou_no_Frieren', '<meta property="og:site_name" content="MyAnimeList.net"><meta property="og:title" content="Sousou no Frieren (Frieren: Beyond Journey&#39;s End) | Manga">'],
        ['Vinland Saga', 'https://exemple.test/x', '<title>Vinland Saga · Exemple</title>'],
        ['Blue Period', 'https://www.scans.example/lire/blue-period/12', '<title>Lire Blue Period Chapitre 12 : La suite en ligne | Scans VF</title>'],
        ['Mob Psycho 100', 'https://a.test/m', '<title>Mob Psycho 100</title>'],
        ['Frieren', 'https://boutique.test/p/1', '<title>Frieren T01 - Kanehito Yamada - Boutique</title>'],
        ['Mother of Learning', 'https://www.royalroad.com/fiction/21220/mother-of-learning', '<title>Mother of Learning | Royal Road</title>'],
        ['Pluto', 'https://b.test/p', '<title>Boutique</title><script type="application/ld+json">{"@graph":[{"@type":"WebPage","name":"Accueil"},{"@type":["Product","Book"],"name":"Pluto, Vol. 3"}]}</script>'],
    ]) assert.equal(lirePage(`<!doctype html><head>${tete}</head>`, url).titre, attendu, url);
});

test('l’adresse canonique, sauf si elle désigne autre chose que la page', () => {
    const u = (canonique) => lirePage(`<link rel="canonical" href="${canonique}"><title>x</title>`, 'https://site.test/serie/12?ref=accueil').url;
    assert.equal(u('https://site.test/serie/12'), 'https://site.test/serie/12');
    assert.equal(u('https://site.test/'), 'https://site.test/serie/12?ref=accueil');
    assert.equal(u('https://ailleurs.test/serie/12'), 'https://site.test/serie/12?ref=accueil');
});

test('des données structurées cassées ne font pas échouer la lecture', () => {
    assert.equal(lirePage('<title>Monster</title><script type="application/ld+json">{oups</script>', 'https://c.test/m').titre, 'Monster');
});

test('l’extension ne demande l’accès à aucun site, et l’archive est complète', () => {
    const m = JSON.parse(lire('assets', 'navigateur', 'manifest.json'));
    assert.deepEqual([...m.permissions].sort(), ['activeTab', 'contextMenus', 'scripting', 'storage']);
    assert.ok(!m.host_permissions && !m.content_scripts, 'elle ne lit une page que lorsqu’on touche son bouton');
    const module = lire('assets', 'js', 'depuis-navigateur.js');
    const tous = fs.readdirSync(path.join(WEB, 'assets', 'navigateur'), { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile()).map((e) => path.relative(path.join(WEB, 'assets', 'navigateur'), path.join(e.parentPath, e.name)).replace(/\\/g, '/'));
    for (const f of tous) assert.ok(module.includes(`'${f}'`), `${f} manque dans l’archive`);
    for (const icone of Object.values(m.icons)) assert.ok(module.includes(`'${icone}'`), icone);
});

test('les deux langues disent la même chose, et rien n’est nommé dans le vide', () => {
    const cles = (l) => Object.keys(JSON.parse(lire('assets', 'navigateur', '_locales', l, 'messages.json'))).sort();
    assert.deepEqual(cles('en'), cles('fr'));
    const sources = ['manifest.json', 'fond.js', 'options.html', 'options.js'].map((f) => lire('assets', 'navigateur', f)).join('\n');
    const nommees = [...sources.matchAll(/__MSG_(\w+)__|data-t="(\w+)"|getMessage\('(\w+)'\)|\bt\('(\w+)'\)/g)].map((x) => x[1] || x[2] || x[3] || x[4]);
    assert.deepEqual([...new Set(nommees)].sort(), cles('fr'));
});
