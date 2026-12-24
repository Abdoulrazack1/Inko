// listes-livres.js — reprendre sa liste de lecture de livres (SUI-07)
//
// Formats lus, tous des CSV :
//   · Goodreads   : « Exclusive Shelf », « My Rating » sur 5, « Date Read » ;
//   · Hardcover   : « Status », « Rating » par demi-points, dates de début et de fin ;
//   · Open Library : « Bookshelf », « My Ratings », auteurs séparés par « | » ;
//   · StoryGraph  : « Read Status », « Star Rating » par quarts.
// On les distingue par leurs colonnes, pas par le nom du fichier.
//
// Un livre n'est reconnu que si le TITRE et l'AUTEUR correspondent. « Emma »
// ou « Le Procès » sont des titres que plusieurs œuvres portent.
(function () {
    'use strict';
    const MH = window.MH = window.MH || /** @type {any} */ ({});

    const plat = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const norm = (t) => plat(t).replace(/[^a-z0-9]+/g, '');

    const STATUTS = {
        read: 'completed', 'already read': 'completed',
        'currently reading': 'reading',
        'to read': 'planned', 'want to read': 'planned',
        paused: 'paused', 'on hold': 'paused',
        dnf: 'dropped', 'did not finish': 'dropped', 'stopped reading': 'dropped', abandoned: 'dropped',
    };
    const SANS_STATUT = ['none', 'ignored'];

    const FORMATS = [
        { nom: 'Goodreads', signe: ['exclusive shelf'], statut: 'exclusive shelf', note: 'my rating', fin: 'date read', ajout: 'date added', avis: 'my review', fois: 'read count', nomFamille: 'author l-f' },
        { nom: 'Hardcover', signe: ['hardcover book id', 'status'], statut: 'status', note: 'rating', debut: 'date started', fin: 'date finished', ajout: 'date added', avis: 'review' },
        { nom: 'Open Library', signe: ['work id', 'bookshelf'], statut: 'bookshelf', note: 'my ratings' },
        { nom: 'StoryGraph', signe: ['read status', 'star rating'], statut: 'read status', note: 'star rating', fin: 'last date read', ajout: 'date added', avis: 'review', fois: 'read count' },
    ];

    /** « 2026/03/09 » → « 2026-03-09 » ; '' si ce n'est pas un jour plausible. */
    function jour(t) {
        const m = /(\d{4})[/-](\d{1,2})[/-](\d{1,2})/.exec(t || '');
        if (!m) return '';
        const j = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
        const d = new Date(j + 'T00:00:00Z');
        return Number.isNaN(+d) || d.toISOString().slice(0, 10) !== j || +d > Date.now() + 864e5 ? '' : j;
    }

    /** Une note sur 5 devient une note sur 10 ; 0 et vide veulent dire « pas de note ». */
    const note = (t) => {
        const v = parseFloat(String(t || '').replace(',', '.'));
        return v > 0 && v <= 5 ? Math.max(1, Math.round(v * 2)) : null;
    };

    /** Un avis de Goodreads est du HTML : on garde le texte et ses retours à la ligne. */
    function texteAvis(html) {
        const doc = new DOMParser().parseFromString(String(html || '').replace(/<br\s*\/?>|<\/p>/gi, '\n'), 'text/html');
        return (doc.body.textContent || '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 20000);
    }

    /** Le titre sans sa série : « Dune (Dune, #1) » → « Dune ». */
    const sansSerie = (t) => t.replace(/\s*\([^()]*#[^()]*\)\s*$/, '').trim();
    /** Le titre avant son sous-titre : « Frankenstein : ou le Prométhée moderne » → « Frankenstein ». */
    const court = (t) => t.split(/\s*[:;(]|\s[–—-]\s|,\s(?:or|ou)[,\s]/i)[0].trim() || t;
    /** « Berserk, Vol. 12 » → « Berserk » : un manga s'y range tome par tome. */
    const TOME = /^(.{2,}?)[\s,.:–-]+(?:vol(?:ume)?\.?|tome|t\.|omnibus)\s*\d+\b/i;

    const SUFFIXES = ['jr', 'sr', 'ii', 'iii', 'iv', 'fils', 'pere'];
    const mots = (t) => plat(t).split(/[^a-z0-9]+/).filter(Boolean);
    /** Le nom de famille, ce que deux catalogues écrivent toujours pareil. */
    function nomDe(auteur, nomFamille) {
        const avant = nomFamille || (auteur.includes(',') ? auteur : '');
        const m = mots(avant ? avant.split(',')[0] : auteur).filter((x) => !SUFFIXES.includes(x));
        return m[m.length - 1] || '';
    }

    /** @returns {{format:string, entrees:object[]}|null} null : ce n'est pas une liste de livres */
    function lire(texte) {
        const lignes = MH.lireCsv(texte);
        const tete = (lignes[0] || []).map((h) => h.trim().toLowerCase());
        const f = FORMATS.find((x) => x.signe.every((s) => tete.includes(s)));
        if (!f || !tete.includes('title')) return null;
        const val = (l, nom) => (nom ? (l[tete.indexOf(nom)] || '').trim() : '');
        const entrees = [], tomes = new Map();
        for (const l of lignes.slice(1)) {
            const brut = val(l, 'title'), etagere = val(l, f.statut).toLowerCase().replace(/[-_]+/g, ' ');
            if (!brut || SANS_STATUT.includes(etagere)) continue;
            const statut = STATUTS[etagere] || 'planned';
            const titre = sansSerie(brut), auteurs = (val(l, 'author') || val(l, 'authors')).split(/\s*\|\s*/)[0];
            const auteur = nomDe(auteurs.split(/,\s(?=\S+\s\S)/)[0], val(l, f.nomFamille));
            const m = TOME.exec(titre);
            if (m) {
                const cle = norm(m[1]) || m[1], deja = tomes.get(cle);
                if (deja) {
                    deja.tomes++;
                    if (statut !== deja.statut) deja.statut = 'reading';
                    continue;
                }
                const e = { titre: m[1].trim(), titresAlt: [], statut: statut === 'completed' ? 'reading' : statut, chapitres: 0, note: null, auteur, tomes: 1 };
                tomes.set(cle, e); entrees.push(e);
                continue;
            }
            const fin = statut === 'completed' ? jour(val(l, f.fin)) : '', debut = jour(val(l, f.debut));
            const sous = court(titre), avis = val(l, f.avis) ? texteAvis(val(l, f.avis)) : '';
            entrees.push({
                titre, titresAlt: sous !== titre ? [sous] : [], statut, livre: true, auteur,
                chapitres: statut === 'completed' ? Infinity : 0, note: note(val(l, f.note)),
                debut: debut && fin && debut > fin ? '' : debut, fin,
                luLe: fin || jour(val(l, f.ajout)), relectures: Math.max(0, (parseInt(val(l, f.fois), 10) || 1) - 1), avis,
            });
        }
        return { format: f.nom, entrees };
    }

    /** Ce qu'on demande à une source : le titre court, puis avec le nom de l'auteur. */
    const requetes = (e) => { const t = court(e.titre); return e.auteur ? [t, `${t} ${e.auteur}`] : [t]; };

    /** Ce résultat porte-t-il le titre du livre ? (l'auteur se vérifie ensuite) */
    function memeTitre(e, m) {
        const voulus = [e.titre, ...e.titresAlt].map(norm).filter(Boolean);
        return [m.title, m.titleAlt, ...(m.altTitles || [])].filter(Boolean)
            .some((t) => voulus.includes(norm(t)) || voulus.includes(norm(court(t))));
    }
    /** null : la source ne dit pas qui l'a écrit. */
    const memeAuteur = (e, m) => (m.author && e.auteur ? mots(m.author).includes(e.auteur) : null);

    /** Cherche un livre sur une source. L'auteur manque parfois aux résultats : on ouvre alors la fiche. */
    async function trouver(e, source) {
        for (const q of requetes(e)) {
            const r = await window.API.mangas.searchFor(source, { q, limit: 20 });
            for (const m of (r.results || []).filter((x) => memeTitre(e, x)).slice(0, 3)) {
                const ok = memeAuteur(e, m) ?? memeAuteur(e, await window.API.mangas.get(m.id, source));
                if (ok) return m;
            }
        }
        return null;
    }

    MH.listesLivres = { lire, trouver, memeTitre, memeAuteur, court, jour };
})();
