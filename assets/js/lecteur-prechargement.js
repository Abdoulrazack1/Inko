// lecteur-prechargement.js — planches et chapitre suivant préparés d’avance, état du réseau
//
// Sorti de chapitre.js (ARC-02). `L` est l'état du lecteur, en LECTURE SEULE :
// ces fonctions le consultent, seul chapitre.js le modifie.
window.MHLecteur = window.MHLecteur || {};
window.MHLecteur.prechargement = function (L) {
    'use strict';

    // ── Préchargement ──
    // ── Préchargement adaptatif (audit AMEL-14) ──────────────
    // La fenêtre était fixe à 3 pages, quelle que soit la liaison. Sur une
    // connexion lente, 3 pages en vol se disputent la bande passante avec
    // celle qu'on regarde ; sur une bonne liaison, 3 pages c'est trop peu et
    // on attend à chaque tour.
    //
    // Deux signaux, dans cet ordre : la durée RÉELLEMENT mesurée des dernières
    // pages (elle intègre tout — réseau, proxy, lenteur de la source), et à
    // défaut `navigator.connection` au premier chargement, quand on n'a encore
    // rien mesuré.
    let dureesPages = [];   // ms des dernières images chargées

    function noterDureePage(ms) {
        // Sous 40 ms, la planche sortait du cache : cela ne dit rien de la
        // liaison, et ces mesures tiraient la médiane vers « rapide ».
        if (!(ms >= 40)) return;
        dureesPages.push(ms);
        if (dureesPages.length > 8) dureesPages.shift();
    }

    function fenetrePrechargement() {
        if (dureesPages.length >= 3) {
            const triees = [...dureesPages].sort((a, b) => a - b);
            const mediane = triees[Math.floor(triees.length / 2)];
            if (mediane > 2500) return 1;    // liaison poussive : ne pas encombrer
            if (mediane > 900)  return 3;
            return 6;                        // rapide : on prend de l'avance
        }
        // Aucune mesure encore : on se fie à ce que déclare le navigateur.
        const c = navigator.connection;
        if (c && (c.saveData || /(^|-)2g$/.test(c.effectiveType || ''))) return 1;
        if (c && c.effectiveType === '3g') return 2;
        return 3;
    }

    // LEC-10 : un nombre choisi l'emporte sur la mesure, sauf quand
    // l'appareil demande d'économiser les données.
    function fenetreVoulue() {
        const n = +L.rs?.avance;
        if (!(n > 0)) return fenetrePrechargement();
        return navigator.connection?.saveData ? 1 : n;
    }

    // FEA-15 : la fenêtre s'adaptait en silence. Sur une liaison lente, on
    // attend une planche sans savoir pourquoi ; le dire évite de croire le
    // lecteur cassé. Rien ne s'affiche quand tout va bien.
    function decrireReseau(enLigne, fenetre) {
        if (!enLigne) return { court: 'Hors ligne', long: 'Hors ligne : seules les planches déjà chargées ou téléchargées s’affichent.' };
        if (fenetre <= 1) return { court: 'Liaison lente', long: 'Liaison lente : une seule planche est préparée d’avance, pour ne pas ralentir celle que tu lis.' };
        return null;
    }
    if (window.MH) window.MH._decrireReseau = decrireReseau;   // exposé pour les tests
    function afficherReseau(fenetre = fenetrePrechargement()) {
        const el = document.querySelector('.modebar-reseau');
        if (!el) return;
        const d = decrireReseau(navigator.onLine !== false, fenetre);
        el.hidden = !d;
        el.textContent = d ? d.court : '';
        el.title = d ? d.long : '';
    }
    window.addEventListener('online', () => afficherReseau());
    window.addEventListener('offline', () => afficherReseau());

    // Une planche déjà demandée ne l'est plus. La redemander à chaque page
    // tournée la faisait sortir du cache en ~10 ms (observé en sonde, au
    // milieu de planches à 2,8 s) : ces durées tiraient la médiane vers
    // « rapide », et une liaison lente finissait reconnue comme rapide.
    const pagesDemandees = new Set();
    function preloadPage(num) {
        const p = L.pages[num - 1];
        if (!p) return;
        const src = L.pageSrc(p);
        if (pagesDemandees.has(src)) return;
        pagesDemandees.add(src);
        const t0 = performance.now();
        const im = new Image();
        im.onerror = () => pagesDemandees.delete(src);   // un échec pourra être retenté
        im.onload = () => {
            noterDureePage(performance.now() - t0);
            // Le format des planches à venir, connu AVANT qu'on les affiche :
            // le mode double sait d'avance qu'une panoramique doit rester seule.
            if (im.naturalWidth) L.pageRatios.set(num - 1, im.naturalHeight / im.naturalWidth);
        };
        im.src = src;
    }
    // ── Le chapitre suivant, préparé pour de bon ────────────────
    //
    // Deux manques, et le même symptôme : on tourne la dernière page et on
    // attend devant un écran vide.
    //
    //   · une SEULE page était préchargée. La source mesurée met de 3,7 à
    //     9 secondes par planche selon le moment : la page 2 du chapitre
    //     suivant arrivait donc aussi tard que si rien n'avait été fait ;
    //   · le préchargement n'avait lieu qu'au CHARGEMENT de la page. On y est
    //     alors à la planche 1 sur 17 — dix minutes avant d'en avoir besoin,
    //     largement de quoi se faire évincer du cache mémoire. Il fallait
    //     l'armer à l'approche de la fin, au moment où il sert.
    //
    // La profondeur suit la fenêtre déjà calculée sur la latence réellement
    // observée : une liaison poussive ne doit pas être encombrée pour un
    // chapitre qu'on n'ouvrira peut-être pas. Le cache disque, lui, garde ce
    // travail d'une session à l'autre.
    // On retient l'id ET la profondeur : le passage superficiel du chargement
    // ne doit pas empêcher le passage profond de la fin de chapitre.
    let chapSuivantPrepare = { id: null, profond: false };
    function preloadNextChapter({ profond = false } = {}) {
        const next = L.neighborChapter(1);
        if (!next) return;
        if (chapSuivantPrepare.id === next.id && (chapSuivantPrepare.profond || !profond)) return;
        chapSuivantPrepare = { id: next.id, profond };
        const combien = profond ? Math.max(2, Math.min(fenetrePrechargement(), 5)) : 1;
        API.mangas.pages(next.id).then(d => {
            const liste = (d.pages || []).slice(0, combien);
            for (const p of liste) {
                // Audit PERF-08 : cette ligne posait l'URL BRUTE. Un seul appel,
                // mais suffisant pour contacter le site source en direct — donc
                // pour rendre l'ensemble de l'effort inutile, puisqu'il suffit
                // d'une requête pour révéler l'adresse IP.
                const im = new Image();
                im.src = MH.proxify ? MH.proxify(p.url) : p.url;
            }
        }).catch(() => { chapSuivantPrepare = { id: null, profond: false }; });   // un échec doit pouvoir être retenté
    }

    return { afficherReseau, fenetrePrechargement: fenetreVoulue, preloadNextChapter, preloadPage };
};
