#!/usr/bin/env node
// ============================================================
// mutations.js — un test qui survit à une mutation ne vérifie rien (TST-09)
// ------------------------------------------------------------
// Pour chaque module PUR de la liste : on fausse une chose à la fois (un
// opérateur, un nombre, un booléen, une condition, un `return`), on relance
// ses tests, et l'on compte les mutants que personne n'a remarqués.
//
//   node scripts-ci/qualite/mutations.js                 tous les modules
//   node scripts-ci/qualite/mutations.js type-image      un seul, avec ses survivants
//   node scripts-ci/qualite/mutations.js --check         échoue sous le seuil (CI)
//
// Le fichier du dépôt n'est JAMAIS modifié : chaque processus de test reçoit
// le code muté par `--require`, en mémoire. Pas de Stryker : l'analyseur
// `espree` est déjà là (ESLint), et dix modules n'appellent pas un cadre.
//
// Un score de 100 % n'est pas le but. Certains mutants sont ÉQUIVALENTS
// (`slice(0, 1024)` ou `1025` : aucun test ne peut les distinguer). Le seuil
// de chaque module est ce qu'il atteint aujourd'hui : il ne redescend pas.
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const RACINE = path.join(__dirname, '..', '..');
const MODULES = JSON.parse(fs.readFileSync(path.join(__dirname, 'mutations.json'), 'utf8'));

const OPERATEURS = {
    '===': '!==', '!==': '===', '==': '!=', '!=': '==', '<': '<=', '<=': '<', '>': '>=', '>=': '>',
    '+': '-', '-': '+', '*': '/', '/': '*', '&&': '||', '||': '&&',
};

/** Toutes les mutations d'un code : { debut, fin, par, ligne, quoi }. */
function muter(code) {
    const espree = require('espree');
    const arbre = espree.parse(code, { ecmaVersion: 2023, sourceType: 'commonjs', range: true, loc: true, tokens: true });
    const out = [];
    const ajouter = (n, debut, fin, par) => out.push({ debut, fin, par, ligne: n.loc.start.line, quoi: `${code.slice(debut, fin).replace(/\s+/g, ' ').slice(0, 50)} → ${par}` });
    const visiter = (n) => {
        if (!n || typeof n.type !== 'string') return;
        if ((n.type === 'BinaryExpression' || n.type === 'LogicalExpression') && OPERATEURS[n.operator]) {
            // `'a' + b` : une concaténation n'est pas une somme, sa mutation ne dit rien.
            const texte = n.operator === '+' && [n.left, n.right].some(x => (x.type === 'Literal' && typeof x.value === 'string') || x.type === 'TemplateLiteral');
            const op = arbre.tokens.find(t => t.range[0] >= n.left.range[1] && t.range[1] <= n.right.range[0] && t.value === n.operator);
            if (op && !texte) ajouter(n, op.range[0], op.range[1], OPERATEURS[n.operator]);
        }
        if (n.type === 'Literal' && typeof n.value === 'number') ajouter(n, ...n.range, String(n.value + 1));
        if (n.type === 'Literal' && typeof n.value === 'boolean') ajouter(n, ...n.range, String(!n.value));
        if (n.type === 'UnaryExpression' && n.operator === '!') ajouter(n, n.range[0], n.range[0] + 1, '');
        if (n.type === 'IfStatement') { ajouter(n, ...n.test.range, 'true'); ajouter(n, ...n.test.range, 'false'); }
        if (n.type === 'ReturnStatement' && n.argument && !(n.argument.type === 'Literal' && n.argument.value === null)) ajouter(n, ...n.argument.range, 'null');
        for (const k of Object.keys(n)) {
            if (k === 'tokens' || k === 'loc' || k === 'range' || k === 'comments') continue;
            const v = n[k];
            if (Array.isArray(v)) v.forEach(visiter); else if (v && typeof v === 'object') visiter(v);
        }
    };
    visiter(arbre);
    return out;
}

const appliquer = (code, m) => code.slice(0, m.debut) + m.par + code.slice(m.fin);

// Chargé dans chaque processus de test : remplace la source du seul module visé.
const CROCHET = `
const fs = require('fs'); const path = require('path');
const cible = path.resolve(process.env.MUTATION_CIBLE).toLowerCase();
const defaut = require.extensions['.js'];
require.extensions['.js'] = function (m, f) {
    if (path.resolve(f).toLowerCase() !== cible) return defaut(m, f);
    m._compile(fs.readFileSync(process.env.MUTATION_CODE, 'utf8'), f);
};`;

function lancer(crochet, cible, codeMute, t) {
    return new Promise((ok) => {
        // Le fichier de test directement, sans `--test` : ce mode relance un
        // processus par fichier et n'y transmet pas `--require`.
        const p = spawn(process.execPath, ['--require', crochet, path.join(RACINE, t)], {
            cwd: path.join(RACINE, 'server'), stdio: 'ignore', windowsHide: true, timeout: 60_000,
            env: { ...process.env, NODE_ENV: 'test', MUTATION_CIBLE: cible, MUTATION_CODE: codeMute },
        });
        p.on('close', (c) => ok(c === 0));
        p.on('error', () => ok(false));
    });
}

/** Les tests passent-ils avec ce code ? Un mutant qui boucle est tué par le délai. */
async function tester(crochet, cible, code, tests, tmp, n) {
    const f = path.join(tmp, `mutant-${n}.js`);
    fs.writeFileSync(f, code);
    try {
        for (const t of tests) if (!await lancer(crochet, cible, f, t)) return false;
        return true;
    } finally { fs.rmSync(f, { force: true }); }
}

async function eprouver(nom, { fichier, tests }) {
    const cible = path.join(RACINE, fichier);
    const code = fs.readFileSync(cible, 'utf8');
    const mutants = muter(code);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-mutations-'));
    const crochet = path.join(tmp, 'crochet.js');
    fs.writeFileSync(crochet, CROCHET);
    try {
        // Témoin : sans mutation, tout doit passer — sinon chaque mutant
        // paraîtrait tué, et le score serait parfait pour rien.
        if (!await tester(crochet, cible, code, tests, tmp, 'temoin')) throw new Error(`${nom} : ses tests échouent sans mutation`);
        // Et le crochet doit vraiment servir le code reçu.
        if (await tester(crochet, cible, 'throw new Error("mutation");', tests, tmp, 'controle')) throw new Error(`${nom} : ces tests ne chargent pas ${fichier}`);
        const survivants = [];
        let i = 0;
        await Promise.all(Array.from({ length: Math.max(2, Math.min(8, os.cpus().length - 1)) }, async () => {
            while (i < mutants.length) { const k = i++; if (await tester(crochet, cible, appliquer(code, mutants[k]), tests, tmp, k)) survivants.push(mutants[k]); }
        }));
        return { total: mutants.length, survivants: survivants.sort((a, b) => a.debut - b.debut), score: Math.floor(100 * (mutants.length - survivants.length) / mutants.length) };
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

if (require.main === module) {
    (async () => {
        const check = process.argv.includes('--check');
        const choix = process.argv.slice(2).filter(a => !a.startsWith('--'));
        const inconnus = choix.filter(c => !MODULES[c]);
        if (inconnus.length) { console.error(`✖ module inconnu : ${inconnus.join(', ')} (${Object.keys(MODULES).join(', ')})`); process.exit(2); }
        let sous = 0;
        for (const nom of choix.length ? choix : Object.keys(MODULES)) {
            const r = await eprouver(nom, MODULES[nom]);
            const ok = r.score >= MODULES[nom].seuil;
            if (!ok) sous++;
            console.log(`${ok ? '✔' : '✖'} ${nom.padEnd(18)} ${r.score} % (seuil ${MODULES[nom].seuil}) — ${r.total - r.survivants.length}/${r.total} mutants tués`);
            if (choix.length || !ok) for (const s of r.survivants) console.log(`    ${MODULES[nom].fichier}:${s.ligne}  ${s.quoi}`);
        }
        process.exit(check && sous ? 1 : 0);
    })().catch(e => { console.error('✖ ' + (e.message || e)); process.exit(1); });
}

module.exports = { muter, appliquer, eprouver, MODULES };
