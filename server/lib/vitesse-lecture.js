// ============================================================
// lib/vitesse-lecture.js — vitesse de lecture et temps pour rattraper (STA-06)
// ------------------------------------------------------------
// Le hub mesure le temps passé dans les lecteurs (`reading_time`, par jour)
// et date chaque chapitre lu (`read_chapters.read_at`). Leur rapport, sur les
// jours où les deux existent, donne un temps moyen par chapitre — et, avec le
// nombre de chapitres non lus de chaque série, « il te reste 6 h ».
//
// Deux pièges :
//   · « Marquer lu » en lot écrit des dizaines de chapitres à la même seconde,
//     sans une minute de lecture : compté tel quel, il ferait croire à une
//     lecture éclair. Les chapitres arrivés par paquets de plus de 3 à la
//     même seconde ne comptent pas.
//   · Une journée de 2 heures de lecture et zéro chapitre (un long roman)
//     n'a rien à dire du temps par chapitre : seuls les jours qui ont les
//     deux comptent.
// En dessous de 3 jours et 10 chapitres mesurés, on ne donne pas de chiffre.
// ============================================================
'use strict';

const FENETRE_JOURS = 90;
const MIN_JOURS = 3;
const MIN_CHAPITRES = 10;
const PAQUET = 3;

const jour = (d) => {
    const x = d instanceof Date ? d : new Date(d);
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};

/**
 * @param {{jour: string, secondes: number}[]} temps  secondes de lecture par jour
 * @param {(Date|string)[]} lectures                  dates de lecture des chapitres
 * @returns {{ secondesParChapitre: number|null, jours: number, chapitres: number, secondes: number }}
 */
function vitesse(temps, lectures) {
    const parSeconde = new Map();
    for (const l of lectures) {
        const t = new Date(l).getTime();
        if (!Number.isFinite(t)) continue;
        const s = Math.floor(t / 1000);
        parSeconde.set(s, (parSeconde.get(s) || 0) + 1);
    }
    const chapitresParJour = new Map();
    for (const [s, n] of parSeconde) {
        if (n > PAQUET) continue;   // marqué en lot : pas lu à cette seconde-là
        const j = jour(new Date(s * 1000));
        chapitresParJour.set(j, (chapitresParJour.get(j) || 0) + n);
    }
    let jours = 0, chapitres = 0, secondes = 0;
    for (const t of temps) {
        const n = chapitresParJour.get(t.jour) || 0;
        const sec = Number(t.secondes) || 0;
        if (!n || sec <= 0) continue;
        jours++; chapitres += n; secondes += sec;
    }
    const assez = jours >= MIN_JOURS && chapitres >= MIN_CHAPITRES;
    return { secondesParChapitre: assez ? Math.round(secondes / chapitres) : null, jours, chapitres, secondes };
}

/** Les séries à rattraper, la plus longue d'abord. */
function rattrapage(favoris, secondesParChapitre, max = 20) {
    const series = favoris
        .filter((f) => Number(f.nonLus) > 0)
        .map((f) => ({ ...f, nonLus: Number(f.nonLus), secondes: secondesParChapitre ? Number(f.nonLus) * secondesParChapitre : null }))
        .sort((a, b) => b.nonLus - a.nonLus);
    const chapitres = series.reduce((s, f) => s + f.nonLus, 0);
    return {
        chapitres,
        secondes: secondesParChapitre ? chapitres * secondesParChapitre : null,
        nombre: series.length,
        series: series.slice(0, max),
    };
}

module.exports = { vitesse, rattrapage, jour, FENETRE_JOURS, MIN_JOURS, MIN_CHAPITRES };
