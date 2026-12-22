// csv.js — lire un tableau CSV, d'où qu'il vienne (AMEL-34, SUI-07)
// Virgule, point-virgule ou tabulation ; guillemets doublés ; retour à la
// ligne au milieu d'une case (les avis de Goodreads en ont).
(function () {
    'use strict';
    /** @param {string} texte @returns {string[][]} les lignes non vides, en-tête compris */
    function lireCsv(texte) {
        // BOM retiré : Excel l'ajoute à l'export, et il collerait au nom de la
        // première colonne, qui ne serait alors jamais reconnue.
        const t = String(texte || '').replace(/^\uFEFF/, '');
        const tete = t.split('\n')[0];
        const combien = (c) => tete.split(c).length;
        const sep = [';', ',', '\t'].reduce((a, b) => (combien(b) > combien(a) ? b : a));
        const lignes = [];
        let champ = '', ligne = [], dansGuillemets = false;
        for (let i = 0; i < t.length; i++) {
            const c = t[i];
            if (dansGuillemets) {
                if (c !== '"') champ += c;
                else if (t[i + 1] === '"') { champ += '"'; i++; }   // guillemet échappé
                else dansGuillemets = false;
            } else if (c === '"') dansGuillemets = true;
            else if (c === sep) { ligne.push(champ); champ = ''; }
            else if (c === '\n') { ligne.push(champ); lignes.push(ligne); ligne = []; champ = ''; }
            else if (c !== '\r') champ += c;
        }
        if (champ || ligne.length) { ligne.push(champ); lignes.push(ligne); }
        // L'apostrophe posée à l'export devant une valeur qui ressemble à une
        // formule (SEC-26) n'appartient pas au titre : l'aller-retour la retire.
        return lignes.filter((l) => l.some((v) => v.trim()))
            .map((l) => l.map((v) => (/^'[=+\-@\t\r]/.test(v) ? v.slice(1) : v)));
    }
    window.MH = window.MH || {};
    window.MH.lireCsv = lireCsv;
})();
