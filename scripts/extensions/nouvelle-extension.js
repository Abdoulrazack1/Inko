#!/usr/bin/env node
// ============================================================
// nouvelle-extension.js — le squelette d'une source (FEA-32)
// ------------------------------------------------------------
//   npm run ext:nouvelle -- ma-source --nom "Ma Source" --lang fr --type manga
//   npm run ext:nouvelle -- ma-source --dossier ../mes-sources
//
// Le squelette rend une œuvre d'EXEMPLE, en mémoire : il passe
// `npm run ext:essayer -- ma-source` tel quel, sans réseau. On remplace
// ensuite une méthode à la fois, et l'essai dit laquelle ne va plus.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');

const DOSSIER = path.join(__dirname, '..', '..', 'extensions-community');
const TYPES = ['manga', 'novel', 'book'];

/** Le code de l'extension. Les valeurs libres passent par JSON.stringify. */
function gabarit({ id, nom, lang, type, types }) {
    const texte = type !== 'manga';
    const contenu = texte
        ? `    // TextPayload : { title, content } — content est du HTML, sans script.
    async getText(chapterId) {
        // TODO : lire le chapitre sur le site.
        return { title: 'Chapitre ' + chapterId.split('-').pop(), content: '<p>' + 'Texte d’exemple. '.repeat(20) + '</p>' };
    },`
        : `    // PagesPayload : { pages: [{ url }] }, dans l'ordre de lecture.
    async getPages(chapterId) {
        // TODO : lire les planches du chapitre sur le site.
        return { pages: [1, 2].map(n => ({ page: n, url: \`\${BASE}/\${chapterId}/\${n}.png\` })) };
    },`;
    return `// @ts-check
// ${nom.replace(/[\r\n]+/g, ' ')} — extension Inko
// Contrat : server/lib/source-interface.js · formes attendues : server/extensions/exemples.js
// Essayer : npm run ext:essayer -- ${id}
'use strict';

// const axios = require('axios');       // déjà fourni par le serveur
// const cheerio = require('cheerio');   // idem, pour lire du HTML

const BASE = 'https://example.com';   // TODO : l'adresse du site

// TODO : à retirer une fois les méthodes branchées sur le site.
/** @type {import('${types}').Manga} */
const EXEMPLE = { id: 'exemple-1', title: 'Œuvre d’exemple', author: 'Quelqu’un', description: 'Deux phrases suffisent.', status: 'ongoing', tags: [], cover: \`\${BASE}/couverture.jpg\` };

/** @type {import('${types}').Source} */
module.exports = {
    id: ${JSON.stringify(id)},
    name: ${JSON.stringify(nom)},
    lang: ${JSON.stringify(lang)},
    type: '${type}',
    baseUrl: BASE,
    nsfw: false,
    version: '0.1.0',
    description: '',
    capabilities: ['popular', 'latest', 'search', 'manga', 'chapters', '${texte ? 'text' : 'pages'}'],

    // Les trois listes rendent { total, results } — jamais un tableau nu.
    async popular({ limit = 20, offset = 0 } = {}) {
        const tout = [EXEMPLE];
        return { total: tout.length, results: tout.slice(offset, offset + limit) };
    },
    async latest(options) { return this.popular(options); },
    async search({ q = '', limit = 20, offset = 0 } = {}) {
        const tout = [EXEMPLE].filter(o => o.title.toLowerCase().includes(q.toLowerCase()));
        return { total: tout.length, results: tout.slice(offset, offset + limit) };
    },

    async getManga(id) { return { ...EXEMPLE, id }; },

    // \`chapter\` est un nombre ; \`title\` vaut null quand il n'y en a pas.
    async getChapters(mangaId) {
        const results = [2, 1].map(n => ({ id: \`\${mangaId}-\${n}\`, chapter: n, title: null, lang: ${JSON.stringify(lang)}, publishedAt: null }));
        return { total: results.length, results };
    },

${contenu}
};
`;
}

/** Crée \`<dossier>/<id>/index.js\` ; n'écrase jamais. Rend le chemin écrit. */
function creer({ id, nom, lang = 'fr', type = 'manga', dossier = DOSSIER }) {
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id || '')) throw new Error('identifiant attendu en minuscules, chiffres et tirets (ex. ma-source)');
    if (!TYPES.includes(type)) throw new Error(`type inconnu : ${type} (${TYPES.join(', ')})`);
    if (!/^[a-z]{2,5}(-[a-z]{2})?$/i.test(lang)) throw new Error(`langue inattendue : ${lang} (ex. fr, en, multi)`);
    const dir = path.join(dossier, id);
    if (fs.existsSync(dir)) throw new Error(`${dir} existe déjà`);
    const types = path.relative(dir, path.join(DOSSIER, 'extension')).replace(/\\/g, '/');
    fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, 'index.js');
    fs.writeFileSync(f, gabarit({ id, nom: nom || id, lang, type, types }));
    return f;
}

if (require.main === module) {
    const args = process.argv.slice(2);
    const opt = (n) => { const i = args.indexOf('--' + n); return i < 0 ? undefined : args[i + 1]; };
    if (!args[0] || args[0].startsWith('--')) {
        console.error('Usage : npm run ext:nouvelle -- <id> [--nom "…"] [--lang fr] [--type manga|novel|book] [--dossier <dir>]');
        process.exit(2);
    }
    try {
        const dossier = opt('dossier');
        const f = creer({ id: args[0], nom: opt('nom'), lang: opt('lang'), type: opt('type'), dossier: dossier && path.resolve(dossier) });
        console.log(`✔ ${f}\n\nEnsuite :\n  1. npm run ext:essayer -- ${dossier ? path.dirname(f) : args[0]}\n  2. remplace les TODO, une méthode à la fois\n  3. pour publier : « Publier une nouvelle version », extensions-community/README.md`);
    } catch (e) { console.error('✖ ' + e.message); process.exit(1); }
}

module.exports = { creer, gabarit };
