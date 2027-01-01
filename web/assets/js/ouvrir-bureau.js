// ouvrir-bureau.js — PLT-06 / PLT-07 : fichiers et liens ouverts dans l'app de bureau
//
// Un double-clic sur un CBZ ou un EPUB, un fichier glissé sur la fenêtre, un
// lien inko:// : l'app de bureau (main.rs) les met dans une file et prévient
// la page. Ce module vide la file :
//   · un lien mène à la page d'Inko qu'il désigne, parmi celles connues ;
//   · des fichiers partent sur la page Importer, qui les importe (ou retrouve
//     ceux déjà là) puis ouvre le livre s'il n'y en a qu'un.
// Chargé par global.js dans l'app de bureau seulement.
(function () {
    'use strict';
    if (window.MH.ouvertureBureau) return;

    // Les pages qu'un lien peut ouvrir. Le reste (paramètres sensibles,
    // pages d'administration) n'est pas atteignable par un lien venu d'ailleurs.
    const PAGES = new Set(['accueil', 'bibliotheque', 'catalogue', 'recherche', 'serie', 'lecture', 'chapitre',
        'collections', 'collection-detail', 'tomes', 'calendrier', 'tendances', 'parcours', 'clubs', 'liste', 'genre', 'auteur', 'u', 'profil', 'historique', 'stats',
        'notifications', 'notes', 'localreader', 'ecouter', 'downloads', 'import', 'aide']);
    const CLE = 'inko_ouvrir_fichiers';

    /** inko://serie?id=12&source=mangadex → « serie.html?id=12&source=mangadex », ou null. Pure. */
    function cibleLien(lien) {
        let u;
        try { u = new URL(String(lien || '')); } catch (e) { return null; }
        if (u.protocol !== 'inko:') return null;
        // « inko://serie?… » donne l'hôte « serie » ; « inko:serie?… », le chemin.
        const page = ((u.host || '') + '/' + u.pathname).replace(/^\/+/, '').split('/')[0].toLowerCase().replace(/\.html$/, '');
        if (!PAGES.has(page)) return null;
        return page + '.html' + (u.search || '') + (u.hash || '');
    }
    window.MH._cibleLien = cibleLien;   // exposé pour les tests

    async function vider() {
        const invoke = window.__TAURI__?.core?.invoke;
        if (!invoke) return;
        let liste = [];
        try { liste = await invoke('ouvertures_en_attente'); } catch (e) { window.MH?.err?.('ouvrir-bureau.js', e); return; }
        if (!Array.isArray(liste) || !liste.length) return;
        const fichiers = liste.filter(o => o[0] === 'fichier').map(o => ({ chemin: o[1], nom: o[2] }));
        if (fichiers.length) {
            const deja = (() => { try { return JSON.parse(sessionStorage.getItem(CLE) || '[]'); } catch (e) { return []; } })();
            sessionStorage.setItem(CLE, JSON.stringify([...deja, ...fichiers]));
            if (window.MH.importerDepuisBureau) window.MH.importerDepuisBureau();
            else location.href = 'import.html';
            return;
        }
        const liens = liste.filter(o => o[0] === 'lien');
        if (!liens.length) { window.MH.toast?.(`Inko ne sait pas ouvrir « ${liste[0][1]} ». Un dossier entier s’ajoute depuis la page Importer.`, 6000); return; }
        const cible = cibleLien(liens[liens.length - 1]?.[1]);
        if (cible) location.href = cible;
        else window.MH.toast?.('Ce lien Inko ne mène à aucune page connue.');
    }

    // ── La fenêtre de lecture (UXD-25) ──────────────────────
    // Un chapitre dans sa propre fenêtre, à poser à côté du reste ou sur un
    // second écran. main.rs l'ouvre ; ici, la demande et le retour.
    function lireAPart(adresse) {
        return window.__TAURI__.core.invoke('ouvrir_lecteur', { adresse })
            .catch((e) => { window.MH?.err?.('ouvrir-bureau.js', e); window.MH.toast?.('La fenêtre de lecture n’a pas pu s’ouvrir.'); });
    }

    // Au retour, ces pages montrent où l'on en est : elles se rechargent,
    // sauf si l'on est en train d'y écrire ou d'y choisir quelque chose.
    const MONTRENT_LA_LECTURE = /\/(accueil|serie|bibliotheque|historique|stats|notes)\.html$/;
    function lecteurFerme() {
        const f = document.activeElement;
        const occupe = f?.matches?.('input, textarea, select, [contenteditable="true"]')
            || document.querySelector('[role="dialog"]:not([hidden]):not([aria-hidden="true"]), .choisi, dialog[open]');
        if (MONTRENT_LA_LECTURE.test(location.pathname) && !occupe) location.reload();
    }

    // M44 : le menu près de l'horloge, dans la langue d'Inko.
    async function traduireMenu() {
        if (window.MH.lang && window.MH.lang !== 'fr') await window.MH.loadI18n();
        const t = window.MH.trText || ((s) => s);
        const textes = { ouvrir: t('Ouvrir Inko'), reprendre: t('Reprendre la lecture'), bibliotheque: t('Bibliothèque'), recherche: t('Recherche'),
            telechargements: t('Téléchargements'), parametres: t('Paramètres'), demarrage: t('Démarrer avec l’ordinateur'), quitter: t('Quitter Inko') };
        await window.__TAURI__.core.invoke('traduire_menu', { textes });
    }

    window.MH.ouvertureBureau = function () {
        const T = window.__TAURI__;
        if (!T) return;
        if (T.core?.invoke) window.MH.lireAPart = lireAPart;
        if (T.core?.invoke) {
            const menu = () => traduireMenu().catch((e) => window.MH?.err?.('ouvrir-bureau.js', e));
            menu();
            window.addEventListener('i18n:change', menu);
        }
        // MBW-12 : F11 et Ctrl + / −, que la fenêtre ne fournit pas.
        window.MH.charger('assets/js/touches-bureau.js').then(() => window.MH.touchesBureau(), (e) => window.MH.err?.('ouvrir-bureau.js', e));
        window.addEventListener('inko:lecteur-ferme', lecteurFerme);
        vider();
        try { T.event?.listen?.('inko-ouverture', () => vider()); } catch (e) { window.MH?.err?.('ouvrir-bureau.js', e); }
    };
})();
