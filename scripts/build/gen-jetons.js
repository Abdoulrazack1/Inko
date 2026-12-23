#!/usr/bin/env node
/**
 * gen-jetons.js — les jetons de style, écrits une fois (UXD-02)
 *
 *     design/jetons.json  ──►  web/assets/css/global.css           (les valeurs)
 *                         ──►  android/…/res/values/colors.xml     (les couleurs)
 *                         ──►  web/assets/js/theme.js              (la barre du navigateur)
 *                         ──►  design/figma/inko-<édition>.tokens.json
 *
 *     node scripts/build/gen-jetons.js           écrit tout
 *     node scripts/build/gen-jetons.js --check   échoue si quelque chose a dévié
 *
 * La source suit le format du W3C (Design Tokens 2025.10) : un document
 * « resolver », un ensemble de base et un modificateur `edition` à quatre
 * contextes. N'importe quel outil qui lit ce format sait s'en servir.
 *
 * Dans global.css, seules les VALEURS sont réécrites, à leur place : l'ordre et
 * les commentaires, qui disent pourquoi, restent. Un jeton nouveau s'ajoute à la
 * fin de son bloc ; un jeton écrit dans la feuille sans être dans la source est
 * une erreur. Le nom d'un jeton est celui de sa propriété CSS, sans les tirets.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const RACINE = path.join(__dirname, '..', '..');
const SOURCE = path.join('design', 'jetons.json');
const FEUILLE = path.join('web', 'assets', 'css', 'global.css');
const ANDROID = path.join('android', 'app', 'src', 'main', 'res', 'values', 'colors.xml');
const ANDROID_NUIT = path.join('android', 'app', 'src', 'main', 'res', 'values-night', 'colors.xml');
const THEME = path.join('web', 'assets', 'js', 'theme.js');
const EXT = 'app.inko';

/** Le bloc de global.css que chaque ensemble remplit. */
const BLOCS = {
    base: ':root',
    nuit: 'html[data-theme="dark"], html[data-theme="amoled"]',
    sombre: 'html[data-theme="dark"]',
    noir: 'html[data-theme="amoled"]',
    contraste: 'html[data-theme="contrast"]',
};
const EDITIONS = { clair: 'light', sombre: 'dark', noir: 'amoled', contraste: 'contrast' };

/** Ce que le format du W3C ne sait pas dire : écrit à la main dans la feuille. */
const HORS_FORMAT = new Set(['transition-etat', 'glass-blur', 'ombre']);

/** Une couleur Android et le jeton dont elle vient. */
const COULEURS_ANDROID = {
    colorPrimary: ['clair', 'kakishibu'], colorPrimaryDark: ['contraste', 'kakishibu'], colorAccent: ['clair', 'kakishibu'],
    inko_fond: ['noir', 'bg4'],
    widget_papier: ['clair', 'bg'], widget_texte: ['clair', 'text'], widget_doux: ['clair', 'text2'], widget_vif: ['clair', 'accent-text'], widget_creux: ['clair', 'bg4'],
    demarrage_sumi: ['sombre', 'bg'], demarrage_noir: ['noir', 'bg'], demarrage_washi: ['clair', 'bg'], demarrage_clair: ['contraste', 'bg'],
};

/** PLT-12 : les widgets suivent le thème du TÉLÉPHONE, seul que le lanceur connaisse. */
const COULEURS_NUIT = {
    widget_papier: ['sombre', 'bg2'], widget_texte: ['sombre', 'text'], widget_doux: ['sombre', 'text2'], widget_vif: ['sombre', 'accent-text'], widget_creux: ['sombre', 'bg4'],
};

// ── Lire la source ───────────────────────────────────────────
const estJeton = (o) => !!o && typeof o === 'object' && '$value' in o;

/** Un groupe à plat : Map nom → { chemin, type, valeur, ext }. */
function aplatir(groupe, chemin = [], type = undefined, dans = new Map()) {
    const t = groupe.$type || type;
    for (const [nom, o] of Object.entries(groupe)) {
        if (nom.startsWith('$')) continue;
        if (!estJeton(o)) { aplatir(o, [...chemin, nom], t, dans); continue; }
        const ty = o.$type || t;
        if (!ty) throw new Error(`${[...chemin, nom].join('.')} : pas de $type`);
        if (dans.has(nom)) throw new Error(`« ${nom} » est écrit deux fois : ${dans.get(nom).chemin} et ${[...chemin, nom].join('.')}`);
        dans.set(nom, { chemin: [...chemin, nom].join('.'), type: ty, valeur: o.$value, ext: (o.$extensions || {})[EXT] || {} });
    }
    return dans;
}

/** { base, nuit, sombre, noir, contraste } → Map, et les ensembles de chaque édition. */
function lireSource(doc) {
    const ensembles = {};
    for (const [nom, e] of Object.entries(doc.sets)) ensembles[nom] = aplatir(e.sources[0]);
    const editions = {};
    for (const [nom, sources] of Object.entries(doc.modifiers.edition.contexts)) {
        editions[nom] = [ensembles.base];
        for (const s of sources) {
            const ref = typeof s.$ref === 'string' && s.$ref.match(/^#\/sets\/([\w-]+)$/);
            if (ref) { if (!ensembles[ref[1]]) throw new Error(`${s.$ref} n'existe pas`); editions[nom].push(ensembles[ref[1]]); continue; }
            ensembles[nom] = aplatir(s);
            editions[nom].push(ensembles[nom]);
        }
    }
    for (const nom of Object.keys(ensembles)) if (!BLOCS[nom]) throw new Error(`L'ensemble « ${nom} » n'a pas de bloc dans global.css`);
    return { ensembles, editions };
}
const fusion = (couches) => new Map(couches.flatMap((m) => [...m]));

// ── Écrire en CSS ────────────────────────────────────────────
const court = (n) => String(+(+n).toFixed(4)).replace(/^(-?)0\./, '$1.');
const reference = (v) => (typeof v === 'string' ? (v.match(/^\{([^{}]+)\}$/) || [])[1] : undefined);
const nomDe = (chemin) => chemin.split('.').pop();
const hexa = (c) => '#' + c.components.map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('');

function couleurCss(c) {
    const a = c.alpha ?? 1, h = (c.hex || hexa(c)).toLowerCase();
    if (a === 1) return h;
    if (a === 0) return 'transparent';
    return `rgba(${[1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).join(',')},${court(a)})`;
}
const mesureCss = (d) => (d.value === 0 ? '0' : court(d.value) + d.unit);

function valeurCss(type, v, ext = {}) {
    const ref = reference(v);
    if (ref) return `var(--${nomDe(ref)})`;
    switch (type) {
        case 'color': return couleurCss(v);
        case 'dimension': {
            // Un texte qui suit la largeur de l'écran : le format ne connaît que la mesure fixe.
            const f = ext.fluide;
            return f ? `clamp(${f.min}rem, ${f.pied}rem + ${court(f.vw)}vw, ${f.max}rem)` : mesureCss(v);
        }
        case 'duration': return court(v.value) + v.unit;
        case 'cubicBezier': return `cubic-bezier(${v.map(court).join(', ')})`;
        case 'fontFamily': return [].concat(v).map((f) => (/\s/.test(f) ? `'${f}'` : f)).join(', ');
        case 'transition': return `${valeurCss('duration', v.duration)} ${valeurCss('cubicBezier', v.timingFunction)}`;
        case 'shadow': return [].concat(v).map((o) => (o.inset ? 'inset ' : '')
            + [o.offsetX, o.offsetY, o.blur, ...(o.spread.value ? [o.spread] : [])].map(mesureCss).join(' ') + ' ' + valeurCss('color', o.color)).join(', ');
        case 'number': return court(v);
        default: throw new Error(`Type inconnu : ${type}`);
    }
}

// ── Reposer dans global.css ──────────────────────────────────
const echapper = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Le contenu d'un bloc : [début, fin] dans la feuille, commentaires masqués. */
function borner(masquee, selecteur) {
    const m = new RegExp(`^${echapper(selecteur)} \\{`, 'm').exec(masquee);
    if (!m) throw new Error(`global.css n'a plus de bloc « ${selecteur} »`);
    const debut = m.index + m[0].length;
    return [debut, masquee.indexOf('}', debut)];
}
const masquer = (css) => css.replace(/\/\*[\s\S]*?\*\//g, (x) => x.replace(/[^\n]/g, ' '));

function reposer(css, ensembles) {
    for (const [nom, jetons] of Object.entries(ensembles)) {
        const [d, f] = borner(masquer(css), BLOCS[nom]);
        const masquee = masquer(css).slice(d, f), vus = new Set(), pieces = [];
        for (const m of masquee.matchAll(/--([\w-]+)(\s*:\s*)([^;]+);/g)) {
            const cle = m[1];
            if (HORS_FORMAT.has(cle)) continue;
            const j = jetons.get(cle);
            if (!j) throw new Error(`--${cle} est écrit dans « ${BLOCS[nom]} » sans être dans ${SOURCE}`);
            vus.add(cle);
            const de = m.index + 2 + cle.length + m[2].length;
            pieces.push([de, de + m[3].length, valeurCss(j.type, j.valeur, j.ext)]);
        }
        let bloc = css.slice(d, f);
        for (const [a, b, v] of pieces.reverse()) bloc = bloc.slice(0, a) + v + bloc.slice(b);
        const neufs = [...jetons].filter(([k]) => !vus.has(k)).map(([k, j]) => `  --${k}: ${valeurCss(j.type, j.valeur, j.ext)};\n`).join('');
        css = css.slice(0, d) + bloc + neufs + css.slice(f);
    }
    return css;
}

// ── Les autres sorties ───────────────────────────────────────
/** Suit les alias jusqu'à une valeur. */
function resoudre(jetons, nom, vus = []) {
    const j = jetons.get(nom);
    if (!j) throw new Error(`« ${nom} » n'existe pas (demandé par ${vus.join(' → ') || 'la génération'})`);
    if (vus.includes(nom)) throw new Error(`Alias en boucle : ${[...vus, nom].join(' → ')}`);
    const ref = reference(j.valeur);
    return ref ? resoudre(jetons, nomDe(ref), [...vus, nom]) : j;
}
const couleurDe = (editions, [edition, nom]) => couleurCss(resoudre(fusion(editions[edition]), nom).valeur);

function android(xml, editions, table = COULEURS_ANDROID) {
    for (const [nom, origine] of Object.entries(table)) {
        const motif = new RegExp(`(<color name="${nom}">)[^<]*(</color>)`);
        if (!motif.test(xml)) throw new Error(`colors.xml n'a plus « ${nom} »`);
        xml = xml.replace(motif, `$1${couleurDe(editions, origine)}$2`);
    }
    for (const [, nom] of xml.matchAll(/<color name="(\w+)">/g)) if (!table[nom]) throw new Error(`« ${nom} » de colors.xml ne vient d'aucun jeton`);
    return xml;
}

/** theme.js peint la barre du navigateur avant que la feuille soit lue. */
function theme(js, editions) {
    const ligne = /const CADRES = \{[^}]*\};/;
    if (!ligne.test(js)) throw new Error('theme.js n\'a plus la ligne « const CADRES »');
    return js.replace(ligne, `const CADRES = { ${Object.entries(EDITIONS).map(([e, t]) => `${t}: '${couleurDe(editions, [e, 'cadre'])}'`).join(', ')} };`);
}

/**
 * Figma lit un fichier par mode, et seulement les couleurs, les nombres, les
 * mesures en px, les durées en s et UNE police. Les ombres et les transitions
 * n'y ont pas de variable : elles restent dans la source.
 */
function figma(editions, edition) {
    const jetons = fusion(editions[edition]), sortie = {};
    for (const [nom, j] of jetons) {
        const v = resoudre(jetons, nom).valeur;
        let r;
        if (j.type === 'color') r = { colorSpace: 'srgb', components: v.components, alpha: v.alpha ?? 1, hex: v.hex };
        else if (j.type === 'dimension') { const m = j.ext.fluide ? { value: j.ext.fluide.max, unit: 'rem' } : v; r = { value: m.unit === 'rem' ? m.value * 16 : m.value, unit: 'px' }; }
        else if (j.type === 'duration') r = { value: v.unit === 'ms' ? v.value / 1000 : v.value, unit: 's' };
        else if (j.type === 'fontFamily') r = [].concat(v)[0];
        else if (j.type === 'number') r = v;
        else continue;
        const chemin = j.chemin.split('.');
        let g = sortie;
        for (const c of chemin.slice(0, -1)) g = g[c] = g[c] || {};
        g[chemin.at(-1)] = { $type: j.type, $value: r };
    }
    return ecrireJson(sortie);
}

/** Un jeton par ligne : on compare deux éditions d'un coup d'œil. */
function ecrireJson(o, marge = '') {
    if (!o || typeof o !== 'object' || Array.isArray(o) || estJeton(o) || '$ref' in o) {
        return JSON.stringify(o, null, 1).replace(/\n\s*/g, ' ').replace(/([[{]) /g, '$1 ').replace(/\[ ([^[\]{}]*) \]/g, '[$1]');
    }
    const l = Object.entries(o).map(([k, v]) => {
        const seul = Array.isArray(v) && v.some((x) => x && typeof x === 'object' && !('$ref' in x));
        const texte = seul ? `[\n${v.map((x) => `${marge}    ${ecrireJson(x, marge + '    ')}`).join(',\n')}\n${marge}  ]` : ecrireJson(v, marge + '  ');
        return `${marge}  ${JSON.stringify(k)}: ${texte}`;
    });
    return `{\n${l.join(',\n')}\n${marge}}`;
}

/** L'hexadécimal fait foi : les composantes demandées par le format s'en déduisent. */
function normaliser(doc) {
    const suivre = (o) => {
        if (!o || typeof o !== 'object') return;
        if (o.colorSpace === 'srgb' && o.hex) o.components = [1, 3, 5].map((i) => +(parseInt(o.hex.slice(i, i + 2), 16) / 255).toFixed(4));
        Object.values(o).forEach(suivre);
    };
    suivre(doc);
    return doc;
}

/** Tout ce qui se génère : Map chemin → contenu. */
function generer(lire = (f) => fs.readFileSync(path.join(RACINE, f), 'utf8')) {
    const doc = normaliser(JSON.parse(lire(SOURCE)));
    const { ensembles, editions } = lireSource(doc);
    for (const couches of Object.values(editions)) { const f = fusion(couches); for (const n of f.keys()) resoudre(f, n); }
    const sorties = new Map([
        [SOURCE, ecrireJson(doc) + '\n'],
        [FEUILLE, reposer(lire(FEUILLE), ensembles)],
        [ANDROID, android(lire(ANDROID), editions)],
        [ANDROID_NUIT, android(lire(ANDROID_NUIT), editions, COULEURS_NUIT)],
        [THEME, theme(lire(THEME), editions)],
    ]);
    for (const e of Object.keys(EDITIONS)) sorties.set(path.join('design', 'figma', `inko-${e}.tokens.json`), figma(editions, e) + '\n');
    return sorties;
}

module.exports = { generer, lireSource, normaliser, valeurCss, reposer, fusion, resoudre, ecrireJson, HORS_FORMAT, BLOCS, EDITIONS };

if (require.main === module) {
    const verifier = process.argv.includes('--check');
    let ecarts = 0;
    for (const [f, contenu] of generer()) {
        const cible = path.join(RACINE, f);
        let avant = null;
        try { avant = fs.readFileSync(cible, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
        if (avant === contenu) continue;
        ecarts++;
        if (verifier) { console.error(`✖ ${f} n'a pas les valeurs de ${SOURCE}`); continue; }
        fs.mkdirSync(path.dirname(cible), { recursive: true });
        fs.writeFileSync(cible, contenu);
        console.log(`✔ ${f}`);
    }
    if (verifier && ecarts) { console.error('  Relance : node scripts/build/gen-jetons.js'); process.exit(1); }
    if (!ecarts) console.log('✔ jetons à jour partout');
}
