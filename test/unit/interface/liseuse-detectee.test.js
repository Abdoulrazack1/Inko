// PLT-14 : une liseuse reconnue se voit proposer le mode liseuse, une fois.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const RACINE = path.join(__dirname, '..', '..', '..');
const src = fs.readFileSync(path.join(RACINE, 'web', 'assets', 'js', 'global.js'), 'utf8');

const re = new RegExp(/const LISEUSES = \/(.+)\/i;/.exec(src)[1].replace(/\\\\/g, '\\'), 'i');

test('les liseuses courantes sont reconnues, pas les téléphones ni les ordinateurs', () => {
    for (const ua of [
        'Mozilla/5.0 (Linux; U; Android 2.0; en-us;) AppleWebKit/538.1 (KHTML, like Gecko) Version/4.0 Mobile Safari/538.1 (Kobo Touch 0384/4.38.21908)',
        'Mozilla/5.0 (X11; U; Linux armv7l like Android; en-us) AppleWebKit/531.2+ (KHTML, like Gecko) Version/5.0 Safari/533.2+ Kindle/3.0+',
        'Mozilla/5.0 (Linux; Android 8.1; PocketBook InkPad Color 3) AppleWebKit/537.36 Chrome/75 Safari/537.36',
        'Mozilla/5.0 (Linux; Android 11; BOOX Tab Ultra) AppleWebKit/537.36 Chrome/112 Mobile Safari/537.36',
        'Mozilla/5.0 (Linux; Android 9; tolino vision 6) AppleWebKit/537.36',
    ]) assert.ok(re.test(ua), ua);
    for (const ua of [
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36',
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36',
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148',
    ]) assert.ok(!re.test(ua), ua);
});

test('la proposition ne change rien sans geste, et ne revient pas', () => {
    const module = fs.readFileSync(path.join(RACINE, 'web', 'assets', 'js', 'liseuse-propose.js'), 'utf8');
    const bloc = /function proposerLiseuse\(\) \{[\s\S]*?\n    \}\n/.exec(module)[0];
    assert.match(bloc, /getPref\('encre'\) != null \|\| S\.getPref\('encre_propose'\) === 'oui'/);
    // `encre_propose` est posé AVANT l'affichage : fermer l'onglet compte comme une réponse.
    assert.ok(bloc.indexOf("setPref('encre_propose', 'oui')") < bloc.indexOf('appendChild(bar)'));
    // `encre` n'est posé que dans le clic sur « Activer ».
    assert.strictEqual(bloc.match(/setPref\('encre', 'oui'\)/g).length, 1);
    assert.ok(bloc.indexOf("setPref('encre', 'oui')") > bloc.indexOf("oui.addEventListener('click'"));
});
