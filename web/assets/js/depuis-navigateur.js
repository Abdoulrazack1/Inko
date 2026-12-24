// ============================================================
// depuis-navigateur.js — INT-07 : « Ouvrir dans Inko » depuis un autre site
// ------------------------------------------------------------
// Un favori à glisser et une extension à télécharger, tous deux déjà réglés
// sur CET Inko. Les fichiers de l'extension vivent dans web/assets/navigateur/ ; le
// favori réemploie son page.js, qui lit l'adresse et le titre de la page.
// L'arrivée se fait sur recherche.html (`url`, `titre`), comme un partage.
// ============================================================
(function () {
    'use strict';
    const $ = (id) => document.getElementById(id);
    const carte = $('cardNavigateur');
    if (!carte) return;
    // Dans l'app du téléphone, le menu Partager fait déjà ce travail, et ces fichiers n'y sont pas.
    if (window.INKO_AUTONOME || window.Capacitor?.isNativePlatform?.()) { carte.hidden = true; return; }

    const FICHIERS = ['manifest.json', 'fond.js', 'page.js', 'options.html', 'options.css', 'options.js',
        '_locales/fr/messages.json', '_locales/en/messages.json'];
    const IMAGES = { 'icone-32.png': 'assets/img/favicon-32.png', 'icone-192.png': 'assets/img/icon-192.png' };

    /** Où est cet Inko : l'application de bureau (inko://) ou l'adresse de la page. */
    function ici() {
        if (window.__TAURI__) return { application: true, hub: '' };
        return { application: false, hub: new URL('.', location.href).href.replace(/\/+$/, '') };
    }

    /** Le code du favori, à partir de celui de l'extension. Pure. */
    function favori(page, { application, hub }) {
        const lecture = page.replace(/^\s*\/\/.*$/gm, '').trim().replace(/;$/, '');
        const base = JSON.stringify(application ? 'inko://recherche' : hub + '/recherche.html');
        const ouvrir = application ? 'location.href=a' : 'window.open(a,"_blank")||(location.href=a)';
        return 'javascript:' + encodeURIComponent(`void(()=>{const p=${lecture};const a=${base}+"?"+new URLSearchParams({url:p.url,titre:p.titre});${ouvrir}})()`);
    }

    const lire = async (chemin, forme = 'text') => {
        const r = await fetch(chemin);
        if (!r.ok) throw new Error('L’extension n’a pas pu être lue. Réessaie dans un instant.');
        return r[forme]();
    };

    async function archive() {
        if (!window.JSZip) await window.MH.charger('assets/vendor/jszip.min.js');
        const zip = new window.JSZip();
        const [textes, images] = await Promise.all([
            Promise.all(FICHIERS.map((f) => lire('assets/navigateur/' + f))),
            Promise.all(Object.values(IMAGES).map((f) => lire(f, 'arrayBuffer'))),
        ]);
        FICHIERS.forEach((f, i) => zip.file(f, textes[i]));
        Object.keys(IMAGES).forEach((f, i) => zip.file(f, images[i]));
        zip.file('adresse.json', JSON.stringify(ici()));
        return zip.generateAsync({ type: 'blob', mimeType: 'application/zip', compression: 'DEFLATE' });
    }

    let code = '';
    async function poserFavori() {
        try { code = favori(await lire('assets/navigateur/page.js'), ici()); } catch (e) { window.MH?.err?.('depuis-navigateur', e); return; }
        $('navFavori').href = code;
    }
    // Un clic ici lancerait le favori sur Inko lui-même : on dit quoi en faire.
    $('navFavori').addEventListener('click', (e) => { e.preventDefault(); window.MH.toast?.('Glisse-le dans ta barre de favoris'); });
    $('navCopier').addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(code); window.MH.toast?.('Copié : colle-le comme adresse d’un nouveau favori', 5000); }
        catch (e) { window.MH.toast?.('Copie refusée par le navigateur. Glisse le favori à la place.'); }
    });
    $('navExtension').addEventListener('click', async (e) => {
        const b = e.currentTarget;
        b.disabled = true;
        try {
            const url = URL.createObjectURL(await archive());
            const a = document.createElement('a');
            a.href = url; a.download = 'ouvrir-dans-inko.zip';
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 60000);
            $('navPas').open = true;
        } catch (er) { window.MH.toastErreur?.(er); } finally { b.disabled = false; }
    });
    poserFavori();
    window.MHDepuisNavigateur = { favori };
})();
