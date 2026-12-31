// FEA-22 (doublon dit à l'ajout) et FEA-16 (reprise instantanée).
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
const lire = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8').replace(/\r\n/g, '\n');
const G = lire('web', 'assets', 'js', 'global.js');

function dejaSuivie(favs) {
    const m = /    function normTitre\(t\) \{[\s\S]*?\n    \};\n/.exec(G);
    assert.ok(m, 'le bloc FEA-22 doit rester repérable');
    const win = { MH: {}, Storage: { getCachedLibrary: () => ({ favs }) } };
    new Function('window', m[0])(win);
    return win.MH.dejaSuivieAilleurs;
}

test('FEA-22 : même titre sur une autre source → signalé', () => {
    const f = dejaSuivie([{ mangaId: 'wc-1', source: 'weebcentral', title: 'One Piece' }]);
    const r = f('One  Piece !', 'mangadex', 'md-1');
    assert.ok(r);
    assert.strictEqual(r.source, 'weebcentral');
});

test('FEA-22 : même source, même œuvre, titre trop court ou différent → rien', () => {
    const f = dejaSuivie([{ mangaId: 'wc-1', source: 'weebcentral', title: 'One Piece' }, { mangaId: 'x', source: 'sushiscan', title: 'X' }]);
    assert.strictEqual(f('One Piece', 'weebcentral', 'wc-2'), null, 'même source : pas un doublon de source');
    assert.strictEqual(f('One Piece', 'mangadex', 'wc-1'), null, 'la même œuvre');
    assert.strictEqual(f('X', 'mangadex', 'y'), null, 'titre trop court pour rapprocher');
    assert.strictEqual(f('Berserk', 'mangadex', 'b'), null);
});

test('FEA-22 : les deux points d’ajout le disent, sans empêcher l’ajout', () => {
    // Le « Retiré des favoris » de l'autre branche recouvrait aussitôt l'avertissement.
    const clic = require('fs').readFileSync(require('path').join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'favori-clic.js'), 'utf8');
    assert.match(clic, /if \(willFav\) \{ if \(!MH\.signalerDoublonAjout\(meta\.title, meta\.source, id\)\) MH\.toast\('Ajouté aux favoris'\); \}/);
    assert.match(require('../../helpers/source-lecteur').sourcePage('serie.js'), /if \(!MH\.signalerDoublonAjout\(manga\.title, API\.sources\.current, manga\.id\)\) MH\.toast\('Ajoutée à ta bibliothèque'\);/);
});

test('FEA-16 : la reprise choisit la progression la plus récente qui a un chapitre', () => {
    const m = /function derniereLecture\(progression\) \{[\s\S]*?\n    \}/.exec(G);
    assert.ok(m);
    const f = new Function(m[0] + '; return derniereLecture;')();
    const r = f({
        a: { chapterId: 'a1', updatedAt: '2026-12-01T10:00:00Z' },
        b: { chapterId: 'b7', updatedAt: '2026-12-04T10:00:00Z', source: 'mangadex', page: 3 },
        c: { chapterId: null, updatedAt: '2026-12-05T10:00:00Z' },
    });
    assert.deepStrictEqual([r.mangaId, r.chapterId, r.page], ['b', 'b7', 3]);
    assert.strictEqual(f({}), null);
});

test('FEA-16 : le menu de la zone de notification propose « Reprendre la lecture »', () => {
    const rs = lire('desktop-tauri', 'src-tauri', 'src', 'main.rs');
    assert.match(rs, /MenuItem::with_id\(app, "reprendre", "Reprendre la lecture"/);
    assert.match(rs, /"reprendre" => \{[\s\S]*?location\.href = '\/accueil\.html\?reprendre=1'/);
    assert.match(G, /new URLSearchParams\(location\.search\)\.get\('reprendre'\) === '1'/);
});
