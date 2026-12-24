#!/usr/bin/env node
// ============================================================
// check-i18n.js — Textes sans traduction anglaise (I18N-03, A11-01)
// ------------------------------------------------------------
// L'app traduit par CORRESPONDANCE EXACTE du texte français : reformuler un
// libellé casse sa traduction en silence. Ce script relit tout ce qui peut
// s'afficher et échoue dès qu'un texte n'a plus d'équivalent dans en.json :
//
//   · les pages : textes et attributs lus, zones `data-no-i18n` exclues ;
//   · les scripts des pages : chaînes et gabarits, balises retirées ;
//   · le serveur : les messages d'erreur renvoyés à l'interface.
//
//   node scripts/qualite/check-i18n.js          → la liste, code 1 s'il en manque
//   node scripts/qualite/check-i18n.js --json   → sortie machine
//
// Un texte à trous (`${n} pages`) est lu avec un nombre à la place du trou :
// il lui faut un motif dans `patterns`, pas une entrée de `strings`.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');

const RACINE = path.join(__dirname, '..', '..');
const WEB = path.join(RACINE, 'web');
const TROU = '2';

// Ce qui reste en français, et pourquoi.
const FICHIERS_HORS = {
    'diagnostic.js': 'rapport copié dans un signalement : lu par l’équipe, toujours en français',
    'extensions-navigateur.js': 'messages techniques entre l’app et les extensions, écrits dans le journal',
};
const TEXTES_HORS = [
    /^(fr,en|fr,en,ja|en-GB|FR \+ EN|Sans|encore|en cours|sans|tout|une|aucune|tranche de vie)$/, // valeurs, ou pareil en anglais
    /^[A-Z]+(_[A-Z]+)*$|^(#2 POPULAIRE|Lecteur|Plan to Read)$|^PRODID:|^inko_jeton:|^\/\^Chapitre/, // codes d'erreur, formats de fichier, exemple de règle
    /serif$|^--|^https?:|^\/assets\/|^data-|^position:|^automation inko:|^\$1 /, // polices, CSS, adresses, YAML à copier
    /^(Série|État) : |^État :$|^chargée, /,                // diagnostic d'une page, copié dans un signalement
    /^[a-zà-ÿ ]+(=[a-zà-ÿ -]+)?(\|[a-zà-ÿ ]+(=[a-zà-ÿ -]+)?)+$/, // listes de mots reconnus, ou « mot=équivalent » (genres)
    /^(inko:|est-|sans-|&au=|au:|\/me\/)/,               // clés, classes, adresses
    /^MH\.\w+\(/,                                          // du code à copier (système de style)
    /Authorization: Bearer/,                               // une commande curl à copier
    /^2 et 2$/,                                            // MH.enumerer dit « and » en anglais
    /BUG-\d+/,                                             // journal de la console
];
const SERVEUR_HORS = {
    'migrate.js': 'journal de démarrage', 'init.js': 'journal de démarrage', 'embedded-db.js': 'journal de démarrage',
    'formes-extensions.js': 'journal des extensions', 'signature-extensions.js': 'journal des extensions',
    'totp.js': 'erreur interne, jamais renvoyée', 'cles-acces.js': 'journal : l’interface reçoit un seul message',
};
const SERVEUR_TEXTES_HORS = [
    /^(Not found|Invalid request)$/,                      // déjà en anglais, attendu par KOReader et OPDS
    /^Endpoint introuvable$|gen-openapi|^reponse non-image|utiliser getText\(\)|cheerio/, // vus par qui développe, pas dans l'interface
    new RegExp(`^${TROU} a refusé la demande${TROU}\\.$|^${TROU} \\(réf\\. ${TROU}\\)$`), // assemblés de textes déjà traduits
];

// Français reconnaissable : un accent, un guillemet, un mot-outil, ou un mot
// qui n'existe que du côté français de en.json (« Chapitres », « Annuler »).
const MOT_OUTIL = /[àâçéèêëîïôûùœÀÉÈÊÇ’«»]|\b(le|la|les|un|une|des|du|de|et|ou|pas|pour|dans|sur|sans|avec|ton|ta|tes|ce|cette|est|sont|tout|toutes|plus|aucun|aucune|encore|déjà|que|qui|en|au|aux|par|ne|n'|d'|l'|qu')\b/i;

const ENTITES = { nbsp: '\u00a0', amp: '&', eacute: 'é', egrave: 'è', ecirc: 'ê', agrave: 'à', rsquo: '’', lt: '<', gt: '>' };
const mots = (t) => t.toLowerCase().match(/[a-zà-ÿœ]{4,}/g) || [];
const VOCABULAIRE = (() => {
    const { strings } = JSON.parse(fs.readFileSync(path.join(WEB, 'assets', 'i18n', 'en.json'), 'utf8'));
    const anglais = new Set(Object.values(strings).flatMap(mots));
    return new Set(Object.keys(strings).flatMap(mots).filter((m) => !anglais.has(m)));
})();
// Un mot seul en minuscules est presque toujours une clé, pas un texte.
const FRANCAIS = { test: (t) => MOT_OUTIL.test(t) || (/^[^a-zà-ÿ]*[A-ZÀ-Þ]| /.test(t) && mots(t).some((m) => VOCABULAIRE.has(m))) };
const propre = (t) => t.replace(/&(\w+);/g, (tout, nom) => ENTITES[nom] ?? tout).replace(/\s+/g, ' ').trim();
const aDesLettres = (t) => t.length > 2 && /[a-zà-ÿ]{2}/i.test(t);

function dictionnaire(fichier = path.join(WEB, 'assets', 'i18n', 'en.json')) {
    const en = JSON.parse(fs.readFileSync(fichier, 'utf8'));
    const motifs = (en.patterns || []).map(([m]) => new RegExp(m));
    const connu = (t) => en.strings[t] !== undefined || motifs.some((m) => m.test(t));
    // Comme i18n.js : entier, sinon partie par partie autour de « · ».
    return (t) => connu(t) || (t.includes(' · ') && t.split(' · ').every((p) => connu(p.trim()) || !FRANCAIS.test(p)));
}

function arbreDe(code) {
    const espree = require('espree');
    try { return espree.parse(code, { ecmaVersion: 2024, sourceType: 'script', loc: true, range: true }); }
    catch { return espree.parse(code, { ecmaVersion: 2024, sourceType: 'module', loc: true, range: true }); }
}

// Les morceaux lisibles d'un gabarit HTML : textes entre balises, attributs lus.
function morceaux(html) {
    const net = html.split(/<!--[\s\S]*?-->/).join('').replace(/<(svg|style)[\s\S]*?<\/\1>/g, '<i>');
    return [...net.matchAll(/(?:aria-label|placeholder|title|alt)="([^"]+)"/g)].map((m) => m[1])
        .concat(net.replace(/<[^>]*>/g, '\u0001').split('\u0001'));
}

// Ce qu'une expression peut écrire : un texte par choix possible, un nombre à
// la place de ce qu'on ne connaît pas. Les nœuds lus ainsi sont retenus dans
// `vus` : leurs morceaux n'ont de sens que dans la phrase entière.
function variantes(n, vus) {
    vus.add(n);
    switch (n.type) {
        case 'Literal': return [typeof n.value === 'string' ? n.value : TROU];
        case 'TaggedTemplateExpression': return variantes(n.quasi, vus);
        case 'TemplateLiteral': return assembler(n.quasis.flatMap((q, i) => {
            const avant = q.value.cooked ?? '';
            if (!n.expressions[i]) return [[avant]];
            const v = variantes(n.expressions[i], vus);
            // Collé à un mot (`chapitre${s}`), le trou est la marque du pluriel.
            return [[avant], v.length === 1 && v[0] === TROU && /[a-zà-ÿ]{2}$/.test(avant) ? ['s', ''] : v];
        }));
        case 'ConditionalExpression': return [...variantes(n.consequent, vus), ...variantes(n.alternate, vus)];
        case 'LogicalExpression': return [n.operator === '&&' ? '' : TROU, ...variantes(n.right, vus)];
        case 'BinaryExpression': { // « i + 1 » est un nombre, pas deux
            const [g, d] = n.operator === '+' ? [variantes(n.left, vus), variantes(n.right, vus)] : [[TROU], [TROU]];
            return [...g, ...d].every((v) => v === TROU) ? [TROU] : assembler([g, d]);
        }
        case 'CallExpression': { // MH.esc(…), MH.brut(…), String(…) : ce qu'ils reçoivent
            const nom = n.callee.type === 'MemberExpression' ? n.callee.property.name : n.callee.name;
            if (/^(esc|brut|html|String|trText)$/.test(nom) && n.arguments.length === 1) return variantes(n.arguments[0], vus);
            vus.delete(n);
            return [TROU];
        }
        default: vus.delete(n); return [TROU];
    }
}
// Le premier choix partout, puis chaque autre choix à son tour, puis le dernier
// partout : tous les textes sont vus sans multiplier les combinaisons.
function assembler(morceauxPossibles) {
    const base = morceauxPossibles.map((m) => m[0]);
    const tous = new Set([base.join('')]);
    morceauxPossibles.forEach((m, i) => m.slice(1).forEach((v) => tous.add([...base.slice(0, i), v, ...base.slice(i + 1)].join(''))));
    tous.add(morceauxPossibles.map((m) => m[m.length - 1]).join(''));
    return [...tous].slice(0, 60);
}

/** Les textes français d'un script de page : [{ ligne, texte }]. */
function textesDeScript(code) {
    const trouves = [];
    const vus = new Set();
    const noter = (ligne, brut) => morceaux(brut).map(propre).forEach((t) => {
        if (!aDesLettres(t) || !FRANCAIS.test(t)) return;
        if (/^[\wà-ÿ]+([./-][\wà-ÿ]+)+$/i.test(t) && !/ /.test(t) || /[{};]\s|[{;]$|=>|^\[|^\.|^#[a-z]|:not|var\(--/.test(t)) return; // chemin, classe, CSS, sélecteur
        const classes = t.split(' ');
        if (/^[a-z0-9 -]+$/.test(t) && (t.includes('--') || classes.every((c) => c.includes('-')))) return; // liste de classes
        trouves.push({ ligne, texte: t });
    });
    (function lire(n, parent) {
        if (Array.isArray(n)) { n.forEach((x) => lire(x, parent)); return; }
        if (!n || !n.type) return;
        if (n.type === 'CallExpression') {
            // Le nom appelé, pas son code : une IIFE contient tout le fichier.
            const appel = n.callee.type === 'Identifier' ? n.callee.name : n.callee.type === 'MemberExpression' ? `${n.callee.object.name || ''}.${n.callee.property.name || ''}` : '';
            // `listeDeMots` : le vocabulaire que lit un programme, pas une phrase à montrer.
            if (/^console\.|(^|\.)err$|Error$|^RegExp$|^listeDeMots$|\.(querySelector(All)?|matches|closest|test)$/.test(appel)) return;
        }
        if (n.type === 'NewExpression' && n.callee.name === 'RegExp') return;
        if (n.type === 'AssignmentExpression' && n.left.property?.name === 'className') return;
        const ecrit = ['Literal', 'TemplateLiteral', 'TaggedTemplateExpression'].includes(n.type) || (n.type === 'BinaryExpression' && n.operator === '+');
        if (ecrit && !vus.has(n) && !(parent?.type === 'Property' && parent.key === n)) variantes(n, vus).forEach((v) => noter(n.loc.start.line, v));
        for (const k in n) if (!['loc', 'range', 'start', 'end'].includes(k) && n[k] && typeof n[k] === 'object') lire(n[k], n);
    })(arbreDe(code), null);
    return trouves;
}

/** Les messages d'erreur d'un fichier du serveur : [{ ligne, texte }]. */
function messagesDuServeur(code) {
    const trouves = [];
    const valeurs = (n) => {
        if (n.type === 'Literal') return typeof n.value === 'string' ? [n.value] : [];
        if (n.type === 'TemplateLiteral') return [n.quasis.map((q) => q.value.cooked).join(TROU)];
        if (n.type === 'ConditionalExpression') return [...valeurs(n.consequent), ...valeurs(n.alternate)];
        if (n.type === 'LogicalExpression') return [...valeurs(n.left), ...valeurs(n.right)];
        if (n.type === 'BinaryExpression') return [(valeurs(n.left)[0] ?? TROU) + (valeurs(n.right)[0] ?? TROU)];
        return [];
    };
    (function lire(n) {
        if (Array.isArray(n)) { n.forEach(lire); return; }
        if (!n || !n.type) return;
        const nom = n.callee && (n.callee.name || n.callee.property?.name || '');
        let l = [];
        if (n.type === 'Property' && ['error', 'erreur', 'message'].includes(n.key.name || n.key.value)) l = valeurs(n.value);
        else if (n.type === 'NewExpression' && /^(?:Err|\w*Erreur)/.test(nom)) l = n.arguments.flatMap(valeurs);
        else if (n.type === 'ArrayExpression' && n.elements.length === 2 && /^[A-Z]+_[A-Z_]+$/.test(n.elements[0]?.value)) l = valeurs(n.elements[1]); // ['SOURCE_LENTE', 'La source…']
        else if (n.type === 'CallExpression' && /^(refus|erreur|echec|rejeter|errer)/i.test(nom)) l = n.arguments.flatMap(valeurs);
        for (const t of l.map(propre)) if (aDesLettres(t) && / /.test(t)) trouves.push({ ligne: n.loc.start.line, texte: t });
        for (const k in n) if (k !== 'loc' && k !== 'range' && n[k] && typeof n[k] === 'object') lire(n[k]);
    })(arbreDe(code));
    return trouves;
}

/** Les textes d'une page, lus comme i18n.js les lit. */
function textesDePage(html) {
    const { JSDOM } = require('jsdom');
    const { window } = new JSDOM(html);
    const { document, NodeFilter } = window;
    const HORS = 'script, style, textarea, code, noscript, [data-no-i18n]';
    const trouves = [];
    const noter = (t) => { const p = propre(t); if (aDesLettres(p) && FRANCAIS.test(p)) trouves.push({ ligne: 0, texte: p }); };
    const pas = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (pas.nextNode()) if (!pas.currentNode.parentElement.closest(HORS)) noter(pas.currentNode.nodeValue);
    for (const el of document.querySelectorAll('[placeholder],[title],[aria-label],[alt]')) {
        if (el.closest('[data-no-i18n]')) continue;
        for (const a of ['placeholder', 'title', 'aria-label', 'alt']) if (el.hasAttribute(a)) noter(el.getAttribute(a));
    }
    window.close();
    return trouves;
}

function fichiersJs(dossier, exclus = []) {
    return fs.readdirSync(dossier, { withFileTypes: true }).flatMap((e) => {
        if (exclus.includes(e.name)) return [];
        const p = path.join(dossier, e.name);
        return e.isDirectory() ? fichiersJs(p, exclus) : e.name.endsWith('.js') ? [p] : [];
    });
}

/** Tout ce qui manque à en.json : [{ fichier, ligne, texte }], une ligne par texte. */
function verifier(traduit = dictionnaire()) {
    const manque = new Map();
    let total = 0;
    const passer = (fichier, textes, hors) => textes.forEach(({ ligne, texte }) => {
        if (hors.some((r) => r.test(texte))) return;
        total++;
        if (!traduit(texte) && !manque.has(texte)) manque.set(texte, { fichier: path.relative(RACINE, fichier), ligne, texte });
    });
    for (const f of fs.readdirSync(WEB).filter((x) => x.endsWith('.html'))) passer(path.join(WEB, f), textesDePage(fs.readFileSync(path.join(WEB, f), 'utf8')), TEXTES_HORS);
    for (const f of fichiersJs(path.join(WEB, 'assets', 'js'))) {
        if (!FICHIERS_HORS[path.basename(f)]) passer(f, textesDeScript(fs.readFileSync(f, 'utf8')), TEXTES_HORS);
    }
    for (const f of fichiersJs(path.join(RACINE, 'server'), ['node_modules', 'test', 'uploads', 'extensions', 'backups'])) {
        if (!SERVEUR_HORS[path.basename(f)]) passer(f, messagesDuServeur(fs.readFileSync(f, 'utf8')), SERVEUR_TEXTES_HORS);
    }
    for (const f of fichiersJs(path.join(RACINE, 'extensions-community'), ['node_modules'])) {
        passer(f, messagesDuServeur(fs.readFileSync(f, 'utf8')).filter((m) => FRANCAIS.test(m.texte)), SERVEUR_TEXTES_HORS);
    }
    return { total, manque: [...manque.values()] };
}

module.exports = { verifier, dictionnaire, textesDeScript, messagesDuServeur, textesDePage };

if (require.main === module) {
    const { total, manque } = verifier();
    if (process.argv.includes('--json')) console.log(JSON.stringify({ total, manquantes: manque }, null, 2));
    else {
        console.log(`Textes lus : ${total}. Traduits : ${Math.floor(((total - manque.length) / total) * 1000) / 10} %.`);
        for (const m of manque) console.log(`  ${m.fichier}${m.ligne ? ':' + m.ligne : ''}  « ${m.texte} »`);
    }
    if (manque.length) {
        console.error(`\n::error::${manque.length} texte(s) sans traduction. À ajouter dans web/assets/i18n/en.json (clé = texte français exact).`);
        process.exitCode = 1;
    }
}
