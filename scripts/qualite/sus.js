#!/usr/bin/env node
// ============================================================
// sus.js — le score SUS d'une série de tests avec des personnes (UXD-30)
// ------------------------------------------------------------
//   node scripts/qualite/sus.js docs/ux/tests-personnes/1.4.csv
//
// Le fichier a une ligne par personne : un prénom ou un code, puis les dix
// réponses du questionnaire SUS, de 1 (pas du tout d'accord) à 5 (tout à
// fait d'accord), séparées par des virgules. Les lignes vides et celles qui
// commencent par # sont ignorées.
//
// Le calcul est celui de John Brooke (1986) : questions impaires, réponse
// moins 1 ; questions paires, 5 moins la réponse ; la somme fois 2,5 donne
// un score de 0 à 100. Au-dessus de 68, l'outil est jugé plus facile que la
// moyenne.
// ============================================================
'use strict';
const fs = require('fs');

function scorer(reponses) {
    if (!Array.isArray(reponses) || reponses.length !== 10) throw new Error('il faut dix réponses');
    let somme = 0;
    reponses.forEach((r, i) => {
        if (!Number.isInteger(r) || r < 1 || r > 5) throw new Error(`réponse ${i + 1} hors de 1 à 5 : ${r}`);
        somme += i % 2 === 0 ? r - 1 : 5 - r;
    });
    return somme * 2.5;
}

function lire(texte) {
    const personnes = [];
    texte.split(/\r?\n/).forEach((ligne, n) => {
        const l = ligne.trim();
        if (!l || l.startsWith('#')) return;
        const [qui, ...rep] = l.split(',').map((c) => c.trim());
        try {
            personnes.push({ qui, score: scorer(rep.map(Number)) });
        } catch (e) {
            throw new Error(`ligne ${n + 1} (${qui}) : ${e.message}`);
        }
    });
    return personnes;
}

function bilan(personnes) {
    if (!personnes.length) return { personnes, moyenne: null, assez: false };
    const moyenne = personnes.reduce((s, p) => s + p.score, 0) / personnes.length;
    return { personnes, moyenne: Math.round(moyenne * 10) / 10, assez: personnes.length >= 5 };
}

module.exports = { scorer, lire, bilan };

if (require.main === module) {
    const fichier = process.argv[2];
    if (!fichier) { console.error('usage : node scripts/qualite/sus.js <fichier.csv>'); process.exit(2); }
    try {
        const b = bilan(lire(fs.readFileSync(fichier, 'utf8')));
        for (const p of b.personnes) console.log(`${p.qui.padEnd(12)} ${p.score}`);
        console.log(`moyenne      ${b.moyenne ?? '—'} (${b.personnes.length} personne${b.personnes.length > 1 ? 's' : ''})`);
        if (!b.assez) console.log('il faut au moins cinq personnes pour que le score veuille dire quelque chose');
    } catch (e) {
        console.error(e.message);
        process.exit(1);
    }
}
