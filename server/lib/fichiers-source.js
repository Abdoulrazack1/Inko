// lib/fichiers-source.js — rapporter le fichier d'un livre qu'une source propose
//
// La source dit où il est et pourquoi il peut être distribué (`droits`,
// vérifié par formes-extensions.js). Le hub va le chercher avec les mêmes
// contrôles que l'import par adresse : rien d'interne au réseau, 300 Mo au
// plus, et seulement ce qui est vraiment un livre. Un catalogue connecté par
// le lecteur (OPDS) garde ses adresses pour lui et rend le contenu lui-même.
'use strict';
const { Readable } = require('stream');
const { ouvrir, envoyer } = require('./import-adresse');

const refus = (message, status = 502) => Object.assign(new Error(message), { status, expose: true });

/** « Victor Hugo - Les Misérables.epub » : le nom d'un fichier de catalogue ne dit souvent rien. */
function nomDe(fiche, format) {
    const net = (t) => String(t || '').replace(/[\x00-\x1f<>:"/\\|?*]/g, ' ').replace(/\s+/g, ' ').trim();
    const nom = [net(fiche && fiche.author).slice(0, 60), net(fiche && fiche.title).slice(0, 110)].filter(Boolean).join(' - ');
    return `${nom.replace(/^\.+|\.+$/g, '') || 'livre'}.${format}`;
}

/** Une extension isolée ne fait télécharger au hub que ce qui vient de ses propres sites. */
function controler(src, url) {
    if (!src.isolee) return;
    const u = new URL(url), hotes = src.hotesDeclares || [];
    if (u.protocol !== 'https:' || !hotes.some((h) => u.hostname === h || u.hostname.endsWith('.' + h))) throw refus('Cette extension propose un fichier hors de ses sites déclarés.', 403);
}

async function servir(res, src, id, f, fiche) {
    const nomVoulu = nomDe(fiche, f.format);
    if (!src.isolee && typeof src.openFile === 'function') {
        const octets = await src.openFile(id, f.id);
        const flux = Object.assign(Readable.from([octets]), { headers: { 'content-length': String(octets.length) } });
        return envoyer(res, { flux, nomVoulu });
    }
    if (!f.url) throw refus('Ce fichier n’a pas d’adresse.');
    controler(src, f.url);
    return envoyer(res, { ...await ouvrir(f.url), nomVoulu });
}

module.exports = { servir, nomDe, controler };
