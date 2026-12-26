// ============================================================
// import-adresse-seul.js — importer un livre depuis son adresse, sans PC (MBM-16)
// ------------------------------------------------------------
// Avec un PC, c'est lui qui va chercher le fichier (server/lib/import-adresse.js).
// Seul, le téléphone le télécharge par le code natif : le navigateur, lui, n'a
// pas le droit de lire le fichier d'un autre site. Le fichier passe par le
// cache de l'application, en morceaux, puis la page l'importe comme un fichier
// choisi à la main. Mêmes règles que le PC : seulement ce qui est vraiment un
// livre, un manga ou un livre audio, d'après son contenu.
// ============================================================
(function () {
    'use strict';
    const PAS_UN_LIVRE = 'Cette adresse ne mène pas à un livre ni à un manga qu’Inko sache lire.';
    const MAX = 300 * 1024 * 1024, ENTETE = 256, DELAI = 20000;
    const refus = (m) => new Error(m);

    function controler(brut) {
        let u;
        try { u = new URL(String(brut || '').trim()); } catch (e) { throw refus('Adresse illisible.'); }
        if (!/^https?:$/.test(u.protocol)) throw refus('Seules les adresses http et https sont lues.');
        if (u.username || u.password) throw refus('L’adresse contient un mot de passe : retire-le.');
        return u;
    }

    /** @param {URL} u @param {string} [disposition] */
    function nomDe(u, disposition) {
        const m = /filename\*=UTF-8''([^;]+)|filename="?([^";]+)"?/i.exec(disposition || '');
        let nom = m ? (m[1] || m[2]) : u.pathname.split('/').pop();
        try { nom = decodeURIComponent(nom); } catch (e) { /* nom mal encodé : gardé tel quel */ }
         
        return String(nom).split(/[\\/]/).pop().replace(/[\x00-\x1f<>:"|?*]/g, '').slice(0, 180) || 'livre';
    }

    const FINS = { epub: /\.epub$/i, zip: /\.(epub|cbz|zip|fbz|docx)$/i, pdf: /\.pdf$/i, mobi: /\.(mobi|azw3?|prc)$/i, fb2: /\.fb2$/i, m4b: /\.m4[ab]$/i, mp3: /\.mp3$/i };
    /** Ce que dit le contenu, jamais le nom ni l'annonce du site. */
    async function genre(blob) {
        const octets = new Uint8Array(await blob.slice(0, ENTETE).arrayBuffer()), t = new TextDecoder('latin1').decode(octets);
        if (/^PK[\x03\x05\x07]/.test(t)) return t.includes('application/epub+zip') ? 'epub' : 'zip';
        if (t.startsWith('%PDF')) return 'pdf';
        if (t.slice(60, 68) === 'BOOKMOBI') return 'mobi';
        if (/^(\u00EF\u00BB\u00BF)?\s*<\?xml[^>]*>\s*<FictionBook[\s>]/.test(t)) return 'fb2';
        await window.MH.charger('assets/js/audio-livre.js');
        return window.MH.audioLivre.genreDe(octets);
    }

    /** Nom et poids annoncés, sans rien télécharger. Un site qui ne répond pas à cette question n'est pas en faute. */
    async function annonce(Http, url) {
        if (!Http) return {};
        try {
            const r = await Http.request({ url, method: 'HEAD', connectTimeout: DELAI, readTimeout: DELAI });
            if (r.status === 404 || r.status === 410) return { absent: true };
            if (r.status >= 400) return {};
            const h = Object.fromEntries(Object.entries(r.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
            return { disposition: h['content-disposition'], poids: Number(h['content-length']) || 0 };
        } catch (e) { return {}; }
    }

    async function parLeCache(Fs, url, dire) {
        const path = `import-${Date.now()}.part`, ou = { path, directory: 'CACHE' };
        const ecoute = dire && await Fs.addListener('progress', (p) => { if (p.url === url && p.contentLength > 0) dire(Math.min(1, p.bytes / p.contentLength)); });
        try {
            await Fs.downloadFile({ url, ...ou, progress: Boolean(dire), connectTimeout: DELAI, readTimeout: DELAI });
            const { uri } = await Fs.getUri(ou);
            // Lu en entier tant que le fichier existe : il est effacé juste après.
            return new Blob([await (await fetch(window.Capacitor.convertFileSrc(uri))).arrayBuffer()]);
        } finally {
            ecoute?.remove?.();
            Fs.deleteFile(ou).catch(() => { /* le cache se vide tout seul */ });
        }
    }

    /**
     * @param {string} adresse
     * @param {(part: number) => void} [dire]  l'avancée, de 0 à 1, quand le site annonce le poids
     * @returns {Promise<File>}
     */
    async function prendre(adresse, dire) {
        const u = controler(adresse), { CapacitorHttp: Http, Filesystem: Fs } = window.Capacitor?.Plugins || {};
        // CNF-08 : en mode strict, le téléphone ne contacte personne lui-même.
        if (window.MH?.modeStrict?.()) throw refus('Mode strict : sans PC, ce téléphone ne télécharge rien lui-même.');
        const a = await annonce(Http, u.href);
        if (a.absent) throw refus('Aucun fichier à cette adresse.');
        if (a.poids > MAX) throw refus('Fichier trop volumineux (300 Mo au plus).');
        let blob, type = a.disposition;
        try {
            if (Fs?.downloadFile) blob = await parLeCache(Fs, u.href, dire);
            else {
                const r = await fetch(u.href, { credentials: 'omit' });
                if (!r.ok) throw refus(String(r.status));
                type = type || r.headers.get('Content-Disposition');
                blob = await r.blob();
            }
        } catch (e) { throw refus('Le site n’a pas donné ce fichier. Vérifie l’adresse, ou télécharge-le puis choisis-le ici.'); }
        if (blob.size > MAX) throw refus('Fichier trop volumineux (300 Mo au plus).');
        const g = await genre(blob);
        if (!g) throw refus(PAS_UN_LIVRE);
        let nom = nomDe(u, type);
        if (!FINS[g].test(nom)) nom += '.' + (g === 'zip' ? 'cbz' : g);
        return new File([blob], nom);
    }

    window.InkoImportAdresse = { prendre, _calculs: { controler, nomDe, genre } };
})();
