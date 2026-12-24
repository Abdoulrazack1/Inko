#!/usr/bin/env node
// ============================================================
// types/verifier.js — `npm run types` : tout le JavaScript, vérifié par TypeScript (ARC-05, ING-08)
// ------------------------------------------------------------
// Rien n'est compilé. TypeScript lit les fichiers tels qu'ils sont, avec leurs
// commentaires JSDoc : un nom qui n'existe pas, une propriété mal écrite, un
// argument de trop se voient avant d'ouvrir l'application.
//
// Tous les fichiers sont lus, et un fichier neuf doit être propre d'emblée.
// Ceux qui ne le sont pas encore sont dans reste.json, avec leur nombre
// d'erreurs : il ne peut que baisser. Le passage se fait ainsi fichier par
// fichier, sans jamais revenir en arrière.
//
//   npm run types                       # vérifie
//   npm run types -- --ecrire           # enregistre les progrès (jamais une hausse)
//   npm run types -- web/assets/js/x.js # montre les erreurs d'un fichier du reste
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const RACINE = path.resolve(__dirname, '../../..');
const RESTE = path.join(__dirname, 'reste.json');
const DOSSIERS = ['web/assets/js', 'server', 'extensions-community'];
// Copies prêtes à l'emploi, dépendances, essais et fichiers fabriqués.
const IGNORER = /(^|\/)(node_modules|test|uploads|backups|vendor)\/|\.min\.js$|^server\/extensions\/[^/]+\//;

function fichiers(dossier = null) {
    if (!dossier) return DOSSIERS.flatMap((d) => fichiers(d)).sort();
    return fs.readdirSync(path.join(RACINE, dossier), { withFileTypes: true }).flatMap((e) => {
        const f = `${dossier}/${e.name}`;
        if (IGNORER.test(e.isDirectory() ? f + '/' : f)) return [];
        return e.isDirectory() ? fichiers(f) : f.endsWith('.js') ? [f] : [];
    });
}

/** @returns {Map<string, string[]>} chaque fichier en défaut, et ses erreurs */
function erreurs(liste = fichiers()) {
    const { config } = ts.readConfigFile(path.join(__dirname, 'tsconfig.json'), ts.sys.readFile);
    const { options } = ts.convertCompilerOptionsFromJson(config.compilerOptions, __dirname);
    const entrees = [path.join(__dirname, 'globales.d.ts'), path.join(RACINE, 'extensions-community/extension.d.ts'), ...liste.map((f) => path.join(RACINE, f))];
    // Les paquets installés ne sont pas lus : le résultat serait autre selon que
    // `npm ci` a tourné ou non dans server/. Pour TypeScript, ce sont des `any`.
    const hote = ts.createCompilerHost(options);
    hote.resolveModuleNameLiterals = (noms, depuis, _r, opt) => noms.map((n) => (n.text.startsWith('.') ? ts.resolveModuleName(n.text, depuis, opt, hote) : { resolvedModule: undefined }));
    const programme = ts.createProgram(entrees, options, hote);
    const parFichier = new Map();
    const noter = (f, texte) => { if (!parFichier.has(f)) parFichier.set(f, []); parFichier.get(f).push(texte); };
    for (const d of ts.getPreEmitDiagnostics(programme)) {
        const texte = ts.flattenDiagnosticMessageText(d.messageText, ' ');
        if (d.code === 2307 && !/module '\./.test(texte)) continue;
        if (!d.file) { noter('tsconfig.json', texte); continue; }
        const f = path.relative(RACINE, d.file.fileName).split(path.sep).join('/');
        const { line } = d.file.getLineAndCharacterOfPosition(d.start || 0);
        noter(f, `${f}:${line + 1}  ${texte.slice(0, 220)}`);
    }
    return parFichier;
}

/** Ce qui est pire que prévu, et ce qui va mieux. */
function comparer(parFichier, reste) {
    const pires = [], progres = {};
    for (const [f, l] of parFichier) if (l.length > (reste[f] || 0)) pires.push({ fichier: f, avant: reste[f] || 0, erreurs: l });
    for (const [f, n] of Object.entries(reste)) { const l = parFichier.get(f); if (!l || l.length < n) progres[f] = l ? l.length : 0; }
    return { pires, progres };
}

module.exports = { fichiers, erreurs, comparer, RESTE };

if (require.main === module) {
    const [arg] = process.argv.slice(2);
    const liste = fichiers(), trouvees = erreurs(liste);
    if (arg && !arg.startsWith('--')) {
        const l = trouvees.get(arg) || [];
        console.log(l.join('\n') || `✔ ${arg} : aucune erreur`);
        process.exit(0);
    }
    const { pires, progres } = comparer(trouvees, JSON.parse(fs.readFileSync(RESTE, 'utf8')));
    if (pires.length) {
        for (const p of pires) {
            console.error(`✖ ${p.fichier} : ${p.erreurs.length} erreur(s) de type${p.avant ? `, ${p.avant} avant` : ''}`);
            p.erreurs.slice(0, 15).forEach((e) => console.error('    ' + e));
        }
        process.exit(1);
    }
    if (arg === '--ecrire') fs.writeFileSync(RESTE, JSON.stringify(Object.fromEntries([...trouvees].map(([f, l]) => [f, l.length]).sort((a, b) => (a[0] < b[0] ? -1 : 1))), null, 1) + '\n');
    const total = [...trouvees.values()].reduce((n, l) => n + l.length, 0);
    console.log(`✔ ${liste.length} fichiers lus, ${liste.length - trouvees.size} sans erreur ; ${total} erreurs dans les ${trouvees.size} autres`);
    if (arg !== '--ecrire' && Object.keys(progres).length) console.log(`  Mieux qu'avant pour ${Object.keys(progres).length} fichier(s) : npm run types -- --ecrire`);
}
