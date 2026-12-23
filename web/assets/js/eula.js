// ============================================================
// eula.js — les conditions, au premier lancement
// ============================================================
// Affichées une seule fois ; l'accord est gardé dans localStorage. À charger
// sur toutes les pages publiques après global.js. L'écran lui-même vit dans
// premier-lancement.js, chargé seulement quand il sert.
// ============================================================
(function () {
    'use strict';

    const KEY = 'mh_eula_v2';
    // Audit AMEL-110 : « Refuser » redirigeait vers un README sans RIEN
    // enregistrer ; recharger la page suffisait à passer outre. Le refus est
    // mémorisé et respecté.
    const KEY_REFUS = 'mh_eula_refused';
    let refuse = false;
    try {
        if (localStorage.getItem(KEY)) return;
        refuse = !!localStorage.getItem(KEY_REFUS);
    } catch (e) { return; }

    // La visite attend cet accord (onboarding.js) : deux écrans superposés se
    // disputaient le clavier.
    let accord = () => {};
    window.InkoConditions = new Promise((ok) => { accord = () => ok(true); });

    const garder = (cle, valeur) => { try { localStorage.setItem(cle, valeur); } catch (e) { window.MH?.err?.('eula.js', e); } };

    function conditions() {
        window.MHPremier.conditions({
            accepter() {
                // Accepter ces conditions couvre aussi l'information sur le stockage
                // local : inutile d'empiler un bandeau de plus juste derrière.
                garder('inko_consent', '1');
                document.getElementById('inkoConsent')?.remove();
                garder(KEY, JSON.stringify({ acceptedAt: Date.now(), version: 1 }));
                accord();
            },
            refuser() { garder(KEY_REFUS, String(Date.now())); ecranRefus(); },
        });
    }
    function ecranRefus() {
        window.MHPremier.refus({
            revenir() {
                try { localStorage.removeItem(KEY_REFUS); } catch (e) { /* stockage indisponible */ }
                conditions();
            },
        });
    }

    async function ouvrir() {
        // Rien ne s'utilise avant l'accord, pas même le temps d'un chargement.
        const voile = document.createElement('div');
        voile.style.cssText = 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:99998;display:grid;place-items:center;background:var(--bg)';
        document.body.appendChild(voile);
        try { await window.MH.charger('assets/js/premier-lancement.js'); }
        catch (e) {
            const b = document.createElement('button');
            b.type = 'button'; b.className = 'btn btn-primary'; b.textContent = 'Réessayer';
            b.addEventListener('click', () => location.reload());
            voile.append(b);
            b.focus();
            return;
        }
        if (refuse) ecranRefus(); else conditions();
        voile.remove();
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ouvrir);
    else ouvrir();
})();
