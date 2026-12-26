// ============================================================
// fichiers-app.js — enregistrer et partager, dans l'application Android (MOB-31)
// ------------------------------------------------------------
// Une WebView ignore les liens `download` et n'a pas `navigator.share` :
// « Exporter », « Enregistrer l'image » et « Partager » ne faisaient rien. Les
// pages gardent leur code de navigateur ; ici, les mêmes gestes passent par
// Android (FichiersPlugin.java). Chargé dans l'APK seulement, avant les pages.
// ============================================================
(function () {
    'use strict';
    const F = window.Capacitor?.Plugins?.InkoFichiers;
    if (!window.INKO_NATIF?.dansApp || !F) return;
    const MORCEAU = 3 * 256 * 1024;   // le pont ne porte que du texte : par morceaux, la mémoire tient
    const TYPES = { json: 'application/json', csv: 'text/csv', md: 'text/markdown', txt: 'text/plain', ics: 'text/calendar', xml: 'application/xml', html: 'text/html', epub: 'application/epub+zip', pdf: 'application/pdf', cbz: 'application/vnd.comicbook+zip', zip: 'application/zip', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif' };

    // ── Ce que la page a mis derrière une adresse `blob:` ──────
    // Elle l'oublie souvent aussitôt après le clic : on garde l'objet, pas l'adresse.
    const objets = new Map(), creer = URL.createObjectURL, oublier = URL.revokeObjectURL;
    URL.createObjectURL = function (o) { const u = creer.call(URL, o); if (o instanceof Blob) objets.set(u, o); return u; };
    URL.revokeObjectURL = function (u) { objets.delete(u); oublier.call(URL, u); };

    const propre = (nom) => String(nom || '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(-150).trim() || 'inko';
    const typeDe = (nom, o) => TYPES[(/\.(\w+)$/.exec(nom) || [])[1]?.toLowerCase()] || String(o.type || '').split(';')[0] || 'application/octet-stream';
    const enTexte = (b) => new Promise((ok, non) => {
        const l = new FileReader();
        l.onload = () => ok(String(l.result).split(',')[1] || '');
        l.onerror = () => non(l.error);
        l.readAsDataURL(b);
    });
    // Un fichier après l'autre : deux exports à la fois se mélangeraient.
    let file = Promise.resolve();
    const aSonTour = (f) => { const p = file.then(f); file = p.catch(() => {}); return p; };
    async function deposer(o, nom) {
        for (let i = 0; i === 0 || i < o.size; i += MORCEAU) await F.deposer({ nom, debut: i === 0, donnees: await enTexte(o.slice(i, i + MORCEAU)) });
    }
    const enregistrer = (o, brut) => aSonTour(async () => {
        const nom = propre(brut);
        await deposer(o, nom);
        const { ou } = await F.enregistrer({ nom, type: typeDe(nom, o) });
        if (ou === 'photos') window.MH?.toast?.('Image enregistrée dans tes photos');
        else if (ou === 'telechargements') window.MH?.toast?.(`« ${nom} » est dans Téléchargements, dossier Inko`, 5000);
        else if (ou === 'choisi') window.MH?.toast?.('Fichier enregistré');
    });

    /** Un lien `download` : vrai si Android s'en charge. */
    function prendre(a) {
        if (!a.hasAttribute('download') || !a.href) return false;
        const o = objets.get(a.href), nom = a.download;
        const lire = o ? Promise.resolve(o) : !/^https?:/.test(a.href) ? null : (async () => {
            // Un export préparé par le PC : c'est lui, et lui seul, qui reçoit le jeton.
            const chezLui = window.INKO_HUB && new URL(a.href).origin === new URL(window.INKO_HUB).origin;
            const r = await fetch(a.href, chezLui && window.INKO_TOKEN ? { credentials: 'include', headers: { Authorization: 'Bearer ' + window.INKO_TOKEN } } : {});
            if (!r.ok) throw new Error('Réponse ' + r.status);
            return r.blob();
        })();
        if (!lire) return false;
        lire.then((b) => enregistrer(b, nom || a.pathname.split('/').pop())).catch((e) => { window.MH?.err?.('fichiers-app.js', e); window.MH?.toast?.('Le fichier n’a pas pu être enregistré', 5000); });
        return true;
    }
    // Les pages créent souvent le lien sans le poser dans le document : son clic ne passe par aucun écouteur.
    const clic = window.HTMLAnchorElement.prototype.click;
    window.HTMLAnchorElement.prototype.click = function () { if (!prendre(this)) clic.call(this); };
    document.addEventListener('click', (e) => {
        const a = /** @type {any} */ (e.target)?.closest?.('a[download]');
        if (a && !e.defaultPrevented && prendre(a)) e.preventDefault();
    });

    // ── La feuille de partage d'Android ────────────────────────
    const partageable = (d) => !!d && (d.files ? d.files.length === 1 : !!(d.url || d.text || d.title));
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: partageable });
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (d) => {
        if (!partageable(d)) throw new TypeError('Rien à partager');
        const texte = [d.text, d.url].filter(Boolean).join('\n'), o = d.files?.[0];
        /** @type {any} */
        const demande = { ...(d.title ? { titre: d.title } : {}), ...(texte || !o ? { texte: texte || d.title } : {}), type: 'text/plain' };
        if (!o) return void await F.partager(demande);
        const nom = propre(o.name);
        await aSonTour(async () => { await deposer(o, nom); await F.partager({ ...demande, nom, type: typeDe(nom, o) }); });
        return undefined;
    } });
})();
