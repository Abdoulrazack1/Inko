// ROM-11 : remplacements personnalisés dans les romans.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'remplacements-texte.js'), 'utf8');
const window = {};
vm.runInNewContext(SRC, { window });
const R = window.MH.remplacements;
const appliquer = (paires, t) => R.compiler(paires)(t);

test('lireLigne : les séparateurs acceptés, et ce qui est refusé', () => {
    for (const l of ['Lin Fung → Lin Feng', 'Lin Fung -> Lin Feng', 'Lin Fung => Lin Feng', 'Lin Fung=Lin Feng']) assert.deepStrictEqual([...R.lireLigne(l)], ['Lin Fung', 'Lin Feng'], l);
    for (const l of ['', 'Lin Fung', '→ Lin', 'Lin →', 'Lin → Lin', 'x'.repeat(81) + ' → y']) assert.strictEqual(R.lireLigne(l), null, l);
});

test('mots entiers, casse respectée', () => {
    const r = appliquer([['Lin', 'Ling']], 'Lin regarda Linda ; lin, Lin. ALin');
    assert.strictEqual(r.texte, 'Ling regarda Linda ; lin, Ling. ALin');
    assert.strictEqual(r.n, 2);
    assert.strictEqual(appliquer([['Élodie', 'Lou']], 'Élodie, Élodies, l’Élodie').texte, 'Lou, Élodies, l’Lou');
});

test('le plus long d’abord, et tout en même temps (pas de chaîne)', () => {
    assert.strictEqual(appliquer([['Lin', 'X'], ['Lin Feng', 'Y']], 'Lin Feng et Lin').texte, 'Y et X');
    assert.strictEqual(appliquer([['A', 'B'], ['B', 'C']], 'A B').texte, 'B C');
});

test('les caractères spéciaux du mot sont pris tels quels', () => {
    assert.strictEqual(appliquer([['M.', 'Monsieur']], 'M. Dupont, MX').texte, 'Monsieur Dupont, MX');
    assert.strictEqual(appliquer([['(Sam)', 'Sam']], 'dit (Sam) hier').texte, 'dit (Sam) hier'.replace('(Sam)', 'Sam'));
});

test('propres : la première règle gagne pour le même mot, rien d’invalide', () => {
    assert.deepStrictEqual([...R.propres([['Lin', 'A'], ['Lin', 'B'], ['', 'x'], 'pas une paire'])].map((p) => [...p]), [['Lin', 'A']]);
    assert.strictEqual(R.compiler([]), null);
});

test('une règle écrite pendant la lecture du hub n’est pas défaite par sa réponse', async () => {
    const prefs = {};
    let rendre;
    const w = {
        Storage: { getPref: (k) => prefs[k], setPref: (k, v) => { prefs[k] = v; } },
        API: { isLoggedIn: () => true, me: {
            settings: () => new Promise((r) => { rendre = r; }),
            saveSettings: async () => ({ ok: true }),
        } },
    };
    vm.runInNewContext(SRC, { window: w });
    const M = w.MH.remplacements;
    const lecture = M.recevoir();
    assert.ok(M.ajouter('novelbin', 'r1', 'Lin Fung', 'Lin Feng'));
    rendre({ remplacementsRomans: JSON.stringify({ sources: {}, series: {} }) });
    await lecture;
    assert.deepStrictEqual([...M.pour('novelbin', 'r1')].map((p) => [...p]), [['Lin Fung', 'Lin Feng']]);
    // Sans écriture entre-temps, la version du hub s'applique.
    const ensuite = M.recevoir();
    rendre({ remplacementsRomans: JSON.stringify({ sources: {}, series: {} }) });
    await ensuite;
    assert.strictEqual(M.pour('novelbin', 'r1').length, 0);
});
