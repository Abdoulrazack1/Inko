// pwa.js — Enregistre le service worker et propose l'installation
(function () {
    'use strict';
    // PLT-10 : avant le test qui suit, car un iPhone n'a pas de worker en http.
    // Un iPad se présente comme un Mac ; l'écran tactile le trahit.
    if (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) {
        window.addEventListener('load', () => window.MH?.charger?.('assets/js/iphone.js').catch(() => { /* hors ligne */ }));
    }
    if (!('serviceWorker' in navigator)) return;

    // HL-MAJ-SILENCIEUSE : le worker prend la main dès qu'une nouvelle version
    // est installée (skipWaiting), mais la page ouverte garde l'ancien code
    // jusqu'au prochain chargement — sans que rien ne le dise. Seulement quand
    // un worker en REMPLACE un autre : la toute première installation n'est
    // pas une mise à jour.
    const avaitUnWorker = !!navigator.serviceWorker.controller;
    let prevenu = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!avaitUnWorker || prevenu) return;
        prevenu = true;
        const dire = window.MH?.bandeau;
        if (typeof dire === 'function') {
            dire('Une nouvelle version d’Inko est installée.', { action: 'Recharger', onAction: () => location.reload(), duree: 15000 });
        }
    });

    // HUB-03 : la version vit dans le nom du cache (gen-precache.js). Elle est
    // lisible hors ligne, et avant même que le serveur réponde. La première
    // fois, rien à annoncer : tout est neuf.
    const rang = (v) => v.split('.').map(Number).reduce((n, x) => n * 1000 + x, 0);
    async function annoncerVersion() {
        const v = (await caches.keys()).map((k) => /^inko-(\d+\.\d+\.\d+)/.exec(k)?.[1]).filter(Boolean).sort((a, b) => rang(b) - rang(a))[0];
        if (!v) return;
        const vue = localStorage.getItem('inko_version_vue');
        if (vue === v) return;
        localStorage.setItem('inko_version_vue', v);
        if (!vue || !/^\d+\.\d+\.\d+$/.test(vue) || rang(v) < rang(vue) || location.pathname.endsWith('/versions.html')) return;
        window.MH?.bandeau?.(`Inko ${v} est installé.`, { action: 'Quoi de neuf', onAction: () => { location.href = 'versions.html'; }, duree: 15000 });
    }
    // Après le démarrage : ni la lecture ni le premier écran n'attendent ça.
    window.addEventListener('load', () => setTimeout(() => annoncerVersion().catch(() => { /* caches ou stockage refusés */ }), 2500));

    window.addEventListener('load', () => {
        navigator.serviceWorker.register('/service-worker.js')
            .then(reg => {
                // Vérifie les mises à jour toutes les heures
                setInterval(() => reg.update().catch(() => {}), 3600_000);
            })
            .catch(() => { /* silencieux */ });
    });

    // ── Prompt d'installation ──
    let deferredPrompt;
    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferredPrompt = e;
        // Affiche un toast incitatif (1 seule fois)
        try {
            if (localStorage.getItem('mh_install_dismissed')) return;
            window.MH?.annonce?.({
                id: 'pwaInstaller',
                texte: 'Installer Inko comme une application ?',
                actions: [
                    { id: 'pwaInstallBtn', texte: 'Installer', principal: true, faire: async () => {
                        deferredPrompt.prompt();
                        await deferredPrompt.userChoice;
                        deferredPrompt = null;
                    } },
                    { id: 'pwaDismissBtn', texte: 'Plus tard', faire: () => localStorage.setItem('mh_install_dismissed', '1') },
                ],
            });
        } catch (e) { window.MH?.err?.('pwa.js', e); }
    });
})();
