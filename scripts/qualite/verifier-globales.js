#!/usr/bin/env node
// ============================================================
// verifier-globales.js — ce qu'une page appelle, elle le charge (ARC-06)
// ------------------------------------------------------------
//   node scripts/qualite/verifier-globales.js --check
//
// Les scripts se parlent par `window` : MH, API, Storage, UserData… ESLint
// vérifie qu'un nom EXISTE dans le projet, pas que la page qui l'utilise
// charge le script qui le définit. Et `window.MH?.err?.(…)` transforme cet
// oubli en silence : pas d'erreur, pas de message, un bouton qui ne fait rien.
//
// Pour chaque page : ses <script>, plus ceux que ces scripts chargent à la
// demande ; chaque global et chaque `MH.membre` lus doivent y être posés.
// Un membre absent peut être VOULU (un module propre à une autre page, testé
// avant l'appel) : il est alors inscrit dans FACULTATIFS, avec sa raison.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');

const RACINE = path.join(__dirname, '..', '..');
const WEB = path.join(RACINE, 'web');
const GLOBAUX = ['MH', 'API', 'Storage', 'UserData', 'Theme', 'Downloads', 'InkoTour', 'AniList', 'Music', 'THREE', 'JSZip', 'pdfjsLib', 'qrcode', 'QRCode'];
const ESPACES = ['MH', 'API', 'Storage', 'UserData', 'Theme', 'Downloads', 'AniList'];

// Lu sans être posé, et c'est voulu : le code teste sa présence et s'en passe.
const AUTONOMES = ['anilist.html', 'offline.html', '404.html'];
const FACULTATIFS = {
    'MH.archivage': { pages: ['accueil.html', 'catalogue.html', 'serie.html'], raison: 'BIB-20 : seule la bibliothèque sait archiver ; ailleurs le menu des cartes n’en parle pas' },
    'MH.err': { pages: AUTONOMES, raison: 'pages autonomes sans global.js : pas de journal d’erreurs' },
    'MH.toast': { pages: AUTONOMES, raison: 'pages sans sélecteur de langue : i18n.js n’y annonce rien' },
    'MH.isIncognito': { pages: ['localreader.html'], raison: 'un fichier importé n’a pas d’historique de série' },
    'MH.isSourceEnabled': { pages: ['localreader.html'], raison: 'un fichier importé n’a pas de source' },
    'MH.auRepos': { pages: ['localreader.html'], raison: 'DL-10 : un fichier importé vit sur l’appareil ; api.js teste la présence avant de garder une copie' },
    'MH.menuClavier': { pages: ['localreader.html'], raison: 'UXD-27 : le lecteur de fichiers partage les barres, mais n’a pas de menu « ⋯ »' },
    'MH.reserverTouches': { pages: ['localreader.html'], raison: 'M38 : sans global.js, aucune touche de page à écarter ; touches-lecteur.js teste la présence' },
    'MH.piegerFocus': { pages: ['404.html', 'anilist.html', 'localreader.html'], raison: 'CPT-09 : l’écran du verrou garde le clavier là où global.js est chargé, et s’en passe ailleurs' },
    'MH.modeStrict': { pages: ['localreader.html'], raison: 'MBM-16 : le lecteur de fichiers n’importe rien depuis une adresse ; api.js sait seulement le faire' },
    'UserData.getGoal': { raison: 'MH.objectifHebdo n’est appelé que par profil et stats, qui chargent userdata.js' },
    'UserData.setGoal': { raison: 'MH.definirObjectifHebdo : idem' },
    'MH.importerDepuisBureau': { raison: 'PLT-06 : posé par import.js ; ailleurs, ouvrir-bureau.js mène à import.html' },
};
const facultatif = (nom, page) => { const f = FACULTATIFS[nom]; return !!f && (!f.pages || f.pages.includes(page)); };

/** Posé et lu par un script : { pose, lit: Map(nom → { ligne, optionnel }), charge }. */
function analyser(code) {
    const espree = require('espree');
    const arbre = espree.parse(code, { ecmaVersion: 2023, sourceType: 'script', loc: true });
    const alias = {};              // const A = window.MH
    const pose = new Set(); const lit = new Map(); const charge = new Set(); const ouverts = new Set();
    const estWindow = (n) => n && n.type === 'Identifier' && (n.name === 'window' || n.name === 'self' || n.name === 'globalThis');
    const nu = (n) => { while (n && (n.type === 'ChainExpression' || n.type === 'ParenthesizedExpression')) n = n.expression; return n; };
    /** 'MH' pour `MH`, `window.MH`, `(window.MH || {})`, ou un alias. */
    const espace = (n) => {
        n = nu(n); if (!n) return null;
        if (n.type === 'LogicalExpression') return espace(n.left);
        if (n.type === 'AssignmentExpression') return espace(n.left);
        if (n.type === 'Identifier') return alias[n.name] || (GLOBAUX.includes(n.name) ? n.name : null);
        if (n.type === 'MemberExpression' && !n.computed && estWindow(nu(n.object))) return GLOBAUX.includes(n.property.name) ? n.property.name : null;
        return null;
    };
    const poserObjet = (esp, o) => {
        o = nu(o);
        if (!o || o.type !== 'ObjectExpression') { ouverts.add(esp); return; }
        for (const p of o.properties) if (p.key && !p.computed) pose.add(esp + '.' + (p.key.name || p.key.value)); else ouverts.add(esp);
    };
    const visiter = (n, f) => {
        if (!n || typeof n.type !== 'string') return;
        f(n);
        for (const k of Object.keys(n)) { if (k === 'loc') continue; const v = n[k]; if (Array.isArray(v)) v.forEach(x => visiter(x, f)); else if (v && typeof v === 'object') visiter(v, f); }
    };
    visiter(arbre, (n) => { if (n.type === 'VariableDeclarator' && n.init && n.id.type === 'Identifier') { const e = espace(n.init); if (e && ESPACES.includes(e) && nu(n.init).type !== 'CallExpression') alias[n.id.name] = e; } });
    const declares = new Set();
    visiter(arbre, (n) => {
        // Le même littéral sert de nom de fichier aux chargements à la demande.
        if (n.type === 'Literal' && typeof n.value === 'string' && /^\/?assets\/(js|vendor)\/.+\.js$/.test(n.value)) charge.add(n.value.replace(/^\//, ''));
        // Et une liste de noms seuls : `for (const f of ['une-main.js', …])` (global.js).
        if (n.type === 'ForOfStatement' && n.right.type === 'ArrayExpression') for (const x of n.right.elements) if (x && typeof x.value === 'string' && /^[\w-]+\.js$/.test(x.value)) charge.add('assets/js/' + x.value);
        if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && GLOBAUX.includes(n.id.name)) {
            declares.add(n.id.name); pose.add(n.id.name); if (n.init && !espace(n.init)) poserObjet(n.id.name, n.init);
        }
        if (n.type === 'AssignmentExpression') {
            const g = nu(n.left), e = espace(g);
            if (e && g.type === 'MemberExpression') {
                const d = nu(n.right);
                if (d.type === 'CallExpression' && d.callee.type === 'MemberExpression' && d.callee.property.name === 'assign') { pose.add(e); poserObjet(e, d.arguments[d.arguments.length - 1]); }
                else if (d.type === 'ObjectExpression') { pose.add(e); poserObjet(e, d); }
                else if (espace(d) !== e) { pose.add(e); if (!(d.type === 'Identifier' && declares.has(d.name))) ouverts.add(e); }
            } else if (g.type === 'MemberExpression' && !g.computed) { const p = espace(g.object); if (p) pose.add(p + '.' + g.property.name); }
        }
        if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && n.callee.object.name === 'Object' && /^(assign|defineProperty)$/.test(n.callee.property.name)) {
            const e = espace(n.arguments[0]);
            if (e && n.callee.property.name === 'assign') poserObjet(e, n.arguments[1]);
            if (e && n.callee.property.name === 'defineProperty') pose.add(e + '.' + n.arguments[1].value);
        }
        if (n.type === 'MemberExpression' && !n.computed) {
            const e = espace(n.object);
            if (e && ESPACES.includes(e)) { const c = e + '.' + n.property.name; if (!lit.has(c)) lit.set(c, n.loc.start.line); }
        }
    });
    return { pose, lit, charge, ouverts };
}

function scriptsDe(page) {
    const html = fs.readFileSync(path.join(WEB, page), 'utf8')
        .split('<!--').map((m, i) => (i ? m.slice(m.indexOf('-->') + 3) : m)).join('');   // sans les commentaires
    return [...html.matchAll(/<script\b[^>]*\bsrc="\/?([^"?]+)[^"]*"/g)].map(m => m[1]).filter(s => !/^https?:/.test(s));
}

const cache = new Map();
function lire(f) {
    if (!cache.has(f)) {
        const abs = path.join(WEB, f);
        cache.set(f, fs.existsSync(abs) && !f.includes('/vendor/') ? analyser(fs.readFileSync(abs, 'utf8')) : { pose: new Set(), lit: new Map(), charge: new Set(), ouverts: new Set() });
    }
    return cache.get(f);
}

/** @returns {{ manque: string, fichier: string, ligne: number, pages: string[] }[]} */
function verifier(pages = fs.readdirSync(WEB).filter(f => f.endsWith('.html'))) {
    const manques = new Map();
    for (const page of pages) {
        const directs = scriptsDe(page);
        const tous = new Set(directs);
        for (const f of tous) for (const c of lire(f).charge) tous.add(c);   // Set : parcourt aussi les ajouts
        const pose = new Set(), ouverts = new Set();
        for (const f of tous) { lire(f).pose.forEach(x => pose.add(x)); lire(f).ouverts.forEach(x => ouverts.add(x)); }
        for (const f of tous) for (const [c, ligne] of lire(f).lit) {
            if (pose.has(c) || ouverts.has(c.split('.')[0]) || facultatif(c, page)) continue;
            const k = c + '|' + f;
            if (!manques.has(k)) manques.set(k, { manque: c, fichier: f, ligne, pages: [] });
            manques.get(k).pages.push(page);
        }
    }
    return [...manques.values()];
}

if (require.main === module) {
    const r = verifier();
    for (const m of r) console.log(`✖ ${m.fichier}:${m.ligne} lit ${m.manque}, posé par aucun script de : ${m.pages.join(', ')}`);
    console.log(r.length ? `\n${r.length} manque(s)` : '✔ chaque page charge ce qu’elle appelle');
    process.exit(r.length && process.argv.includes('--check') ? 1 : 0);
}

module.exports = { analyser, verifier, FACULTATIFS };
