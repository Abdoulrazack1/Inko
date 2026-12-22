// notifs-systeme.js — les notifications de l'appareil : Windows et navigateur
//
// Sorti de global.js (ARC-01) : chargé dans l'application de bureau, ou quand
// on active les notifications du navigateur.
(function () {
    'use strict';
    if (window.MH.notificationsBureau) return;

    /* ── DSK-05 : une notification Windows quand Inko vit réduit ──
     *
     * L'app de bureau se réduit dans la zone de notification (AMEL-93), et la
     * cloche n'interroge le hub que page VISIBLE. Le scan de fond trouvait
     * donc de nouveaux chapitres que personne ne voyait avant de rouvrir la
     * fenêtre. Dans l'app de bureau seulement, fenêtre masquée, on consulte
     * les notifications non lues toutes les cinq minutes et on annonce celles
     * arrivées depuis — jamais l'historique, jamais deux fois.
     *
     * `choisirAnnonces` est pure : elle décide, le reste ne fait qu'appeler.
     */
    function choisirAnnonces(items, dejaVu) {
        const neuves = (items || []).filter(n => n && !n.read && Number(n.id) > dejaVu)
            .sort((a, b) => Number(a.id) - Number(b.id));
        const vu = neuves.reduce((m, n) => Math.max(m, Number(n.id)), dejaVu);
        if (!neuves.length) return { vu, annonces: [] };
        // Au-delà de trois, une seule annonce qui résume : pas une rafale.
        const annonces = neuves.length > 3
            ? [{ title: 'Inko', body: `${neuves.length} nouveautés dans ta bibliothèque` }]
            : neuves.map(n => ({ title: n.title || 'Inko', body: n.body || '' }));
        return { vu, annonces };
    }
    window.MH._choisirAnnonces = choisirAnnonces;   // exposé pour les tests

    window.MH.notificationsBureau = function () {
        const T = window.__TAURI__;
        if (!T || window.MH._notifBureau) return;
        window.MH._notifBureau = true;
        const envoyer = (o) => (T.notification?.sendNotification
            ? T.notification.sendNotification(o)
            : T.core?.invoke?.('plugin:notification|notify', { options: o }));
        let vu = -1;   // -1 : pas encore de point de départ
        const lire = async () => {
            if (!window.API?.isLoggedIn?.()) return null;
            try { return (await window.API.notifications.list(20)).items || []; } catch (e) { return null; }
        };
        // Point de départ : ce qui existe à l'ouverture est déjà dans la cloche.
        lire().then(items => { if (items) vu = choisirAnnonces(items, 0).vu; });
        setInterval(async () => {
            if (vu < 0 || document.visibilityState === 'visible') return;
            const items = await lire();
            if (!items) return;
            const r = choisirAnnonces(items, vu);
            vu = r.vu;
            for (const a of r.annonces) { try { await envoyer(a); } catch (e) { window.MH?.err?.('notifs-systeme.js', e); } }
            if (r.annonces.length) window.MH.refreshNotifBadge?.();
        }, 5 * 60 * 1000);
    };

    /* ── Web Push : abonnement navigateur (audit §6.3) ───── */
    function urlB64ToUint8(base64) {
        const pad = '='.repeat((4 - base64.length % 4) % 4);
        const b64 = (base64 + pad).replace(/-/g, '+').replace(/_/g, '/');
        const raw = atob(b64);
        const arr = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
        return arr;
    }
    window.MH.activerPush = async function () {
        try {
            if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
                window.MH.toast?.('Push non supporté par ce navigateur'); return false;
            }
            const perm = await Notification.requestPermission();
            if (perm !== 'granted') { window.MH.toast?.('Notifications refusées'); return false; }
            const reg = await navigator.serviceWorker.ready;
            const { publicKey } = await window.API.notifications.vapid();
            if (!publicKey) { window.MH.toast?.('Push non configuré côté serveur'); return false; }
            const sub = await reg.pushManager.getSubscription()
                || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8(publicKey) });
            const j = sub.toJSON();
            await window.API.notifications.subscribe({ endpoint: j.endpoint, keys: j.keys });
            window.MH.toast?.('Notifications push activées ✓');
            return true;
        } catch (e) { window.MH.toast?.('Push : ' + e.message); return false; }
    };
})();
