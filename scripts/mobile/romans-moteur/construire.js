// Le moteur des extensions de romans, en un fichier (M46) : l'adaptateur du PC,
// cheerio, htmlparser2 et dayjs, abaissés pour le WebView visé.
'use strict';
const path = require('path');

const RACINE = path.join(__dirname, '..', '..', '..');
/** Les paquets publics qu'il emporte, pour leurs licences. */
const PAQUETS = ['cheerio', 'htmlparser2', 'dayjs'];

/** @param {{ buildSync: Function }} esbuild @param {string} cible */
function construire(esbuild, cible) {
    const r = esbuild.buildSync({
        entryPoints: [path.join(__dirname, 'entree.js')], bundle: true, write: false, minify: true, format: 'iife', platform: 'browser', target: cible,
        // En dernier recours ceux de la racine : server/node_modules n'est pas installé quand seule l'app se construit.
        nodePaths: [path.join(RACINE, 'node_modules')], legalComments: 'none', charset: 'utf8', logLevel: 'error',
        alias: { axios: path.join(__dirname, 'axios.js'), fs: path.join(__dirname, 'fs.js'), crypto: path.join(__dirname, 'crypto.js') },
    });
    return r.outputFiles[0].text;
}
module.exports = { construire, PAQUETS };
