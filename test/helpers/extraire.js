// ============================================================
// test/helpers/extraire.js — sortir une fonction d'un fichier source (ARC-08)
// ------------------------------------------------------------
// Beaucoup de tests unitaires éprouvent une fonction INTERNE d'un module du
// front (chapitre.js, downloads.js…) qui n'est pas exportée : ils lisent le
// fichier, découpent la fonction en comptant les accolades, et l'évaluent.
// Seize fichiers recopiaient la même boucle de comptage, à une variante près.
//
// La boucle ne sait pas lire les chaînes ni les gabarits : une accolade dans
// une chaîne la tromperait. C'était déjà le cas des seize copies ; les
// fonctions extraites n'en contiennent pas, et un test qui casse le dirait.
// ============================================================
'use strict';

/** Indice de l'accolade qui ferme celle ouverte en `ouvrante` (ou -1). */
function finDuBloc(src, ouvrante) {
    let n = 0;
    for (let j = ouvrante; j < src.length; j++) {
        if (src[j] === '{') n++;
        else if (src[j] === '}' && --n === 0) return j;
    }
    return -1;
}

/**
 * Le texte de `debut` jusqu'à la fin de son bloc.
 *   · par défaut, le bloc est la PREMIÈRE accolade après `debut` ;
 *   · `corps: true` saute la signature (`) {`) : pour une méthode, ou une
 *     fonction qui déstructure ses arguments (`{ a, b } = {}`).
 * Lève si `debut` est introuvable : un test qui extrait une fonction
 * renommée doit échouer clairement, pas évaluer un morceau au hasard.
 */
function extraire(src, debut, { corps = false } = {}) {
    const i = src.indexOf(debut);
    if (i < 0) throw new Error(`« ${debut.trim()} » introuvable dans la source`);
    const ouvrante = src.indexOf('{', corps ? src.indexOf(') {', i) : i);
    const fin = finDuBloc(src, ouvrante);
    if (fin < 0) throw new Error(`bloc de « ${debut.trim()} » jamais refermé`);
    return src.slice(i, fin + 1);
}

module.exports = { extraire, finDuBloc };
