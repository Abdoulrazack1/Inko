// verdict.js — que conclure d'un contrôle actionné ? (pur, sans navigateur)
'use strict';

// Tolérances : un compteur qui se met à jour ou un défilement résiduel ne
// prouvent pas que le contrôle a agi.
const NOEUDS = 2;
const PIXELS = 24;

/**
 * Le verdict lisible SANS cliquer, ou `null` s'il faut actionner.
 *   - destructif : un audit ne détruit pas l'état qu'il mesure ;
 *   - nouvel onglet, même page : certains dès le balisage ;
 *   - liste native : elle s'ouvre hors de la page ;
 *   - déjà actif : le reclic ne peut rien changer, donc ne prouve rien.
 */
function sansClic(c) {
    if (c.destructif) return 'ÉVITÉ (destructif)';
    if (c.nouvelOnglet) return 'OUVRE UN ONGLET';
    if (c.memePage) return 'MÊME PAGE';
    if (c.listeNative) return 'LISTE (non mesurable)';
    if (c.dejaActif) return 'DÉJÀ ACTIF (non mesurable)';
    return null;
}

/**
 * Compare deux signatures de la page.
 * `rechargee` : la sentinelle posée avant le clic a disparu. Un
 * `location.reload()` rend une page identique à toutes les autres mesures.
 */
function conclure(avant, apres, { rechargee = false, base = '' } = {}) {
    if (apres.url !== avant.url) return 'NAVIGUE → ' + apres.url.replace(base + '/', '');
    if (rechargee) return 'RECHARGE LA PAGE';
    if (apres.dialogues !== avant.dialogues) return 'AGIT (panneau)';
    if (Math.abs(apres.noeuds - avant.noeuds) > NOEUDS
        || apres.texte !== avant.texte || apres.classes !== avant.classes) return 'AGIT (page modifiée)';
    if (apres.focus !== avant.focus) return 'AGIT (focus déplacé)';
    if (Math.abs(apres.defilement - avant.defilement) > PIXELS) return 'AGIT (défilement)';
    return 'INERTE';
}

/**
 * Un 404 n'a pas le même sens selon d'où il vient :
 *   - interne : une ressource du paquet manque, toujours un défaut ;
 *   - api     : une RÉPONSE (« ce compte n'existe pas ») ;
 *   - tiers   : souvent normal, une extension pagine jusqu'au 404.
 */
function origine404(url, base) {
    if (!url.startsWith(base)) return { genre: 'tiers', chemin: url.replace(/^https?:\/\//, '').slice(0, 90) };
    const chemin = url.replace(base, '');
    return /^\/api\//.test(chemin)
        ? { genre: 'api', chemin: chemin.slice(0, 90) }
        : { genre: 'interne', chemin };
}

module.exports = { sansClic, conclure, origine404 };
