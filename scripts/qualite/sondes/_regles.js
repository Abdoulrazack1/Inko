// _regles — les règles ESLint du dépôt, au service des sondes.
//
// Une expression régulière ne sait pas si `${COLONNES}` est une constante écrite
// vingt lignes plus haut ou une valeur venue du réseau : la sonde de sécurité
// rendait 52 requêtes « graves » dont aucune ne l'était. Ces règles lisent le
// code, suivent les noms, et servent aussi à chaque demande de fusion.
'use strict';
const { Linter } = require('eslint');

const plugins = { inko: { rules: {
    'innerhtml-echappe': require('../regles-eslint/innerhtml-echappe'),
    'sql-parametre': require('../regles-eslint/sql-parametre'),
} } };
const linter = new Linter();

/** Les messages d'une règle sur un texte : [{ ligne, message, extrait }]. */
function relever(texte, regles) {
    const lignes = texte.split('\n');
    return linter.verify(texte, [{
        files: ['**/*.js'], plugins, rules: Object.fromEntries(regles.map((r) => [r, 'error'])),
        languageOptions: { ecmaVersion: 2023, sourceType: 'commonjs' },
        linterOptions: { reportUnusedDisableDirectives: 'off' },
    }], 'x.js').filter((m) => regles.includes(m.ruleId))
        .map((m) => ({ regle: m.ruleId, ligne: m.line, message: m.message, extrait: (lignes[m.line - 1] || '').trim().slice(0, 160) }));
}

/** Les fonctions nommées d'un texte et leur vraie longueur : [{ nom, ligne, longueur }]. */
function fonctions(texte) {
    const out = [];
    linter.verify(texte, [{
        files: ['**/*.js'], rules: { 'x/mesurer': 'error' }, languageOptions: { ecmaVersion: 2023, sourceType: 'commonjs' },
        plugins: { x: { rules: { mesurer: { create: () => {
            const garder = (id, n) => { if (id && id.type === 'Identifier') out.push({ nom: id.name, ligne: n.loc.start.line, longueur: n.loc.end.line - n.loc.start.line + 1 }); };
            return {
                FunctionDeclaration: (n) => garder(n.id, n),
                VariableDeclarator: (n) => { if (n.init && /^(Arrow)?FunctionExpression$/.test(n.init.type)) garder(n.id, n); },
            };
        } } } } },
    }], 'x.js');
    return out;
}

module.exports = { relever, fonctions };
