#!/usr/bin/env node
// classer-tests.js — que prouve chaque fichier de test ? (audit TST-01)
//   node scripts/qualite/classer-tests.js            résumé et modules sans preuve
//   node scripts/qualite/classer-tests.js --liste    chaque fichier et sa classe
//
// · navigateur   : Playwright, l'application entière
// · base         : le serveur contre une vraie base jetable
// · comportement : le code est chargé et exécuté
// · décision     : le test lit le source et fige un choix ; il ne prouve pas
//                  que le code marche
'use strict';
const fs = require('fs');
const path = require('path');
const RACINE = path.resolve(__dirname, '..', '..');

const EXECUTE = /JSDOM|jsdom|loadScripts|loadGlobal|ouvrirPage|runInContext|runInNewContext|new Function\(|helpers\/extraire|\.eval\(|require\((['"`])(?:\.\.\/)+(?:server|scripts|assets|lib|controllers|middleware|db|config|services|extensions|routes|app|bin|utils|jobs)\b|require\(path\.join\(|execFileSync|spawnSync|spawn\(|fork\(/;
function classer(dossier, source) {
    if (dossier === 'test/e2e') return 'navigateur';
    if (/process\.env\.DB_NAME\s*=/.test(source)) return 'base';
    return EXECUTE.test(source) ? 'comportement' : 'décision';
}
function inventaire() {
    const r = [];
    for (const dossier of ['test/unit', 'server/test', 'test/e2e']) {
        for (const f of fs.readdirSync(path.join(RACINE, dossier), { recursive: true }).map(f => f.replace(/\\/g, '/')).sort()) {
            if (!/\.(test|spec)\.js$/.test(f)) continue;
            const source = fs.readFileSync(path.join(RACINE, dossier, f), 'utf8');
            r.push({ fichier: `${dossier}/${f}`, classe: classer(dossier, source), source });
        }
    }
    return r;
}
/** Les pages qu'un test ouvre chargent leurs modules : ils comptent comme exécutés. */
function modulesExecutes(tests) {
    const par = {};
    const noter = (m, t) => { (par[m] = par[m] || new Set()).add(t.fichier); };
    for (const t of tests) {
        if (t.classe === 'décision' || t.classe === 'base') continue;
        for (const m of t.source.matchAll(/['"`/]([\w-]+\.js)['"`]/g)) noter(m[1], t);
        for (const m of t.source.matchAll(/([\w-]+\.html)/g)) {
            const page = path.join(RACINE, 'web', m[1]);
            if (!fs.existsSync(page)) continue;
            for (const s of fs.readFileSync(page, 'utf8').matchAll(/src="assets\/js\/([\w-]+\.js)"/g)) noter(s[1], t);
        }
    }
    return par;
}
module.exports = { inventaire, modulesExecutes, classer };

if (require.main === module) {
    const tests = inventaire();
    if (process.argv.includes('--liste')) for (const t of tests) console.log(t.classe.padEnd(13), t.fichier);
    const n = {};
    for (const t of tests) n[t.classe] = (n[t.classe] || 0) + 1;
    console.log(Object.entries(n).map(([c, k]) => `${c} : ${k}`).join(' · '), `· total : ${tests.length}`);
    const par = modulesExecutes(tests);
    const sans = fs.readdirSync(path.join(RACINE, 'web', 'assets', 'js')).filter((f) => f.endsWith('.js') && !par[f]);
    console.log(`Modules de l'interface qu'aucun test n'exécute : ${sans.join(', ') || 'aucun'}`);
}
