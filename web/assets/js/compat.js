// ============================================================
// compat.js — les fonctions JavaScript que le WebView d'Android 8 n'a pas
// ------------------------------------------------------------
// Chargé UNIQUEMENT dans l'APK, AVANT tout autre script.
//
// `build-mobile-www.js` transpile déjà le bundle mobile pour Chrome 61 (le
// WebView livré avec Android 8.0) : esbuild y réécrit la SYNTAXE récente
// (`?.`, `??`…). Il ne peut pas inventer les FONCTIONS qui manquent au moteur.
// Constaté sur émulateur API 26 : « Promise.allSettled is not a function » à
// l'ouverture de l'accueil — l'écran restait à moitié vide.
//
// Chaque complément n'est posé que si la fonction manque : sur un WebView à
// jour, ce fichier ne fait rien.
(function () {
    'use strict';
    const def = (obj, nom, fn) => {
        if (!obj[nom]) Object.defineProperty(obj, nom, { value: fn, writable: true, configurable: true });
    };

    // Chrome 76
    def(Promise, 'allSettled', function (iterable) {
        return Promise.all(Array.from(iterable, (p) => Promise.resolve(p).then(
            (value) => ({ status: 'fulfilled', value }),
            (reason) => ({ status: 'rejected', reason }))));
    });
    // Chrome 63
    def(Promise.prototype, 'finally', function (fn) {
        return this.then(
            (v) => Promise.resolve(fn && fn()).then(() => v),
            (e) => Promise.resolve(fn && fn()).then(() => { throw e; }));
    });
    // Chrome 73
    def(Object, 'fromEntries', function (entries) {
        const o = {};
        for (const [k, v] of entries) o[k] = v;
        return o;
    });
    // Chrome 69
    def(Array.prototype, 'flat', function (profondeur = 1) {
        return profondeur < 1 ? this.slice()
            : this.reduce((acc, x) => acc.concat(Array.isArray(x) ? x.flat(profondeur - 1) : x), []);
    });
    def(Array.prototype, 'flatMap', function (fn, ceci) { return this.map(fn, ceci).flat(1); });
    // Chrome 92
    def(Array.prototype, 'at', function (i) { i = Math.trunc(i) || 0; if (i < 0) i += this.length; return this[i]; });
    def(String.prototype, 'at', function (i) { i = Math.trunc(i) || 0; if (i < 0) i += this.length; return this[i]; });
    // Chrome 73
    def(String.prototype, 'matchAll', function (re) {
        const rx = new RegExp(re, re.flags.includes('g') ? re.flags : re.flags + 'g');
        const s = String(this);
        const out = [];
        let m;
        while ((m = rx.exec(s)) !== null) { out.push(m); if (m[0] === '') rx.lastIndex++; }
        return out[Symbol.iterator]();
    });
    // Chrome 85
    def(String.prototype, 'replaceAll', function (motif, rempl) {
        if (motif instanceof RegExp) return this.replace(motif, rempl);
        return this.split(String(motif)).join(typeof rempl === 'function' ? rempl(String(motif)) : rempl);
    });
    // Chrome 66 (Chrome 61 n'a pas AbortController) : un substitut qui ne
    // coupe rien, mais qui ne fait plus planter les appels qui en créent un.
    if (typeof window.AbortController === 'undefined') {
        window.AbortController = function () {
            this.signal = { aborted: false, addEventListener() {}, removeEventListener() {} };
            this.abort = () => { this.signal.aborted = true; };
        };
    }
    // Chrome 93
    def(Object, 'hasOwn', (o, k) => Object.prototype.hasOwnProperty.call(o, k));
    // Chrome 66
    def(String.prototype, 'trimStart', function () { return this.replace(/^\s+/, ''); });
    def(String.prototype, 'trimEnd', function () { return this.replace(/\s+$/, ''); });
    // Chrome 86. Constaté sur émulateur API 26 : la bibliothèque restait vide,
    // parce qu'elle vide son index A→Z ainsi avant de dessiner les cartes.
    const parents = [window.Element, window.DocumentFragment].filter(Boolean);
    parents.forEach((P) => def(P.prototype, 'replaceChildren', function (...enfants) {
        while (this.firstChild) this.removeChild(this.firstChild);
        this.append(...enfants);
    }));
    // Chrome 64 : une mesure au branchement, puis à chaque changement de fenêtre.
    if (typeof window.ResizeObserver === 'undefined' && window.addEventListener) {
        window.ResizeObserver = function (rappel) {
            const vus = new Set();
            const dire = () => { if (vus.size) rappel([...vus].map((target) => ({ target, contentRect: target.getBoundingClientRect() })), this); };
            this.observe = (el) => { if (!vus.size) window.addEventListener('resize', dire); vus.add(el); setTimeout(dire, 0); };
            this.unobserve = (el) => { vus.delete(el); };
            this.disconnect = () => { vus.clear(); window.removeEventListener('resize', dire); };
        };
    }
    // Chrome 64 : `\p{L}` et ses pareils. esbuild les sort en `new RegExp(…)`,
    // qui lève ici — le lecteur de romans n'allait pas plus loin. Des plages
    // couvrent les écritures que servent les sources.
    let familles = true;
    try { new RegExp('\\p{L}', 'u'); } catch (e) { familles = false; }
    if (!familles) {
        const PLAGES = {
            L: 'A-Za-z\\u00aa\\u00b5\\u00ba\\u00c0-\\u00d6\\u00d8-\\u00f6\\u00f8-\\u02c1\\u0370-\\u0373\\u0376-\\u037d\\u0386-\\u03ff\\u0400-\\u0481\\u048a-\\u0556\\u0561-\\u0587\\u05d0-\\u05ea\\u0620-\\u064a\\u0671-\\u06d3\\u0904-\\u0939\\u0e01-\\u0e30\\u1e00-\\u1fff\\u3041-\\u3096\\u30a1-\\u30fa\\u3105-\\u312f\\u3400-\\u4dbf\\u4e00-\\u9fff\\uac00-\\ud7a3\\uf900-\\ufaff',
            N: '0-9\\u00b2\\u00b3\\u00b9\\u00bc-\\u00be\\u0660-\\u0669\\u06f0-\\u06f9\\u0966-\\u096f\\u2070-\\u2089\\u2150-\\u2189\\uff10-\\uff19',
            M: '\\u0300-\\u036f\\u0483-\\u0489\\u0591-\\u05bd\\u064b-\\u065f\\u093a-\\u094f\\u0e31-\\u0e3a\\u1ab0-\\u1aff\\u1dc0-\\u1dff\\u20d0-\\u20ff\\u3099\\u309a\\ufe20-\\ufe2f',
        };
        const Natif = window.RegExp;
        const RegExpCompat = function (motif, drapeaux) {
            // Dans une classe [ … ] la plage se pose telle quelle ; seule, elle en devient une.
            if (typeof motif === 'string' && /\\p\{[LNM]\}/.test(motif)) {
                let classe = false;
                motif = motif.replace(/\\p\{([LNM])\}|\\[^]|[[\]]/g, (t, f) => {
                    if (f) return classe ? PLAGES[f] : `[${PLAGES[f]}]`;
                    if (t === '[') classe = true; else if (t === ']') classe = false;
                    return t;
                });
            }
            return drapeaux === undefined ? new Natif(motif) : new Natif(motif, drapeaux);
        };
        RegExpCompat.prototype = Natif.prototype;
        Object.defineProperty(Natif.prototype, 'constructor', { value: RegExpCompat, writable: true, configurable: true });
        Object.defineProperty(RegExpCompat, Symbol.species, { get: () => RegExpCompat });
        window.RegExp = RegExpCompat;
    }
    // Chrome 86 : un sélecteur inconnu lève au lieu de ne rien trouver.
    if (window.Element && window.Document) {
        let connu = true;
        try { document.querySelector(':focus-visible'); } catch (e) { connu = false; }
        if (!connu) {
            const chercher = (proto, noms) => noms.forEach((nom) => {
                const natif = proto[nom];
                proto[nom] = function (s) { return natif.call(this, String(s).replace(/:focus-visible/g, ':focus')); };
            });
            chercher(window.Element.prototype, ['matches', 'closest', 'querySelector', 'querySelectorAll']);
            chercher(window.Document.prototype, ['querySelector', 'querySelectorAll']);
        }
    }
    // Chrome 71
    if (typeof window.globalThis === 'undefined') window.globalThis = window;
})();
