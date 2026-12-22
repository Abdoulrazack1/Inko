// UXD-17 : une seule porte pour les vibrations, sinon le réglage en laisse passer.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const JS = path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js');
const lire = (f) => fs.readFileSync(path.join(JS, f), 'utf8');

test('personne ne vibre sans passer par MH.vibrer', () => {
    const fautes = fs.readdirSync(JS).filter((f) => f.endsWith('.js') && !['vibrations.js', 'natif.js'].includes(f))
        .filter((f) => /navigator\.vibrate|INKO_NATIF\??\.vibrer/.test(lire(f)));
    assert.deepEqual(fautes, []);
});

test('chaque secousse demandée existe, sur le site et dans l’application', () => {
    const connues = /DUREES = \{([^}]*)\}/.exec(lire('vibrations.js'))?.[1] || '';
    const demandees = new Set();
    for (const f of fs.readdirSync(JS).filter((x) => x.endsWith('.js'))) {
        for (const m of lire(f).matchAll(/vibrer(?:\?\.)?\('(\w+)'\)/g)) demandees.add(m[1]);
    }
    assert.ok(demandees.size >= 6, [...demandees].join(', '));
    for (const g of demandees) assert.match(connues, new RegExp(`\\b${g}:`), g);
});
