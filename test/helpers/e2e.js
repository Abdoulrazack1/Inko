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

const CONSENT_KEY = 'inko_consent';

/**
 * Conditions acceptées et visite vue, avant tout script de la page.
 * `{ consentement: true }` ferme aussi le bandeau de consentement — qui
 * recouvre le bas de l'écran et ses contrôles (TST-05).
 */
async function passerPremierLancement(page, { consentement = false } = {}) {
    await page.addInitScript(([e, t, c]) => {
        try {
            localStorage.setItem(e, '1'); localStorage.setItem(t, '1');
            if (c) localStorage.setItem(c, '1');
        } catch (err) { /* noop */ }
    }, [EULA_KEY, TOUR_KEY, consentement ? CONSENT_KEY : '']);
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

/**
 * Les Paramètres n'ouvrent qu'une rubrique à la fois. Un balayage (contraste,
 * cibles, débordement) les déplie toutes, comme le fait la recherche.
 * Sans effet sur les autres pages.
 */
async function toutesRubriques(page) {
    await page.evaluate(() => document.querySelector('.set-wrap')?.setAttribute('data-cherche', ''));
}

module.exports = { toutesRubriques, ouvrir, passerPremierLancement, EULA_KEY, TOUR_KEY };
