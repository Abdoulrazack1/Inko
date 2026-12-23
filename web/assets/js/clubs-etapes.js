// ============================================================
// clubs-etapes.js — découper une série en étapes (SOC-09)
// ------------------------------------------------------------
// Des calculs, sans page ni réseau : la feuille de création, la page des
// clubs et l'accueil s'en servent.
//
// Une étape : { nom, du, au, pour }. `du` et `au` sont des numéros de
// chapitre, `pour` un jour « AAAA-MM-JJ » à l'heure du lecteur, ou null.
// ============================================================
(function (racine, fabrique) {
    /* global module */
    if (typeof module === 'object' && module.exports) module.exports = fabrique();
    else racine.MHClubEtapes = fabrique();
})(typeof window !== 'undefined' ? window : this, function () {
    'use strict';

    const deux = (n) => String(n).padStart(2, '0');
    /** Le jour d'une date, à l'heure de l'appareil. */
    const jour = (d = new Date()) => `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;
    // À midi : un changement d'heure ne fait pas glisser la date.
    const versDate = (j) => new Date(j + 'T12:00:00');
    function apres(j, n) { const d = versDate(j); d.setDate(d.getDate() + n); return jour(d); }
    const ecart = (de, a) => Math.round((versDate(a) - versDate(de)) / 86400000);

    /** Les chapitres par numéro entier : 12 et 12.5 se lisent ensemble. [{ n, au, tome }] */
    function unites(chapitres, du, au) {
        const par = new Map();
        for (const c of chapitres || []) {
            const n = parseFloat(c.chapter);
            if (!(n >= du && n <= au)) continue;
            const k = Math.floor(n), tome = c.volume == null || c.volume === '' ? null : String(c.volume);
            const u = par.get(k) || { n, au: n, tome: null };
            par.set(k, { n: Math.min(u.n, n), au: Math.max(u.au, n), tome: u.tome || tome });
        }
        return [...par.values()].sort((a, b) => a.n - b.n);
    }
    const etape = (bout, nom = null) => ({ nom, du: bout[0].n, au: bout[bout.length - 1].au });

    function parNombre(liste, par) {
        const bouts = [];
        for (let i = 0; i < liste.length; i += par) bouts.push(liste.slice(i, i + par));
        // Un reste d'un quart d'étape ou moins n'en fait pas une : il rejoint la précédente.
        const fin = bouts[bouts.length - 1];
        if (bouts.length > 1 && fin.length * 4 <= par) { bouts.pop(); bouts[bouts.length - 1].push(...fin); }
        return bouts.map((b) => etape(b));
    }

    function parTome(liste) {
        const bouts = [];
        for (const u of liste) {
            const dernier = bouts[bouts.length - 1];
            if (dernier && dernier[0].tome === u.tome) dernier.push(u); else bouts.push([u]);
        }
        const tomes = bouts.filter((b) => b[0].tome), taille = tomes.length ? Math.round(tomes.reduce((s, b) => s + b.length, 0) / tomes.length) : 10;
        // Les derniers chapitres n'ont pas encore de tome : on garde la même longueur.
        return bouts.flatMap((b) => (b[0].tome ? [etape(b, `Tome ${b[0].tome}`)] : parNombre(b, taille)));
    }

    /** La série est-elle rangée par tomes ? */
    function aDesTomes(chapitres) {
        const u = unites(chapitres, -Infinity, Infinity);
        return u.length > 0 && u.filter((x) => x.tome).length * 2 > u.length;
    }

    /**
     * @param {{chapter: any, volume?: any}[]} chapitres
     * @param {{ du: number, au: number, par: number|'tome', jours: number, debut?: string }} o  `jours` : 0 pour ne rien dater
     */
    function decouper(chapitres, { du, au, par, jours, debut = jour() }) {
        const liste = unites(chapitres, du, au);
        const etapes = !liste.length ? [] : par === 'tome' ? parTome(liste) : parNombre(liste, Math.max(1, Math.floor(par) || 1));
        return etapes.map((e, i) => ({ ...e, pour: jours ? apres(debut, jours * (i + 1)) : null }));
    }

    /** Le rang de l'étape en cours, ou -1 quand tout est lu. */
    const enCours = (etapes, chapitre) => etapes.findIndex((e) => e.au > (chapitre || 0));

    /** « Chapitres 13 à 24 » */
    const chapitres = (e) => (e.du === e.au ? `Chapitre ${e.au}` : `Chapitres ${e.du} à ${e.au}`);

    /** Ce qu'il reste de temps, en mots. `dire` met une date en forme. */
    function echeance(pour, dire, aujourdhui = jour()) {
        if (!pour) return '';
        const n = ecart(aujourdhui, pour);
        if (n < 0) return `C’était pour le ${dire(versDate(pour), 'jourMois')}`;
        if (n === 0) return 'À finir aujourd’hui';
        if (n === 1) return 'À finir demain';
        return n < 7 ? `À finir pour ${dire(versDate(pour), 'jourSeul')}` : `À finir pour le ${dire(versDate(pour), 'jourMois')}`;
    }

    return { jour, apres, ecart, aDesTomes, decouper, enCours, chapitres, echeance };
});
