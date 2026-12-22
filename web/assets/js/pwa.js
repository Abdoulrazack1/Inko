// pwa.js — Enregistre le service worker et propose l'installation
(function () {
    'use strict';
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
        try { window.dispatchEvent(new CustomEvent('pwa:installable')); } catch (e) { window.MH?.err?.('pwa.js', e); }
        // Affiche un toast incitatif (1 seule fois)
        try {
            if (localStorage.getItem('mh_install_dismissed')) return;
            const t = document.createElement('div');
            t.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:#ff6b1a;color:#fff;padding:12px 16px;border-radius:10px;font-size:var(--t-s);font-weight:500;z-index:9999;box-shadow:0 6px 24px rgba(0,0,0,.3);display:flex;gap:10px;align-items:center';
            t.innerHTML = `Installer Inko comme appli ?
                <button id="pwaInstallBtn" style="background:#fff;color:#ff6b1a;border:none;padding:6px 12px;border-radius:6px;font-weight:600;cursor:pointer">Installer</button>
                <button id="pwaDismissBtn" style="background:transparent;color:#fff;border:1px solid rgba(255,255,255,.4);padding:6px 12px;border-radius:6px;cursor:pointer">Plus tard</button>`;
            document.body.appendChild(t);
            document.getElementById('pwaInstallBtn').addEventListener('click', async () => {
                deferredPrompt.prompt();
                await deferredPrompt.userChoice;
                deferredPrompt = null;
                t.remove();
            });
            document.getElementById('pwaDismissBtn').addEventListener('click', () => {
                localStorage.setItem('mh_install_dismissed', '1');
                t.remove();
            });
        } catch (e) { window.MH?.err?.('pwa.js', e); }
    });
})();
