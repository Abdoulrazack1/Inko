// ============================================================
// partage-qr.js — partager un lien par QR (SOC-03)
// ------------------------------------------------------------
// « Partager » sur une liste copiait le lien, sans plus. Pour la montrer à
// quelqu'un assis à côté, il fallait encore l'envoyer par message. Cette
// feuille montre le lien en QR, à scanner avec le téléphone de l'autre, et
// garde la copie et le partage du système à portée de main.
//
// Le générateur est celui de l'appairage (`assets/vendor/qrcode.min.js`),
// vendorisé : la CSP de l'app installée interdit les scripts externes.
// S'il manque, la feuille reste utile : le lien en clair et ses boutons.
(function () {
    'use strict';
    window.MH = window.MH || {};
    if (window.MH.partagerLien) return;

    function chargerQR() {
        if (window.qrcode) return Promise.resolve(window.qrcode);
        return new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = '/assets/vendor/qrcode.min.js';
            s.onload = () => (window.qrcode ? resolve(window.qrcode) : reject(new Error('QR indisponible')));
            s.onerror = () => reject(new Error('QR indisponible'));
            document.head.appendChild(s);
        });
    }

    // Une adresse de partage ne quitte jamais http(s) : un QR qui ouvre
    // `javascript:` ou un fichier local serait un piège pour qui le scanne.
    function lienValide(url) {
        try { return /^https?:$/.test(new URL(url).protocol); } catch { return false; }
    }

    // Taille d'un module : un QR trop petit ne se lit pas à un mètre, trop
    // grand déborde d'un écran de téléphone. Les liens d'Inko tiennent
    // dans une version 3 à 5 (29 à 37 modules) : 6 px donne 175 à 220 px.
    function tailleModule(nbModules) {
        return Math.max(3, Math.min(8, Math.floor(240 / Math.max(1, nbModules))));
    }

    async function partagerLien(/** @type {any} */ { titre = 'Partager', url, texte = '', aide = 'Scanne-le avec l\'appareil photo d\'un téléphone pour ouvrir la liste.' } = {}) {
        if (!lienValide(url)) throw new Error('Lien de partage invalide');
        if (!window.MH.feuille) await window.MH.charger('assets/js/feuille.js');
        const contenu = document.createElement('div');
        contenu.className = 'pqr';
        contenu.innerHTML = String(window.MH.html`
            ${texte ? window.MH.html`<p class="pqr-texte">${texte}</p>` : ''}
            <div class="pqr-qr" id="pqrQr" role="img" aria-label="QR du lien de partage"></div>
            <p class="pqr-aide">${aide}</p>
            <input class="pqr-lien" id="pqrLien" type="text" readonly value="${url}" aria-label="Lien de partage">`);

        const actions = [{
            libelle: 'Copier le lien', principal: true,
            onClick: async () => {
                try { await navigator.clipboard.writeText(url); window.MH.toast?.('Lien copié'); }
                catch { const c = contenu.querySelector('#pqrLien'); c.select(); window.MH.toast?.('Lien sélectionné, copie-le'); }
            },
        }];
        if (navigator.share) actions.push({
            libelle: 'Envoyer…',
            onClick: () => navigator.share({ title: titre, url }).catch(() => {}),
        });
        actions.push({ libelle: 'Fermer', onClick: (f) => f.fermer() });
        const f = window.MH.feuille({ titre, hauteur: 'rapide', contenu, actions });

        const zone = contenu.querySelector('#pqrQr');
        try {
            const qrcode = await chargerQR();
            // Correction 'M' : lu de près, sur un écran, c'est le compromis
            // habituel entre taille et robustesse.
            const q = qrcode(0, 'M');
            q.addData(url);
            q.make();
            zone.innerHTML = q.createImgTag(tailleModule(q.getModuleCount()), 12);
            zone.dataset.pret = '1';
        } catch {
            zone.hidden = true;
            contenu.querySelector('.pqr-aide').textContent = 'Le QR n\u2019a pas pu être affiché. Le lien ci-dessous fonctionne aussi bien.';
        }
        return f;
    }

    window.MH.partagerLien = partagerLien;
    window.MH.partagerLien._interne = { lienValide, tailleModule };
})();
