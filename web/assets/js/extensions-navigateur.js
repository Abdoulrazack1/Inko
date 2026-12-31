// ============================================================
// extensions-navigateur.js — exécuter les extensions du hub, sur le téléphone
// ------------------------------------------------------------
// Les extensions d'Inko sont des modules Node : `require('axios')`,
// `require('cheerio')`, `module.exports = {…}`. Rien de tout ça n'existe dans
// un navigateur. C'est ce qui les cantonnait au hub.
//
// Ce module fournit le décor manquant — un `require` qui rend des doublures,
// et un `module.exports` à remplir — pour que LE MÊME FICHIER s'exécute des
// deux côtés. C'est le point important : réécrire les extensions pour le
// navigateur en donnerait deux versions, qui divergeraient au premier
// changement de mise en page d'un site.
//
// ── Les trois dépendances, et ce qu'on met à la place ───────
//
// `axios`         → `CapacitorHttp`, le client HTTP natif. Il ignore CORS
//                   parce qu'il ne passe pas par le moteur web : c'est
//                   exactement ce qui rend le scraping possible ici.
// `cheerio`       → `cheerio-navigateur.js`, bâti sur `DOMParser`. Vérifié
//                   contre le vrai cheerio, 26 comparaisons sans divergence.
// `child_process` → les extensions s'en servent UNIQUEMENT pour lancer
//                   `curl` en repli quand un site refuse axios. Le client
//                   natif a déjà une empreinte TLS différente du moteur web,
//                   donc ce repli n'a plus d'objet : on le fait pointer sur
//                   le même appel.
//
// ── Ce qui reste hors de portée ─────────────────────────────
//
// `fs`, `os` et `path` sont fournis en doublures INERTES. Une extension qui
// s'en sert réellement pour lire un fichier ne fonctionnera pas — mais elle
// échouera visiblement, à l'appel, plutôt que de rendre des résultats faux.
// Aucune des six ne s'en sert pour autre chose qu'un cache disque optionnel.
(function () {
    'use strict';

    const chargees = new Map();

    /**
     * Un site qui refuse n'est pas redemandé pendant une minute.
     *
     * Les extensions ont leurs propres pauses, mais en mémoire : sur le
     * téléphone chaque page les recharge, et SushiScan recevait sept requêtes
     * refusées à chaque écran ouvert. Trois refus de suite suffisent ; la
     * première réponse normale remet le compte à zéro.
     */
    const PAUSE_MS = 60_000, REFUS_MAX = 3;
    const refus = {
        lire(hote) { try { return JSON.parse(sessionStorage.getItem('inko-refus:' + hote)) || null; } catch (e) { return null; } },
        enPause(hote) { const r = this.lire(hote); return r && r.n >= REFUS_MAX && Date.now() - r.le < PAUSE_MS ? r : null; },
        noter(hote, statut) {
            const r = this.lire(hote);
            const n = r && Date.now() - r.le < PAUSE_MS ? r.n + 1 : 1;
            try { sessionStorage.setItem('inko-refus:' + hote, JSON.stringify({ n, statut, le: Date.now() })); } catch (e) { /* stockage refusé : pas de pause */ }
        },
        oublier(hote) { try { sessionStorage.removeItem('inko-refus:' + hote); } catch (e) { /* idem */ } },
    };

    /** Du base64 en octets, par morceaux : 5,6 Mo d'un coup figeaient l'écran plusieurs secondes. */
    async function enOctets(base64) {
        const net = String(base64).replace(/\s/g, ''), PAS = 256 * 1024;       // un multiple de 4
        const octets = new Uint8Array(Math.floor(net.length * 3 / 4));
        let n = 0;
        for (let i = 0; i < net.length; i += PAS) {
            const bout = atob(net.slice(i, i + PAS));
            for (let k = 0; k < bout.length; k++) octets[n++] = bout.charCodeAt(k);
            await new Promise((r) => setTimeout(r));
        }
        return octets.subarray(0, n);
    }

    /** Un client HTTP à l'interface d'axios, servi par le natif. */
    function fabriquerAxios() {
        async function requete(config) {
            // CNF-08 : sans hub, c'est le téléphone qui contacterait la source.
            if (window.MH?.modeStrict?.()) {
                throw Object.assign(new Error('Mode strict : sans PC connecté, le téléphone ne contacte pas les sources lui-même. Connecte un PC, ou désactive le mode strict.'), { code: 'MODE_STRICT' });
            }
            let url = config.url.startsWith('http')
                ? config.url
                : (config.baseURL || '').replace(/\/+$/, '') + config.url;
            if (config.params) {
                const p = new URLSearchParams();
                for (const [k, v] of Object.entries(config.params)) (Array.isArray(v) ? v : [v]).forEach((x) => { if (x != null) p.append(Array.isArray(v) && !k.endsWith('[]') ? k + '[]' : k, x); });
                if (String(p)) url += (url.includes('?') ? '&' : '?') + p;
            }
            const hote = new URL(url).host;
            const pause = refus.enPause(hote);
            if (pause) {
                const e = new Error(`${hote} refuse les demandes (${pause.statut}) : nouvel essai dans une minute`);
                e.response = { status: pause.statut, data: '', headers: { 'retry-after': Math.ceil((PAUSE_MS - (Date.now() - pause.le)) / 1000) } };
                throw e;
            }
            try {
                const r = await envoyer(config, url);
                refus.oublier(hote);
                return r;
            } catch (e) {
                if ([403, 429, 503].includes(e.response?.status)) refus.noter(hote, e.response.status);
                throw e;
            }
        }

        /**
         * Le corps, tel qu'axios l'aurait rendu.
         *
         * Le greffon natif DÉCODE de lui-même tout ce qui s'annonce en JSON,
         * même quand on demande du texte. Gutenberg et Wikisource, qui lisent
         * leur réponse avec `JSON.parse`, recevaient donc un objet déjà fait :
         * « "[object Object]" is not valid JSON », et aucun titre. `fetch`, lui,
         * ne décode rien. On rend la même chose dans les deux cas : le texte si
         * l'extension le demande, sinon le JSON décodé quand c'en est.
         */
        function corps(donnees, config) {
            if (config.binaire) return donnees;
            const texte = typeof donnees === 'string' ? donnees : JSON.stringify(donnees ?? '');
            if (config.responseType === 'text') return texte;
            if (typeof donnees !== 'string') return donnees;
            try { return JSON.parse(texte); } catch (e) { return texte; }
        }

        /** La réponse, ou une erreur si l'extension n'a pas dit qu'elle voulait lire ce statut-là. */
        function rendre(donnees, status, entetes, config) {
            // axios met les noms d'en-têtes en minuscules : `retry-after` se lit ainsi.
            const headers = Object.fromEntries([...entetes].map(([k, v]) => [String(k).toLowerCase(), v]));
            const response = { data: corps(donnees, config), status, headers };
            if (config.validateStatus ? config.validateStatus(status) : status < 400) return response;
            throw Object.assign(new Error('Requête refusée (' + status + ')'), { response });
        }

        async function envoyer(config, url) {
            const Http = window.Capacitor?.Plugins?.CapacitorHttp;
            const entetes = { ...(config.headers || {}) };

            if (Http) {
                const r = await Http.request({
                    url,
                    method: (config.method || 'GET').toUpperCase(),
                    headers: entetes,
                    data: config.data,
                    connectTimeout: config.timeout || 20000,
                    readTimeout: config.timeout || 20000,
                    // `responseType: 'text'` : les extensions analysent du
                    // HTML. Laisser le greffon deviner rendrait parfois un
                    // objet, et `cheerio.load(objet)` ne lèverait pas — il
                    // rendrait un document vide, donc « aucun résultat ».
                    // Des octets : le natif les rend en base64.
                    responseType: config.binaire ? 'arraybuffer' : 'text',
                });
                if (config.binaire) return rendre(await enOctets(r.data), r.status, Object.entries(r.headers || {}), config);
                return rendre(r.data, r.status, Object.entries(r.headers || {}), config);
            }

            const r = await fetch(url, {
                method: (config.method || 'GET').toUpperCase(),
                headers: entetes,
                body: config.data,
            });
            return rendre(config.binaire ? new Uint8Array(await r.arrayBuffer()) : await r.text(), r.status, r.headers || [], config);
        }

        function instance(defauts = {}) {
            const appel = (config) => requete({ ...defauts, ...config, headers: { ...(defauts.headers || {}), ...(config.headers || {}) } });
            appel.get = (url, c = {}) => appel({ ...c, url, method: 'GET' });
            appel.post = (url, data, c = {}) => appel({ ...c, url, data, method: 'POST' });
            appel.put = (url, data, c = {}) => appel({ ...c, url, data, method: 'PUT' });
            appel.delete = (url, c = {}) => appel({ ...c, url, method: 'DELETE' });
            appel.head = (url, c = {}) => appel({ ...c, url, method: 'HEAD' });
            appel.request = appel;
            appel.defaults = defauts;
            appel.create = (d) => instance({ ...defauts, ...d });
            return appel;
        }
        return instance();
    }

    /**
     * Un fichier `.gz` (le catalogue de Gutenberg, C51), en octets, gardé une
     * semaine : chaque page recharge les extensions, et le reprendrait.
     */
    async function archive(axios, url, config) {
        const reserve = await window.caches?.open('inko-archives').catch(() => null);
        const deja = await reserve?.match(url).catch(() => null);
        if (deja && Date.now() - Number(deja.headers.get('x-pris-le')) < 7 * 86400_000) return lisible(new Uint8Array(await deja.arrayBuffer()));
        const { data } = await axios.get(url, { ...config, binaire: true });
        await reserve?.put(url, new Response(data, { headers: { 'x-pris-le': String(Date.now()) } })).catch(() => {});
        return lisible(data);
    }
    /** Sur Android 8, ni `DecompressionStream` ni `Blob.stream` : l'extension reçoit le fichier déjà ouvert, et de quoi le parcourir. */
    async function lisible(octets) {
        if (!Blob.prototype.stream) Blob.prototype.stream = function () { return /** @type {any} */ (new Response(this).body); };
        if (window.DecompressionStream || octets[0] !== 0x1f || octets[1] !== 0x8b) return octets;
        if (!window.MHGz) await window.MH.charger('assets/js/gz.js');
        return window.MHGz.ouvrir(octets);
    }

    /**
     * `child_process.execFile('curl', […])` — les extensions s'en servent en
     * REPLI quand un site bloque axios sur son empreinte TLS. Le client natif
     * ayant déjà une empreinte différente du moteur web, on redirige vers le
     * même chemin plutôt que d'échouer.
     */
    function fabriquerChildProcess(axios) {
        return {
            execFile(commande, args, options, rappel) {
                if (typeof options === 'function') { rappel = options; options = {}; }
                if (commande !== 'curl') {
                    return rappel(new Error('Seul `curl` est simulé sur cet appareil : ' + commande));
                }
                // La dernière option non préfixée est l'URL.
                const url = [...args].reverse().find((a) => /^https?:\/\//i.test(a));
                if (!url) return rappel(new Error('URL absente des arguments curl'));
                const iUA = args.indexOf('-A');
                const entetes = iUA >= 0 ? { 'User-Agent': args[iUA + 1] } : {};
                // MOB-13 : se comporter comme curl, pas comme axios.
                //   · `-w <format>` : curl ÉCRIT le format après le corps, et
                //     les extensions y lisent le code HTTP (SushiScan coupe
                //     sur un séparateur suivi de `%{http_code}`). Sans lui, un
                //     404 — « fin du genre » — devenait une panne : l'index
                //     adulte n'était jamais complet, jamais gardé, reconstruit
                //     à chaque page, et le catalogue SushiScan restait suspendu.
                //   · sans `-f`, curl ne FAIT PAS échouer un 4xx/5xx : il rend
                //     le corps et le code. Avec `-f` (Gutenberg), il échoue.
                const iW = args.indexOf('-w');
                const format = iW >= 0 ? String(args[iW + 1]) : '';
                const echoue = args.some((a) => a === '-f' || a === '--fail' || /^-[a-zA-Z]*f[a-zA-Z]*$/.test(a));
                // C51 : `-m <secondes>`. Sans lui, l'extension qui voulait échouer
                // vite pour redemander attendait vingt secondes à chaque essai.
                const iM = args.indexOf('-m');
                const timeout = iM >= 0 ? Number(args[iM + 1]) * 1000 || undefined : undefined;
                const ecrire = (statut) => format.replace(/%\{http_code\}/g, String(statut)).replace(/%\{[a-z_]+\}/g, '');
                if (options?.encoding === 'buffer' && /\.gz$/.test(url)) return archive(axios, url, { headers: entetes, timeout }).then((o) => rappel(null, o), rappel);
                axios.get(url, { headers: entetes, responseType: 'text', timeout })
                    .then((r) => rappel(null, String(r.data ?? '') + ecrire(r.status || 200)))
                    .catch((e) => {
                        const statut = e && e.response && e.response.status;
                        if (statut && !echoue) return rappel(null, String(e.response.data ?? '') + ecrire(statut));
                        rappel(statut ? Object.assign(new Error(`Command failed: curl (HTTP ${statut})`), { code: 22 }) : e);
                    });
            },
            spawnSync() { throw new Error('spawnSync n’existe pas sur cet appareil'); },
        };
    }

    /** Doublure inerte : elle ÉCHOUE à l'appel plutôt que de mentir. */
    function inerte(nom) {
        return new Proxy({}, {
            get(_, prop) {
                return () => { throw new Error(`\`${nom}.${String(prop)}\` n’est pas disponible sur cet appareil`); };
            },
        });
    }

    /**
     * MOB-13 : un `fs` minimal, adossé au stockage local, pour les seuls
     * fichiers de cache que les extensions écrivent dans `/tmp`.
     *
     * SushiScan construit son index des titres pour adultes dès son
     * chargement, et le garde six heures dans un fichier. Avec `fs` inerte,
     * l'écriture échouait en silence : sur le téléphone, où CHAQUE page
     * recharge l'extension, l'index était reconstruit à chaque ouverture de
     * page — une vingtaine d'appels à sushiscan.net, mesurés. L'extension
     * garde ses propres gardes (liste vide refusée, échéance : SEC-28).
     *
     * Rien d'autre que `/tmp/<nom>` : le reste de `fs` reste inerte.
     */
    function fabriquerFs() {
        const PREFIXE = 'inko-fs:';
        const permis = (p) => /^\/tmp\/[\w.-]+$/.test(String(p));
        const reste = inerte('fs');
        const absent = (p) => Object.assign(new Error('ENOENT: ' + p), { code: 'ENOENT' });
        return new Proxy({}, {
            get(_, prop) {
                if (prop === 'readFileSync') {
                    return (p) => {
                        if (!permis(p)) return reste.readFileSync(p);
                        let v = null;
                        try { v = window.localStorage.getItem(PREFIXE + p); } catch (e) { /* stockage refusé */ }
                        if (v === null) throw absent(p);
                        return v;
                    };
                }
                if (prop === 'writeFileSync') {
                    return (p, donnees) => {
                        if (!permis(p)) return reste.writeFileSync(p);
                        const s = String(donnees);
                        if (s.length > 2 * 1024 * 1024) throw new Error('cache trop gros pour le stockage local : ' + p);
                        window.localStorage.setItem(PREFIXE + p, s);
                    };
                }
                if (prop === 'existsSync') {
                    return (p) => { try { return permis(p) && window.localStorage.getItem(PREFIXE + p) !== null; } catch (e) { return false; } };
                }
                return reste[prop];
            },
        });
    }

    function fabriquerRequire() {
        const axios = fabriquerAxios();
        const modules = {
            axios,
            cheerio: window.INKO_CHEERIO,
            child_process: fabriquerChildProcess(axios),
            fs: fabriquerFs(),
            // `os` n'est PAS inerte : `sushiscan` appelle `os.tmpdir()` au
            // CHARGEMENT, pour composer un chemin de cache. Une doublure qui
            // leve a cet instant empeche l'extension entiere de se charger —
            // alors qu'elle n'a besoin que d'une chaine. On rend donc un
            // chemin plausible ; ce sont les operations `fs` qui echoueront,
            // au moment ou l'on tenterait vraiment d'ecrire, et elles sont
            // deja dans des try/catch cote extension.
            os: {
                tmpdir: () => '/tmp',
                homedir: () => '/data/data/app.inko.mobile',
                platform: () => 'android',
                EOL: '\n',
            },
            path: {
                // `path.join` sert parfois à composer une URL de cache : on le
                // rend utilisable plutôt qu'inerte, c'est sans risque.
                join: (...p) => p.filter(Boolean).join('/').replace(/\/+/g, '/'),
                basename: (p) => String(p).split('/').pop(),
                extname: (p) => { const n = String(p).split('/').pop(); const i = n.lastIndexOf('.'); return i > 0 ? n.slice(i) : ''; },
            },
        };
        // `process` : `mangadex` lit `process.env` pour des reglages
        // optionnels. Absent, la simple EVALUATION du fichier echoue —
        // « process is not defined » — et l'extension ne se charge pas du
        // tout. Un objet vide suffit : les valeurs manquantes retombent sur
        // les defauts que l'extension prevoit deja.
        if (typeof window.process === 'undefined') {
            window.process = { env: {}, platform: 'android', version: '', argv: [], versions: {} };
        }

        return function require(nom) {
            if (nom in modules) return modules[nom];
            throw new Error(`Module « ${nom} » indisponible sur cet appareil`);
        };
    }

    /**
     * Exécute le code source d'une extension et rend son `module.exports`.
     *
     * ⚠ `new Function` et non `eval` : le code s'exécute alors dans la portée
     * GLOBALE, sans accès aux variables locales d'ici. Une extension ne peut
     * donc pas atteindre le magasin personnel ni le jeton de session par
     * inadvertance — ni délibérément.
     */
    function charger(id, source) {
        if (chargees.has(id)) return chargees.get(id);
        const module = { exports: {} };
        try {
            const fn = new Function('require', 'module', 'exports', 'console', source);
            fn(fabriquerRequire(), module, module.exports, window.console);
        } catch (e) {
            window.MH?.err?.('extensions-navigateur.js', e);
            throw new Error(`L’extension « ${id} » n’a pas pu être chargée : ${e.message}`);
        }
        const ext = module.exports;
        if (!ext || !ext.id) throw new Error(`L’extension « ${id} » n’expose pas d’identifiant`);
        chargees.set(id, ext);
        return ext;
    }

    window.INKO_EXTENSIONS = {
        disponible: true,
        charger,
        chargees,
        _fabriquerRequire: fabriquerRequire,      // exposé pour les tests
    };
})();
