// Les modules que le hub partage avec la page (livres audio, clubs, recherches
// enregistrées…) donnent à la page leur objet, une fois passés dans le paquet
// Android. Vu sur émulateur : l'accueil mourait sur « MHCriteres is undefined ».
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const abaisserJs = require('../../../scripts/mobile/abaisser-js');

const JS = path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js');
let esbuild = null;
try { esbuild = require('esbuild'); } catch (e) { /* le paquet copie alors tel quel */ }

/** Ce que la page y gagne : les noms posés sur `window` et sur `window.MH`. */
function noms(code) {
    const window = { MH: {} };
    vm.runInNewContext(code, { window, URLSearchParams, console });
    return [...Object.keys(window).filter((k) => k !== 'MH'), ...Object.keys(window.MH).map((k) => 'MH.' + k)].sort();
}

const partages = fs.readdirSync(JS).filter((f) => f.endsWith('.js') && /\btypeof module\b/.test(fs.readFileSync(path.join(JS, f), 'utf8')));

test('chaque module partagé arrive dans la page de l’app comme dans le navigateur', { skip: !esbuild && 'esbuild absent' }, () => {
    assert.ok(partages.length >= 2, 'les modules partagés sont bien repérés');
    for (const f of partages) {
        const code = fs.readFileSync(path.join(JS, f), 'utf8');
        const voulu = noms(code);
        assert.ok(voulu.length, `${f} ne donne rien à la page`);
        assert.deepEqual(noms(abaisserJs(esbuild, code, 'chrome61')), voulu, f);
    }
});

test('un script ordinaire garde sa forme, et un vrai module Node est refusé', { skip: !esbuild && 'esbuild absent' }, () => {
    assert.match(abaisserJs(esbuild, 'const a = window.x?.y;', 'chrome61'), /^\(\(\) => \{/);
    assert.throws(() => abaisserJs(esbuild, 'module.exports = 1;', 'chrome61'), /module Node/);
});
