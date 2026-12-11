// ============================================================
// test/helpers/e2e.js — ouvrir une page comme un utilisateur déjà installé (ARC-08)
// ------------------------------------------------------------
// Au premier lancement, l'application montre ses conditions d'utilisation
// puis la visite guidée : deux surcouches qui recouvrent tout et captent le
// clavier. Les tests de bout en bout qui éprouvent autre chose les marquent
// comme vues AVANT le chargement. Quatre fichiers recopiaient ce bloc.
// ============================================================
'use strict';

const EULA_KEY = 'mh_eula_v2';
const TOUR_KEY = 'inko_tour_done';

/** Conditions acceptées et visite vue, avant tout script de la page. */
async function passerPremierLancement(page) {
    await page.addInitScript(([e, t]) => {
        try { localStorage.setItem(e, '1'); localStorage.setItem(t, '1'); } catch (err) { /* noop */ }
    }, [EULA_KEY, TOUR_KEY]);
}

/**
 * Ouvre `chemin` sans les surcouches du premier lancement, puis laisse
 * `attente` ms aux données (elles arrivent après le premier rendu).
 */
async function ouvrir(page, chemin, { attente = 2500 } = {}) {
    await passerPremierLancement(page);
    await page.goto(chemin, { waitUntil: 'domcontentloaded' });
    if (attente) await page.waitForTimeout(attente);
}

module.exports = { ouvrir, passerPremierLancement, EULA_KEY, TOUR_KEY };
