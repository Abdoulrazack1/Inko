'use strict';
// MOB-36 : qui passe devant qui se lit dans des paliers nommés (--plan-…), et
// un sélecteur ne dit pas deux choses différentes dans la même feuille.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { analyser, CSS_SITE } = require('../../../scripts/qualite/audit-css');

const RACINE = path.join(__dirname, '..', '..', '..');

test('aucune feuille ne déclare deux valeurs contraires pour le même sélecteur', () => {
    assert.deepEqual(analyser(CSS_SITE).conflits, []);
});

test('l’outil voit un vrai conflit, mais pas un repli écrit dans la même règle', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-css-'));
    try {
        fs.writeFileSync(path.join(dir, 'a.css'), '.a { height: 100vh; height: 100dvh }\n.b { width: 1px }\n.b { width: 2px }\n');
        assert.deepEqual(analyser(dir).conflits, [{ ou: 'a.css » .b|width', valeurs: ['1px', '2px'] }]);
    } finally { fs.rmSync(dir, { recursive: true }); }
});

test('au-dessus de 10 000, un rang porte un nom', () => {
    const fichiers = ['css', 'js'].flatMap((d) => {
        const dossier = path.join(RACINE, 'web', 'assets', d);
        return fs.readdirSync(dossier).filter((f) => /\.(css|js)$/.test(f)).map((f) => path.join(dossier, f));
    });
    const nus = fichiers.flatMap((f) => [...fs.readFileSync(f, 'utf8').matchAll(/z-?index['"]?\s*[:=]\s*['"`]?(\d{5,})/gi)]
        .filter((m) => +m[1] > 10000).map((m) => `${path.basename(f)} : ${m[1]}`));
    assert.deepEqual(nus, [], 'utiliser var(--plan-…), défini dans design/jetons.json');
});

test('un message passe devant une fenêtre, une fenêtre devant une feuille', () => {
    const jetons = fs.readFileSync(path.join(CSS_SITE, 'global.css'), 'utf8')
        + fs.readdirSync(CSS_SITE).filter((f) => /jeton/.test(f)).map((f) => fs.readFileSync(path.join(CSS_SITE, f), 'utf8')).join('');
    const rang = (n) => +(jetons.match(new RegExp(`--plan-${n}:\\s*(\\d+)`)) || [])[1];
    const ordre = ['menu', 'accueil', 'feuille', 'fenetre', 'message', 'bulle', 'verrou'].map(rang);
    assert.ok(ordre.every((v, i) => v > (i ? ordre[i - 1] : 0)), ordre.join(' < '));
});

// C21 : un « !important » de plus se paie à la retouche suivante. Ceux qui
// restent battent un style en ligne ou un réglage de l'appareil (contraste,
// animations réduites, liseuse) ; le reste se règle par un sélecteur plus précis.
test('pas un « !important » de plus', () => {
    const PLAFONDS = { 'accueil.css': 4, 'barre-lecteur.css': 2, 'blocs.css': 2, 'chapitre.css': 20, 'encre.css': 10, 'global.css': 32, 'hub.css': 10, 'lecture.css': 4, 'parametres.css': 2, 'stats.css': 1 };
    for (const f of fs.readdirSync(CSS_SITE).filter((n) => n.endsWith('.css'))) {
        const n = (fs.readFileSync(path.join(CSS_SITE, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').match(/!important/g) || []).length;
        assert.equal(n, PLAFONDS[f] || 0, `${f} : plus haut, préciser le sélecteur ; plus bas, baisser le chiffre ici`);
    }
});
