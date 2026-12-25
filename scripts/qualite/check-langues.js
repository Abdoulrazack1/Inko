#!/usr/bin/env node
// ============================================================
// check-langues.js — Les langues autres que l'anglais (A11-02)
// ------------------------------------------------------------
// en.json doit être complet : c'est check-i18n.js qui y veille. Les autres
// langues (`web/assets/i18n/<code>.json`) sont ouvertes aux contributions et
// peuvent être incomplètes : ce qui manque s'affiche en anglais. Ce script
// vérifie ce qu'elles contiennent, et tient `langues.json` à jour (la liste
// que lit le choix de la langue, avec l'avancement de chacune).
//
//   node scripts/qualite/check-langues.js               → vérifie, code 1 au moindre défaut
//   node scripts/qualite/check-langues.js --ecrire      → retire les textes disparus, range, met langues.json à jour
//   node scripts/qualite/check-langues.js --manque es   → ce qui reste à traduire, avec l'anglais en regard
//   node scripts/qualite/check-langues.js --nouvelle nl Nederlands nl-NL " en "
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');

const DOSSIER = path.join(__dirname, '..', '..', 'web', 'assets', 'i18n');
const LISTE = 'langues.json';
const lire = (nom) => JSON.parse(fs.readFileSync(path.join(DOSSIER, nom), 'utf8'));
const ecrire = (nom, v) => fs.writeFileSync(path.join(DOSSIER, nom), JSON.stringify(v, null, 2) + '\n');
const codes = () => fs.readdirSync(DOSSIER).filter((f) => /^[a-z]{2}\.json$/.test(f) && f !== 'en.json').map((f) => f.slice(0, 2)).sort();

const trous = (t, sauf) => [...new Set(t.match(/\$\d/g) || [])].filter((x) => !sauf?.has(x)).sort().join();
// Un trou « (s?) » ne porte que le pluriel français : une langue peut s'en passer.
function pluriels(motif) {
    const v = new Set();
    let n = 0;
    for (let i = 0; i < motif.length; i++) {
        if (motif[i] === '\\') i++;
        else if (motif[i] === '(' && motif[i + 1] !== '?') { n++; if (motif.startsWith('(s?)', i)) v.add(`$${n}`); }
    }
    return v;
}
const bords = (t) => `${/^\s/.test(t)}${/\s$/.test(t)}`;

/** Les défauts d'une langue : une liste de phrases, vide quand tout va bien. */
function defauts(l, en) {
    const d = [];
    const motifs = new Map(en.patterns);
    const { nom, locale, et } = l.langue || {};
    if (!nom || !locale || !et) d.push('« langue » doit donner nom, locale et et');
    else try { new Intl.DateTimeFormat(locale); } catch { d.push(`locale inconnue : ${locale}`); }
    const texte = (cle, v, modele) => {
        if (typeof v !== 'string' || !v.trim()) return d.push(`vide : ${cle}`);
        if (/<[a-z/]/i.test(v)) d.push(`une balise : ${cle}`);
        if (/[{}|]/.test(v.replace(/\{[^{}|]+\|[^{}|]+\}/g, '')) && !/[{}|]/.test(modele)) d.push(`accolade mal fermée : ${cle}`);
        if (bords(v) !== bords(modele)) d.push(`espace en trop ou en moins au bord : ${cle}`);
        return null;
    };
    for (const [fr, v] of Object.entries(l.strings || {})) {
        if (en.strings[fr] === undefined) d.push(`texte disparu de l’app : ${fr}`);
        else texte(fr, v, en.strings[fr]);
    }
    for (const cle of Object.keys(l.keys || {})) if (en.keys[cle] === undefined) d.push(`clé inconnue : ${cle}`);
    const vus = new Set();
    for (const [m, v] of l.patterns || []) {
        if (vus.has(m)) d.push(`motif écrit deux fois : ${m}`);
        vus.add(m);
        if (!motifs.has(m)) { d.push(`motif disparu de l’app : ${m}`); continue; }
        texte(m, v, motifs.get(m));
        if (typeof v === 'string' && trous(v, pluriels(m)) !== trous(motifs.get(m), pluriels(m))) d.push(`trous différents (${trous(motifs.get(m))}) : ${m}`);
    }
    return d;
}

/** Où en est une langue, en pour cent des textes et des motifs. */
function taux(l, en) {
    const fait = Object.keys(l.strings || {}).length + (l.patterns || []).length;
    return Math.floor(fait / (Object.keys(en.strings).length + en.patterns.length) * 100);
}

/** langues.json, tel qu'il doit être. */
function liste(en) {
    return [{ code: 'fr', nom: 'Français', taux: 100 }, { code: 'en', nom: 'English', taux: 100 },
        ...codes().map((code) => { const l = lire(`${code}.json`); return { code, nom: l.langue.nom, taux: taux(l, en) }; })];
}

/** La langue sans les textes disparus, dans l'ordre d'en.json. */
function ranger(l, en) {
    const motifs = new Map(l.patterns);
    return {
        langue: l.langue,
        keys: Object.fromEntries(Object.keys(en.keys).filter((k) => l.keys?.[k]).map((k) => [k, l.keys[k]])),
        strings: Object.fromEntries(Object.keys(en.strings).filter((k) => l.strings?.[k]).map((k) => [k, l.strings[k]])),
        patterns: en.patterns.filter(([m]) => motifs.get(m)).map(([m]) => [m, motifs.get(m)]),
    };
}

/** Ce qui reste à traduire : { strings: { fr: en }, patterns: [[motif, en]] }. */
function manque(l, en) {
    const motifs = new Map(l.patterns);
    return {
        strings: Object.fromEntries(Object.entries(en.strings).filter(([k]) => !l.strings[k])),
        patterns: en.patterns.filter(([m]) => !motifs.has(m)),
    };
}

/** À partir de ce taux, une langue est proposée dans l'app (i18n.js, bienvenue.html). */
const PRETE = 90;

module.exports = { PRETE, codes, lire, defauts, taux, liste, ranger, manque };

if (require.main === module) {
    const [ordre, code, nom, locale, et] = process.argv.slice(2);
    const en = lire('en.json');
    if (ordre === '--manque') {
        console.log(JSON.stringify(manque(lire(`${code}.json`), en), null, 2));
    } else if (ordre === '--nouvelle') {
        if (!/^[a-z]{2}$/.test(code || '') || !nom || !locale || !et || codes().includes(code)) { console.error('Usage : --nouvelle <code> <nom> <locale> <mot « et », avec ses espaces>'); process.exit(1); }
        ecrire(`${code}.json`, { langue: { nom, locale, et }, keys: {}, strings: {}, patterns: [] });
        ecrire(LISTE, liste(en));
        console.log(`web/assets/i18n/${code}.json créé.`);
    } else {
        if (ordre === '--ecrire') {
            for (const c of codes()) ecrire(`${c}.json`, ranger(lire(`${c}.json`), en));
            ecrire(LISTE, liste(en));
        }
        let mal = 0;
        for (const c of codes()) {
            const l = lire(`${c}.json`), d = defauts(l, en);
            mal += d.length;
            console.log(`${c}  ${l.langue?.nom} : ${taux(l, en)} %`);
            d.forEach((x) => console.log(`    ✖ ${x}`));
        }
        if (JSON.stringify(lire(LISTE)) !== JSON.stringify(liste(en))) { mal++; console.log('✖ langues.json n’est plus à jour : relancer avec --ecrire'); }
        process.exitCode = mal ? 1 : 0;
    }
}
