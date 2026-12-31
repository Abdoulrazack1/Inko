// romans-telephone.js — les extensions de romans, sur le téléphone sans PC (M46)
//
// Chargé UNIQUEMENT dans l'APK, avant `sources-embarquees.js`. Une extension
// LNReader est un programme que personne d'Inko n'a relu, et ce dépôt ne signe
// rien. Elle tourne donc dans un fil à part, au fond d'un cadre sans origine :
// ni page, ni compte, ni stockage, ni réseau. Elle demande chaque page à ce
// fichier, qui ne va que sur les sites que son code nommait à l'installation.
//
// Les identifiants sont ceux du PC : une série ajoutée d'un côté s'ouvre de l'autre.
(function () {
    'use strict';
    const CLE = 'inko_romans', PREFIXE = 'lnr-', DUREE = 45_000, REPOS = 60_000, SAUTS = 5;
    const MAX_INDEX = 4 * 1024 * 1024, MAX_CODE = 2 * 1024 * 1024, MAX_PAGE = 28 * 1024 * 1024;   // en base64 : 20 Mo
    const HOTE_VALIDE = /^(\*\.)?([a-z0-9-]+\.)+[a-z]{2,}$/i;
    const erreur = (message, status = 400) => Object.assign(new Error(message), { status, data: { error: message } });   // la forme d'un refus du hub

    // ── Ce qui est gardé ────────────────────────────────────
    // La liste tient dans localStorage : chaque page la lit en s'ouvrant. Le
    // code, plus gros, est dans IndexedDB, et n'est lu qu'au premier appel.
    function lire() {
        try {
            const d = JSON.parse(localStorage.getItem(CLE)) || {};
            const bonnes = Object.entries(d.installees || {}).filter(([id, x]) => id.startsWith(PREFIXE) && x && x.sha256 && Array.isArray(x.hotes));
            return { catalogue: d.catalogue === true, installees: Object.fromEntries(bonnes) };
        } catch (e) { return { catalogue: false, installees: {} }; }
    }
    const ecrire = (d) => localStorage.setItem(CLE, JSON.stringify(d));
    async function codes(mode, f) {
        const base = await new Promise((ok, non) => {
            const r = indexedDB.open('inko-romans', 1);
            r.onupgradeneeded = () => { r.result.createObjectStore('codes'); };
            r.onsuccess = () => ok(r.result);
            r.onerror = () => non(r.error);
        });
        try {
            return await new Promise((ok, non) => {
                const t = base.transaction('codes', mode), r = f(t.objectStore('codes'));
                t.oncomplete = () => ok(r.result);
                t.onerror = t.onabort = () => non(t.error);
            });
        } finally { base.close(); }
    }
    async function empreinte(texte) {
        const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texte));
        return Array.from(new Uint8Array(h), (o) => o.toString(16).padStart(2, '0')).join('');
    }

    // ── Le réseau ───────────────────────────────────────────
    function autorise(url, hotes) {
        let u;
        try { u = new URL(url); } catch (e) { return false; }
        const h = u.hostname.toLowerCase();
        return /^https?:$/.test(u.protocol) && !u.username && (!u.port || u.port === '80' || u.port === '443')
            && hotes.some((x) => x === h || (x.startsWith('*.') && h.endsWith(x.slice(1))));
    }
    const enBase64 = (texte) => { const o = new TextEncoder().encode(texte); let s = ''; for (let i = 0; i < o.length; i += 8192) s += String.fromCharCode.apply(null, o.subarray(i, i + 8192)); return btoa(s); };

    /** Une requête du client natif, redirections suivies ici : chaque étape doit être un site permis. */
    async function demander({ url, method = 'GET', headers = {}, corps = null, timeout = 25_000 }, hotes) {
        // CNF-08 : sans hub, c'est le téléphone qui contacterait la source.
        if (window.MH?.modeStrict?.()) throw Object.assign(new Error('Mode strict : sans PC connecté, le téléphone ne contacte pas les sources lui-même. Connecte un PC, ou désactive le mode strict.'), { code: 'MODE_STRICT' });
        const Http = window.Capacitor.Plugins.CapacitorHttp;
        for (let saut = 0; saut <= SAUTS; saut++) {
            if (!autorise(url, hotes)) throw Object.assign(new Error('Cette extension a voulu joindre un site qu’elle n’avait pas annoncé.'), { code: 'HOTE_NON_DECLARE', status: 502 });
            const json = Object.entries(headers).some(([k, v]) => k.toLowerCase() === 'content-type' && /application\/json/i.test(String(v)));
            const r = await Http.request({
                url, method, headers, responseType: 'arraybuffer', disableRedirects: true, connectTimeout: timeout, readTimeout: timeout,
                // Le greffon écrit un corps JSON tel quel, et décode les autres : les octets passent ainsi sans changer.
                ...(corps === null ? {} : json ? { data: new TextDecoder().decode(Uint8Array.from(atob(corps), (c) => c.charCodeAt(0))) } : { data: corps, dataType: 'file' }),
            });
            const recus = Object.fromEntries(Object.entries(r.headers || {}).filter(([k]) => k && k !== 'null').map(([k, v]) => [k.toLowerCase(), String(v)]));
            if ([301, 302, 303, 307, 308].includes(r.status) && recus.location) {
                url = new URL(recus.location, url).href;
                if (r.status < 307 && method !== 'HEAD') { method = 'GET'; corps = null; headers = Object.fromEntries(Object.entries(headers).filter(([k]) => !/^content-/i.test(k))); }
                continue;
            }
            // Le greffon décode seul le JSON et les pages d'erreur ; le reste arrive en base64.
            const texte = typeof r.data !== 'string' ? JSON.stringify(r.data ?? '') : r.status >= 400 || /application\/(vnd\.api\+)?json/i.test(recus['content-type'] || '') ? r.data : null;
            const donnees = texte === null ? r.data.replace(/\s+/g, '') : enBase64(texte);
            if (donnees.length > MAX_PAGE) throw erreur('Cette page est trop lourde.', 502);
            if (texte !== null && recus['content-type']) recus['content-type'] = recus['content-type'].replace(/;.*$/, '; charset=utf-8');
            return { status: r.status, headers: recus, donnees, url };
        }
        throw erreur('Ce site renvoie sans fin d’une adresse à l’autre.', 502);
    }
    async function telecharger(url, max) {
        let r;
        try { r = await demander({ url, headers: { 'User-Agent': 'Inko' } }, [new URL(regles().BASE).hostname]); }
        catch (e) { if (e.code === 'MODE_STRICT') throw e; r = null; }
        if (!r || r.status !== 200 || r.donnees.length > max * 1.4) throw erreur('Le catalogue de LNReader ne répond pas. Réessaie dans un instant.', 502);
        return new TextDecoder().decode(Uint8Array.from(atob(r.donnees), (c) => c.charCodeAt(0)));
    }

    // ── La pièce fermée ─────────────────────────────────────
    const CADRE = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:"><script>
        var fil;
        onmessage = function (e) {
            if (e.source !== parent) return;
            if (!e.data.moteur) { fil.postMessage(e.data); return; }
            fil = new Worker(URL.createObjectURL(new Blob([e.data.moteur], { type: 'text/javascript' })));
            fil.onmessage = function (m) { parent.postMessage(m.data, '*'); };
            fil.onerror = function (x) { x.preventDefault(); parent.postMessage({ type: 'echec', erreur: { message: String(x.message || 'erreur').slice(0, 300) } }, '*'); };
            fil.postMessage(e.data.debut);
        };
        parent.postMessage({ type: 'cadre' }, '*');
    <\/script>`;
    let moteur = null;
    const lireMoteur = () => (moteur = moteur || fetch('assets/js/romans-moteur.js').then((r) => { if (!r.ok) throw new Error('MOTEUR_ABSENT'); return r.text(); }).catch((e) => { moteur = null; throw e; }));

    /** Une extension dans son fil : `appeler(methode, args)`, et `arreter()`. */
    async function ouvrir(infos, code, hotes, fermee) {
        const texte = await lireMoteur(), cadre = document.createElement('iframe'), attente = new Map();
        let prochain = 1, sommeil = null, fini = false;
        cadre.setAttribute('sandbox', 'allow-scripts');
        cadre.setAttribute('aria-hidden', 'true');
        cadre.hidden = true;
        cadre.srcdoc = CADRE;
        const dire = (m) => { if (!fini) cadre.contentWindow.postMessage(m, '*'); };   // sans origine, on ne peut nommer personne
        function arreter(raison) {
            if (fini) return;
            fini = true;
            clearTimeout(sommeil);
            window.removeEventListener('message', recevoir);
            cadre.remove();
            for (const a of attente.values()) { clearTimeout(a.minuteur); a.non(erreur(raison, 502)); }
            attente.clear();
            fermee();
        }
        const veiller = () => { clearTimeout(sommeil); if (!attente.size) sommeil = setTimeout(() => arreter('REPOS'), REPOS); };
        const attendre = (id, duree) => new Promise((ok, non) => {
            attente.set(id, { ok, non, minuteur: setTimeout(() => { attente.delete(id); non(erreur(`« ${infos.nom} » met trop de temps à répondre.`, 504)); arreter('Cette extension s’est arrêtée. Réessaie.'); }, duree) });
        });
        function rendre(id, m) {
            const a = attente.get(id);
            if (!a) return;
            attente.delete(id);
            clearTimeout(a.minuteur);
            veiller();
            // `statut` et non `status` : sources-embarquees.js en fait la phrase que l'écran attend.
            if (m.erreur) a.non(Object.assign(new Error(String(m.erreur.message)), { code: m.erreur.code, ...([404, 429].includes(m.erreur.status) ? { statut: m.erreur.status } : {}) }));
            else a.ok(m.valeur);
        }
        async function recevoir(e) {
            if (e.source !== cadre.contentWindow || !e.data) return;
            const m = e.data;
            if (m.type === 'cadre') dire({ moteur: texte, debut: { type: 'charger', code, infos } });
            else if (m.type === 'pret') rendre('pret', {});
            else if (m.type === 'echec') { rendre('pret', m); arreter(String(m.erreur?.message)); }
            else if (m.type === 'rendu') rendre(m.id, m);
            else if (m.type === 'demande') {
                const r = await demander(m, hotes).catch((x) => ({ erreur: { message: x.status || x.code ? x.message : 'Ce site ne répond pas.', code: x.code || 'RESEAU', status: x.status } }));
                dire({ type: 'reponse', id: m.id, ...r });
            }
        }
        window.addEventListener('message', recevoir);
        const pret = attendre('pret', 15_000);
        document.documentElement.append(cadre);
        await pret;
        return {
            arreter,
            appeler(methode, args) {
                const id = prochain++, r = attendre(id, DUREE);
                clearTimeout(sommeil);
                dire({ type: 'appel', id, methode, args: JSON.parse(JSON.stringify(args)) });
                return r;
            },
        };
    }

    // ── Les sources ─────────────────────────────────────────
    /** @type {Map<string, Promise<any>>} */
    const ouvertes = new Map();
    const infosDe = (id, x) => ({ id, nom: x.nom, langue: x.langue, site: x.site, version: x.version });
    function piece(id, x) {
        if (!ouvertes.has(id)) {
            const p = (async () => {
                const code = await codes('readonly', (s) => s.get(id));
                if (!code || await empreinte(code) !== x.sha256) throw erreur(`« ${x.nom} » n’est plus celle que tu as installée. Retire-la, puis installe-la de nouveau.`, 409);
                return ouvrir(infosDe(id, x), code, x.hotes, () => { if (ouvertes.get(id) === p) ouvertes.delete(id); });
            })();
            ouvertes.set(id, p);
            p.catch(() => { if (ouvertes.get(id) === p) ouvertes.delete(id); });
        }
        return ouvertes.get(id);
    }

    const ACTIVES = 'script,style,link,meta,base,iframe,frame,object,embed,applet,form,svg,math,template,noscript,video,audio';
    /** L'extension pourrait rendre n'importe quoi : le texte est relu ici, dans un document sans vie. */
    function propre(html) {
        const corps = new DOMParser().parseFromString(`<body>${html}`, 'text/html').body;
        corps.querySelectorAll(ACTIVES).forEach((e) => e.remove());
        for (const e of [...corps.querySelectorAll('*')]) {
            for (const a of [...e.attributes]) {
                const adresse = a.name === 'href' || a.name === 'src';
                if (!(adresse ? /^(https?:|#)/i.test(a.value.trim()) : ['class', 'id', 'lang', 'dir', 'title', 'alt', 'colspan', 'rowspan', 'start', 'width', 'height'].includes(a.name))) e.removeAttribute(a.name);
            }
        }
        return corps.innerHTML;
    }

    function source(id, x) {
        const appeler = async (methode, ...args) => (await piece(id, x)).appeler(methode, args);
        return {
            id, name: x.nom, lang: x.langue, type: 'novel', unit: 'chapter', version: x.version, baseUrl: x.site, nsfw: false, contenu: 'mixte',
            description: 'Extension LNReader, sur ce téléphone.', capabilities: ['popular', 'latest', 'search', 'manga', 'chapters', 'text'], sorts: ['popularity', 'latest'], filters: [],
            popular: ({ limit, offset } = /** @type {any} */ ({})) => appeler('popular', { limit, offset }),
            latest: ({ limit, offset } = /** @type {any} */ ({})) => appeler('latest', { limit, offset }),
            search: ({ q, title, limit, offset, filters = {} } = /** @type {any} */ ({})) => {
                const t = String(q || title || '').trim();
                return t ? appeler('search', { q: t, limit, offset }) : appeler(filters.sort === 'latest' ? 'latest' : 'popular', { limit, offset });
            },
            get: (m) => appeler('getManga', m),
            chapters: (m) => appeler('getChapters', m, {}),
            text: async (c) => { const t = await appeler('getText', c); return { title: null, content: propre(String(t?.content || '')) }; },
            tags: async () => [],
        };
    }
    function brancher() {
        window.INKO_SOURCES_EMBARQUEES.poser(PREFIXE, Object.entries(lire().installees).map(([id, x]) => source(id, x)));
    }

    // ── Le catalogue ────────────────────────────────────────
    const regles = () => window.InkoRomans;
    let garde = null;
    async function catalogue(frais) {
        if (frais || !garde || Date.now() - garde.le > 3_600_000) garde = { le: Date.now(), vues: regles().lireIndex(await telecharger(regles().BASE + regles().INDEX, MAX_INDEX)) };
        return garde.vues;
    }
    async function publier(frais) {
        const d = lire();
        let vues = new Map(), panne = '';
        if (d.catalogue) {
            try { vues = await catalogue(frais); }
            catch (e) { if (!Object.keys(d.installees).length) throw e; panne = e.message; }   // ses extensions se retirent quand même
        }
        return { catalogue: d.catalogue, panne, extensions: regles().liste(vues, d.installees) };
    }
    const fermer = async (id) => { const p = ouvertes.get(id); ouvertes.delete(id); (await p?.catch(() => null))?.arreter('RETIREE'); };
    async function installer(id) {
        const x = (await catalogue(false)).get(id);
        if (!x) throw erreur('Cette extension n’est plus dans le catalogue.', 404);
        const code = await telecharger(x.url, MAX_CODE);
        const hotes = [...new Set(regles().sitesDe(x.site, code).map((h) => h.toLowerCase()).filter((h) => HOTE_VALIDE.test(h) && h.length <= 120))].slice(0, 20);
        // Essayée d'abord : une extension illisible ne remplace pas celle qui marche.
        try { (await ouvrir(infosDe(id, x), code, hotes, () => {})).arreter('ESSAI'); }
        catch (e) { throw erreur(`« ${x.nom} » ne se charge pas : ${e.message}`, 502); }
        await codes('readwrite', (s) => s.put(code, id));
        await fermer(id);
        const d = lire();
        d.installees = Object.fromEntries([...Object.entries(d.installees), [id, { nom: x.nom, site: x.site, langue: x.langue, version: x.version, hotes, sha256: await empreinte(code), le: new Date().toISOString() }]]);
        ecrire(d);
    }
    async function retirer(id) {
        const d = lire();
        if (!Object.keys(d.installees).includes(id)) throw erreur('Cette extension n’est pas installée.', 404);
        d.installees = Object.fromEntries(Object.entries(d.installees).filter(([k]) => k !== id));
        ecrire(d);
        await fermer(id);
        await codes('readwrite', (s) => s.delete(id));
    }

    /** Ce que la page Sources demande d'ordinaire au hub, sous `/instance/romans`. */
    async function repondre(method, path, body) {
        const [chemin, requete] = path.split('?'), quoi = chemin.split('/').pop();
        if (quoi === 'romans') { const d = lire(); return { catalogue: d.catalogue, installees: Object.keys(d.installees).length }; }
        await window.MH.charger('assets/js/romans-regles.js');
        if (method === 'GET') return publier(/frais=1/.test(requete || ''));
        if (quoi === 'catalogue') {
            if (body.actif) await catalogue(true);   // un catalogue muet n'est pas ajouté
            ecrire({ ...lire(), catalogue: !!body.actif });
            return publier(false);
        }
        if (body.action === 'retirer') await retirer(String(body.id));
        else if (!lire().catalogue) throw erreur('Ajoute d’abord le catalogue.', 409);
        else await installer(String(body.id));
        brancher();
        return { ok: true };
    }

    window.INKO_ROMANS = { brancher, repondre, attendue: (id) => String(id).startsWith(PREFIXE) && String(id) in lire().installees, _: { autorise, propre, demander } };
})();
