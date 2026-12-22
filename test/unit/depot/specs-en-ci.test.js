// TST-11 : onze essais de bout en bout étaient écrits et verts, mais aucun
// workflow ne les lançait. Un défaut réel (la fenêtre des retraits plus haute
// que l'écran) y est resté caché. Une spec est lancée, ou nommée ici.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const RACINE = path.join(__dirname, '..', '..', '..');

// Des instruments de mesure, lancés à la main : ils écrivent un rapport dans
// docs/audit/rapports et durent plusieurs minutes.
const A_LA_MAIN = ['audit-clavier-etats', 'audit-controles', 'audit-i18n', 'audit-mobile'];

test('chaque essai de bout en bout est lancé par un workflow', () => {
    const dossier = path.join(RACINE, '.github', 'workflows');
    const workflows = fs.readdirSync(dossier).map((f) => fs.readFileSync(path.join(dossier, f), 'utf8')).join('\n');
    const specs = fs.readdirSync(path.join(RACINE, 'test', 'e2e'))
        .filter((f) => f.endsWith('.spec.js')).map((f) => f.slice(0, -'.spec.js'.length));
    assert.ok(specs.length > 100, 'les essais sont bien lus');
    const lancee = (nom) => new RegExp(`[/\\s]${nom.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\.spec\\.js)?(\\s|$)`, 'm').test(workflows);
    assert.deepStrictEqual(specs.filter((n) => !lancee(n) && !A_LA_MAIN.includes(n)), []);
    assert.deepStrictEqual(A_LA_MAIN.filter((n) => !specs.includes(n) || lancee(n)), [], 'la liste reste juste');
});
