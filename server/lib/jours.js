// lib/jours.js — les jours et les mois de lecture, à l'heure du lecteur
//
// Un chapitre lu à 0 h 30 à Paris est encore « hier » en UTC. Le découpage se
// fait en Node et non avec CONVERT_TZ : les tables de fuseaux de MySQL ne sont
// pas chargées dans l'image Docker.
'use strict';

const fuseau = () => process.env.STATS_TZ || 'Europe/Paris';

/** Un formateur « AAAA-MM-JJ » réutilisable (en créer un par ligne est lent). */
function formateurJour(tz = fuseau()) {
    const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
    return (d) => f.format(new Date(d));
}
const jour = (d, tz) => formateurJour(tz)(d);

/** Le jour d'avant, calculé sur la date elle-même, sans fuseau. */
function veille(cle) {
    const d = new Date(cle + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
}

/** Jours d'affilée jusqu'à aujourd'hui, ou jusqu'à hier si l'on n'a pas encore lu. */
function serieEnCours(jours, aujourdhui = jour(new Date())) {
    const lus = new Set(jours);
    let k = lus.has(aujourdhui) ? aujourdhui : veille(aujourdhui);
    let n = 0;
    while (lus.has(k)) { n++; k = veille(k); }
    return n;
}

function plusLongueSerie(jours) {
    let record = 0, n = 0, avant = null;
    for (const k of [...new Set(jours)].sort()) {
        n = avant && veille(k) === avant ? n + 1 : 1;
        record = Math.max(record, n);
        avant = k;
    }
    return record;
}

/** Les `n` derniers mois « AAAA-MM », du plus ancien au mois en cours. */
function derniersMois(n, maintenant = new Date(), tz = fuseau()) {
    const [a, m] = jour(maintenant, tz).split('-').map(Number);
    return Array.from({ length: n }, (_, i) => new Date(Date.UTC(a, m - n + i, 1)).toISOString().slice(0, 7));
}

module.exports = { fuseau, formateurJour, jour, serieEnCours, plusLongueSerie, derniersMois };
