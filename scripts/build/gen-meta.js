#!/usr/bin/env node
// ============================================================
// gen-meta.js — Métadonnées de partage sur toutes les pages
// ------------------------------------------------------------
// Audit UX-01 : 0 page sur 22 déclarait une meta description ou des balises
// Open Graph. Sans conséquence pour une instance privée — SAUF que l'app
// expose des PROFILS PUBLICS (u.html) et des COLLECTIONS destinées au partage.
// Ces liens produisaient un aperçu vide sur Discord, WhatsApp, Slack, Signal…
// c'est-à-dire précisément là où ils sont partagés.
//
//   node scripts/build/gen-meta.js           → applique
//   node scripts/build/gen-meta.js --check   → échoue si une page n'est pas à jour
// ============================================================
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const CHECK = process.argv.includes('--check');

// Description par page. Le ton reste celui du projet : factuel, pas commercial.
const DESCRIPTIONS = {
    'accueil.html':           'Ta bibliothèque de mangas et de romans : reprends ta lecture, suis les nouveaux chapitres, découvre de nouvelles séries.',
    'catalogue.html':         'Parcours le catalogue par genre, statut et source. Mangas, romans et livres du domaine public.',
    'recherche.html':         'Cherche une œuvre sur toutes tes sources à la fois, mangas comme romans.',
    'serie.html':             'Fiche de la série : chapitres, progression, notes et avis.',
    'chapitre.html':          'Lecteur de chapitres : page par page, double page ou défilement, avec lecture hors-ligne.',
    'lecture.html':           'Lecteur de romans et de livres, avec réglages de confort et reprise automatique.',
    'localreader.html':       'Lecteur pour tes fichiers importés (EPUB, PDF, CBZ).',
    'bibliotheque.html':      'Ta bibliothèque : séries suivies, mises à jour, signets et téléchargements.',
    'collections.html':       'Tes listes de lecture : organise tes séries comme tu veux.',
    'collection-detail.html': 'Une liste de lecture et les œuvres qu\'elle contient.',
    'comparer.html':          'Le même chapitre chez deux sources, côte à côte, pour comparer les traductions.',
    'profil.html':            'Ton profil : statistiques de lecture, historique, listes, avis et badges.',
    'u.html':                 'Profil public de lecture : séries lues, statistiques et badges.',
    'stats.html':             'Tes statistiques de lecture : rythme, objectifs, séries et accomplissements.',
    'parcours.html':          'Des classiques à lire dans l’ordre, un genre à la fois, avec ta progression.',
    'clubs.html':             'Lire la même série à plusieurs, au même rythme, sans se raconter la suite.',
    'tendances.html':         'Les mangas et romans adaptés en anime cette saison, ceux qui montent et ceux qui commencent.',
    'calendrier.html':        'Les sorties de tes séries, semaine par semaine : ce qui est paru et ce qui est attendu.',
    'tomes.html':             'Tes tomes papier : ce que tu as, ce qui manque et ce que tu as prêté.',
    'historique.html':        'Tous les chapitres que tu as lus, jour par jour, depuis le premier.',
    'doublons.html':          'La même série suivie sur plusieurs sources : comparer, choisir, fusionner.',
    'genre.html':             'Les séries populaires, récentes et non lues d’un genre.',
    'auteur.html':            'Toutes les œuvres d’un auteur, sur toutes tes sources.',
    'aide.html':              'Les réponses aux questions et aux pannes courantes, et le diagnostic à joindre à un signalement.',
    'bienvenue.html':         'Régler Inko en quelques étapes : langue, thème, sources, import, sauvegarde et téléphone.',
    'versions.html':          'Ce qui a changé dans Inko, version par version.',
    'notes.html':             'Ton journal de lecture : tes impressions, chapitre après chapitre.',
    'notifications.html':     'Tes notifications : nouveaux chapitres des séries que tu suis.',
    'downloads.html':         'Tes chapitres téléchargés, disponibles hors connexion.',
    'import.html':            'Importe tes livres, tes mangas et tes livres audio : EPUB, PDF, MOBI, AZW3, FB2, CBZ, CBR, texte, Markdown, DOCX, M4B, MP3.',
    'ecouter.html':           'Écoute tes livres audio M4B et MP3, ou les classiques gratuits de LibriVox : chapitres, vitesse, minuteur, et la reprise au même mot sur tes autres appareils.',
    'sources.html':           'Gère tes sources de contenu : extensions mangas et romans.',
    'parametres.html':        'Réglages de lecture, apparence, confidentialité et comptes liés.',
    'systeme.html':           'Le système de style d’Inko, lu dans les feuilles réellement servies : couleurs, typographie, rayons, élévations, espacement.',
    'confidentialite.html':   'Ce qu\'Inko stocke, pourquoi, et ce qu\'il ne fait pas : aucune télémétrie, aucune publicité.',
    'anilist.html':           'Connexion du compte AniList pour synchroniser ta progression.',
    'reference-api.html':     'Toutes les routes du hub Inko, générées depuis le code : méthode, chemin, accès, paramètres.',
    '404.html':               'Cette adresse ne mène nulle part dans Inko.',
    'offline.html':           'Tu es hors ligne — tes téléchargements restent accessibles.',
};

const SITE = 'Inko';
const OG_IMAGE = '/assets/img/icon-512.png';
const MARK = '<!-- meta:auto -->';   // borne le bloc généré

let changed = [];

for (const [page, desc] of Object.entries(DESCRIPTIONS)) {
    const abs = path.join(ROOT, 'web', page);
    if (!fs.existsSync(abs)) { console.warn(`  ⚠ page absente : ${page}`); continue; }
    // ── Comparer sur un texte NORMALISE ────────────────────
    // Le bloc ci-dessous est assemble avec des `\n`. Les pages, elles,
    // sont tenues en CRLF sous Windows : `next !== html` etait donc
    // TOUJOURS vrai sur une copie de travail Windows, et toujours faux
    // en CI (checkout Linux, LF). La porte etait rouge en permanence
    // d'un cote, verte de l'autre, pour une difference que git ne voit
    // meme pas — `git diff` ne montrait rien apres « correction ».
    //
    // On compare donc du LF avec du LF, et on rend au fichier la forme
    // qu'il avait en arrivant.
    const brut = fs.readFileSync(abs, 'utf8');
    const crlf = brut.includes('\r\n');
    let html = crlf ? brut.replace(/\r\n/g, '\n') : brut;

    const title = (html.match(/<title>([^<]*)<\/title>/) || [, SITE])[1].trim();
    const esc = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

    const block = [
        MARK,
        `  <meta name="description" content="${esc(desc)}">`,
        `  <meta property="og:type" content="website">`,
        `  <meta property="og:site_name" content="${SITE}">`,
        `  <meta property="og:title" content="${esc(title)}">`,
        `  <meta property="og:description" content="${esc(desc)}">`,
        `  <meta property="og:image" content="${OG_IMAGE}">`,
        `  <meta name="twitter:card" content="summary">`,
        `  <meta name="twitter:title" content="${esc(title)}">`,
        `  <meta name="twitter:description" content="${esc(desc)}">`,
        `  ${MARK}`,
    ].join('\n  ');

    // Remplace un bloc existant, sinon insère juste après <title>
    const existing = new RegExp(`\\s*${MARK}[\\s\\S]*?${MARK}`);
    let next;
    if (existing.test(html)) {
        next = html.replace(existing, '\n  ' + block);
    } else {
        next = html.replace(/(<title>[^<]*<\/title>)/, `$1\n  ${block}`);
    }

    if (next !== html) {
        changed.push(page);
        if (!CHECK) fs.writeFileSync(abs, crlf ? next.replace(/\n/g, '\r\n') : next);
    }
}

if (CHECK) {
    if (changed.length) {
        console.error('::error::Métadonnées de partage absentes ou périmées : ' + changed.join(', '));
        console.error("Lance 'npm run gen-meta' et committe le résultat.");
        process.exit(1);
    }
    console.log(`Métadonnées à jour — ${Object.keys(DESCRIPTIONS).length} pages.`);
} else {
    console.log(changed.length
        ? `✔ métadonnées écrites sur ${changed.length} page(s)`
        : 'Métadonnées déjà à jour.');
}
