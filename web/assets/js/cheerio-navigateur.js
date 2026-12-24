// ============================================================
// cheerio-navigateur.js — cheerio, mais avec le DOM du navigateur
// ------------------------------------------------------------
// Six des neuf extensions d'Inko scrapent du HTML et dépendent de `cheerio`,
// une bibliothèque Node. C'est ce qui les cantonnait au hub : le téléphone ne
// pouvait pas les exécuter, et son catalogue se limitait donc aux sources qui
// exposent une API JSON.
//
// Or le WebView a `DOMParser` NATIVEMENT — un analyseur HTML complet, plus
// robuste que celui de cheerio puisque c'est celui du navigateur. Il ne
// manquait qu'une couche de compatibilité entre les deux interfaces.
//
// ── Pourquoi une couche plutôt qu'une réécriture ────────────
//
// Réécrire les six extensions pour le navigateur donnerait DEUX versions de
// chacune : celle du serveur et celle du téléphone. Elles divergeraient — un
// site change sa mise en page, on corrige d'un côté, on oublie l'autre, et la
// source marche sur un écran et pas sur l'autre. Le même fichier tourne donc
// aux deux endroits.
//
// ── L'étendue est mesurée, pas devinée ──────────────────────
//
// Relevé sur les six extensions : `$()` 106 fois, `.length` 80, `.text` 72,
// `.find` 53, `.attr` 52, `.first` 43, `cheerio.load` 30, `.map` 26, `.each`
// 24, `.filter` 24, `.html` 12, `.remove` 7, `.eq` 2, `.closest` 2,
// `.parent` 1. C'est tout. Implémenter cheerio en entier serait du travail
// perdu ; ce qui compte, c'est que CES appels-là se comportent à l'identique.
// Les sources venues depuis en demandent un peu plus : `sources-rejouees.test.js`
// échoue dès que l'une d'elles appelle une fonction absente d'ici.
//
// ── Les pièges de compatibilité, un par un ──────────────────
//
// · `.map()` de cheerio rend un OBJET cheerio, pas un tableau : il faut
//   `.get()` derrière. Rendre un tableau ferait échouer les chaînes
//   `.map(...).get()` — présentes dans les six extensions.
// · `.each()` appelle `(index, element)` — l'inverse de `Array.forEach`, et
//   `this` y est l'élément DOM. Inverser les arguments casse silencieusement.
// · `.text()` de cheerio concatène le texte de TOUS les éléments retenus, pas
//   seulement du premier.
// · `.attr()` sans argument rend l'objet des attributs ; avec, la valeur du
//   PREMIER élément, ou `undefined` — jamais `null`, que les extensions
//   testent parfois par identité.
(function () {
    'use strict';

    /** Enveloppe une liste de nœuds avec l'interface de cheerio. */
    function Selection(noeuds, racine) {
        this._n = noeuds || [];
        this._racine = racine;
        this.length = this._n.length;
        this._avant = null;     // la sélection d'où vient celle-ci
        this._brut = false;     // contient des valeurs, pas des nœuds
    }

    const env = (noeuds, racine) => new Selection(noeuds, racine);
    const uniques = (liste) => {
        const vus = new Set(); const out = [];
        for (const n of liste) if (n && !vus.has(n)) { vus.add(n); out.push(n); }
        return out;
    };

    // ── Les nœuds que reçoit une extension ───────────────────
    //
    // Dans un `.each((i, el) => …)`, cheerio donne des nœuds à LUI : `attribs`,
    // `name`, `type`. Un nœud du navigateur ne les a pas, et rien n'échouait :
    // `el.attribs || {}` était vide, donc NovelBin et Royal Road ne retiraient
    // plus ni `onclick` ni `javascript:` du texte d'un chapitre. On les pose
    // sur chaque nœud au moment où une extension le reçoit.
    const attributs = (n) => new Proxy({}, {
        get: (_, k) => (typeof k === 'string' ? n.getAttribute(k) ?? undefined : undefined),
        set: (_, k, v) => { n.setAttribute(k, v); return true; },
        has: (_, k) => typeof k === 'string' && n.hasAttribute(k),
        deleteProperty: (_, k) => { n.removeAttribute(k); return true; },
        ownKeys: () => n.getAttributeNames(),
        getOwnPropertyDescriptor: (_, k) => (n.hasAttribute(k) ? { value: n.getAttribute(k), writable: true, enumerable: true, configurable: true } : undefined),
    });
    const vus = new WeakSet();
    function noeud(n) {
        if (!n || typeof n !== 'object' || !n.nodeType || vus.has(n)) return n;
        vus.add(n);
        const poser = (k, value) => Object.defineProperty(n, k, { value, configurable: true });
        if (n.nodeType !== 1) { poser('type', n.nodeType === 8 ? 'comment' : 'text'); return n; }
        const nom = n.localName;
        poser('name', nom); poser('tagName', nom);
        poser('type', nom === 'script' || nom === 'style' ? nom : 'tag');
        poser('attribs', attributs(n));
        return n;
    }

    /**
     * `:contains("…")` vient de jQuery : le navigateur ne le connaît pas et
     * refuse tout le sélecteur. La fiche entière d'une série Weeb Central
     * échouait là-dessus. On marque les éléments qui portent ce texte, le temps
     * de laisser le navigateur faire le reste.
     */
    const CONTIENT = /:contains\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/g;
    function avecTexte(racine, sel, fn) {
        if (!String(sel).includes(':contains(')) return fn(sel);
        const doc = racine.ownerDocument || racine, marques = [];
        const traduit = String(sel).replace(CONTIENT, (_, a, b, c) => {
            const m = `data-inko-contient-${marques.length}`, texte = a ?? b ?? c;
            marques.push(m);
            for (const e of doc.querySelectorAll('*')) if ((e.textContent || '').includes(texte)) e.setAttribute(m, '');
            return `[${m}]`;
        });
        try { return fn(traduit); } finally { for (const m of marques) doc.querySelectorAll(`[${m}]`).forEach((e) => e.removeAttribute(m)); }
    }
    const tous = (n, sel) => avecTexte(n, sel, (x) => [...n.querySelectorAll(x)]);
    const correspond = (n, sel) => !!n.matches && avecTexte(n, sel, (x) => n.matches(x));
    const fragment = (html) => [...new DOMParser().parseFromString(String(html), 'text/html').body.childNodes];

    Selection.prototype = {
        constructor: Selection,

        /** La sélection suivante d'une chaîne, qui se souvient de celle d'avant (`addBack`). */
        _suite(noeuds) {
            const s = env(noeuds, this._racine);
            s._avant = this;
            return s;
        },
        addBack() {
            const l = uniques([...(this._avant ? this._avant._n : []), ...this._n]);
            return this._suite(l.sort((a, b) => (a.compareDocumentPosition(b) & 4 ? -1 : 1)));
        },

        // ── Parcours ────────────────────────────────────────
        find(sel) {
            const out = [];
            for (const n of this._n) {
                if (!n.querySelectorAll) continue;
                out.push(...tous(n, sel));
            }
            return this._suite(uniques(out));
        },
        children(sel) {
            const out = [];
            for (const n of this._n) {
                for (const c of (n.children || [])) if (!sel || correspond(c, sel)) out.push(c);
            }
            return this._suite(out);
        },
        parent() {
            return this._suite(uniques(this._n.map((n) => n.parentElement).filter(Boolean)));
        },
        closest(sel) {
            return this._suite(uniques(this._n.map((n) => (n.closest ? n.closest(sel) : null)).filter(Boolean)));
        },
        next(sel) {
            const out = this._n.map((n) => n.nextElementSibling).filter(Boolean)
                .filter((n) => !sel || correspond(n, sel));
            return this._suite(out);
        },
        prev(sel) {
            const out = this._n.map((n) => n.previousElementSibling).filter(Boolean)
                .filter((n) => !sel || correspond(n, sel));
            return this._suite(out);
        },
        siblings(sel) {
            const out = [];
            for (const n of this._n) {
                for (const c of (n.parentElement ? n.parentElement.children : [])) {
                    if (c !== n && (!sel || correspond(c, sel))) out.push(c);
                }
            }
            return this._suite(uniques(out));
        },

        // ── Réduction ───────────────────────────────────────
        first() { return this._suite(this._n.slice(0, 1)); },
        last()  { return this._suite(this._n.slice(-1)); },
        eq(i)   { const j = i < 0 ? this._n.length + i : i; return this._suite(this._n.slice(j, j + 1)); },
        slice(a, b) { return this._suite(this._n.slice(a, b)); },

        filter(quoi) {
            if (typeof quoi === 'string') {
                return this._suite(this._n.filter((n) => correspond(n, quoi)));
            }
            // Signature cheerio : (index, element), et `this` = l'élément.
            return this._suite(this._n.filter((n, i) => quoi.call(noeud(n), i, n)));
        },
        not(sel) { return this._suite(this._n.filter((n) => !correspond(n, sel))); },
        is(sel)  { return this._n.some((n) => correspond(n, sel)); },
        hasClass(c) { return this._n.some((n) => n.classList && n.classList.contains(c)); },
        add(autre) {
            const suppl = autre instanceof Selection ? autre._n
                : typeof autre === 'string' ? (this._racine ? tous(this._racine, autre) : [])
                    : [autre];
            return this._suite(uniques([...this._n, ...suppl]));
        },

        // ── Itération ───────────────────────────────────────
        each(fn) {
            // ⚠ `(index, element)`, l'INVERSE d'Array.forEach — et `this` est
            // l'élément. Inverser casse en silence : `fn(el, i)` recevrait un
            // nombre là où le code attend un nœud.
            this._n.forEach((n, i) => fn.call(noeud(n), i, n));
            return this;
        },
        map(fn) {
            // ⚠ Rend un OBJET cheerio, pas un tableau : les extensions
            // enchaînent `.map(...).get()`. Rendre un tableau ferait échouer
            // `.get()` sur les six.
            const out = this._n.map((n, i) => fn.call(noeud(n), i, n));
            const s = this._suite([]);
            s._n = out;
            s.length = out.length;
            s._brut = true;
            return s;
        },
        get(i) {
            if (i === undefined) return this._n.map(noeud);
            return noeud(this._n[i < 0 ? this._n.length + i : i]);
        },
        toArray() { return this._n.map(noeud); },
        index(n) { return this._n.indexOf(n); },

        // ── Contenu ─────────────────────────────────────────
        text() {
            // cheerio concatène le texte de TOUS les éléments retenus.
            if (this._brut) return this._n.join('');
            return this._n.map((n) => (n.textContent || '')).join('');
        },
        html() {
            if (!this._n.length) return null;
            return this._n[0].innerHTML !== undefined ? this._n[0].innerHTML : null;
        },
        attr(nom, valeur) {
            if (nom === undefined) {
                const n = this._n[0];
                if (!n || !n.attributes) return undefined;
                const o = {};
                for (const a of n.attributes) o[a.name] = a.value;
                return o;
            }
            if (valeur !== undefined) {
                this._n.forEach((n) => n.setAttribute && n.setAttribute(nom, valeur));
                return this;
            }
            const n = this._n[0];
            if (!n || !n.getAttribute) return undefined;
            const v = n.getAttribute(nom);
            // ⚠ `undefined` et jamais `null` : les extensions testent parfois
            // `if (x === undefined)`, et `getAttribute` rend `null`.
            return v === null ? undefined : v;
        },
        removeAttr(nom) {
            this._n.forEach((n) => n.removeAttribute && n.removeAttribute(nom));
            return this;
        },
        data(nom) {
            const n = this._n[0];
            if (!n || !n.dataset) return undefined;
            return nom === undefined ? { ...n.dataset } : n.dataset[nom];
        },
        val() {
            const n = this._n[0];
            return n ? (n.value !== undefined ? n.value : n.getAttribute?.('value')) : undefined;
        },
        remove() {
            this._n.forEach((n) => n.remove && n.remove());
            return this;
        },
        /** Remplace chaque élément par une sélection, un nœud ou du HTML. */
        replaceWith(par) {
            this._n.forEach((n) => { if (n.replaceWith) n.replaceWith(...(par instanceof Selection ? par._n : typeof par === 'string' ? fragment(par) : [par])); });
            return this;
        },
        contents() {
            const out = [];
            for (const n of this._n) out.push(...(n.childNodes || []));
            return this._suite(out);
        },
    };

    /**
     * `cheerio.load(html)` → une fonction `$` qui sélectionne dans ce document.
     *
     * `DOMParser` est celui du NAVIGATEUR : il applique les règles de
     * réparation du HTML réel (balises non fermées, imbrications illégales),
     * là où cheerio s'appuie sur son propre analyseur. Sur des pages scrapées,
     * c'est un avantage : ce sont exactement les pages mal formées.
     */
    function load(html) {
        const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');

        function $(quoi, contexte) {
            if (!quoi) return env([], doc);
            if (quoi instanceof Selection) return quoi;
            if (typeof quoi !== 'string') return env([quoi], doc);
            // Un fragment HTML plutôt qu'un sélecteur : cheerio l'accepte.
            if (/^\s*</.test(quoi)) {
                const d = new DOMParser().parseFromString(quoi, 'text/html');
                return env([...d.body.children], doc);
            }
            const base = contexte
                ? (contexte instanceof Selection ? contexte._n : [contexte])
                : [doc];
            const out = [];
            for (const b of base) {
                if (b.querySelectorAll) out.push(...tous(b, quoi));
            }
            return env(uniques(out), doc);
        }

        $.html = (x) => (x ? (x instanceof Selection ? x.html() : String(x)) : doc.documentElement.outerHTML);
        $.root = () => env([doc.documentElement], doc);
        $._doc = doc;
        return $;
    }

    window.INKO_CHEERIO = { load, Selection };
})();
