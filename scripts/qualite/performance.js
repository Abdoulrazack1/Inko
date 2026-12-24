#!/usr/bin/env node
// ============================================================
// performance.js — ce que chaque page charge, version après version (ING-09)
// ------------------------------------------------------------
// Le temps d'affichage dépend de la machine qui mesure ; ce qu'une page fait
// télécharger, non. Pour chaque page : son HTML, ses feuilles et ses scripts
// appelés d'office, minifiés et compressés comme dans l'application livrée.
// Ce qui se charge plus tard (MH.charger) ne compte pas : c'est le but.
//
//   node scripts/qualite/performance.js                    # compare à la référence, échoue si une page grossit
//   node scripts/qualite/performance.js --ecrire           # enregistre la mesure et refait docs/audit/PERFORMANCE.md
//   node scripts/qualite/performance.js --version=v2.9.0   # mesure une version publiée et l'ajoute au suivi
//
// Une page grossit pour une bonne raison ? `--ecrire`, et la hausse se lit
// dans les fichiers modifiés de la demande de fusion. Les temps ressentis
// (LCP, INP, CLS) ont leurs propres budgets : test/e2e/fluidite.spec.js.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const cp = require('child_process');
const { minifierJs, minifierCss } = require('../build/build-web');

const RACINE = path.join(__dirname, '..', '..');
const SUIVI = path.join(RACINE, 'docs', 'audit', 'performance.json');
const RAPPORT = path.join(RACINE, 'docs', 'audit', 'PERFORMANCE.md');

// Les pages d'une version à l'autre, dans l'ordre d'un usage quotidien.
const SUIVIES = [['accueil', 'Accueil'], ['catalogue', 'Catalogue'], ['serie', 'Fiche'], ['chapitre', 'Lecteur de mangas'],
    ['lecture', 'Lecteur de romans'], ['bibliotheque', 'Bibliothèque'], ['recherche', 'Recherche'], ['parametres', 'Paramètres']];
// Une hausse est tolérée jusque-là : une correction ajoute quelques lignes.
const TOLERANCE = { part: 0.03, ko: 1 };
// Plafond de toute page, en Ko : au-delà, il faut charger à la demande.
const PLAFOND = 165;

const poids = (texte) => zlib.gzipSync(texte, { level: 9 }).length / 1024;
const rond = (n) => Math.round(n * 10) / 10;

/** Où lire une version : le dossier de travail, ou une étiquette git. */
function lecteur(version) {
    if (!version) {
        const web = path.join(RACINE, 'web');
        return { pages: fs.readdirSync(web).filter((f) => f.endsWith('.html')), lire: (f) => fs.existsSync(path.join(web, f)) ? fs.readFileSync(path.join(web, f), 'utf8') : null };
    }
    const git = (...a) => cp.spawnSync('git', a, { cwd: RACINE, encoding: 'utf8', maxBuffer: 1 << 28 });
    const liste = (dossier) => git('ls-tree', '--name-only', version, ...(dossier ? [dossier + '/'] : [])).stdout.split('\n').filter((f) => f.endsWith('.html'));
    // Le front vivait à la racine du dépôt jusqu'à la 2.9.0.
    const base = liste('web').length ? 'web/' : '';
    return {
        pages: liste(base ? 'web' : '').map((f) => f.slice(base.length)),
        lire: (f) => { const r = git('show', `${version}:${base}${f}`); return r.status === 0 ? r.stdout : null; },
    };
}

/** Le texte sans ce qui va de `debut` à `fin` : les commentaires, les secours sans script. */
const sans = (texte, debut, fin) => texte.split(debut)
    .map((m, i) => (i ? m.slice(m.includes(fin) ? m.indexOf(fin) + fin.length : 0) : m)).join('');

/** { page: { html, css, js, fichiers, total } }, en Ko compressés. */
function mesurer(version) {
    const { pages, lire } = lecteur(version);
    const cache = new Map();
    const peser = (f, minifier) => {
        if (!cache.has(f)) {
            const t = lire(f);
            let p = 0;
            if (t !== null) { try { p = poids(/\.min\./.test(f) ? t : minifier(t)); } catch (e) { p = poids(t); } }
            cache.set(f, p);
        }
        return cache.get(f);
    };
    const local = (u) => !/^(https?:)?\/\//.test(u);
    const propre = (u) => u.replace(/^\.?\//, '').replace(/[?#].*$/, '');
    const out = {};
    for (const page of pages) {
        const html = lire(page);
        const vivant = sans(sans(html, '<!--', '-->'), '<noscript', '</noscript>');
        const css = [...vivant.matchAll(/<link\b[^>]*rel=["']stylesheet["'][^>]*>/gi)].map((m) => (/href=["']([^"']+)/.exec(m[0]) || [])[1]).filter((u) => u && local(u)).map(propre);
        const js = [...vivant.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/gi)].map((m) => m[1]).filter(local).map(propre);
        const somme = (l, m) => l.reduce((n, f) => n + peser(f, m), 0);
        const r = { html: poids(html), css: somme(css, minifierCss), js: somme(js, minifierJs) };
        out[page.replace(/\.html$/, '')] = { html: rond(r.html), css: rond(r.css), js: rond(r.js), fichiers: css.length + js.length, total: rond(r.html + r.css + r.js) };
    }
    return out;
}

/** Les pages qui ont grossi plus que toléré, ou qui passent le plafond. */
function hausses(avant, apres) {
    const out = [];
    for (const [page, m] of Object.entries(apres)) {
        const r = avant[page];
        if (m.total > PLAFOND) out.push({ page, avant: r ? r.total : null, apres: m.total, plafond: true });
        else if (r && m.total - r.total > Math.max(TOLERANCE.ko, r.total * TOLERANCE.part)) out.push({ page, avant: r.total, apres: m.total });
    }
    return out;
}

const nombre = (n) => String(n).replace('.', ',');
const ecart = (a, b) => { const p = Math.round((b - a) / a * 100); return p > 0 ? `+${p} %` : p < 0 ? `−${-p} %` : '='; };

function rapport(suivi) {
    const versions = [...suivi.versions, { version: 'En cours', date: suivi.date, pages: suivi.pages }];
    const l = ['# Ce que chaque page fait télécharger', '',
        '> Fait par `node scripts/qualite/performance.js --ecrire`. Ne pas modifier à la main.', '',
        'En Ko, une fois le code minifié et compressé : le HTML, les feuilles de style et les scripts appelés d\'office.',
        'Ni les couvertures, ni les polices, ni ce qui se charge à la demande.', '',
        '## Version après version', '',
        `| Version | ${SUIVIES.map(([, nom]) => nom).join(' | ')} |`, `|---|${SUIVIES.map(() => '--:').join('|')}|`];
    for (const v of versions) l.push(`| ${v.version} (${v.date}) | ${SUIVIES.map(([p]) => v.pages[p] ? nombre(Math.round(v.pages[p].total)) : '–').join(' | ')} |`);
    l.push('', '## Aujourd\'hui, page par page', '', `Plafond : ${PLAFOND} Ko. Une page qui grossit de plus de ${TOLERANCE.part * 100} % arrête la CI.`, '',
        '| Page | HTML | Styles | Scripts | Fichiers | Total |', '|---|--:|--:|--:|--:|--:|');
    for (const [p, m] of Object.entries(suivi.pages).sort((a, b) => b[1].total - a[1].total)) l.push(`| ${p} | ${nombre(m.html)} | ${nombre(m.css)} | ${nombre(m.js)} | ${m.fichiers} | ${nombre(m.total)} |`);
    return l.join('\n') + '\n';
}

const lireSuivi = () => fs.existsSync(SUIVI) ? JSON.parse(fs.readFileSync(SUIVI, 'utf8')) : { date: '', pages: {}, versions: [] };
function ecrireSuivi(s) {
    const ligne = (o) => Object.entries(o).map(([k, v]) => `   ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n');
    fs.writeFileSync(SUIVI, `{\n "date": ${JSON.stringify(s.date)},\n "pages": {\n${ligne(s.pages)}\n },\n "versions": [\n${s.versions.map((v) => '  ' + JSON.stringify(v)).join(',\n')}\n ]\n}\n`);
    fs.writeFileSync(RAPPORT, rapport(s));
}

function principal() {
    const suivi = lireSuivi();
    const version = (process.argv.find((a) => a.startsWith('--version=')) || '').slice(10);
    if (version) {
        const pages = mesurer(version);
        if (!Object.keys(pages).length) throw new Error(`étiquette inconnue ou sans page : ${version}`);
        const date = cp.execFileSync('git', ['log', '-1', '--format=%cs', version], { cwd: RACINE, encoding: 'utf8' }).trim();
        const gardees = Object.fromEntries(SUIVIES.filter(([p]) => pages[p]).map(([p]) => [p, pages[p]]));
        const numero = (v) => v.version.replace(/^v/, '').split('.').map((n) => n.padStart(4, '0')).join('.');
        suivi.versions = [...suivi.versions.filter((v) => v.version !== version), { version, date, pages: gardees }].sort((a, b) => numero(a) < numero(b) ? -1 : 1);
        ecrireSuivi(suivi);
        console.log(`${version} : ${SUIVIES.filter(([p]) => pages[p]).map(([p]) => `${p} ${Math.round(pages[p].total)} Ko`).join(' · ')}`);
        return;
    }
    const pages = mesurer();
    if (process.argv.includes('--ecrire')) {
        ecrireSuivi({ ...suivi, date: new Date().toISOString().slice(0, 10), pages });
        console.log(`${Object.keys(pages).length} pages enregistrées. La plus lourde : ${Math.max(...Object.values(pages).map((m) => m.total))} Ko.`);
        return;
    }
    const lignes = ['| Page | Référence | Maintenant | Écart |', '|---|--:|--:|--:|'];
    for (const [p, m] of Object.entries(pages)) {
        const r = suivi.pages[p];
        if (!r || ecart(r.total, m.total) !== '=') lignes.push(`| ${p} | ${r ? nombre(r.total) + ' Ko' : 'nouvelle'} | ${nombre(m.total)} Ko | ${r ? ecart(r.total, m.total) : ''} |`);
    }
    const texte = lignes.length > 2 ? lignes.join('\n') : 'Aucune page n\'a changé de poids.';
    console.log(texte);
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Poids des pages\n\n${texte}\n`);
    const trop = hausses(suivi.pages, pages);
    for (const h of trop) console.error(`::error::${h.page} : ${h.plafond ? `${nombre(h.apres)} Ko, au-delà du plafond de ${PLAFOND} Ko` : `de ${nombre(h.avant)} à ${nombre(h.apres)} Ko (${ecart(h.avant, h.apres)})`}. Charger à la demande (MH.charger), ou assumer la hausse avec « node scripts/qualite/performance.js --ecrire ».`);
    if (trop.length) process.exitCode = 1;
}

module.exports = { mesurer, hausses, rapport, SUIVIES, PLAFOND };

if (require.main === module) principal();
