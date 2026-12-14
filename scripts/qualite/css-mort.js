#!/usr/bin/env node
// ============================================================
// css-mort.js — les règles CSS que rien ne peut atteindre (PER-06)
// ------------------------------------------------------------
//   node scripts/qualite/css-mort.js            liste, par feuille
//   node scripts/qualite/css-mort.js --check    échoue s'il y en a (CI)
//   node scripts/qualite/css-mort.js --retirer  les ôte des feuilles
//
// Une classe est morte si son nom n'apparaît NULLE PART hors des feuilles
// (pages, scripts, app de bureau, serveur), et si aucun script ne peut la
// fabriquer : `'etat-' + x`, `etat-${x}` protègent tout ce qui commence par
// « etat- », et `${x}-actif` tout ce qui finit par « -actif ».
// Dans le doute, la règle reste : une règle de trop coûte quelques octets,
// une règle retirée à tort casse un écran.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');

const RACINE = path.join(__dirname, '..', '..');
const CSS = path.join(RACINE, 'web', 'assets', 'css');

function parcourir(dir, ext, out = []) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.name === 'node_modules' || e.name === 'target' || e.name === 'resources' || e.name === 'test') continue;
        const p = path.join(dir, e.name);
        if (e.isDirectory()) parcourir(p, ext, out); else if (ext.test(e.name)) out.push(p);
    }
    return out;
}

/** Tout ce qui peut porter une classe, commentaires compris : le doute profite à la règle. */
function corpus() {
    const f = [
        ...fs.readdirSync(path.join(RACINE, 'web')).filter(x => /\.html$|^service-worker\.js$/.test(x)).map(x => path.join(RACINE, 'web', x)),
        ...parcourir(path.join(RACINE, 'web', 'assets', 'js'), /\.(js|html)$/),
        ...parcourir(path.join(RACINE, 'web', 'assets', 'vendor'), /\.(js|css)$/),
        ...parcourir(path.join(RACINE, 'desktop-tauri'), /\.(js|html|rs)$/),
        ...['lib', 'controllers', 'routes', 'middleware'].flatMap(d => parcourir(path.join(RACINE, 'server', d), /\.js$/)),
    ];
    return f.map(x => fs.readFileSync(x, 'utf8')).join('\n');
}

function fabrique(texte) {
    const debuts = new Set(), fins = new Set(), bases = new Set();
    for (const m of texte.matchAll(/([a-zA-Z][\w-]*)\$\{/g)) debuts.add(m[1]);
    for (const m of texte.matchAll(/([a-zA-Z][\w-]*[-_])['"`]\s*(?:\+|\))/g)) debuts.add(m[1]);
    // Sans tiret — `'l' + niveau` — seul un chiffre ou une majuscule peut suivre :
    // sinon chaque mot concaténé protégerait la moitié du dictionnaire.
    for (const m of texte.matchAll(/([a-zA-Z][\w-]*)['"`]\s*\+/g)) bases.add(m[1]);
    for (const m of texte.matchAll(/\}([-_][\w-]+)/g)) fins.add(m[1]);
    for (const m of texte.matchAll(/\+\s*['"`]([-_][\w-]+)/g)) fins.add(m[1]);
    return { debuts: [...debuts], fins: [...fins], bases };
}

function juge(texte = corpus()) {
    const mots = new Set(texte.match(/[a-zA-Z_][\w-]*/g));
    const { debuts, fins, bases } = fabrique(texte);
    const composee = (c) => { for (let i = 1; i < c.length; i++) if (/[0-9A-Z]/.test(c[i]) && bases.has(c.slice(0, i))) return true; return false; };
    const memo = new Map();
    return (c) => {
        if (!memo.has(c)) memo.set(c, !mots.has(c) && !debuts.some(d => c.startsWith(d)) && !fins.some(x => c.endsWith(x)) && !composee(c));
        return memo.get(c);
    };
}

/** Coupe une liste de sélecteurs aux virgules de premier niveau. */
function couper(sel) {
    const out = []; let p = 0, d = 0, q = '';
    for (let i = 0; i < sel.length; i++) {
        const c = sel[i];
        if (q) { if (c === q) q = ''; } else if (c === '"' || c === "'") q = c;
        else if (c === '(' || c === '[') p++; else if (c === ')' || c === ']') p--;
        else if (c === ',' && !p) { out.push(sel.slice(d, i)); d = i + 1; }
    }
    out.push(sel.slice(d)); return out;
}

/** Un sélecteur est mort s'il EXIGE une classe morte (une classe citée dans :not() ou :is() n'exige rien). */
function selecteurMort(sel, morte) {
    let s = sel.replace(/\/\*[\s\S]*?\*\//g, '').replace(/"[^"]*"|'[^']*'/g, '');
    for (let avant; avant !== s;) { avant = s; s = s.replace(/\([^()]*\)/g, ''); }
    return [...s.matchAll(/\.(-?[a-zA-Z_][\w-]*)/g)].some(m => morte(m[1]));
}

/**
 * Parcourt les règles d'une feuille ; rend les plages à retirer.
 * @returns {{ debut: number, fin: number, par: string, selecteur: string }[]}
 */
function plagesMortes(css, morte) {
    const out = [];
    const lire = (debut, fin) => {                       // une liste de règles
        let i = debut, d = debut;
        while (i < fin) {
            if (css.startsWith('/*', i)) { const f = css.indexOf('*/', i + 2) + 2; if (!css.slice(d, i).trim()) d = f; i = f; continue; }
            const c = css[i];
            if (c === '"' || c === "'") { i++; while (css[i] !== c) i += css[i] === '\\' ? 2 : 1; i++; continue; }
            if (c === ';') { i++; d = i; continue; }
            if (c === '}') return;
            if (c !== '{') { i++; continue; }
            let n = 1, j = i + 1;
            while (n && j < fin) {
                if (css.startsWith('/*', j)) { j = css.indexOf('*/', j + 2) + 2; continue; }
                const k = css[j];
                if (k === '"' || k === "'") { j++; while (css[j] !== k) j += css[j] === '\\' ? 2 : 1; } else if (k === '{') n++; else if (k === '}') n--;
                j++;
            }
            const brut = css.slice(d, i), sel = brut.trim();
            const ou = d + brut.search(/\S/);
            if (/^@(media|supports|layer|container)/.test(sel)) lire(i + 1, j - 1);
            else if (!sel.startsWith('@')) {
                const l = couper(brut), gardes = l.filter(x => !selecteurMort(x, morte));
                if (!gardes.length) out.push({ debut: ou, fin: j, par: '', selecteur: sel });
                else if (gardes.length < l.length) out.push({ debut: ou, fin: i, par: gardes.join(',').trim() + ' ', selecteur: l.filter(x => selecteurMort(x, morte)).map(x => x.trim()).join(', ') });
            }
            i = j; d = j;
        }
    };
    lire(0, css.length);
    return out;
}

/** Regroupe les règles entières qui se suivent : leur titre commun part avec elles. */
function grouper(css, plages) {
    const out = [];
    for (const p of [...plages].sort((a, b) => a.debut - b.debut)) {
        const d = out.at(-1);
        if (d && !d.par && !p.par && !css.slice(d.fin, p.debut).trim()) d.fin = p.fin; else out.push({ ...p });
    }
    return out;
}

function retirer(css, plages) {
    let s = css;
    for (const p of grouper(css, plages).reverse()) {
        let { debut, fin } = p;
        if (!p.par) {
            // Un commentaire qui ne titrait que ces règles : ce qui suit est un
            // autre commentaire, la fin du bloc ou celle du fichier.
            const avant = s.slice(0, debut).trimEnd();
            if (avant.endsWith('*/') && /^\s*(\/\*|\}|$)/.test(s.slice(fin))) {
                const c = avant.lastIndexOf('/*');
                if (c > 0 && !s.slice(s.lastIndexOf('\n', c) + 1, c).trim()) debut = c;
            }
            const note = /^[ \t]*\/\*[^\n]*\*\/(?=[ \t]*\r?\n)/.exec(s.slice(fin));   // annotation en bout de ligne
            if (note) fin += note[0].length;
            const dl = s.lastIndexOf('\n', debut - 1) + 1;
            const fl = s.indexOf('\n', fin);
            if (!s.slice(dl, debut).trim() && fl >= 0 && !s.slice(fin, fl).trim()) { debut = dl; fin = fl + 1; }
        }
        s = s.slice(0, debut) + p.par + s.slice(fin);
    }
    if (s === css) return s;
    // Blocs @media vidés, puis lignes blanches en double.
    for (let avant; avant !== s;) { avant = s; s = s.replace(/@(?:media|supports)[^{};]*\{\s*\}[ \t]*\r?\n?/g, ''); }
    return s.replace(/(\r?\n)(?:[ \t]*\r?\n){2,}/g, '$1$1');
}

if (require.main === module) {
    const morte = juge(); let total = 0, octets = 0;
    for (const n of fs.readdirSync(CSS).filter(x => x.endsWith('.css'))) {
        const f = path.join(CSS, n), css = fs.readFileSync(f, 'utf8');
        const p = plagesMortes(css, morte);
        if (!p.length) continue;
        const apres = retirer(css, p);
        total += p.length; octets += css.length - apres.length;
        console.log(`${n} — ${p.length} règle(s)`);
        if (!process.argv.includes('--retirer')) for (const x of p) console.log(`    l.${css.slice(0, x.debut).split('\n').length}  ${x.selecteur.replace(/\s+/g, ' ').slice(0, 110)}`);
        else fs.writeFileSync(f, apres);
    }
    console.log(total ? `\n${total} règle(s) que rien n'atteint, ${Math.round(octets / 1024)} Ko` : '✔ aucune règle CSS morte');
    process.exit(total && process.argv.includes('--check') ? 1 : 0);
}

module.exports = { juge, fabrique, selecteurMort, plagesMortes, retirer };
