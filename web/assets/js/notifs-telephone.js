// notifs-telephone.js — être prévenu des nouveaux chapitres sur CE téléphone,
// et à quelles conditions (MAJ-04). Chargé dans l'application Android seulement.
//
// Rien n'est demandé au démarrage : une autorisation demandée sans contexte se
// refuse d'un réflexe, et Android ne la repose plus.
//
// Deux transports, dans cet ordre :
//   · « push » : le hub envoie par Firebase, dans la seconde. Il faut un projet
//     Firebase, donc des clés que la plupart des hubs n'ont pas ;
//   · « veille » : le téléphone interroge lui-même le hub, au plus toutes les
//     quinze minutes. Rien à demander à personne, et c'est le seul qui consomme
//     un peu de réseau tout seul : d'où le réglage « seulement en Wi-Fi ».
// Sans PC, un troisième, « seule » : le téléphone cherche lui-même dans ses
// sources, quelques fois par jour (veille-fond.js, MOB-29).
(function () {
    'use strict';
    const CLE = 'inko_notifs_telephone';   // 'push' : le seul état qu'Android ne sait pas redire
    const N = window.INKO_NATIF, $ = (id) => document.getElementById(id);
    const ligne = $('rowNotifsMobiles'), etat = $('notifsMobilesEtat'), ligneWifi = $('rowNotifsWifi');
    const cocher = /** @type {HTMLInputElement|null} */ ($('chkNotifsMobiles')), wifi = /** @type {HTMLInputElement|null} */ ($('chkNotifsWifi'));
    if (!ligne || !etat || !ligneWifi || !cocher || !wifi || !N?.demanderNotifications) return;
    const REPOS = etat.textContent;

    const parPush = () => { try { return localStorage.getItem(CLE) === 'push'; } catch (e) { return false; } };
    const retenir = (v) => { try { if (v) localStorage.setItem(CLE, v); else localStorage.removeItem(CLE); } catch (e) { /* stockage refusé */ } };

    function peindre(transport, { seulementWifi = false, minutes = 15 } = {}) {
        cocher.checked = !!transport;
        ligneWifi.hidden = transport !== 'veille' && transport !== 'seule';
        wifi.checked = seulementWifi;
        if (!transport) etat.textContent = REPOS;
        else if (transport === 'push') etat.textContent = 'Ce téléphone sera prévenu des nouveaux chapitres des séries suivies.';
        else if (transport === 'seule') etat.textContent = seulementWifi
            ? 'En Wi-Fi, ce téléphone cherche lui-même dans tes sources, plusieurs fois par jour, même quand Inko est fermé.'
            : 'Ce téléphone cherche lui-même dans tes sources, plusieurs fois par jour, même quand Inko est fermé.';
        else etat.textContent = seulementWifi
            ? 'En Wi-Fi, ce téléphone vérifie lui-même auprès du hub. Aucun service tiers n’est utilisé.'
            : `Ce téléphone vérifie lui-même auprès du hub, au plus toutes les ${minutes} minutes. Aucun service tiers n’est utilisé.`;
    }

    async function activer() {
        etat.textContent = 'Activation…';
        const r = await N.demanderNotifications();
        if (r.ok) { retenir('push'); return peindre('push'); }
        // Autorisation refusée : la veille ne pourrait rien afficher non plus.
        const v = r.raison !== 'refusée' && N.activerVeille ? await N.activerVeille() : null;
        if (v?.ok) return peindre(v.transport || 'veille', { seulementWifi: v.wifi, minutes: v.intervalleMinutes });
        peindre('');
        // La conséquence, pas le code : « Permission denied » n'apprend rien.
        const c = v?.consequence || r.consequence;
        etat.textContent = c ? c[0].toUpperCase() + c.slice(1) : 'Activation impossible. La vérification depuis la bibliothèque continue de marcher.';
    }

    async function arreter() {
        const fait = parPush() ? await N.arreterNotifications?.() : await N.arreterVeille?.();
        if (!fait) { cocher.checked = true; window.MH?.toast?.('Impossible de couper les notifications. Réessaie.', 'error'); return; }
        retenir(''); peindre('');
    }

    async function suivre(b, geste) {
        b.disabled = true;
        try { await geste(); } finally { b.disabled = false; }
    }

    cocher.addEventListener('change', () => suivre(cocher, cocher.checked ? activer : arreter));
    wifi.addEventListener('change', () => suivre(wifi, async () => {
        const voulu = wifi.checked, r = await N.activerVeille({ wifi: voulu });
        if (r.ok) peindre(r.transport || 'veille', { seulementWifi: r.wifi, minutes: r.intervalleMinutes });
        else { wifi.checked = !voulu; window.MH?.toast?.('Réglage impossible. Réessaie.', 'error'); }
    }));

    (async () => {
        if (parPush()) peindre('push');
        else {
            const v = await N.etatVeille?.();
            // Un PC vient d'être relié, ou retiré : la veille change de méthode, pas la personne d'avis.
            const seul = !window.INKO_HUB, voulue = !!(v?.configure || v?.seule), bonne = seul ? v?.seule : v?.configure;
            if (voulue && !bonne) { await N.arreterVeille?.(); await activer(); }
            else peindre(voulue ? (seul ? 'seule' : 'veille') : '', { seulementWifi: !!v?.wifi });
        }
        ligne.hidden = false;
    })();
})();
