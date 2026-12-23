// abaisser-js.js — un script de la page, écrit pour le WebView visé.
//
// Les fichiers de web/ sont déjà des IIFE : `format: 'iife'` leur garde cette
// forme. Sauf pour ceux que le hub partage avec la page, qui testent
// `typeof module` : à ce mot, esbuild les prend pour des modules Node et leur
// en donne un. La page ne recevait rien, et les livres audio comme les clubs
// mouraient dans l'app Android. Ceux-là gardent leur forme telle quelle.
'use strict';

/**
 * @param {{ transformSync: Function }} esbuild
 * @param {string} code
 * @param {string|string[]} target
 */
module.exports = function abaisserJs(esbuild, code, target) {
    const partage = /\btypeof module\b/.test(code);
    const r = esbuild.transformSync(code, { target, loader: 'js', legalComments: 'inline', ...(partage ? {} : { format: 'iife' }) });
    if (/\b__commonJS\b/.test(r.code)) throw new Error('emballé comme un module Node, la page ne le verrait pas');
    return r.code;
};
