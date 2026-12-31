// verification-chapitres.js — chercher les nouveaux chapitres des séries suivies
(function () {
    'use strict';
    const MH = window.MH;

    // Chargé par global.js au premier appel de MH.checkUpdates (C22).
    // ── Vérification des nouveaux chapitres ──
    // Interroge toutes les œuvres suivies, met à jour le badge et notifie.
    // { force } ignore le throttle ; { silent } supprime les toasts.
    let _checkInFlight = false;
    window.MH.checkUpdates = async function ({ force = false, silent = false } = {}) {
        if (!window.API?.isLoggedIn()) { if (!silent) MH.toast('Connecte-toi pour suivre tes séries'); return null; }
        if (_checkInFlight) return null;
        _checkInFlight = true;
        setRefreshSpinning(true);
        // Retour immédiat au clic manuel : le scan peut durer (toutes les sources).
        if (!silent && force) MH.toast('Recherche de nouveaux chapitres…');
        try {
            const lang = window.Storage?.getPref('readingLang') || 'fr,en';
            const data = await API.me.scanUpdates({ lang, force }, ({ faits, total }) => {
                window.dispatchEvent(new CustomEvent('updates:progress', { detail: { faits, total } }));
                document.querySelectorAll('#btnRefresh').forEach(b => {
                    b.title = total ? `Vérification des nouveaux chapitres : ${faits} / ${total}` : 'Vérification en cours…';
                    b.dataset.progress = total ? String(Math.round(faits / total * 100)) : '';
                    b.style.setProperty('--refresh-pct-n', total ? String(faits / total) : '0');
                });
            });
            const ups = data.updates || [];
            const newCount = ups.filter(u => u.unreadCount > 0).length;
            const fresh    = ups.filter(u => u.hasNew);
            try {
                localStorage.setItem('inko_lib_newcount', String(newCount));
                localStorage.setItem('inko_lib_lastcheck', String(Date.now()));
            } catch (e) { window.MH?.err?.('verification-chapitres.js', e); }
            window.MH.updateLibBadge();
            try { window.dispatchEvent(new CustomEvent('updates:checked', { detail: data })); } catch (e) { window.MH?.err?.('verification-chapitres.js', e); }
            if (!silent) {
                const echecs = (data.failures || []).length;
                if (echecs && force) {
                    setTimeout(() => MH.toast(`${echecs} série${echecs > 1 ? 's' : ''} n’ont pas pu être vérifiée${echecs > 1 ? 's' : ''} (source indisponible) — détail dans Bibliothèque › Mises à jour`), 2600);
                }
                if (fresh.length) {
                    const names = fresh.slice(0, 2).map(u => u.title).filter(Boolean).join(', ');
                    MH.toast(`Nouveaux chapitres : ${names}${fresh.length > 2 ? ` (+${fresh.length - 2})` : ''}`);
                } else if (force && newCount > 0) {   // d'elle-même, le badge suffit
                    MH.toast(`${newCount} série(s) avec des chapitres non lus`);
                } else if (force) {
                    // BUG-13 : le serveur garde 15 min entre deux scans complets
                    // et rend alors le DERNIER résultat connu (`frais: false`).
                    // Annoncer « Tout est à jour ✓ » serait faux : rien n'a été
                    // vérifié à l'instant. On dit ce qui s'est réellement passé.
                    if (data && data.frais === false) {
                        const min = Math.ceil((data.prochainScanDansMs || 0) / 60000);
                        MH.toast(`Déjà vérifié récemment — nouvelle recherche possible dans ${min} min`);
                    } else {
                        MH.toast('Tout est à jour');
                    }
                }
            }
            return data;
        } catch (e) {
            if (!silent && force) {
                // Message clair selon la cause réelle (le scan est long par nature)
                const msg = e.network || /délai|too long|met trop de temps/i.test(e.message || '')
                    ? 'Certaines sources sont lentes — réessaie dans un moment.'
                    : 'Actualisation impossible : ' + (e.message || 'erreur');
                MH.toast(msg);
            }
            return null;
        } finally {
            _checkInFlight = false;
            setRefreshSpinning(false);
        }
    };

    function setRefreshSpinning(on) {
        document.querySelectorAll('#btnRefresh').forEach(b => {
            b.classList.toggle('spinning', on);
            b.disabled = on;
            // `disabled` + une animation ne disent RIEN à un lecteur d'écran :
            // le bouton devient injoignable, sans qu'on sache pourquoi. Le scan
            // peut durer plusieurs dizaines de secondes (toutes les sources).
            b.setAttribute('aria-busy', String(on));
            if (on) b.setAttribute('aria-label', 'Vérifier : recherche de nouveaux chapitres en cours…');
            else MH.majTitreRefresh();
        });
    }
})();
