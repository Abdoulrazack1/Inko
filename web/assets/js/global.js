// ============================================================
// global.js — Header, footer, search, toast, helpers
// ============================================================
(function () {
    'use strict';

    /* ── Helpers ─────────────────────────────────────────── */
    const $   = (sel, ctx = document) => ctx.querySelector(sel);
    const $$  = (sel, ctx = document) => [...ctx.querySelectorAll(sel)];
    const fmt = n => n >= 1000000 ? (n / 1000000).toFixed(1) + 'M' : n >= 1000 ? Math.round(n / 1000) + 'k' : n;
    // Audit SEC-01 : le guillemet double DOIT être échappé. esc() est utilisé
    // dans des attributs (`src="${esc(n.image)}"`, `href="${esc(n.link)}"`) —
    // sans lui, une couverture piégée renvoyée par une source referme
    // l'attribut et injecte `onerror=` : XSS stocké dans la cloche de
    // notifications, présente sur toutes les pages. L'apostrophe est incluse
    // pour couvrir aussi les attributs délimités par des quotes simples.
    const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    const esc = s => (s == null ? '' : String(s)).replace(/[&<>"']/g, c => ESC_MAP[c]);

    // Audit BUG-14 : `<img src="">` est résolu par le navigateur vers l'URL de
    // la PAGE COURANTE, qu'il re-télécharge comme image (3 images cassées
    // relevées sur profil.html, src = ".../profil.html"). Ce helper renvoie le
    // premier candidat non vide — échappé — ou un GIF 1×1 transparent.
    const BLANK_IMG = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';

    // Audit PERF-08 : les couvertures partaient EN DIRECT vers les CDN des
    // sources — 326 des 367 images de la bibliothèque. L'IP de l'utilisateur
    // était donc exposée aux sites scrapés à chaque page, et le proxy
    // /api/img (liste blanche, cache borné, rate-limit) ne servait qu'à une
    // minorité d'images. On y route désormais toute URL externe.
    // Les PAGES DE CHAPITRE restent en direct : proxifier un volume de 326
    // planches ferait transiter des centaines de Mo par le serveur, ce qui
    // pénaliserait un hub modeste (Raspberry Pi, NAS) pour un gain marginal.
    /** L'adresse d'origine d'une image passée par `/api/img`, ou null. */
    const sansProxy = (u) => {
        const m = /\/api\/img\?(?:.*&)?u=([^&]+)/.exec(u || '');
        try { return m ? decodeURIComponent(m[1]) : null; } catch (e) { return null; }
    };
    const proxify = (u) => {
        if (!u || typeof u !== 'string') return u;
        if (u.startsWith('data:') || u.startsWith('blob:')) return u;
        // Téléphone sans PC : le proxy est SUR le PC. Chaque couverture y partait
        // quand même, et toutes les grilles restaient grises. Appairé mais PC
        // éteint, on garde l'adresse du proxy — celles déjà vues sont en cache —
        // et l'échec bascule sur l'originale (écoute `error`, plus bas).
        if (window.INKO_AUTONOME && !window.INKO_HUB) return sansProxy(u) || u;
        if (u.startsWith('/') || u.includes('/api/img?')) return u;   // déjà local ou proxifié
        if (!/^https?:\/\//i.test(u)) return u;
        try {
            if (new URL(u).origin === location.origin) return u;
        } catch (e) { return u; }
        const base = (window.API && window.API.base) ? window.API.base : '/api';
        return base + '/img?u=' + encodeURIComponent(u);
    };
    const cover = (...candidates) => {
        for (const c of candidates) if (c) return esc(proxify(c));
        return BLANK_IMG;
    };

    // Fusion (pas remplacement) : i18n.js se charge AVANT et pose déjà
    // MH.t / MH.loadI18n / MH.setLang sur window.MH (audit N40 v2).
    // ── SEC-11 : du HTML qui s'échappe PAR DÉFAUT ─────────────
    //
    // 342 `innerHTML` tenaient chacun à la discipline de la ligne : une
    // interpolation sans `esc()` — un titre de source, un nom de liste, venus
    // de sites tiers — et c'est une injection. `MH.html` renverse la charge :
    //
    //   el.innerHTML = MH.html`<li title="${titre}">${titre}</li>`;
    //
    // échappe CHAQUE valeur interpolée. Un fragment déjà sûr passe tel quel
    // s'il vient lui-même de `MH.html` (imbrication, listes) ou de
    // `MH.brut(x)` — le seul endroit où l'on affirme « ce HTML est de
    // confiance », et donc le seul à relire. Un tableau est concaténé,
    // chacun de ses éléments suivant la même règle ; null, undefined et false
    // ne rendent rien (pour `${cond && MH.html`…`}`).
    //
    // ⚠ `MH.cover`, `MH.icon` rendent un texte DÉJÀ échappé ou du balisage
    // de confiance : dans un `MH.html`, les passer par `MH.brut(...)`, sans
    // quoi « &amp; » s'afficherait littéralement.
    //
    // La règle ESLint `inko/innerhtml-echappe` (scripts/qualite/regles-eslint/) signale les
    // gabarits non étiquetés dont une valeur n'est pas manifestement sûre,
    // et test/unit/depot/sec11-gabarit-html.test.js tient leur nombre en cliquet.
    class HtmlSur {
        constructor(s) { this.s = s; }
        toString() { return this.s; }
    }
    const fragment = (v) => {
        if (v == null || v === false) return '';
        if (v instanceof HtmlSur) return v.s;
        if (Array.isArray(v)) return v.map(fragment).join('');
        return esc(v);
    };
    const html = (bouts, ...valeurs) => {
        let s = bouts[0];
        for (let i = 0; i < valeurs.length; i++) s += fragment(valeurs[i]) + bouts[i + 1];
        return new HtmlSur(s);
    };
    const brut = (s) => new HtmlSur(s == null ? '' : String(s));

    window.MH = Object.assign(window.MH || {}, { $, $$, fmt, esc, cover, proxify, BLANK_IMG, html, brut });

    // ── Un zéro n'est pas un résultat ────────────────────────
    //
    // Les tuiles de chiffres donnent le même poids à tout ce qu'elles
    // affichent. Mesuré sur la page des statistiques : « 0 jour d'affilée »
    // sortait en ACCENT — la couleur la plus forte de la page, celle du
    // plus gros chiffre (117 chapitres) — parce que l'accent est posé par
    // POSITION, pas par contenu. Le signal le plus appuyé de la page
    // pointait une absence.
    //
    // Un zéro reste affiché : c'est une information, et le masquer ferait
    // croire à une panne. Mais il passe à l'encre secondaire, celle du
    // libellé — mesurée entre 5,6 et 9,7 sur le fond de carte dans les
    // quatre éditions, donc bien au-dessus du seuil de lecture : atténué,
    // jamais grisé-désactivé.
    const estZero = (v) => {
        const n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.'));
        return Number.isFinite(n) && n === 0;
    };
    /** Classe à poser sur un chiffre construit en chaîne. */
    window.MH.classeChiffre = (v) => (estZero(v) ? 'chiffre-zero' : '');
    /** Même décision, pour un chiffre posé sur un élément existant. */
    window.MH.chiffre = function (el, valeur, texte) {
        if (!el) return el;
        el.textContent = texte != null ? String(texte) : String(valeur);
        el.classList.toggle('chiffre-zero', estZero(texte != null ? texte : valeur));
        return el;
    };

    // Une touche de lecteur ne doit agir que seule. Les lecteurs testaient
    // la cible mais pas les modificateurs : Ctrl+P (imprimer) changeait de
    // chapitre, Ctrl+F lançait le plein écran au lieu de la recherche du
    // navigateur, Ctrl+A le défilement automatique. Les raccourcis globaux
    // filtraient déjà les modificateurs ; les lecteurs non.
    window.MH.toucheIgnoree = function (e) {
        if (e.ctrlKey || e.metaKey || e.altKey) return true;
        const t = e.target;
        return !!(t && (['INPUT', 'TEXTAREA', 'SELECT'].includes((t.tagName || '').toUpperCase()) || t.isContentEditable));
    };

    // Journal d'erreurs non fatales (audit B-3) : les nombreux catch qui
    // avalaient silencieusement une erreur passent désormais par ici. Rien
    // d'intrusif pour l'utilisateur (pas de toast), mais l'erreur est visible
    // en console (verbeux) et gardée dans un petit tampon inspectable via
    // `MH.errors` — de quoi diagnostiquer « l'action ne fait rien » sans
    // deviner. `window.MH?.err?.(...)` est appelable même avant global.js.
    const _errRing = [];
    window.MH.errors = _errRing;
    window.MH.err = function (ctx, e) {
        try {
            _errRing.push({ at: Date.now(), ctx, msg: e && e.message ? e.message : String(e), ...(e && e.rid ? { rid: e.rid } : {}) });
            if (_errRing.length > 100) _errRing.shift();
            if (console && console.debug) console.debug('[inko]', ctx, e);
        } catch (_) { /* le logger ne doit jamais lever */ }
    };

    // HUB-09 : les PLANTAGES de la page (erreur non rattrapée, promesse
    // rejetée sans traitement) survivent au rechargement. `MH.errors` vit en
    // mémoire : quand la page plante et qu'on la recharge, l'explication part
    // avec elle. Les vingt derniers sont gardés dans le stockage de
    // l'appareil, et le diagnostic les montre. RIEN n'est envoyé : c'est la
    // personne qui copie le rapport, si elle le veut.
    const CLE_PLANTAGES = 'inko_plantages';
    window.MH.plantages = function () {
        try { const l = JSON.parse(localStorage.getItem(CLE_PLANTAGES) || '[]'); return Array.isArray(l) ? l : []; } catch (_) { return []; }
    };
    window.MH.effacerPlantages = function () { try { localStorage.removeItem(CLE_PLANTAGES); } catch (_) { /* stockage refusé */ } };
    window.MH.noterPlantage = function (type, e) {
        try {
            // Pas `instanceof Error` : une erreur venue d'un cadre (iframe) n'en
            // hérite pas, et serait réduite à « [object Object] ».
            const err = e && typeof e === 'object' && typeof e.message === 'string' ? e : null;
            const msg = String(err ? err.message : e || '').slice(0, 300);
            if (!msg) return;
            const pile = String((err && err.stack) || '').split('\n').slice(0, 4).map((l) => l.trim()).join(' | ').slice(0, 400);
            const page = (location.pathname.split('/').pop() || 'index.html').slice(0, 60);
            const l = window.MH.plantages();
            const dernier = l[l.length - 1];
            // Une boucle qui plante cent fois de suite ne doit pas effacer les autres.
            if (dernier && dernier.msg === msg && dernier.page === page) { dernier.n = (dernier.n || 1) + 1; dernier.at = Date.now(); }
            else l.push({ at: Date.now(), type, page, msg, ...(pile ? { pile } : {}) });
            localStorage.setItem(CLE_PLANTAGES, JSON.stringify(l.slice(-20)));
        } catch (_) { /* jamais lever depuis le gestionnaire d'erreurs */ }
    };
    window.addEventListener('error', (ev) => {
        // Sans capture, une image ou un script qui ne charge pas n'arrive pas
        // ici : seules les erreurs d'exécution remontent jusqu'à window.
        if (!ev || (!ev.error && !ev.message)) return;
        window.MH.noterPlantage('erreur', ev.error || ev.message);
    });
    window.addEventListener('unhandledrejection', (ev) => {
        const r = ev && ev.reason;
        // Une requête annulée (navigation, AbortController) n'est pas un plantage.
        if (r && r.name === 'AbortError') return;
        window.MH.noterPlantage('promesse', r);
    });

    // Gabarit partagé « non connecté » (audit N1) : 8 pages affichaient
    // « Serveur injoignable » alors que le serveur répondait très bien —
    // la vraie cause était l'absence de session (mode hub, session expirée).
    // Message honnête + action adaptée, factorisé pour ne plus dériver.
    // Audit BUG-04 : le front assimilait TOUT échec d'authentification à une
    // session expirée. Quand la base de données tombe, /api/auth/local répond
    // 503 et l'utilisateur lisait « Ta session a expiré, recharge la page » —
    // il se reconnecte en boucle pour un problème qui n'a rien à voir.
    // On distingue désormais l'indisponibilité serveur de l'absence de session.
    // MH.lastApiError est renseigné par api.js à chaque erreur.
    window.MH.serverIsDown = function () {
        const e = window.MH.lastApiError;
        return !!e && (e.network || (e.status >= 500 && e.status <= 599));
    };
    // Audit 2026-09-08 : une TROISIÈME situation manquait, et c'est celle du
    // téléphone. En mode autonome il n'y a AUCUN hub, donc aucune session —
    // par conception, pas par accident. Ces neuf pages annonçaient pourtant
    // « Ta session a expiré ou tu n'es pas connecté » et offraient un bouton
    // « Se reconnecter » qui recharge la page. On appuie, la page revient
    // identique, on recommence. Rien, nulle part, ne disait qu'il fallait un
    // ordinateur — ni comment en connecter un, alors que le réglage existe.
    //
    // Relevé par l'audit des contrôles : « Se reconnecter » ressortait inerte
    // sur `import`, `profil` et `stats` en mode autonome uniquement.
    window.MH.guestNotice = function ({ compact = false } = {}) {
        const autonome = !!window.INKO_AUTONOME;
        const down  = !autonome && window.MH.serverIsDown();
        const title = autonome ? 'Aucun ordinateur connecté'
            : (down ? 'Serveur indisponible' : 'Connexion requise');
        const body  = autonome
            ? 'Cette page lit des données que ton ordinateur synchronise. Sans hub connecté, elle reste vide — le catalogue, la recherche et tes chapitres téléchargés fonctionnent, eux, sans rien de plus.'
            : (down
                ? 'Le serveur ne répond pas (base de données injoignable ou service arrêté). Tes données sont intactes — réessaie dans un instant.'
                : 'Ta session a expiré ou tu n\'es pas connecté. Recharge la page pour rétablir la session.');
        const cta   = autonome ? 'Connecter un ordinateur' : (down ? 'Réessayer' : 'Se reconnecter');
        // Le geste était posé en attribut `onclick`. La CSP de l'application
        // installée les bloque (DESK-01) : le bouton « Se reconnecter » y
        // était donc MORT, sur les huit écrans qui affichent ce bandeau.
        // Il passe par un attribut de données et un seul écouteur délégué.
        //
        // En autonome, recharger ne changerait jamais rien : on ouvre le
        // réglage du hub. `INKO_changerHub` vient de `hub.js` ; s'il manque,
        // on retombe sur les paramètres, qui portent la même entrée.
        const quoi = autonome ? 'hub' : 'recharger';
        if (compact) {
            return `<p class="mh-invite mh-invite--ligne">${title} — `
                + `<button type="button" class="mh-invite-lien" data-invite="${quoi}">${cta.toLowerCase()}</button>.</p>`;
        }
        return `<div class="mh-invite">
            <p class="mh-invite-titre">${title}</p>
            <p class="mh-invite-texte">${body}</p>
            <button type="button" class="btn btn-primary" data-invite="${quoi}">${cta}</button>
        </div>`;
    };

    // Un seul écouteur pour les huit écrans : le bandeau est réécrit à chaque
    // rendu, et rebrancher un gestionnaire à chaque fois, c'est en oublier un.
    document.addEventListener('click', (e) => {
        const b = e.target.closest?.('[data-invite]');
        if (!b) return;
        e.preventDefault();
        if (b.dataset.invite === 'hub') {
            if (window.INKO_changerHub) window.INKO_changerHub();
            else location.href = 'parametres.html';
        } else location.reload();
    });

    /* ── Icônes SVG (remplace les emojis d'interface) ──────── */
    const ICON_PATHS = {
        chevron:   '<path d="m6 9 6 6 6-6"/>',
        haut:      '<path d="m6 15 6-6 6 6"/>',
        gauche:    '<path d="m15 6-6 6 6 6"/>',
        droite:    '<path d="m9 6 6 6-6 6"/>',
        tri:       '<path d="M8 5v14M4.5 15.5 8 19l3.5-3.5"/><path d="M16 19V5M12.5 8.5 16 5l3.5 3.5"/>',
        moins:     '<path d="M5 12h14"/>',
        home:      '<path d="M3 11.5 12 4l9 7.5"/><path d="M5 10v10h14V10"/>',
        catalogue: '<path d="M4 5a2 2 0 0 1 2-2h7v18H6a2 2 0 0 0-2 2z"/><path d="M13 3h5a2 2 0 0 1 2 2v16a2 2 0 0 0-2-2h-5"/>',
        book:      '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
        search:    '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
        chart:     '<path d="M3 3v18h18"/><rect x="7" y="11" width="3" height="6"/><rect x="12" y="7" width="3" height="10"/><rect x="17" y="13" width="3" height="4"/>',
        folder:    '<path d="M4 5h5l2 3h9v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/>',
        puzzle:    '<path d="M10 3h4v3a2 2 0 1 0 4 0V6h3v4h-1a2 2 0 1 0 0 4h1v4h-4v-1a2 2 0 1 0-4 0v1H6v-4h1a2 2 0 1 0 0-4H6V6h4z"/>',
        refresh:   '<path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/><path d="M3 21v-5h5"/>',
        volet:     '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
        code:      '<path d="m16 18 6-6-6-6"/><path d="m8 6-6 6 6 6"/>',
        gear:      '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
        coches:    '<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
        points:    '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
        dice:      '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.3" fill="currentColor" stroke="none"/><circle cx="16" cy="16" r="1.3" fill="currentColor" stroke="none"/><circle cx="16" cy="8" r="1.3" fill="currentColor" stroke="none"/><circle cx="8" cy="16" r="1.3" fill="currentColor" stroke="none"/>',
        play:      '<polygon points="6 4 20 12 6 20 6 4" fill="currentColor" stroke="none"/>',
        lock:      '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
        bell:      '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>',
        pin:       '<path d="M9 4h6l-1 7 4 3v2H6v-2l4-3z"/><path d="M12 16v4"/>',
        upload:    '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 9l5-5 5 5"/><path d="M12 4v12"/>',
        download:  '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/>',
        grid:      '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/>',
        copy:     '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2"/>',
        bookmark:  '<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
        moon:      '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
        soleil:    '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
        incognito: '<path d="M2 12h20"/><path d="M5 12l1.5-5a2 2 0 0 1 1.9-1.4h7.2A2 2 0 0 1 19 7l1.5 5"/><circle cx="7.5" cy="15.5" r="2.5"/><circle cx="16.5" cy="15.5" r="2.5"/><path d="M10 15.5c1-0.7 3-0.7 4 0"/>',
        /* `book` était déclaré deux fois à l'identique (l. 106 et ici) — sans
           conséquence, la seconde écrasant la première, mais c'est le genre de
           doublon qui devient un vrai bug le jour où les deux valeurs diffèrent.
           Attrapé par no-dupe-keys, réactivé (audit QUAL-04). */
        comment:   '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
        award:     '<circle cx="12" cy="8" r="6"/><path d="M15.5 13 17 22l-5-3-5 3 1.5-9"/>',
        trophy:    '<path d="M6 9a6 6 0 0 0 12 0V3H6z"/><path d="M6 5H3v2a4 4 0 0 0 4 4"/><path d="M18 5h3v2a4 4 0 0 1-4 4"/><path d="M12 15v3"/><path d="M8 21h8"/>',
        flame:     '<path d="M12 22c4.4 0 7-2.8 7-7 0-3-2-5.5-3.5-7C15 9.5 14 10 14 8c0-2.5-1-5-3.5-6C11 5 9 6 7.5 8.5 6 11 5 12.6 5 15c0 4.2 2.6 7 7 7z"/>',
        heart:     '<path d="M20.8 6.6a5.5 5.5 0 0 0-7.8 0L12 7.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 22l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z"/>',
        star:      '<polygon points="12 2 15.1 8.3 22 9.3 17 14.1 18.2 21 12 17.8 5.8 21 7 14.1 2 9.3 8.9 8.3 12 2"/>',
        calendar:  '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
        zap:       '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
        layers:    '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
        fileText:  '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M16 13H8M16 17H8M10 9H8"/>',
        /* Ceux-ci ont remplacé des emojis : un emoji change de dessin et de
           couleur d'un système à l'autre, et ne suit pas le thème. */
        oeil:      '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
        archive:   '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9"/><path d="M10 13h4"/>',
        plus:      '<path d="M12 5v14M5 12h14"/>',
        check:     '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
        fermer:    '<path d="m6 6 12 12M18 6 6 18"/>',
        corbeille: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
        interdit:  '<circle cx="12" cy="12" r="9"/><path d="m5.7 5.7 12.6 12.6"/>',
        externe:   '<path d="M14 4h6v6"/><path d="M20 4 11 13"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
        lien:      '<path d="M10 13.5a5 5 0 0 0 7.1.4l3-3a5 5 0 0 0-7-7l-1.6 1.6"/><path d="M14 10.5a5 5 0 0 0-7.1-.4l-3 3a5 5 0 0 0 7 7l1.6-1.6"/>',
        reseau:    '<path d="M5 12.5a10 10 0 0 1 14 0"/><path d="M2 9a15 15 0 0 1 20 0"/><path d="M8.5 16a5 5 0 0 1 7 0"/><path d="M12 20h.01"/>',
        cle:       '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m11 12 9-9"/><path d="m16 7 3 3"/>',
        muet:      '<path d="M13.7 21a2 2 0 0 1-3.4 0M18.6 13A17.9 17.9 0 0 1 18 8M6.3 6.3A6 6 0 0 0 6 8c0 7-3 9-3 9h14M18 8a6 6 0 0 0-9.3-5M2 2l20 20"/>',
        horloge:   '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
        globe:     '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c5 5.5 5 12.5 0 18-5-5.5-5-12.5 0-18z"/>',
        alerte:    '<path d="M12 4 2.5 20h19z"/><path d="M12 10v4"/><path d="M12 17h.01"/>',
        telephone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
        ecran:     '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
        courriel:  '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/>',
        envoi:     '<path d="M21 3 10 14"/><path d="m21 3-7 18-4-7-7-4z"/>',
        crayon:    '<path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19z"/>',
        pause:     '<path d="M8 5v14M16 5v14"/>',
        micro:     '<rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5"/>',
        casque:    '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><path d="M4 14.5h3V20H5.5A1.5 1.5 0 0 1 4 18.5zM20 14.5h-3V20h1.5a1.5 1.5 0 0 0 1.5-1.5z"/>',
        reculer:   '<path d="M12 4.5a8 8 0 1 1-7.4 5"/><path d="M12.5 1.5 9 4.5l3.5 3"/>',
        avancer:   '<path d="M12 4.5a8 8 0 1 0 7.4 5"/><path d="m11.5 1.5 3.5 3-3.5 3"/>',
        precedent: '<path d="M6 5v14"/><path d="M19 5.5v13L9 12z" fill="currentColor"/>',
        suivant:   '<path d="M18 5v14"/><path d="M5 5.5v13L15 12z" fill="currentColor"/>',
        target:    '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/>',
    };
    window.MH.nomsIcones = () => Object.keys(ICON_PATHS);
    window.MH.icon = function (name, size = 18) {
        const p = ICON_PATHS[name]; if (!p) return '';
        return `<svg class="mh-icon" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
    };

    /* ── Mode incognito (lecture privée : ni progression, ni historique) ──
       Persisté par session (comme un navigateur). Les lecteurs vérifient
       MH.isIncognito() avant de sauver la progression / marquer comme lu. */
    // Audit AMEL-108 : le besoin réel est presque toujours de masquer UNE
    // lecture, pas toute une session. Couper globalement pour une série oblige
    // à penser à le rallumer — et à perdre la trace de tout ce qu'on lit
    // ensuite si on oublie. La portée par série est mémorisée pour la session.
    const CLE_SERIES = 'inko_incognito_series';
    function seriesPrivees() {
        try { return new Set(JSON.parse(sessionStorage.getItem(CLE_SERIES) || '[]')); }
        catch (e) { return new Set(); }
    }
    function ecrireSeries(s) {
        try { sessionStorage.setItem(CLE_SERIES, JSON.stringify([...s])); }
        catch (e) { window.MH?.err?.('global.js', e); }
    }
    // `mangaId` optionnel : sans lui, on interroge le mode GLOBAL. Les appelants
    // qui connaissent l'œuvre doivent le passer, sinon la portée par série
    // n'aurait aucun effet.
    window.MH.isIncognito = function (mangaId) {
        let global = false;
        try { global = sessionStorage.getItem('inko_incognito') === '1'; } catch (e) { global = false; }
        if (global) return true;
        return mangaId ? seriesPrivees().has(String(mangaId)) : false;
    };
    window.MH.isSeriePrivee = (mangaId) => seriesPrivees().has(String(mangaId));
    window.MH.toggleSeriePrivee = function (mangaId) {
        const s = seriesPrivees();
        const k = String(mangaId);
        const on = !s.has(k);
        if (on) s.add(k); else s.delete(k);
        ecrireSeries(s);
        window.MH.majBandeauIncognito();
        return on;
    };
    window.MH.setIncognito = function (on) {
        try { sessionStorage.setItem('inko_incognito', on ? '1' : '0'); } catch (e) { window.MH?.err?.('global.js', e); }
        document.body.classList.toggle('incognito-on', !!on);
        document.querySelectorAll('#btnIncognito').forEach(b => b.classList.toggle('on', !!on));
        window.MH.majBandeauIncognito();
    };
    window.MH.toggleIncognito = function () {
        const on = !window.MH.isIncognito();
        window.MH.setIncognito(on);
        window.MH.toast?.(on ? 'Mode incognito activé — lecture non enregistrée' : 'Mode incognito désactivé');
        return on;
    };

    /* Audit AMEL-106 : un liseré de 3 px en haut de page ne DIT rien — on peut
       lire une heure sans savoir ce qui est en cours ni comment en sortir. Le
       bandeau nomme l'état, dit ce qui n'est pas enregistré, et se coupe d'un
       clic depuis n'importe quelle page. */
    window.MH.majBandeauIncognito = function () {
        const globalOn = window.MH.isIncognito();
        const series = seriesPrivees();
        const actif = globalOn || series.size > 0;
        let el = document.getElementById('incognitoBar');
        if (!actif) { el?.remove(); return; }
        if (!el) {
            el = document.createElement('div');
            el.id = 'incognitoBar';
            el.setAttribute('role', 'status');
            document.body.appendChild(el);
            el.addEventListener('click', (e) => {
                if (!e.target.closest('[data-inco-off]')) return;
                if (globalOn) window.MH.setIncognito(false);
                ecrireSeries(new Set());
                window.MH.majBandeauIncognito();
                window.MH.toast?.('Lecture privée désactivée');
            });
        }
        const quoi = globalOn
            ? 'Lecture privée — toute cette session'
            : `Lecture privée — ${series.size} série${series.size > 1 ? 's' : ''}`;
        el.innerHTML = `<span class="inco-pastille"></span>
            <span class="inco-texte">${quoi}</span>
            <span class="inco-detail">progression, chapitres lus, activité et recherches ne sont pas enregistrés</span>
            <button type="button" class="inco-off" data-inco-off>Désactiver</button>`;
    };

    /* ── Annonces aux lecteurs d'écran (audit A11Y-06) ─────────
       Aucune des 22 pages n'avait de région aria-live : un utilisateur non
       voyant filtrait le catalogue ou la bibliothèque sans jamais savoir que
       le résultat avait changé, ni combien d'éléments s'affichaient.
       On n'annote PAS les grilles elles-mêmes — une liste de 358 séries en
       aria-live serait insupportable. À la place, une région discrète unique
       où les pages poussent un résumé ("24 résultats"). */
    let _liveRegion = null;
    window.MH.announce = function (msg) {
        if (!msg) return;
        if (!_liveRegion) {
            _liveRegion = document.createElement('div');
            _liveRegion.id = 'mh-live';
            _liveRegion.setAttribute('role', 'status');
            _liveRegion.setAttribute('aria-live', 'polite');
            _liveRegion.setAttribute('aria-atomic', 'true');
            _liveRegion.className = 'sr-only';
            document.body.appendChild(_liveRegion);
        }
        // Réécrire la même chaîne ne déclenche pas d'annonce : on force le
        // changement en vidant d'abord.
        _liveRegion.textContent = '';
        setTimeout(() => { if (_liveRegion) _liveRegion.textContent = msg; }, 60);
    };

    // Numéro de chapitre lisible (gère prologue/null sans afficher "null")
    window.MH.chapNum = (n) => (n != null && n !== '') ? n : '?';

    /* ── Les dates ABSOLUES ont enfin leurs rôles ────────────
     * `relTime` tenait le relatif (« il y a 3 j ») depuis longtemps. Les
     * dates absolues, elles, s'écrivaient à la main : relevé sur
     * `assets/js/`, HUIT formes distinctes réparties dans quatorze
     * fichiers et vingt-quatre appels.
     *
     * Et deux de ces formes rendent la MÊME chaîne. `toLocaleDateString((typeof MH !== 'undefined' && MH.locale ? MH.locale() : 'fr-FR'))`
     * et `{ day:'2-digit', month:'2-digit', year:'numeric' }` donnent tous
     * deux « 05/11/2026 » — dix-sept appels écrits de deux façons pour un
     * résultat identique. Ce n'est pas une divergence encore visible,
     * c'est une divergence qui n'attend qu'un changement d'avis.
     *
     * Même raisonnement que les échelles de l'étape 1 : ce qui n'a pas de
     * nom se réinvente. Quatre rôles couvrent tout ce que l'application
     * affiche, et `dateCourte`, dupliquée mot pour mot dans les deux
     * lecteurs, disparaît dans le premier.
     */
    const FORMATS_DATE = {
        courte:    { day: '2-digit', month: '2-digit', year: 'numeric' },  // 05/11/2026
        longue:    { day: 'numeric', month: 'long', year: 'numeric' },     // 5 novembre 2026
        mois:      { month: 'long', year: 'numeric' },                     // novembre 2026
        moisCourt: { month: 'short', year: 'numeric' },                    // nov. 2026
        moisSeul:  { month: 'short' },                                     // nov.
        moisPlein: { month: 'long' },                                      // novembre
        jourSeul:  { weekday: 'long' },                                    // lundi
        jourMois:  { day: 'numeric', month: 'long' },                      // 5 novembre
        jourHeure: { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' },
    };
    // I18N-03 : dates, heures et nombres étaient formatés en fr-FR codé en dur —
    // « févr. 2026 » restait tel quel dans l'interface anglaise. Un seul point
    // décide de la locale d'affichage ; les TRIS (localeCompare) n'en dépendent pas.
    window.MH.locale ||= () => (window.MH.lang === 'en' ? 'en-GB' : 'fr-FR');
    /** Un nombre en entier : « 1 284 ». `fmt` l'arrondit à « 1k », ce qui ne va qu'aux ordres de grandeur. */
    window.MH.nombre = (n) => Number(n || 0).toLocaleString(window.MH.locale());
    /** « Alex », « Alex et Sam », « Alex, Lou et Sam ». */
    window.MH.enumerer ||= (l) => (l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + (window.MH.lang === 'en' ? ' and ' : ' et ') + l[l.length - 1]);
    /** Un poids de fichier : « 1,4 Mo ». */
    window.MH.octets = (n) => {
        const v = +n || 0, [d, u, f] = v < 1024 ? [1, 'o', 0] : v < 1048576 ? [1024, 'Ko', 0] : v < 1073741824 ? [1048576, 'Mo', 1] : [1073741824, 'Go', 2];
        return (v / d).toLocaleString(window.MH.locale(), { maximumFractionDigits: f }) + ' ' + u;
    };
    /**
     * @param {string|number|Date} v
     * @param {'courte'|'longue'|'mois'|'moisCourt'|'moisSeul'|'moisPlein'|'jourSeul'|'jourMois'|'jourHeure'} [role]
     * Une date absente ou illisible rend '' — jamais « Invalid Date »,
     * qui s'est déjà affiché tel quel dans des interfaces.
     */
    window.MH.date = function (v, role = 'courte') {
        if (v == null || v === '') return '';
        const d = v instanceof Date ? v : new Date(v);
        if (Number.isNaN(d.getTime())) return '';
        return d.toLocaleDateString(window.MH.locale(), FORMATS_DATE[role] || FORMATS_DATE.courte);
    };
    window.MH.formatsDate = Object.keys(FORMATS_DATE);

    // Date relative ("il y a 3 j", "il y a 2 mois") + titre = date complète
    window.MH.relTime = function (dateStr) {
        if (!dateStr) return '';
        const d = new Date(dateStr); if (isNaN(d)) return '';
        const s = Math.floor((Date.now() - d.getTime()) / 1000);
        if (s < 0) return window.MH.date(d, 'courte');
        if (s < 60) return "à l'instant";
        if (s < 3600) return 'il y a ' + Math.floor(s / 60) + ' min';
        if (s < 86400) return 'il y a ' + Math.floor(s / 3600) + ' h';
        const days = Math.floor(s / 86400);
        if (days < 7) return 'il y a ' + days + ' j';
        if (days < 31) return 'il y a ' + Math.floor(days / 7) + ' sem';
        if (days < 365) return 'il y a ' + Math.floor(days / 30) + ' mois';
        return 'il y a ' + Math.floor(days / 365) + ' an' + (days >= 730 ? 's' : '');
    };
    window.MH.fullDate = function (dateStr) {
        if (!dateStr) return '';
        const d = new Date(dateStr); if (isNaN(d)) return '';
        return window.MH.date(d, 'longue');
    };

    /* ── Type de source (manga vs novel) ─────────────────────
       Cache du manifest pour router vers le bon lecteur.
       TTL 5 min + invalidation sur source:change : évite un cache
       périmé pour toujours si les sources évoluent (audit DF7). */
    window.MH._sourceTypes = null;
    let _sourceTypesAt = 0;
    const SOURCE_TYPES_TTL = 5 * 60 * 1000;
    window.MH.loadSourceTypes = async function () {
        if (window.MH._sourceTypes && (Date.now() - _sourceTypesAt) < SOURCE_TYPES_TTL)
            return window.MH._sourceTypes;
        try {
            const list = await window.API.sources.list();
            const map = {}, units = {}, noms = {}, adultes = new Set();
            (list || []).forEach(s => {
                map[s.id] = s.type || 'manga';
                units[s.id] = s.unit || 'chapter';
                // SRC-02 : dire « WeebCentral ne répond pas » et non « weebcentral ».
                if (s.name) noms[s.id] = s.name;
                if (s.nsfw) adultes.add(s.id);
            });
            window.MH._sourceTypes = map;
            window.MH._sourceUnits = units;
            window.MH._sourceNoms = noms;
            try { localStorage.setItem('inko_noms_sources', JSON.stringify(noms)); } catch (e) { /* stockage plein ou fermé : on relira */ }
            window.MH._sourcesAdultes = adultes;
            _sourceTypesAt = Date.now();
        } catch (e) { window.MH._sourceTypes = window.MH._sourceTypes || {}; }
        return window.MH._sourceTypes;
    };
    window.addEventListener('source:change', () => { _sourceTypesAt = 0; });
    // Nom lisible d'une source : celui de la dernière fois en attendant la liste, sinon l'identifiant avec sa majuscule.
    try { window.MH._sourceNoms = JSON.parse(localStorage.getItem('inko_noms_sources')) || undefined; } catch (e) { /* illisible : la liste arrive */ }
    window.MH.sourceName = function (id) {
        const NOMS = { mangadex: 'MangaDex', sushiscan: 'SushiScan', weebcentral: 'Weeb Central', novelbin: 'NovelBin', novelfull: 'NovelFull', royalroad: 'Royal Road', gutenberg: 'Project Gutenberg', 'gutenberg-fr': 'Livres en français', 'internet-archive': 'Internet Archive', 'wikisource-en': 'Wikisource (anglais)' }; return window.MH._sourceNoms?.[id] || NOMS[id] || (id ? String(id).charAt(0).toUpperCase() + String(id).slice(1) : '');
    };

    // ── Objectif hebdomadaire : UNE seule définition ─────────
    // Le profil lisait une préférence locale (défaut 15) et comptait via la
    // heatmap ; la page Stats lisait l'objectif synchronisé (UserData) et
    // comptait les ÉVÉNEMENTS « lu », enregistrés en double à chaque
    // ouverture du lecteur. Résultat : « 19 / 15 » ici, « 69 / 10 » là.
    window.MH.objectifHebdo = function () {
        const synchro = +((window.UserData?.getGoal?.() || {}).weekly || 0);
        if (synchro > 0) return synchro;
        const ancien = +(window.Storage?.getPref?.('weeklyGoal') || 0);
        return ancien > 0 ? ancien : 15;
    };
    window.MH.definirObjectifHebdo = function (n) {
        window.UserData?.setGoal?.({ weekly: n });
        window.Storage?.setPref?.('weeklyGoal', n);
    };
    /** Chapitres lus sur les 7 derniers jours, depuis la heatmap de /me/stats. */
    window.MH.lusSurSeptJours = function (heat) {
        let n = 0;
        for (let i = 0; i < 7; i++) {
            const d = new Date(); d.setDate(d.getDate() - i);
            const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
            n += (heat || {})[k] || 0;
        }
        return n;
    };

    window.MH.isNovelSource = function (id) {
        const t = window.MH._sourceTypes && window.MH._sourceTypes[id];
        return t === 'novel' || t === 'book' || id === 'fichier';   // tous ouvrent un lecteur de texte (ROM-01)
    };
    window.MH.isTextSource = window.MH.isNovelSource;   // alias sémantique (audit §15)

    // ── Unité d'affichage : « Chapitre » vs « Tome » (audit §6) ──
    // Point de vérité unique, au lieu des « Chap. » codés en dur un peu partout.
    // Une source ne bascule en 'volume' que si son manifeste le déclare ; on ne
    // déduit PAS du type novel/manga (un roman web reste sérialisé en chapitres).
    window.MH.sourceUnit = function (id) {
        const u = window.MH._sourceUnits && window.MH._sourceUnits[id];
        return u === 'volume' ? 'volume' : 'chapter';
    };
    window.MH.unitLabel = function (source, opts) {
        const o = opts || {};
        if (window.MH.sourceUnit(source) === 'volume')
            return o.short ? 'T.' : (o.plural ? 'Tomes' : 'Tome');
        return o.short ? 'Chap.' : (o.plural ? 'Chapitres' : 'Chapitre');
    };

    /**
     * Où une note a été prise, dit dans l'unité de son lecteur.
     *
     * Le champ `page` d'une note ne veut pas dire la même chose des deux
     * côtés : un NUMÉRO de planche pour le lecteur d'images, un POURCENTAGE
     * de défilement pour celui de romans — c'est déjà ce que la progression
     * et `?page=` y transportent. Trois endroits l'écrivaient « page 53 »
     * sans distinction : sur un roman, ça désigne une page qui n'existe pas.
     */
    window.MH.notePosLabel = function (source, page, opts) {
        if (page == null || page === '') return '';
        const o = opts || {};
        if (window.MH.isNovelSource(source)) return `${Math.round(Number(page))} %`;
        return (o.short ? 'p.' : 'page') + ' ' + page;
    };


    /**
     * Distance de Damerau-Levenshtein, bornee.
     *
     * Bornee parce qu'on ne s'en sert que pour « c'est a une faute pres » :
     * calculer la distance exacte entre « blulok » et un titre de quarante
     * caracteres ne sert a rien, et 496 series x plusieurs mots chacune, a
     * chaque frappe, se paie. Des qu'une ligne du tableau depasse le plafond,
     * on sort : la distance reelle ne peut plus redescendre.
     *
     * Damerau et non Levenshtein simple : la faute la plus courante au clavier
     * est l'inversion de deux lettres (« bleu » pour « blue »), et Levenshtein
     * la compte pour deux.
     */
    window.MH.distanceMots = function (a, b, max) {
        a = String(a || ''); b = String(b || '');
        const plafond = Number.isFinite(max) ? max : Math.max(a.length, b.length);
        if (Math.abs(a.length - b.length) > plafond) return plafond + 1;
        if (!a.length) return b.length;
        if (!b.length) return a.length;
        let avantPrec = null;
        let prec = new Array(b.length + 1);
        for (let j = 0; j <= b.length; j++) prec[j] = j;
        for (let i = 1; i <= a.length; i++) {
            const cour = new Array(b.length + 1);
            cour[0] = i;
            let mini = i;
            for (let j = 1; j <= b.length; j++) {
                const cout = a[i - 1] === b[j - 1] ? 0 : 1;
                let v = Math.min(cour[j - 1] + 1, prec[j] + 1, prec[j - 1] + cout);
                if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
                    v = Math.min(v, avantPrec[j - 2] + 1);   // transposition
                }
                cour[j] = v;
                if (v < mini) mini = v;
            }
            if (mini > plafond) return plafond + 1;
            avantPrec = prec; prec = cour;
        }
        return prec[b.length];
    };

    // ── Mode strict : aucune requête directe (CNF-08) ────────
    // Quelques fonctions partent DIRECTEMENT du navigateur vers un tiers :
    // la synchronisation AniList (avec le jeton de la personne), la
    // vérification des mises à jour sur GitHub, la musique (radios, YouTube,
    // annuaire Radio Browser) et, sans hub, les sources du téléphone. Ce
    // tiers voit alors l'adresse IP de l'appareil.
    //
    // En mode strict, tout passe par le hub ou ne se fait pas. Deux verrous :
    //   · chaque fonction concernée demande `MH.sortieDirecte(quoi)` et
    //     s'arrête en le disant ;
    //   · une politique de sécurité (CSP) posée par la page n'autorise plus
    //     de connexion, d'image ou de son que vers la page elle-même et le
    //     hub : un appel oublié serait bloqué par le navigateur, pas parti.
    // Réglage de l'APPAREIL (localStorage) : c'est son adresse qu'on protège.
    const CLE_STRICT = 'inko_mode_strict';
    window.MH.modeStrict = function () {
        try { return localStorage.getItem(CLE_STRICT) === '1'; } catch (e) { return false; }
    };
    window.MH.poserModeStrict = function (on) {
        try { if (on) localStorage.setItem(CLE_STRICT, '1'); else localStorage.removeItem(CLE_STRICT); } catch (e) { window.MH?.err?.('global.js', e); }
    };
    /** true si la sortie directe est permise ; sinon le dit, et rend false. */
    window.MH.sortieDirecte = function (quoi) {
        if (!window.MH.modeStrict()) return true;
        window.MH.toast?.(`Mode strict : ${quoi} part directement de cet appareil, c’est désactivé.`);
        return false;
    };
    (function cspStricte() {
        if (!window.MH.modeStrict() || document.querySelector('meta[data-mh-strict]')) return;
        let hub = '';
        try { if (window.INKO_HUB) hub = ' ' + new URL(window.INKO_HUB).origin; } catch (e) { /* adresse illisible : la page seule */ }
        const m = document.createElement('meta');
        m.httpEquiv = 'Content-Security-Policy';
        m.dataset.mhStrict = '1';
        m.content = `connect-src 'self'${hub}; img-src 'self' data: blob:${hub}; media-src 'self' blob:${hub}; frame-src 'self'`;
        document.head.appendChild(m);
    })();

    // ── Sources désactivées (audit §7.2/§9) ──────────────────
    // Préférence locale (comme la source « courante ») : une source désactivée
    // est exclue des résultats de recherche multi-sources et ne peut pas être
    // la source active. Persisté dans localStorage.
    const DISABLED_KEY = 'inko_disabled_sources';
    function readDisabled() {
        try { return new Set(JSON.parse(localStorage.getItem(DISABLED_KEY) || '[]')); }
        catch (e) { return new Set(); }
    }
    window.MH.disabledSources = function () { return readDisabled(); };
    window.MH.isSourceEnabled = function (id) { return !readDisabled().has(id); };
    window.MH.setSourceDisabled = function (id, disabled) {
        const set = readDisabled();
        if (disabled) set.add(id); else set.delete(id);
        try { localStorage.setItem(DISABLED_KEY, JSON.stringify([...set])); } catch (e) { window.MH?.err?.('global.js', e); }
        try { window.dispatchEvent(new CustomEvent('source:change', { detail: { id } })); } catch (e) { window.MH?.err?.('global.js', e); }
        // Audit MD1 : réplique l'état au compte (user_settings) — désactiver
        // une source sur le téléphone la désactive aussi sur le desktop du
        // même compte en mode hub, comme les autres réglages synchronisés.
        try {
            if (window.API?.isLoggedIn?.()) {
                window.API.me.saveSettings({ disabledSources: [...set] })
                    .catch(e => window.MH?.err?.('global.js', e));
            }
        } catch (e) { window.MH?.err?.('global.js', e); }
        return set.has(id);
    };
    // Rapatrie l'état serveur au chargement (fusion simple : le compte fait foi)
    window.MH.syncDisabledSources = async function () {
        if (!window.API?.isLoggedIn?.()) return;
        try {
            const s = await window.API.me.settings();
            if (Array.isArray(s.disabledSources)) {
                const local = JSON.stringify([...readDisabled()].sort());
                const remote = JSON.stringify([...s.disabledSources].sort());
                if (local !== remote) {
                    localStorage.setItem(DISABLED_KEY, JSON.stringify(s.disabledSources));
                    window.dispatchEvent(new CustomEvent('source:change', { detail: {} }));
                }
            }
        } catch (e) { /* hors-ligne : l'état local reste valable */ }
    };
    // URL du lecteur adapté au type de la source (texte pour les romans)
    // Audit AMEL-114 : `page` optionnel. Le lecteur ne reprenait la position
    // que si la progression enregistrée portait SUR LE MÊME chapitre — ouvrir
    // une ligne d'historique plus ancienne repartait donc de la page 1. Quand
    // l'appelant connaît la position (l'historique la stocke), il la passe.
    window.MH.readerHref = function (mangaId, chapterId, source, page) {
        const src = source || window.API?.sources?.current || '';
        // ROM-01 : un EPUB importé (« fichier:12 ») s'ouvre dans le lecteur de fichiers.
        if (src === 'fichier') return `localreader.html?id=${encodeURIComponent(String(mangaId).replace(/^fichier:/, ''))}&type=epub`;
        const fichier = window.MH.isNovelSource(src) ? 'lecture.html' : 'chapitre.html';
        const pos = Number(page) > 1 ? `&page=${Math.floor(Number(page))}` : '';
        return `${fichier}?manga=${encodeURIComponent(mangaId)}&chapter=${encodeURIComponent(chapterId)}&source=${encodeURIComponent(src)}${pos}`;
    };

    /* ── Modules à la demande (ARC-01) ─────────────────────
       Une promesse par fichier : deux demandes simultanées n'en chargent
       qu'un. Un échec n'est pas retenu, on peut donc réessayer. */
    const demandes = new Map();
    window.MH.charger = function (src) {
        if (!demandes.has(src)) {
            demandes.set(src, new Promise((ok, ko) => {
                const sc = document.createElement('script');
                sc.src = src;
                sc.onload = () => ok();
                sc.onerror = () => { demandes.delete(src); sc.remove(); ko(new Error('module injoignable : ' + src)); };
                document.head.appendChild(sc);
            }));
        }
        return demandes.get(src);
    };

    // ING-05 : ce qui n'est pas utile au premier affichage attend que le
    // navigateur n'ait plus rien à faire.
    window.MH.auRepos = (f) => { if (window.requestIdleCallback) window.requestIdleCallback(() => f(), { timeout: 3000 }); else setTimeout(f, 400); };

    // A11-09 : allumées dans Paramètres, les commandes vocales écoutent sur
    // l'accueil et dans les lecteurs.
    try {
        if (localStorage.getItem('inko_commandes_voix') === '1' && /\/(accueil|chapitre|lecture)\.html$/.test(location.pathname)) {
            window.MH.auRepos(() => window.MH.charger('assets/js/commandes-vocales.js').catch(() => {}));
        }
    } catch (e) { /* stockage bloqué */ }

    // Un bouton `data-migrer="<série>" data-migrer-source="<source>"`, posé par
    // n'importe quelle page, ouvre l'assistant de migration.
    document.addEventListener('click', async (e) => {
        const b = e.target.closest?.('[data-migrer]');
        if (!b) return;
        e.preventDefault();
        const { migrer, migrerSource, migrerTitre } = b.dataset;
        try { await MH.charger('assets/js/migration.js'); MH.ouvrirMigration(migrerSource || '', migrer, migrerTitre || ''); } catch (err) { MH.toastErreur(err); }
    });

    // PLT-11 : sur une télévision, les flèches vont d'un bouton à l'autre.
    if (document.documentElement.hasAttribute('data-tele')) document.addEventListener('DOMContentLoaded', () => { MH.charger('assets/js/mode-tele.js').catch(() => {}); });

    /* ── Lecteur musique intégré (dock en bas de page) ────── */
    window.MH.openMusic = function () {
        if (window.Music) { window.Music.toggle(); return; }
        // music.js pas encore chargé : on réessaie brièvement
        let n = 0;
        const iv = setInterval(() => { n++; if (window.Music) { clearInterval(iv); window.Music.open(); } if (n > 20) clearInterval(iv); }, 100);
    };
    // Injecte le lecteur de musique sur toutes les pages
    (function loadMusicDock() {
        if (window.Music || document.getElementById('inko-music-js')) return;   // évite le double-chargement (audit §8)
        const s = document.createElement('script');
        s.id = 'inko-music-js'; s.src = '/assets/js/music.js'; s.defer = true;
        (document.body || document.documentElement).appendChild(s);
    })();

    // L'arrivée des cartes : décoratif, chargé après la page (UXD-07).
    (function loadMotion() {
        if (document.getElementById('inko-motion-js') || window.MH?.mouvementReduit?.()) return;
        const s = document.createElement('script');
        s.id = 'inko-motion-js'; s.src = '/assets/js/motion.js'; s.async = false;
        (document.body || document.documentElement).appendChild(s);
    })();

    // UXD-11 : les infobulles d'Inko, là où une souris existe.
    if (window.matchMedia?.('(any-hover: hover)').matches && !document.getElementById('inko-bulle-js')) {
        const s = document.createElement('script');
        s.id = 'inko-bulle-js'; s.src = '/assets/js/infobulle.js'; s.async = false;
        (document.body || document.documentElement).appendChild(s);
    }

    /* ── Toast ───────────────────────────────────────────── */
    // Une phrase, ou plusieurs : chacune dans son élément, pour être traduite
    // seule (une phrase composée n'est dans aucun dictionnaire).
    function ecrirePhrases(el, msg) {
        [].concat(msg).forEach((phrase, i) => {
            if (i) el.append(' ');
            const s = document.createElement('span');
            s.textContent = phrase;
            el.append(s);
        });
    }

    window.MH.toast = function (msg, duration = 2500) {
        let file = document.getElementById('mh-toasts');
        if (!file) {
            file = document.createElement('div');
            file.id = 'mh-toasts';
            document.body.appendChild(file);
        }
        if (!file.children.length) file.classList.toggle('en-haut', window.MH.dialogueOuvert());
        // DS-08 : ils s'empilent, trois au plus ; le même, répété, repart à zéro.
        const pareil = [...file.children].find((x) => x.textContent === [].concat(msg).join(' '));
        pareil?.remove();
        while (file.children.length >= 3) file.firstElementChild.remove();
        const el = document.createElement('div');
        el.className = 'toast';
        el.setAttribute('role', 'alert');          // lecteurs d'écran (audit A12)
        ecrirePhrases(el, msg);
        file.appendChild(el);
        setTimeout(() => { el.classList.add('part'); setTimeout(() => el.remove(), 300); }, duration);
    };

    /* ── Bandeau (snackbar) ──────────────────────────────────
       Audit IX.6. Le `toast` ci-dessus ne peut RIEN proposer : il est
       `pointer-events: none`, ancré en bas à droite, et s'en va tout seul.
       C'est exactement ce qu'il faut pour une confirmation — et exactement ce
       qu'il ne faut pas pour un geste annulable.

       Or un balayage qui marque toute une série lue DOIT pouvoir être défait.
       C'est la seule chose qui rend un geste destructif acceptable au doigt,
       puisqu'on le déclenche par accident en faisant défiler. Sans
       « Annuler », la frontière entre lu et non lu — la donnée la plus longue
       à reconstituer — se perd sur un faux mouvement.

       Ancré AU-DESSUS de la barre d'onglets, jamais au centre : au centre il
       masque ce qu'on vient de faire, et c'est précisément ce qu'on regarde
       pour décider si on annule. La hauteur de la barre est lue dans
       `--mh-barre-onglets`, que la barre pose elle-même — le bandeau n'a pas
       à savoir si elle existe.

       Une seule à la fois : deux bandeaux empilés, on ne sait plus lequel
       « Annuler » annule. */
    window.MH.poserStyle('mh-bandeau-css', `
        .mh-bandeau{position:fixed;left:12px;right:12px;z-index:var(--plan-message);
            display:flex;align-items:center;gap:10px;
            background:var(--glass-bg);color:var(--text);
            -webkit-backdrop-filter:var(--glass-blur);backdrop-filter:var(--glass-blur);
            border:1px solid var(--glass-border);border-radius:12px;
            padding:10px 6px 10px 14px;font-size:var(--t-s);line-height:1.35;
            box-shadow:var(--glass-inner),0 8px 28px rgba(0,0,0,.45);
            opacity:0;transform:translateY(14px);
            transition:opacity var(--transition),transform var(--transition);
            /* Deux déclarations, et c'est voulu : env() est du Chrome 69. Le
               WebView d'Android 8 ne sait pas la lire, jette la seconde, et
               garde la première — sans ce doublon il jetterait bottom tout
               entier et le bandeau irait se coller EN HAUT de l'écran. */
            bottom:12px;
            bottom:calc(12px + var(--mh-barre-onglets, 0px) + var(--zone-bas))}
        .mh-bandeau.visible{opacity:1;transform:none}
        .mh-bandeau-txt{flex:1 1 auto;min-width:0}
        .mh-bandeau-action{flex:0 0 auto;
            min-height:44px;min-width:64px;padding:0 14px;
            background:transparent;border:0;border-radius:8px;
            color:var(--accent);font-weight:700;font-size:var(--t-s);
            font-family:inherit;cursor:pointer}
        .mh-bandeau-action:active{background:rgba(255,255,255,.08)}
        @media (min-width: 901px){
            .mh-bandeau{left:24px;right:auto;max-width:min(460px,60vw)}
        }`);

    /**
     * @param {string} message
     * @param {object} o  { action, onAction, duree }
     * @returns {{ fermer: Function }}
     */
    window.MH.bandeau = function (message, o = {}) {
        document.getElementById('mh-bandeau')?.remove();
        clearTimeout(window.MH._bandeauT);

        const el = document.createElement('div');
        el.id = 'mh-bandeau';
        el.className = 'mh-bandeau';
        // `status`/`polite` et non `alert`/`assertive` : le bandeau accompagne
        // une action que l'utilisateur vient de faire, il ne l'interrompt pas.
        el.setAttribute('role', 'status');
        el.setAttribute('aria-live', 'polite');

        const txt = document.createElement('span');
        txt.className = 'mh-bandeau-txt';
        ecrirePhrases(txt, message);
        el.appendChild(txt);

        let fini = false;
        const fermer = () => {
            if (fini) return;
            fini = true;
            el.classList.remove('visible');
            setTimeout(() => el.remove(), 220);
        };

        if (o.action) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'mh-bandeau-action';
            b.textContent = o.action;
            b.addEventListener('click', () => {
                clearTimeout(window.MH._bandeauT);
                fermer();
                try { if (o.onAction) o.onAction(); } catch (e) { window.MH?.err?.('global.js', e); }
            });
            el.appendChild(b);
        }

        document.body.appendChild(el);
        // Même repli que la feuille montante : `requestAnimationFrame` ne
        // s'exécute pas quand rien n'est composé, et un bandeau qui ne devient
        // jamais visible retire silencieusement le droit d'annuler.
        const montrer = () => el.classList.add('visible');
        requestAnimationFrame(montrer);
        setTimeout(montrer, 120);

        window.MH._bandeauT = setTimeout(fermer, o.duree || 4000);
        return { fermer };
    };

    /**
     * Une carte posée en bas de page, au-dessus des onglets et du lecteur de
     * musique : elle reste jusqu'à un geste et ne pousse rien dans la page.
     * @param {object} o  { id, texte (texte simple ou `MH.html`), ton: 'alerte',
     *                      actions: [{ texte, faire, id, principal }],
     *                      croix: (à la fermeture) ajoute une croix dans le coin }
     */
    window.MH.annonce = function ({ id, texte, ton = '', actions = [], croix }) {
        document.getElementById(id)?.remove();
        let zone = document.getElementById('mh-annonces');
        if (!zone) {
            zone = document.createElement('div');
            zone.id = 'mh-annonces';
            document.body.appendChild(zone);
        }
        const el = document.createElement('div');
        el.id = id;
        el.className = 'annonce';
        if (ton) el.dataset.ton = ton;
        el.setAttribute('role', ton === 'alerte' ? 'alert' : 'status');
        el.innerHTML = MH.html`<p>${texte}</p>${croix && MH.html`<button type="button" class="annonce-croix" aria-label="Fermer">${MH.brut(MH.icon('fermer', 18))}</button>`}<div ${actions.length ? '' : 'hidden'}>${actions.map((a, i) => MH.html`<button type="button" class="btn ${a.principal ? 'btn-primary' : i ? 'btn-ghost' : 'btn-secondary'} btn-sm" id="${a.id || `${id}-${i}`}">${a.texte}</button>`)}</div>`;
        el.querySelectorAll('div > button').forEach((b, i) => b.addEventListener('click', () => { el.remove(); actions[i].faire?.(); }));
        el.querySelector('.annonce-croix')?.addEventListener('click', () => { el.remove(); croix(); });
        zone.appendChild(el);
        return el;
    };

    /* ── P2.7 / IX.7 : le bouton retour d'Android ────────────
     *
     * C'est LA différence structurelle avec le bureau, et l'audit la désigne
     * comme la plus souvent bâclée. Le comportement attendu :
     *
     *   feuille ouverte      la fermer, et NE PAS quitter l'écran
     *   modale ouverte       idem
     *   écran empilé         revenir à l'écran précédent
     *   accueil              quitter l'application
     *
     * Le web d'Inko n'a aucune notion de pile : chaque page est un document,
     * chaque navigation un rechargement. `history.back()` couvre donc déjà les
     * écrans. Ce qu'il ne couvre PAS, ce sont les surcouches — une feuille de
     * filtres, un menu d'appui long, une confirmation : elles n'existent que
     * dans le DOM, l'historique les ignore, et le bouton retour QUITTE la page
     * en les laissant ouvertes. On perd son écran pour avoir voulu fermer un
     * panneau.
     *
     * La parade est celle que l'audit indique : chaque surcouche POUSSE une
     * entrée d'historique. Le bouton retour la consomme, `popstate` se
     * déclenche, on ferme — et rien ne quitte l'écran.
     *
     * Conséquence utile : aucun greffon n'est nécessaire. Le bouton matériel
     * d'Android déclenche `goBack()` du WebView dès qu'il y a un historique,
     * donc notre `popstate`. Le même mécanisme sert au bouton retour du
     * navigateur, et au geste de retour par le bord.
     *
     * Un seul chemin de fermeture, et c'est essentiel : une fermeture demandée
     * par l'interface (voile, bouton, Échap) rend son entrée d'historique, au
     * lieu de la laisser derrière elle. Sans ça, après trois ouvertures et
     * trois fermetures, il faudrait appuyer trois fois sur « retour » pour
     * quitter une page où rien n'est ouvert.
     */
    (function () {
        const pile = [];
        // `history.back()` n'aboutit qu'au `popstate` suivant. Fermer un menu
        // et ouvrir une feuille dans la foulée empilait donc la nouvelle
        // entrée AVANT le retour, qui la reprenait aussitôt : le « retour »
        // suivant quittait la page. On compte ce qui est posé, et on accorde
        // l'historique à la pile une opération à la fois.
        let poses = 0, enRetour = 0;
        function accorder() {
            // UXD-16 : l'application mobile annonce à Android qui prendra le retour.
            window.dispatchEvent(new CustomEvent('inko:surcouches'));
            if (enRetour || poses === pile.length) return;
            try {
                if (poses > pile.length) { enRetour = poses - pile.length; history.go(-enRetour); return; }
                while (poses < pile.length) { poses++; history.pushState({ mhSurcouche: poses }, ''); }
            } catch (e) { enRetour = 0; window.MH?.err?.('global.js', e); }
        }

        function retirer(entree) {
            const i = pile.indexOf(entree);
            if (i === -1) return;            // déjà fermée : idempotent
            pile.splice(i, 1);
            try { entree.fermerReel(); } catch (e) { window.MH?.err?.('global.js', e); }
            // On rend l'entrée poussée à l'ouverture, sans que ce retour ne
            // referme quoi que ce soit une seconde fois.
            accorder();
        }

        window.MH.retour = {
            /**
             * Déclare une surcouche ouverte.
             * @param {Function} fermerReel  ferme réellement (DOM, écouteurs)
             * @returns {Function} à appeler pour une fermeture demandée par l'UI
             */
            pousser(fermerReel) {
                const entree = { fermerReel };
                pile.push(entree);
                accorder();
                return () => retirer(entree);
            },
            taille() { return pile.length; },
        };

        /**
         * La même chose, en un seul geste — parce que `pousser` seul demande
         * au site d'appel de garder la fonction rendue, de ne l'appeler
         * qu'une fois, et de ne jamais fermer par un autre chemin. Mesuré :
         * sur onze fermetures par Échap hors de ce fichier, ZÉRO poussait
         * une entrée. Le mécanisme existait et personne ne s'en servait —
         * c'est le défaut qui revient depuis l'étape 2, et la parade est
         * toujours la même : rendre le bon geste plus court que le mauvais.
         *
         * @param {Function} fermerReel  ferme réellement (DOM, écouteurs)
         * @returns {Function} à appeler pour fermer, d'où que vienne l'ordre
         */
        window.MH.surcouche = function (fermerReel) {
            let vivant = true;
            const reel = () => { if (!vivant) return; vivant = false; fermerReel(); };
            const rendre = window.MH.retour ? window.MH.retour.pousser(reel) : reel;
            return () => { if (vivant) rendre(); };
        };

        window.addEventListener('popstate', () => {
            if (enRetour) { poses -= enRetour; enRetour = 0; accorder(); return; }
            if (!pile.length) return;        // rien à nous : navigation normale
            const e = pile.pop();
            poses = Math.max(0, poses - 1);
            try { e.fermerReel(); } catch (err) { window.MH?.err?.('global.js', err); }
            accorder();
        });
    })();

    /* ── Modales premium (remplacent alert/confirm/prompt natifs) ────
       Aucune fenêtre système : clavier (Entrée/Échap),
       promesses. MH.confirm → bool, MH.prompt → string|null, MH.alert → void. */
    window.MH.poserStyle('mhModalStyles', `
        /* Affichage instantané et garanti (aucune animation d'entrée dont
           dépend la visibilité). Fondu de sortie via .closing uniquement.
           Le voile assombrit la page : teinté du fond, il blanchissait tout
           dans l'édition claire. */
        .mh-modal-veil{position:fixed;top:0;right:0;bottom:0;left:0;z-index:var(--plan-fenetre);display:flex;align-items:center;justify-content:center;padding:20px;box-sizing:border-box;
          background:var(--rideau);opacity:1}
        .mh-modal-veil.closing{opacity:0;transition:opacity var(--transition)}
        /* Jamais plus haute que l'écran : elle défile, ses boutons restent en bas. */
        .mh-modal{--mh-bord:24px;box-sizing:border-box;width:min(420px,94vw);max-height:100%;overflow-y:auto;overscroll-behavior:contain;
          background:var(--bg2);border:1px solid var(--border);border-radius:var(--r-feuille);
          padding:var(--mh-bord) var(--mh-bord) 0;box-shadow:0 24px 70px -18px rgba(0,0,0,.55)}
        .mh-modal::after{content:"";display:block;height:20px}
        .mh-modal:has(>.mh-modal-actions:last-child)::after{display:none}
        .mh-modal-title{font-family:var(--font-head,inherit);font-size:var(--t-l);font-weight:700;color:var(--text);margin-bottom:8px}
        .mh-modal-msg{font-size:var(--t-s);line-height:1.55;color:var(--text2);white-space:pre-line}
        .mh-modal-msg[data-ton=erreur]{color:var(--red-text)}
        .mh-modal-input{width:100%;margin-top:14px;background:var(--bg3);border:1px solid var(--border2);color:var(--text);
          border-radius:10px;padding:11px 13px;font-size:var(--t-m);outline:none;transition:border-color var(--transition)}
        .mh-modal-input:focus{border-color:var(--accent)}
        .mh-modal-actions{display:flex;gap:9px;justify-content:flex-end;margin-top:20px}
        .mh-modal>.mh-modal-actions:last-child{position:sticky;bottom:0;z-index:2;margin:8px calc(-1*var(--mh-bord)) 0;padding:12px var(--mh-bord) 20px;background:inherit}
        .mh-modal-btn{border:none;cursor:pointer;border-radius:var(--r-controle);min-height:40px;padding:9px 18px;font-size:var(--t-s);font-weight:600;transition:background var(--transition),transform var(--transition)}
        .mh-modal-btn:active{transform:scale(.97)} .mh-modal-btn:disabled{opacity:.45;cursor:default;pointer-events:none}
        .mh-modal-btn.ghost{background:var(--voile);color:var(--text)}
        .mh-modal-btn.ghost:hover{background:var(--voile2)}
        .mh-modal-btn.primary{background:var(--accent);color:var(--sur-couleur);box-shadow:var(--bouton-arete)}
        .mh-modal-btn.primary:hover{background:color-mix(in srgb,var(--accent) 88%,black)}
        .mh-modal-btn.danger{background:var(--hanko);color:var(--sur-couleur)}
        .mh-modal-btn.danger:hover{background:color-mix(in srgb,var(--hanko) 86%,black)}
        /* Téléphone : la fenêtre monte du bas, ses boutons sous le pouce. */
        @media (max-width:640px){
          .mh-modal-veil{align-items:flex-end;padding:calc(40px + var(--zone-haut)) 0 0}
          .mh-modal-veil>.mh-modal.mh-modal{--mh-bord:20px;width:100%;max-width:none;max-height:100%;border-width:1px 0 0;border-bottom-left-radius:0;border-bottom-right-radius:0}
          .mh-modal::after{height:calc(20px + var(--zone-bas))}
          .mh-modal>.mh-modal-actions:last-child{padding-bottom:calc(16px + var(--zone-bas))}
          .mh-modal-actions>*{flex:1 1 0;min-height:48px}
        }`);
    /**
     * Garde le clavier dans un dialogue, et le rend d'où il venait.
     *
     * `aria-modal="true"` est une PROMESSE faite aux technologies
     * d'assistance : derrière ce dialogue, il n'y a rien. Neuf panneaux de
     * l'application la font ; un seul la tenait. Mesuré sur `MH.confirm`
     * dans la page réelle : le dialogue s'ouvre et le focus N'Y ENTRE PAS
     * — il reste sur le bouton qui l'a ouvert, derrière le voile — puis le
     * premier Tab part dans la page masquée. Un lecteur d'écran annonce
     * donc « dialogue modal » pendant que le curseur est dehors.
     *
     * Trois choses, donc, et toujours les trois ensemble : entrer dans le
     * dialogue, y retenir Tab, et rendre le focus à la fermeture.
     *
     * Retourne la fonction qui libère, à appeler quand le dialogue part. */
    window.MH.dialogueOuvert = () => !!window.MH.piegerFocus.pile?.some((d) => d.isConnected);
    window.MH.piegerFocus = function piegerFocus(dialogue, /** @type {any} */ { surEchap, origine } = {}) {
        if (!dialogue) return () => {};
        const venaitDe = origine || document.activeElement;
        if (!dialogue.hasAttribute('tabindex')) dialogue.tabIndex = -1;

        // `offsetParent` écarte ce qui est masqué ; l'élément actif est gardé
        // même s'il ne l'a pas, sinon on perd la position courante.
        const focusables = () => [...dialogue.querySelectorAll(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]),'
            + ' textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
            .filter((el) => el.offsetParent !== null || el === document.activeElement);

        // Une fenêtre qui monte peut déjà être utilisée quand le piège se pose
        // (deux images plus tard) : lui reprendre le focus envoyait la suite de
        // la frappe dans un autre champ.
        if (!dialogue.contains(document.activeElement)) (focusables()[0] || dialogue).focus({ preventScroll: true });

        // Une fenêtre ouverte depuis une autre : Échap ne ferme que celle du dessus.
        const soi = /** @type {any} */ (piegerFocus);
        const pile = soi.pile = (soi.pile || []).filter((d) => d.isConnected && d !== dialogue);
        pile.push(dialogue);
        const dessus = () => soi.pile.filter((d) => d.isConnected).pop() === dialogue;

        function surTouche(e) {
            if (!dessus()) return;
            if (e.key === 'Escape' && surEchap) { e.preventDefault(); surEchap(); return; }
            if (e.key !== 'Tab') return;
            const l = focusables();
            if (!l.length) { e.preventDefault(); dialogue.focus(); return; }
            const premier = l[0], dernier = l[l.length - 1];
            if (!dialogue.contains(document.activeElement)) { e.preventDefault(); premier.focus(); }
            else if (e.shiftKey && (document.activeElement === premier || document.activeElement === dialogue)) { e.preventDefault(); dernier.focus(); }
            else if (!e.shiftKey && document.activeElement === dernier) { e.preventDefault(); premier.focus(); }
        }
        document.addEventListener('keydown', surTouche);

        return function liberer() {
            document.removeEventListener('keydown', surTouche);
            soi.pile = soi.pile.filter((d) => d !== dialogue);
            // Le focus revient d'où l'on venait, au lieu de tomber sur <body>.
            // La fermeture peut passer par le bouton retour d'Android : quand
            // elle arrive, le focus est parfois déjà retombé sur <body>.
            const rendre = () => {
                const a = document.activeElement;
                if (venaitDe && venaitDe.isConnected
                    && (!a || a === document.body || dialogue.contains(a))) {
                    venaitDe.focus({ preventScroll: true });
                }
            };
            rendre();
            // Une fenêtre fermée par l'historique ramène à une adresse : si elle
            // porte une ancre (« #compte »), le navigateur retire le focus juste après.
            if (document.location?.hash) setTimeout(rendre, 60);
        };
    };

    /**
     * DS-04 : LA fenêtre modale de l'application.
     *
     * Onze fenêtres refaisaient chacune la même chose — un voile, une boîte,
     * le piège de focus, un clic sur le fond, une fermeture — et chacune en
     * oubliait un morceau. Relevé : la boîte de `MH.confirm` n'avait AUCUN
     * nom (un lecteur d'écran annonçait « dialogue » sans dire lequel),
     * l'appairage non plus, et deux fenêtres (« Ajouter à une liste »,
     * « Nouvelle liste ») n'étaient même pas des dialogues : ni piège, ni
     * Échap, et le focus restait dans la page derrière le voile.
     *
     * Une seule fonction, donc, qui tient les quatre promesses ensemble :
     *   · un NOM : `aria-labelledby` vers le titre trouvé dans la boîte
     *     (`.mh-modal-title`, un titre h1-h3, `[data-titre]`), sinon `titre` ;
     *   · le FOCUS entre, et Tab y reste (`MH.piegerFocus`) ;
     *   · ÉCHAP, le fond et le bouton retour d'Android ferment ;
     *   · le focus REVIENT d'où il venait.
     *
     * @param {string|Node} contenu  le dialogue entier (balisage commençant
     *   par un élément `role="dialog"`) ou seulement son contenu
     * @param {{ titre?: string, classe?: string, balise?: string, voile?: string,
     *   fermerSurFond?: boolean, surFermeture?: (raison: string) => void,
     *   origine?: Element }} [o]
     * @returns {{ veil: HTMLElement, boite: HTMLElement, fermer: (raison?: string) => void }}
     */
    let numeroFenetre = 0;
    window.MH.fenetre = function (contenu, o = {}) {
        // `MH.html` rend un objet sûr, pas une chaîne : on le lit comme texte.
        if (contenu != null && !(contenu instanceof Node)) contenu = String(contenu);
        const veil = document.createElement('div');
        veil.className = o.voile || 'mh-modal-veil';
        /** @type {HTMLElement} */
        let boite;
        if (typeof contenu === 'string' && /^\s*<[a-z]+[^>]*\brole="dialog"/i.test(contenu)) {
            veil.innerHTML = contenu;
            boite = /** @type {HTMLElement} */ (veil.firstElementChild);
        } else if (contenu instanceof HTMLElement && contenu.getAttribute('role') === 'dialog') {
            // Un dialogue écrit dans la page, réutilisé d'une ouverture à l'autre.
            boite = contenu;
            boite.hidden = false;
            veil.appendChild(boite);
        } else {
            boite = document.createElement(o.balise || 'div');
            boite.className = ('mh-modal ' + (o.classe || '')).trim();
            boite.setAttribute('role', 'dialog');
            if (typeof contenu === 'string') boite.innerHTML = contenu;
            else if (contenu) boite.appendChild(contenu);
            veil.appendChild(boite);
        }
        boite.setAttribute('aria-modal', 'true');
        // Le nom suit le titre affiché : plusieurs fenêtres remplacent leur
        // contenu en cours de route (« Recherche… » puis « Migration effectuée »).
        if (!boite.hasAttribute('aria-label') && !boite.hasAttribute('aria-labelledby')) {
            const nommer = () => {
                const t = boite.querySelector('.mh-modal-title, h1, h2, h3, [data-titre]');
                if (t) {
                    if (!t.id) t.id = 'mhFenetreTitre' + (++numeroFenetre);
                    boite.removeAttribute('aria-label');
                    boite.setAttribute('aria-labelledby', t.id);
                } else if (o.titre) {
                    boite.removeAttribute('aria-labelledby');
                    boite.setAttribute('aria-label', o.titre);
                }
            };
            nommer();
            new MutationObserver(nommer).observe(boite, { childList: true });
        }
        document.body.appendChild(veil);

        let raisonFermeture = 'retour';
        const liberer = window.MH.piegerFocus(boite, { surEchap: () => fermer('echap'), origine: o.origine });
        const fermerReel = () => {
            liberer();
            veil.classList.add('closing');
            setTimeout(() => veil.remove(), 160);
            o.surFermeture?.(raisonFermeture);
        };
        const rendre = window.MH.surcouche ? window.MH.surcouche(fermerReel) : fermerReel;
        let ferme = false;
        function fermer(raison = 'bouton') {
            if (ferme) return;
            ferme = true;
            raisonFermeture = raison;
            rendre();
        }
        if (o.fermerSurFond !== false) {
            veil.addEventListener('click', (e) => { if (e.target === veil) fermer('fond'); });
        }
        return { veil, boite, fermer };
    };

    function mhModal(/** @type {any} */ { title, message, input, value, placeholder, okText, cancelText, danger, showCancel }) {
        if (danger) window.MH.vibrer?.('avertissement');
        return new Promise((resolve) => {
            const inputHtml = input
                ? `<input class="mh-modal-input" type="text" value="${(value || '').replace(/"/g, '&quot;')}" placeholder="${(placeholder || '').replace(/"/g, '&quot;')}"${title ? '' : ' aria-label="Réponse"'}>`
                : '';
            // L'animation CSS (mhVeilIn / mhModalIn) joue seule à l'insertion :
            // pas de toggle de classe ni de rAF → affichage garanti.
            //
            // Sans titre, c'est la question qui nomme le dialogue : un lecteur
            // d'écran annonçait « dialogue » sans dire lequel (DS-04).
            let resultat = input ? null : false;
            const { boite, fermer } = window.MH.fenetre(`
                ${title ? `<div class="mh-modal-title">${esc(title)}</div>` : ''}
                ${message ? `<div class="mh-modal-msg"${title ? '' : ' data-titre'}>${esc(message)}</div>` : ''}
                ${inputHtml}
                <div class="mh-modal-actions">
                    ${showCancel ? `<button class="mh-modal-btn ghost" data-act="cancel">${esc(cancelText || 'Annuler')}</button>` : ''}
                    <button class="mh-modal-btn ${danger ? 'danger' : 'primary'}" data-act="ok">${esc(okText || 'OK')}</button>
                </div>`, {
                titre: title || 'Confirmation',
                // P2.7 : un retour matériel, Échap ou le fond valent
                // ANNULATION — jamais confirmation : on ne valide pas une
                // suppression parce que quelqu'un a voulu revenir.
                surFermeture: () => { document.removeEventListener('keydown', onKey); resolve(resultat); },
            });
            const inp = boite.querySelector('.mh-modal-input');
            // Le champ passe avant le premier bouton : on vient écrire.
            if (inp) { inp.focus(); inp.select(); }
            const onOk = () => { resultat = input ? (inp ? inp.value : '') : true; fermer(); };
            const onCancel = () => fermer();
            function onKey(e) {
                if (e.key === 'Enter' && (input || !showCancel)) { e.preventDefault(); onOk(); }
            }
            document.addEventListener('keydown', onKey);
            boite.querySelector('[data-act="ok"]').addEventListener('click', onOk);
            boite.querySelector('[data-act="cancel"]')?.addEventListener('click', onCancel);
        });
    }
    /* `opts.message` était silencieusement jeté.
     *
     * La signature est `(message, opts)`, et huit appels passaient malgré tout
     * un `opts.message` — sans doute par analogie avec `title`. Il n'était lu
     * nulle part : l'explication n'apparaissait jamais.
     *
     * Les huit sont des actions destructrices, et le texte perdu était à
     * chaque fois ce qu'on a besoin de savoir AVANT de répondre : ce que
     * contient la sauvegarde qu'on restaure, que la restauration fusionne au
     * lieu de remplacer, que la position de lecture survit à l'effacement de
     * l'historique, qu'une extension désinstallée se réinstalle.
     *
     * Corrigé ici plutôt qu'aux huit endroits : un neuvième appel écrirait la
     * même chose, et serait perdu pareil. Quand `opts.message` est fourni, le
     * premier argument devient le titre — c'est ce que ces appels voulaient
     * dire.
     */
    window.MH.confirm = (message, opts = {}) => mhModal({
        message: opts.message || message,
        title: opts.message ? (opts.title || message) : opts.title,
        showCancel: true,
        okText: opts.okText || 'Confirmer',
        cancelText: opts.cancelText,
        danger: opts.danger,
    });
    window.MH.prompt  = (message, opts = {}) => mhModal({ message, input: true, showCancel: true, value: opts.value, placeholder: opts.placeholder, okText: opts.okText || 'Valider', cancelText: opts.cancelText, title: opts.title });
    window.MH.alert   = (message, opts = {}) => mhModal({ message, showCancel: false, okText: opts.okText || 'OK', title: opts.title });

    /* ── Star renderer ───────────────────────────────────── */
    window.MH.stars = function (rating) {
        // Cinq étoiles d'un seul tenant : la feuille les dessine, remplies jusqu'à `--part`.
        const n = Math.max(0, Math.min(5, Number(rating) || 0));
        return `<span class="stars" style="--part:${n * 20}%" aria-hidden="true"></span>`;
    };

    // ── Contenu adulte (audit N20) ──────────────────────────────
    // Réglage global (désactivé par défaut, parametres.html) : tant qu'il est
    // désactivé, les œuvres classées adultes sont floutées et l'ouverture
    // demande une confirmation — avant, rien ne filtrait côté interface.
    window.MH.nsfwAllowed = function () {
        try { return localStorage.getItem('inko_nsfw_show') === '1'; } catch (e) { return false; }
    };
    window.MH.setNsfwAllowed = function (on) {
        try { localStorage.setItem('inko_nsfw_show', on ? '1' : '0'); } catch (e) { window.MH?.err?.('global.js', e); }
    };
    // Une source peut être pour adultes en entier : son identifiant suffit.
    window.MH.isAdultManga = function (m, srcNsfw) {
        return srcNsfw === true || !!(typeof srcNsfw === 'string' && window.MH._sourcesAdultes?.has(srcNsfw)) || /^(erotica|pornographic|adult|hentai|nsfw|smut)$/i.test((m && m.contentRating) || '');
    };
    // Attributs à poser sur la carte (<a>) d'une œuvre adulte quand le filtre est actif
    window.MH.nsfwCardAttrs = function (m, srcNsfw) {
        return (!window.MH.nsfwAllowed() && window.MH.isAdultManga(m, srcNsfw)) ? ' data-nsfw="1"' : '';
    };
    // Confirmation d'ouverture (délégué global, une seule fois par page)
    document.addEventListener('click', async (e) => {
        const card = e.target.closest('a[data-nsfw]');
        if (!card) return;
        e.preventDefault();
        const ok = await window.MH.confirm(
            'Cette œuvre est classée contenu adulte (+18). L\'ouvrir quand même ?',
            { okText: 'Ouvrir', danger: true, title: 'Contenu adulte' });
        if (ok) window.location.href = card.href;
    });

    // Placeholder local (SVG data URL) — pas de requête réseau, déterministe par seed
    /* ── La couverture qu'on n'a pas ─────────────────────────
     *
     * Elle affichait une grande lettre : la premiere du « seed ». Or
     * tous les appels passent un IDENTIFIANT, jamais un titre. La
     * lettre etait donc le premier caractere de `01J76XY...` ou d'un
     * UUID — un « 0 » ou un « a » geant, qui ne designe rien et qu'on
     * lit comme un defaut d'affichage. Verifie sur les trente points
     * d'appel : douze passent `f.mangaId`, quatre `m.id`, aucun un
     * titre.
     *
     * On dessine donc une couverture, au lieu d'ecrire une initiale qui
     * ment. Un livre entrouvert, trace au trait, sur un fond qui garde
     * la teinte derivee de l'identifiant — cette teinte-la servait a
     * distinguer les cartes entre elles, et elle fait bien ce travail.
     * Plus sombre et moins saturee qu'avant : une couverture absente ne
     * doit pas attirer l'oeil plus que les vraies.
     *
     * Aucun texte : le titre est deja sous la carte, partout. Le
     * repeter en gros dans l'image serait le dire deux fois, et il
     * deborderait.
     *
     * SVG en `data:` dans un `<img>` : pas de filtre, pas de masque,
     * rien que des formes — le WebView d'Android 8 le rend tel quel.
     */
    window.MH.placeholderCover = function (seed) {
        const s = String(seed || 'manga');
        let h = 0;
        for (let i = 0; i < s.length; i++) h = ((h << 5) - h) + s.charCodeAt(i);
        const hue = Math.abs(h) % 360;
        const c1 = `hsl(${hue}, 24%, 14%)`;
        const c2 = `hsl(${(hue + 32) % 360}, 30%, 23%)`;
        const trait = 'rgba(255,255,255,.26)';
        const plein = 'rgba(255,255,255,.07)';
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 420">`
            + `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">`
            + `<stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/>`
            + `</linearGradient></defs>`
            + `<rect width="300" height="420" fill="url(#g)"/>`
            // Un livre entrouvert, vu de face : deux pages et leur pli.
            + `<g fill="none" stroke="${trait}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round">`
            + `<path d="M150 150 C132 138 110 133 86 133 L86 268 C110 268 132 273 150 285" fill="${plein}"/>`
            + `<path d="M150 150 C168 138 190 133 214 133 L214 268 C190 268 168 273 150 285" fill="${plein}"/>`
            + `<path d="M150 150 L150 285"/>`
            // Trois lignes de texte suggerees sur la page de droite.
            + `<path d="M172 176 L198 176" stroke-width="4"/>`
            + `<path d="M172 196 L202 196" stroke-width="4"/>`
            + `<path d="M172 216 L192 216" stroke-width="4"/>`
            + `</g></svg>`;
        return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
    };

    /* ── Favoris : icône cœur SVG + état partagé ─────────── */
    window.MH.heartIcon = function (filled) {
        const d = 'M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 1 0-7.78 7.78L12 21.23l8.84-8.84a5.5 5.5 0 0 0 0-7.78z';
        return `<svg viewBox="0 0 24 24" width="17" height="17" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
    };

    // Cache du jeu d'IDs favoris de l'utilisateur connecté
    window.MH._favSet = null;
    window.MH.getFavSet = async function (force) {
        // Avant la réponse du hub, on ne sait pas encore qui est là : sans
        // attendre, la première page ouverte croyait la bibliothèque vide.
        await window.API?.ready;
        if (!window.API?.isLoggedIn()) return new Set();
        if (window.MH._favSet && !force) return window.MH._favSet;
        try {
            const favs = await API.me.favorites();
            window.MH._favSet = new Set((favs || []).map(f => String(f.mangaId)));
        } catch (e) { window.MH._favSet = new Set(); }
        return window.MH._favSet;
    };
    // Audit A11Y-08 / BUG-21 : l'état du bouton favori n'existait QUE par la
    // classe `is-fav` et l'icône. L'infobulle restait « Ajouter aux favoris »
    // sur une œuvre déjà en favori, et aucun `aria-pressed` n'exposait l'état —
    // un lecteur d'écran ne pouvait pas savoir si l'action avait pris. La fiche
    // série faisait déjà correctement ce travail (« Non lu » → « Lu »,
    // « Ajouter un signet » → « Retirer le signet ») : le catalogue était
    // l'exception. Point unique pour que les deux restent synchronisés.
    window.MH.setFavButtonState = function (btn, fav) {
        btn.classList.toggle('is-fav', !!fav);
        btn.innerHTML = window.MH.heartIcon(!!fav);
        btn.title = fav ? 'Retirer des favoris' : 'Ajouter aux favoris';
        btn.setAttribute('aria-pressed', String(!!fav));
        btn.setAttribute('aria-label', btn.title);
    };
    // Marque dans le DOM les cœurs déjà en favori (état initial)
    /* ── SRC-02 : une source en panne se DIT en panne ────────
     * Une source dont le site a changé de balisage ne lève aucune erreur :
     * elle analyse une page qu'elle ne comprend plus et rend une liste vide.
     * À l'écran, c'était donc indistinguable d'un catalogue sans contenu — et
     * le message « Modifiez les filtres » accusait le geste de l'utilisateur
     * d'une panne qui ne lui appartenait pas.
     *
     * Trois règles tenues ici :
     *   · jamais de code technique à l'écran ;
     *   · jamais « une erreur est survenue » — on dit QUOI et on propose QUOI FAIRE ;
     *   · une action réelle, pas seulement un constat.
     */
    window.MH.blocSourceMuette = function (sourceId, opts = {}) {
        const nom = window.MH.sourceName?.(sourceId) || sourceId || 'Cette source';
        const quoi = opts.quoi || 'série';
        return `
        <div class="src-muette mh-etat-vide mh-etat-vide--grille">
            <h2 class="mh-vide-titre">${window.MH.esc(nom)} n'a renvoyé aucune ${window.MH.esc(quoi)}</h2>
            <div class="mh-vide-texte">
                Aucun filtre n'est actif : ce n'est donc pas ta recherche. Le site est
                peut-être momentanément indisponible, ou il a changé et la source doit
                être mise à jour.
            </div>
            <div class="mh-vide-actions">
                <button class="btn btn-ghost btn-sm" data-src-action="reessayer">Réessayer</button>
                <a class="btn btn-ghost btn-sm" href="sources.html">Voir l'état des sources</a>
            </div>
        </div>`;
    };

    // Délégué au document : le bloc est réinséré à chaque rendu, et un
    // gestionnaire posé sur le bouton disparaîtrait avec lui.
    document.addEventListener('click', (e) => {
        if (e.target.closest?.('[data-src-action="reessayer"]')) window.location.reload();
    });

    /* ── Couvertures de notification : proxy à l'AFFICHAGE ───
     * La migration 17 (audit) a retiré le proxy des couvertures STOCKÉES —
     * c'était le bon geste : une URL proxifiée figée casse dès que le port du
     * hub change, et depuis un téléphone `127.0.0.1` désigne le téléphone.
     * Mais le rendu des notifications, lui, écrivait `src="${n.image}"` tel
     * quel : les couvertures partaient donc DIRECTEMENT vers les hôtes tiers,
     * étaient bloquées par la CSP, et 40 cadres vides restaient à l'écran.
     *
     * Le `onerror=` qui devait les masquer était un gestionnaire EN LIGNE :
     * inerte sous la CSP de l'application installée (DESK-01). Il est remplacé
     * par une écoute en phase de CAPTURE — `error` ne remonte pas dans l'arbre,
     * et cela couvre aussi les images insérées après coup.
     */
    document.addEventListener('error', (e) => {
        const t = e.target;
        if (!t || t.tagName !== 'IMG') return;
        // Le PC de l'appairage ne répond pas : la source, elle, répond peut-être.
        const directe = window.INKO_AUTONOME && sansProxy(t.src);
        if (directe && /^https:/.test(directe)) { e.stopImmediatePropagation(); t.src = directe; return; }
        if (t.classList.contains('nt-cover')) { t.hidden = true; return; }
        // SEC-03 : les derniers `onerror=` en attribut deviennent un attribut
        // de DONNÉES, lu ici. Ce qui permet à la CSP d'interdire tout
        // gestionnaire en ligne (`script-src-attr 'none'`) :
        //   data-repli="cacher"   → l'image s'efface, sa place reste ;
        //   data-repli="masquer"  → l'image sort de la mise en page ;
        //   data-repli="data:…"   → image de secours (une seule fois) ;
        //   data-repli-parent=".x" + data-repli="noimg" → classe sur le parent ;
        //   data-repli="lettre" + data-repli-lettre="A" → la lettre remplace l'image (CPT-14).
        const r = t.dataset.repli;
        if (!r) return;
        if (r === 'cacher') t.style.visibility = 'hidden';
        else if (r === 'masquer') t.hidden = true;
        else if (r === 'noimg') t.closest(t.dataset.repliParent || '*')?.classList.add('noimg');
        else if (r === 'lettre' && t.parentNode) t.parentNode.textContent = t.dataset.repliLettre || '?';
        else if (r.startsWith('data:') && !t.dataset.repliPose) { t.dataset.repliPose = '1'; t.src = r; }
    }, true);

    // SEC-03 : une carte cliquable qui n'est pas un lien (`data-href`) — le
    // `onclick="location.href=…"` en attribut est interdit par la CSP. Entrée
    // et Espace l'ouvrent aussi : au clavier, une carte était inatteignable.
    // La page a pu s'en charger avant (une œuvre +18 demande confirmation) :
    // un clic déjà traité ne navigue pas une seconde fois.
    const ouvrirCarte = (e) => {
        if (e.defaultPrevented) return;
        const c = e.target.closest?.('[data-href]');
        if (!c || e.target.closest('a, button, input, select, textarea')) return;
        if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        if (e.ctrlKey || e.metaKey || e.shiftKey) window.open(c.dataset.href, '_blank', 'noopener');
        else location.href = c.dataset.href;
    };
    document.addEventListener('click', ouvrirCarte);
    document.addEventListener('keydown', ouvrirCarte);

    /* ── P1.6 : un état vide dit QUOI FAIRE ──────────────────
     * Trois pages de l'app rendaient moins de 300 caractères sans rien dire
     * (DESK-03) : `localreader.html` 44, `anilist.html` 158. Elles n'étaient
     * pas cassées — elles affichaient une phrase nue, sans consigne ni bouton.
     * Une page qui rend 44 caractères ressemble à une page cassée, et
     * l'utilisateur ferme.
     *
     * Trois règles, tenues ici pour ne pas les réécrire dix fois :
     *   · dire ce qui manque, pas « aucune donnée » ;
     *   · dire POURQUOI, quand la raison n'est pas évidente ;
     *   · offrir au moins une SORTIE — un état vide sans action est un
     *     cul-de-sac.
     *
     * `actions` : [{ libelle, href }] ou [{ libelle, onClick }].
     */
    // `densite: 'compact'` pour un creux dans une page, et non un écran entier ;
    // `grille: true` quand l'état vide prend la place d'une grille de cartes.
    // Sans ces deux-là, le composant ne savait faire QUE le grand format, et
    // quinze endroits écrivaient donc le leur en style en ligne.
    /**
     * `niveau` — le titre d'un état vide est un VRAI titre.
     *
     * Il était rendu en `<div>`. Mesuré : trente et un états vides dans
     * treize fichiers, et pas un seul n'apparaissait dans le plan de sa
     * page. Pour qui navigue par titre, « Aucune note pour cette série »
     * n'existait pas — et sur les pages dont l'état vide EST tout le
     * contenu (`lecture.html` avec un lien incomplet, par exemple), la
     * page n'avait aucun titre du tout.
     *
     * Le niveau se choisit, parce qu'il dépend de la place : un état vide
     * qui remplit une section est un `h2` (le défaut), un état vide qui
     * remplit la PAGE est son `h1`. Mettre `h1` partout créerait autant
     * de titres de page qu'il y a de sections vides.
     */
    const OEUVRES = { lecteurs: '書栞輪記語', pont: '探黙源', oies: '暦鈴熱', prunier: '待束棚守', vague: '済跡縁' };
    const oeuvre = (signe) => Object.keys(OEUVRES).find((k) => signe && OEUVRES[k].includes(signe[0])) || 'guerrier';
    window.MH.etatVide = function (/** @type {any} */ { icone, signe, titre, texte, reference, actions = [], densite, grille, niveau = 2 } = {}) {
        const h = `h${Math.min(6, Math.max(1, Number(niveau) || 2))}`;
        const boutons = actions.map((a, i) => a.href
            ? `<a class="btn ${i === 0 ? 'btn-primary' : 'btn-ghost'} btn-sm" href="${esc(a.href)}">${esc(a.libelle)}</a>`
            : `<button class="btn ${i === 0 ? 'btn-primary' : 'btn-ghost'} btn-sm" data-vide-act="${i}">${esc(a.libelle)}</button>`
        ).join('');

        const grand = densite !== 'compact' && (signe || niveau === 1), el = document.createElement('div');
        el.className = 'mh-etat-vide'
            + (densite === 'compact' ? ' mh-etat-vide--compact' : '')
            + (grille ? ' mh-etat-vide--grille' : '')
            + (grand ? ` affiche mh-etat-vide--oeuvre scene-${oeuvre(signe)}` : '');   // UXD-131 : rien à montrer, donc une œuvre d'art
        el.innerHTML = `
            ${icone && !grand ? `<div class="mh-vide-ico" aria-hidden="true">`
                // Un NOM d'icone, pas du balisage : `esc` transformerait un SVG
                // en son propre code source, visible a l'ecran. Deux etats vides
                // de la bibliotheque portaient donc leur icone a la main.
                + (window.MH.icon(icone, 40) || esc(icone)) + '</div>' : ''}
            <${h} class="mh-vide-titre">${esc(titre || '')}</${h}>
            ${texte ? `<div class="mh-vide-texte">${esc(texte)}</div>` : ''}
            ${reference ? `<div class="mh-vide-ref"><span>Référence</span> <code>${esc(reference)}</code></div>` : ''}
            ${boutons ? `<div class="mh-vide-actions">${boutons}</div>` : ''}`;

        // Les gestionnaires sont posés APRÈS l'insertion du balisage, jamais en
        // attribut : la CSP de l'app installée les bloque (DESK-01).
        el.querySelectorAll('[data-vide-act]').forEach(b => {
            const a = actions[Number(b.dataset.videAct)];
            if (a && a.onClick) b.addEventListener('click', a.onClick);
        });
        return el;
    };

    // Variante pratique : remplace le contenu d'un conteneur.
    window.MH.poserEtatVide = function (cible, options) {
        const el = typeof cible === 'string' ? document.getElementById(cible) : cible;
        if (!el) return null;
        const v = window.MH.etatVide(options);
        el.innerHTML = ''; el.appendChild(v);
        if (options.reessai) window.MH.charger('assets/js/reessai-seul.js').then(() => window.MH.reessaiSeul(v, options.reessai)).catch(() => {});   // MOB-37
        return v;
    };

    /* ── Annuler la dernière action ──────────────────────────
     * La barre existait : `.undo-bar`, trois règles dans `global.css`,
     * écrites pour l'audit AMEL-40. Mais UNE seule page la construisait,
     * à la main, avec ses identifiants en dur — la fiche série, pour son
     * « Tout lu ». Les trois autres gestes qui défont du travail n'avaient
     * rien : retirer une œuvre d'une liste, marquer toute une série lue
     * depuis la bibliothèque, supprimer un téléchargement.
     *
     * C'est le défaut de l'étape 2, à l'envers : là, une classe nommée
     * globalement était redessinée par chaque page ; ici, un style nommé
     * globalement n'était construit que par une seule.
     *
     * Trois partis pris :
     *
     *  1. PERSISTANTE, pas un toast. Le temps de réaliser qu'on s'est
     *     trompé dépasse largement les trois secondes d'un message qui
     *     s'efface. Elle reste jusqu'à ce qu'on l'utilise ou la ferme.
     *
     *  2. UNE SEULE À LA FOIS. Une pile d'annulations promettrait de
     *     défaire des gestes dans l'ordre inverse, ce que les routes de
     *     l'API ne savent pas faire. Une profondeur de un, qu'on tient,
     *     vaut mieux qu'une pile qui ment. La nouvelle remplace l'ancienne.
     *
     *  3. Ctrl+Z pendant qu'elle est là. C'est le geste que tout le monde
     *     a déjà dans les doigts, et il ne coûte rien puisque la barre
     *     dit déjà ce qu'il va défaire. Jamais dans un champ de saisie :
     *     là, Ctrl+Z appartient au navigateur.
     *
     * `surAnnulation` peut être asynchrone ; la barre affiche l'attente et
     * se retire d'elle-même en cas de succès. Si elle échoue, elle le dit
     * et laisse réessayer — une annulation qu'on croit faite et qui ne
     * l'est pas est pire que pas d'annulation du tout.
     */
    let _barreAnnulation = null;
    window.MH.annuler = function (message, /** @type {any} */ { surAnnulation, libelle = 'Annuler' } = {}) {
        if (typeof surAnnulation !== 'function') return null;
        window.MH.fermerAnnulation();

        const bar = document.createElement('div');
        bar.className = window.MH.dialogueOuvert() ? 'undo-bar en-haut' : 'undo-bar';
        // `status` et non `alert` : on informe, on n'interrompt pas.
        bar.setAttribute('role', 'status');
        const texte = document.createElement('span');
        texte.className = 'undo-bar-texte';
        texte.textContent = message;
        const action = document.createElement('button');
        action.type = 'button';
        action.className = 'undo-bar-action';
        action.textContent = libelle;
        const fermer = document.createElement('button');
        fermer.type = 'button';
        fermer.className = 'undo-bar-close';
        fermer.setAttribute('aria-label', 'Fermer');
        fermer.insertAdjacentHTML('beforeend', MH.icon('fermer', 16));
        bar.append(texte, action, fermer);

        const partir = () => {
            if (_barreAnnulation !== poignee) return;
            document.removeEventListener('keydown', surTouche, true);
            bar.remove();
            _barreAnnulation = null;
        };

        async function lancer() {
            if (action.disabled) return;
            action.disabled = true;
            const avant = action.textContent;
            action.textContent = 'Annulation…';
            try {
                await surAnnulation();
                partir();
            } catch (e) {
                // Le dire, et laisser réessayer : une annulation qu'on
                // croit faite et qui ne l'est pas est le pire des cas.
                window.MH?.err?.('annuler', e);
                texte.textContent = "L'annulation a échoué.";
                action.textContent = avant;
                action.disabled = false;
            }
        }

        function surTouche(e) {
            if (!(e.key === 'z' || e.key === 'Z') || !(e.ctrlKey || e.metaKey) || e.shiftKey) return;
            // Dans un champ, Ctrl+Z appartient au navigateur.
            const a = document.activeElement;
            if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
            e.preventDefault();
            lancer();
        }

        action.addEventListener('click', lancer);
        fermer.addEventListener('click', partir);
        document.addEventListener('keydown', surTouche, true);
        document.body.appendChild(bar);

        const poignee = { element: bar, fermer: partir, lancer };
        _barreAnnulation = poignee;
        return poignee;
    };

    window.MH.fermerAnnulation = function () {
        _barreAnnulation?.fermer();
    };

    /** UX-09 : un retrait de la bibliothèque, même à l'unité, s'annule.
     *  Le serveur range la série dans la corbeille et renvoie son `lot` ;
     *  sans lot (serveur ancien, rien retiré), on se contente du message. */
    window.MH.annulerRetrait = function (lot, message, apres) {
        if (!lot || !window.API?.me?.restaurerCorbeille) { window.MH.toast?.(message); return; }
        window.MH.annuler(message, {
            surAnnulation: async () => {
                await window.API.me.restaurerCorbeille({ lot });
                if (typeof apres === 'function') await apres();
                window.MH.toast?.('Remise dans ta bibliothèque');
            },
        });
    };

    /** UX-01 : une note supprimée se recrée à l'identique (date d'origine et
     *  épingle comprises). Rend la nouvelle note. */
    /** DAT-08 / API-02 : ce qu'un import a écarté, en une phrase (vide si rien). */
    window.MH.resumeIgnores = function (imported) {
        const l = (imported && imported.ignores) || [];
        if (!l.length) return '';
        const total = Object.entries(imported).filter(([k]) => k.endsWith('_ignorees')).reduce((n, [, v]) => n + (v || 0), 0) || l.length;
        const ex = l[0];
        return `${total} ligne${total > 1 ? 's' : ''} écartée${total > 1 ? 's' : ''} (par exemple « ${ex.table} », ligne ${ex.index + 1} : ${ex.raison}).`;
    };

    window.MH.recreerNote = async function (n) {
        const r = await window.API.me.addNote({
            mangaId: n.mangaId, source: n.source, mangaTitle: n.mangaTitle, cover: n.cover,
            chapterId: n.chapterId, chapterNum: n.chapterNum, page: n.page,
            body: n.body, mood: n.mood, kind: n.kind, couleur: n.couleur, createdAt: n.createdAt, image: n.donneesImage,
        });
        const nouvelle = r && r.note;
        if (nouvelle && n.pinned) {
            try { await window.API.me.updateNote(nouvelle.id, { pinned: true }); nouvelle.pinned = true; }
            catch (e) { window.MH?.err?.('global.js', e); }
        }
        return nouvelle || null;
    };

    /* ── Le catalogue des gestes sur les cartes ──────────────
     * Les deux balayages étaient écrits en dur dans `cartes-gestes.js` —
     * droite marquait la série lue, gauche téléchargeait, et l'icône du
     * fond avec. Or un balayage se fait par RÉFLEXE, et le réflexe de
     * chacun ne va pas dans le même sens : qui lit en ligne ne
     * téléchargera presque jamais, qui prépare un trajet ne marquera
     * presque jamais une série lue d'un geste.
     *
     * Le catalogue vit ICI et non dans le module des gestes, parce que
     * la page des réglages doit le lire et qu'elle ne charge pas ce
     * module — il ne sert que là où il y a des cartes. Ici : les
     * identifiants, les libellés, les défauts, la préférence. Là-bas :
     * les implémentations, rangées par identifiant.
     *
     * Même forme que les raccourcis clavier remappables (AMEL-82), et
     * pour la même raison : une liste déclarative, et une préférence qui
     * ne stocke QUE les écarts au défaut. `aucun` désactive le geste,
     * comme une touche vide désactive un raccourci.
     *
     * Les actions proposées sont celles que le menu d'appui long propose
     * déjà : on ne réassigne pas un geste vers quelque chose qui
     * n'existe nulle part ailleurs.
     */
    const ACTIONS_GESTE = [
        { id: 'lue',         ico: 'check', libelle: 'Marquer la série comme lue' },
        { id: 'telecharger', ico: 'download', libelle: 'Télécharger le prochain chapitre' },
        { id: 'favori',      ico: 'heart', libelle: 'Ajouter ou retirer des favoris' },
        { id: 'liste',       ico: 'plus', libelle: 'Ajouter à une liste' },
        { id: 'aucun',       ico: '',  libelle: 'Rien' },
    ];
    const GESTES_CARTE = [
        { id: 'balayageDroite', defaut: 'lue',         label: 'Balayage vers la droite' },
        { id: 'balayageGauche', defaut: 'telecharger', label: 'Balayage vers la gauche' },
    ];
    const CLE_GESTES = 'gestesCartes';

    window.MH.gestesCartes = {
        cle: CLE_GESTES,
        actions: ACTIONS_GESTE.map(a => ({ ...a })),
        gestes: GESTES_CARTE.map(g => ({ ...g })),
        /** L'action choisie pour un geste — le défaut si rien, ou si la
         *  valeur enregistrée ne correspond plus à aucune action. */
        choix(id) {
            let perso = {};
            try { perso = JSON.parse(window.Storage?.getPref(CLE_GESTES) || '{}'); } catch (e) { perso = {}; }
            const d = GESTES_CARTE.find(x => x.id === id);
            const v = perso[id];
            return ACTIONS_GESTE.some(a => a.id === v) ? v : (d ? d.defaut : 'aucun');
        },
        ico(actionId) { return ACTIONS_GESTE.find(a => a.id === actionId)?.ico || ''; },
    };

    /* ── P1.6 / VIII.47 : une erreur dit quoi faire ──────────
     * Le motif employé partout aujourd'hui est `Erreur : ${e.message}` en
     * rouge, au milieu d'une grille vide. Il viole les trois règles de la
     * taxonomie d'un coup :
     *
     *   · il affiche du technique quand le serveur n'a rien de lisible à
     *     dire (« HTTP 504 » n'apprend rien à personne) ;
     *   · il ne propose AUCUNE action, alors que « réessayer » ou « changer
     *     de source » résout le cas neuf fois sur dix ;
     *   · surtout, il ne distingue pas VIDE de CASSÉ — c'est le défaut
     *     SRC-02 : une source en panne ressemble à un catalogue vide, et
     *     l'utilisateur conclut que le titre n'existe pas.
     *
     * Cette fonction traduit une erreur d'API en état affichable. Elle
     * n'invente jamais de texte à la place du serveur : quand celui-ci rend
     * un message propre (« Source momentanement limitee »), c'est LUI qu'on
     * montre. Elle ne remplace que ce qui n'est pas lisible.
     */
    const CODE_TECHNIQUE = /^(HTTP\s*\d{3}|\d{3}|[A-Z_]{4,})$/;

    window.MH.messageErreur = function (err, ctx = {}) {
        const e = err || {};
        const st = e.status;
        const src = ctx.source || '';
        const seul = !!window.INKO_AUTONOME && !window.INKO_HUB;
        const nomSource = e.sourceNom || (window.MH.sourceName(src) || 'La source');
        const brut = String(e.message || '').trim();
        // Règle 1 : jamais de code technique à l'écran. Il va au diagnostic.
        // Un `TypeError` du navigateur (« Failed to fetch », « x is undefined ») n'est pas une phrase non plus.
        const deLaMachine = st == null && !!e.name && e.name !== 'Error';
        const duServeur = brut && !deLaMachine && !CODE_TECHNIQUE.test(brut) ? brut : '';

        const reessayer = ctx.onRetry ? [{ libelle: 'Réessayer', onClick: ctx.onRetry }] : [];
        // UX-03 / EXT-11 : une panne de source doit proposer une ISSUE, pas
        // seulement la constater. Si l'on sait de quelle œuvre il s'agit (le
        // contexte, ou la copie locale de la bibliothèque), on propose de la
        // chercher sur les autres sources.
        const titre = ctx.titre || (() => {
            try {
                const p = new URLSearchParams(location.search);
                const id = ctx.mangaId || p.get('id') || p.get('manga');
                const favs = window.Storage?.getCachedLibrary?.()?.favs || [];
                return id ? (favs.find(x => String(x.mangaId) === String(id))?.title || '') : '';
            } catch (_) { return ''; }
        })();
        const ailleurs = titre
            ? [{ libelle: 'Chercher ailleurs', href: 'recherche.html?q=' + encodeURIComponent(titre) }]
            : [{ libelle: 'Changer de source', href: 'sources.html' }];

        // SANS_PC — rien n'est en panne : cette page demande un PC, et il n'y en a pas
        if (seul && e.autonome) {
            return {
                icone: 'ecran', code: 'SANS_PC', titre: 'Il faut un PC connecté',
                texte: 'Cette page lit ce que ton PC garde. Le catalogue, la recherche et tes chapitres téléchargés marchent sans lui.',
                actions: [{ libelle: 'Connecter un PC', href: 'parametres.html#cardTonPc' }],
            };
        }
        // HUB_INJOIGNABLE — le réseau, pas le serveur
        if (e.horsLigne || e.network || st === 0) {
            return {
                icone: 'reseau', code: 'HUB_INJOIGNABLE',
                titre: seul ? 'Pas de connexion internet' : 'Impossible de joindre le serveur',
                texte: duServeur || 'Vérifie que le PC est allumé et sur le même réseau.',
                actions: [...reessayer, { libelle: 'Mes téléchargements', href: 'downloads.html' }],
            };
        }
        // APPAREIL_REVOQUE — le compte est bon, c'est l'appareil qui est sorti
        if (st === 401 && e.data?.code === 'APPAREIL_REVOQUE') {
            return {
                icone: 'telephone', code: 'APPAREIL_REVOQUE',
                titre: 'Cet appareil a été déconnecté',
                texte: 'Il a été retiré depuis le PC. Ré-appaire-le pour retrouver ta bibliothèque.',
                actions: [{ libelle: 'Ré-appairer', href: 'parametres.html#appareils' }],
            };
        }
        if (st === 401) {
            return {
                icone: 'cle', code: e.data?.code || 'SESSION',
                titre: 'Session terminée',
                texte: duServeur || 'Reconnecte-toi pour continuer.',
                actions: [{ libelle: 'Se connecter', href: 'connexion.html?retour=' + encodeURIComponent(location.pathname.replace(/^.*\//, '') + location.search) }],
            };
        }
        // SOURCE_LIMITEE — attendre suffit : l'écran réessaie de lui-même (MOB-37)
        if (st === 429 || e.data?.code === 'SOURCE_LIMITEE') {
            return {
                icone: 'horloge', code: 'SOURCE_LIMITEE', reessai: ctx.onRetry && (e.data?.code || 'SOURCE_LIMITEE') === 'SOURCE_LIMITEE' ? { rejouer: ctx.onRetry, apres: e.retryAfter } : null,
                titre: `${nomSource} limite les requêtes`,
                texte: duServeur || 'Réessaie dans un instant — la source refuse temporairement les appels.',
                actions: [...reessayer, ...ailleurs],
            };
        }
        // SOURCE_INDISPONIBLE — la panne est EN AMONT, pas chez nous
        if ([502, 503, 504].includes(st) && !/^(DB_UNAVAILABLE|BASE_INDISPONIBLE)$/.test(e.data?.code || '')) {   // la base de données du PC : cas suivant
            const enPause = e.data?.code === 'SOURCE_EN_PAUSE';
            return {
                icone: 'globe', code: enPause ? 'SOURCE_EN_PAUSE' : 'SOURCE_INDISPONIBLE', reessai: enPause && ctx.onRetry && e.retryAfter ? { rejouer: ctx.onRetry, apres: e.retryAfter } : null,
                titre: enPause ? `${nomSource} est au repos` : `${nomSource} ne répond pas`,
                texte: duServeur || 'Le site consulté est injoignable pour l’instant. Ce n’est pas ta connexion.',
                actions: [...reessayer, ...ailleurs],
            };
        }
        if (st >= 500) {
            return {
                icone: 'alerte', code: 'SERVEUR',
                titre: 'Le serveur a rencontré un problème',
                texte: duServeur || 'Réessaie dans un instant. Si cela persiste, redémarre Inko sur le PC.',
                actions: reessayer,
                // API-08 : la ligne correspondante du journal du hub. Un
                // « ça plante » accompagné de cette référence se retrouve.
                reference: e.rid || undefined,
            };
        }
        // Règle 2 : jamais « une erreur est survenue ». Si le serveur a écrit
        // une phrase, elle est meilleure que tout ce qu'on inventerait.
        return {
            icone: 'alerte', code: 'ERREUR',
            titre: duServeur ? 'Chargement impossible' : 'Chargement impossible',
            texte: duServeur || 'La requête n’a pas abouti.',
            dit: !!duServeur, actions: reessayer,
        };
    };

    /**
     * Pose l'état d'erreur dans un conteneur. Même langage visuel que l'état
     * vide : c'est volontaire — l'utilisateur n'a pas à apprendre deux mises
     * en page pour deux mauvaises nouvelles.
     */
    /**
     * L'erreur en TOAST, sans code technique.
     *
     * La taxonomie P1.6 couvrait les états de page ; les toasts, eux, sont
     * restés à « Erreur : » suivi du message technique.
     * « Erreur : HTTP 504 » ou « Erreur : Failed to fetch » passent une seconde et demie
     * à l'écran et n'apprennent rien à personne.
     *
     * On réutilise `messageErreur` : elle sait déjà distinguer le hub
     * injoignable de la session expirée, et elle écarte les codes techniques.
     * Un toast ne peut pas porter d'action — le texte doit donc se suffire.
     */
    /**
     * Signale qu'une saisie est refusée, à l'œil ET à la voix.
     *
     * Avant, un champ refusé ne recevait RIEN : le message partait en toast
     * — loin du champ, sans dire lequel, et il s'effaçait — ou bien rien du
     * tout ne se passait. `aria-invalid` était employé zéro fois dans toute
     * l'application.
     *
     * Le message est posé SOUS le champ et rattaché par `aria-describedby` :
     * sans ce lien, un lecteur d'écran lit le champ puis passe, et le texte
     * reste à l'écran sans jamais être lu.
     */
    window.MH.champErreur = function (champ, message) {
        if (!champ) return;
        const id = champ.id ? champ.id + '-err' : 'champ-err-' + Math.random().toString(36).slice(2, 8);
        let bloc = document.getElementById(id);
        if (!bloc) {
            bloc = document.createElement('span');
            bloc.id = id;
            bloc.className = 'champ-erreur';
            // `role="alert"` annonce le message AU MOMENT où il apparaît, sans
            // attendre que le champ reprenne le focus.
            bloc.setAttribute('role', 'alert');
            champ.insertAdjacentElement('afterend', bloc);
        }
        bloc.textContent = message || '';
        champ.setAttribute('aria-invalid', 'true');
        const d = (champ.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
        if (!d.includes(id)) champ.setAttribute('aria-describedby', [...d, id].join(' '));
        champ.focus?.();
    };

    /** Efface l'erreur d'un champ. Appelé dès qu'on y retouche. */
    window.MH.champValide = function (champ) {
        if (!champ) return;
        champ.removeAttribute('aria-invalid');
        const bloc = document.getElementById((champ.id || '') + '-err')
            || champ.nextElementSibling?.classList?.contains('champ-erreur') && champ.nextElementSibling;
        if (bloc) bloc.textContent = '';
    };

    /**
     * Ce qui a échoué (`quoi`, une phrase), puis pourquoi : la phrase du
     * serveur s'il en a écrit une, sinon la panne reconnue par la taxonomie.
     * « Commentaire non publié. Impossible de joindre le serveur. »
     */
    window.MH.phraseErreur = function (err, quoi, ctx = {}) {
        const m = window.MH.messageErreur(err, ctx);
        const pourquoi = m.code !== 'ERREUR' ? m.titre : m.dit || !quoi ? m.texte : '';
        if (!quoi) return [pourquoi];
        return pourquoi ? [quoi, pourquoi] : [quoi];
    };
    window.MH.toastErreur = function (err, ctx = {}) {
        const { code } = window.MH.messageErreur(err, ctx);
        const phrases = window.MH.phraseErreur(err, ctx.quoi, ctx);
        window.MH.vibrer?.('erreur');
        // Le détail et les actions restent l'affaire de `poserEtatErreur`,
        // qui dispose d'une vraie surface.
        // DS-08 : avec un geste à rejouer, le message le propose.
        if (typeof ctx.onRetry === 'function') window.MH.bandeau(phrases, { action: 'Réessayer', onAction: ctx.onRetry, duree: 8000 });
        else window.MH.toast(phrases, phrases.join(' ').length > 60 ? 5200 : 3600);
        return code;
    };

    window.MH.poserEtatErreur = function (cible, err, ctx = {}) {
        const m = window.MH.messageErreur(err, ctx);
        const { densite, grille, niveau } = ctx;
        const el = window.MH.poserEtatVide(cible, { ...m, densite, grille, niveau });
        el?.setAttribute('role', 'alert');
        if (el) el.dataset.codeErreur = m.code;   // diagnostic, jamais affiché
        // La base du PC était arrêtée : la page repart d'elle-même quand elle revient.
        if (el && ctx.onRetry && /^(DB_UNAVAILABLE|BASE_INDISPONIBLE)$/.test(err?.data?.code || '')) window.MH.charger('assets/js/base-revenue.js').then(() => window.MH.quandLaBaseRevient(el, ctx.onRetry), () => {});
        return el;
    };

    /* ── Le premier contenu UTILE ────────────────────────────
     *
     * `load` ne dit rien de ce qu'on attendait. Il se déclenche quand la
     * dernière image décorative est arrivée, et il s'est déjà déclenché
     * sur une page qui n'affiche qu'un squelette. Entre les deux, il y a
     * le seul instant qui compte : celui où la page montre ENFIN ce
     * qu'on est venu voir — les 495 cartes de la bibliothèque, la
     * première planche du chapitre, les résultats de la recherche.
     *
     * Aucune mesure automatique ne sait lequel c'est. `largest-
     * contentful-paint` désigne le plus GROS élément peint, pas le plus
     * utile : sur l'accueil, c'est la couverture de l'étagère, qui
     * arrive avant la liste des chapitres. C'est donc la page qui le
     * déclare, en une ligne, à l'endroit exact où son contenu est posé.
     *
     * Deux précautions tirées de cette semaine. D'abord le PREMIER appel
     * gagne : une page qui se re-rend trois fois ne doit pas écraser sa
     * mesure par la dernière. Ensuite on mesure avec `performance.now()`
     * DANS la page — les temps de navigation relevés depuis l'extérieur
     * se sont montrés faux d'un facteur mille (2 376 ms annoncés pour un
     * aller-retour de 3 ms).
     *
     * Le relevé va dans le diagnostic copiable des réglages : un « c'est
     * lent chez moi » accompagné de dix chiffres se répare, pas l'autre.
     */
    const CLE_CONTENU = 'mesuresContenu';
    let contenuDeja = null;

    window.MH.contenuPret = function (quoi) {
        if (contenuDeja) return contenuDeja;            // le premier appel gagne
        let ms;
        try { ms = Math.round(performance.now()); } catch (e) { return null; }
        contenuDeja = { page: String(quoi || document.title || '?'), ms, le: Date.now() };
        // Visible aussi dans l'onglet Performance du navigateur.
        try { performance.measure('inko:contenu-utile:' + contenuDeja.page, { start: 0, end: performance.now() }); }
        catch (e) { /* API absente ou refusée : la mesure vit quand même */ }
        try {
            const l = JSON.parse(localStorage.getItem(CLE_CONTENU) || '[]');
            l.push(contenuDeja);
            localStorage.setItem(CLE_CONTENU, JSON.stringify(l.slice(-20)));
        } catch (e) { /* stockage refusé : on ne perd qu'un historique */ }
        window.INKO_NATIF?.leverScene?.();   // la scène de démarrage du téléphone attendait
        return contenuDeja;
    };

    /** Les vingt derniers relevés, du plus ancien au plus récent. */
    window.MH.mesuresContenu = function () {
        try { return JSON.parse(localStorage.getItem(CLE_CONTENU) || '[]'); }
        catch (e) { return []; }
    };

    /* ── P1.6 : squelettes AUX DIMENSIONS FINALES ────────────
     * Un tourniquet centré occupe une hauteur qui n'est pas celle du contenu :
     * à l'arrivée des données, tout saute. Le squelette occupe la place exacte
     * de ce qui va s'afficher, donc rien ne bouge — et il annonce en même
     * temps la FORME du résultat, ce qu'un tourniquet ne fait pas.
     *
     * Le squelette de carte reprend les CLASSES de la vraie carte plutôt que
     * de recopier ses dimensions. Un premier essai les recopiait : il rendait
     * 197 px là où la carte en fait 252 — un décalage de 55 px par rangée,
     * c'est-à-dire précisément le saut qu'il devait supprimer. Et le chiffre
     * aurait dérivé au premier changement de la carte, en silence.
     *
     * En héritant de `.manga-card`, il suit tout ce qui la définit : le
     * rapport 2:3 au doigt et 3:4 à la souris, le rembourrage du bloc
     * d'information, la hauteur figée de deux lignes de titre. Modifier la
     * carte modifie le squelette.
     *
     * Reste un écart irréductible : la ligne de métadonnées passe sur une ou
     * deux lignes selon le titre. Les VRAIES cartes diffèrent déjà entre elles
     * sur ce point — aucun squelette fixe ne peut coller aux deux.
     */
    window.MH.squelette = function (cible, { n = 12, type = 'carte' } = {}) {
        const el = typeof cible === 'string' ? document.getElementById(cible) : cible;
        if (!el) return null;
        // `rayon` : la carte d'une étagère d'accueil, qui n'est pas une
        // `.manga-card`. Comme les deux autres, elle reprend les CLASSES de
        // la vraie carte pour hériter de son rapport et de sa hauteur de
        // titre : recopier ces valeurs les laisserait dériver.
        const unite = type === 'rayon'
            ? '<div class="shelf-card shelf-card--skel mh-sq" aria-hidden="true">'
              + '<div class="shelf-cover skeleton"></div>'
              // Deux lignes de titre ET la ligne de méta : la vraie carte les
              // porte, et un squelette plus court rend 240 px là où le rayon
              // en fait 308 — le saut revient, en plus petit.
              + '<div class="shelf-name"><span class="skeleton mh-sq-t1"></span>'
              + '<span class="skeleton mh-sq-t2"></span></div>'
              + '<div class="shelf-meta"><span class="skeleton mh-sq-t2"></span></div></div>'
            : type === 'bloc' ? '<div class="mh-sq skeleton mh-sq-bloc" aria-hidden="true"></div>'
            : type === 'rang' ? '<div class="mh-sq mh-sq-rang" aria-hidden="true"><div class="skeleton mh-sq-t2"></div></div>'
            : type === 'ligne'
            ? '<div class="mh-sq mh-sq-ligne" aria-hidden="true"><div class="skeleton mh-sq-vignette"></div>'
              + '<div class="mh-sq-lignes"><div class="skeleton mh-sq-t1"></div>'
              + '<div class="skeleton mh-sq-t2"></div></div></div>'
            // Le squelette porte les MÊMES deux rangées que la carte réelle —
            // titre, faits — sinon la grille saute au remplacement.
            : '<div class="manga-card mh-sq" aria-hidden="true">'
              + '<div class="manga-card-cover skeleton"></div>'
              + '<div class="manga-card-info">'
              // `&nbsp;` dans chaque barre : sans contenu, un `span` n'a
              // aucune hauteur et la rangée s'écrase. Avec, elle prend la
              // ligne de SA rangée réelle — donc la bonne hauteur, sans
              // recopier une seule valeur de l'échelle typographique.
              + '<div class="manga-card-title"><span class="skeleton">&nbsp;</span></div>'
              + '<div class="manga-card-meta"><span class="skeleton">&nbsp;</span></div>'
              + '</div></div>';
        el.innerHTML = new Array(Math.max(1, n)).fill(unite).join('');
        // `aria-busy` plutôt qu'un texte « Chargement… » : un lecteur d'écran
        // annonce l'attente sans énumérer douze blocs vides.
        el.setAttribute('aria-busy', 'true');

        // Il faut le LEVER, sinon la grille reste annoncée « en cours de
        // chargement » pour toujours — un défaut qu'on ne voit pas à l'écran et
        // qui ne gêne que ceux qui ne le voient pas non plus.
        //
        // Le levée est automatique, et pas confiée aux appelants : chaque
        // rendu remplace le contenu du conteneur, et il suffit d'en oublier un
        // pour réintroduire le défaut. On observe donc le conteneur, et on
        // s'efface dès que ce qu'il contient n'est plus le squelette.
        if (el._mhObs) el._mhObs.disconnect();
        if (window.MutationObserver) {
            el._mhObs = new MutationObserver(() => {
                if (el.querySelector('.mh-sq')) return;      // encore le squelette
                el.removeAttribute('aria-busy');
                el._mhObs.disconnect();
                el._mhObs = null;
            });
            el._mhObs.observe(el, { childList: true });
        }
        return el;
    };

    window.MH.markFavorites = async function (root) {
        if (!window.API?.isLoggedIn()) return;
        const set = await window.MH.getFavSet();
        (root || document).querySelectorAll('.card-fav-btn[data-fav]').forEach(btn => {
            if (btn.dataset.favTouched) return; // ne pas écraser une action en cours de l'utilisateur
            window.MH.setFavButtonState(btn, set.has(String(btn.dataset.fav)));
        });
    };

    // Badge "nouveaux chapitres" sur les liens Bibliothèque (header + nav mobile)
    /* ── Le réseau tombe en cours de route ───────────────────
     * Trois modules écoutaient déjà `online` — la file hors-ligne de
     * `api.js`, la synchro, la couche native. Pas un seul n'écoutait
     * `offline`, et RIEN ne le disait à l'écran : vérifié en émettant
     * l'événement dans une page de lecture, le document ne bougeait pas
     * d'un caractère.
     *
     * Ce que ça donne en vrai : on perd le réseau au milieu d'un
     * chapitre, les planches encore à charger échouent une par une, et
     * chacune affiche son propre « page introuvable ». Dix échecs
     * séparés là où il s'est passé UNE chose.
     *
     * Le bandeau dit donc la cause une fois — et surtout ce qui MARCHE
     * ENCORE, parce que c'est la seule partie actionnable. Le message
     * dépend de la page : dans un lecteur, les planches déjà reçues
     * restent lisibles ; ailleurs, la bibliothèque et les chapitres
     * téléchargés restent accessibles.
     *
     * Persistant tant que la condition dure : un bandeau de quatre
     * secondes pour un état qui dure dix minutes se serait effacé avant
     * d'avoir servi. On le ferme nous-mêmes au retour du réseau.
     *
     * Le chargement déjà hors ligne n'est pas concerné : `offline` ne se
     * déclenche qu'à la TRANSITION, et ce cas-là est traité depuis
     * longtemps par le repli des lecteurs (« Lecture hors-ligne »).
     */
    (function reseauPerdu() {
        let bandeau = null;

        // Son propre bandeau, et pas MH.bandeau : celui-là n'en garde qu'un
        // à la fois, et le premier message passager (« action impossible »…)
        // effaçait l'état hors ligne alors qu'il durait encore.
        function poser(message) {
            let el = document.getElementById('mh-hors-ligne');
            if (!el) {
                el = document.createElement('div');
                el.id = 'mh-hors-ligne';
                el.className = 'mh-hors-ligne';
                el.setAttribute('role', 'status');
                (document.body || document.documentElement).appendChild(el);
            }
            el.textContent = message;
            return { fermer: () => el.remove() };
        }

        const dansUnLecteur = () => !!document.querySelector(
            '.reader-page-img, .novel-content, #readerPagesArea');

        function surPerte() {
            if (bandeau) return;
            const message = dansUnLecteur()
                ? 'Réseau perdu. Les planches déjà chargées restent lisibles.'
                : 'Réseau perdu. Ta bibliothèque et tes chapitres téléchargés restent accessibles.';
            bandeau = poser(message);
        }

        function surRetour() {
            if (bandeau) { bandeau.fermer(); bandeau = null; }
            // Seulement si on avait prévenu : sinon, au premier chargement
            // d'une session déjà en ligne, on annoncerait un retour qui
            // n'a jamais eu lieu.
            window.MH.toast?.('Réseau revenu', 2000);
        }

        window.addEventListener('offline', surPerte);
        // Le Wi-Fi revenu ne dit pas que le PC répond : on le lui demande.
        window.addEventListener('online', async () => { if (bandeau && (window.INKO_AUTONOME || await window.API.health().then(() => true, (e) => !e.network)) && bandeau) surRetour(); });

        // HL-SILENCE : deux cas restaient muets. Une page ouverte DÉJÀ hors
        // ligne (pas de transition, donc pas d'`offline`), et le hub seul
        // injoignable — Wi-Fi présent, `navigator.onLine` vrai, mais rien au
        // bout. api.js signale l'un (`api:error` réseau) et le retour
        // (`api:retour`) ; les gestes faits entre-temps sont en file.
        // Les lecteurs ont leur propre repli au démarrage sans réseau
        // (« Lecture hors-ligne ») : ce bandeau ne s'y superpose pas.
        const pageDeLecture = /\/(chapitre|lecture)\.html$/.test(location.pathname);
        const surPanneServeur = (e) => {
            if (pageDeLecture || !e.detail || !e.detail.network || bandeau) return;
            bandeau = poser(navigator.onLine === false
                ? 'Hors ligne. Tes gestes sont gardés et seront envoyés au retour du réseau.'
                : 'Serveur injoignable. Tes gestes sont gardés et seront envoyés dès qu’il répondra.');
        };
        window.addEventListener('api:error', surPanneServeur);
        window.addEventListener('api:retour', () => { if (bandeau) surRetour(); });
        // DL-10 : la page montre ce qu'on savait la dernière fois ; dire de quand ça date.
        window.addEventListener('api:copie', (e) => {
            const el = document.getElementById('mh-hors-ligne');
            if (!el || el.firstElementChild) return;
            const quand = document.createElement('div');
            for (const t of ['Dernière mise à jour :', window.MH.relTime(/** @type {CustomEvent} */ (e).detail.le)]) {
                const s = document.createElement('span');
                s.textContent = t;
                quand.append(s, ' ');
            }
            el.append(quand);
        });
        if (navigator.onLine === false && !pageDeLecture) {
            // Ce bloc peut tourner après DOMContentLoaded (script en fin de
            // page, ou appelé depuis initPage) : ne pas attendre un événement
            // déjà passé.
            if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => surPerte());
            else surPerte();
        }
    })();

    /* ── DS-02 : jamais d'attente sans issue ────────────────────────
     * Un serveur qui accepte la connexion et ne répond pas laissait les
     * squelettes une minute au moins, sur les dix-sept pages mesurées. Au
     * bout de dix secondes on le dit, avec un bouton. Seulement si la page
     * attend encore quelque chose de VISIBLE : une lecture de fond qui
     * traîne ne regarde personne. */
    (function attenteLongue() {
        const ATTENTE = '[class*="skel"], [class*="spinner"], .loading, [aria-busy="true"]';
        const attend = () => [...document.querySelectorAll(ATTENTE)].some((e) => e.getClientRects().length);
        let bloc = null, veille = null;
        const retirer = () => { clearInterval(veille); bloc?.remove(); bloc = null; };
        window.addEventListener('api:lent', () => {
            if (bloc || !attend()) return;
            bloc = document.createElement('div');
            bloc.className = 'attente-longue'; window.MH.poserStyle('mh-attente-css', '.attente-longue{position:fixed;left:50%;top:calc(72px + var(--zone-haut));transform:translateX(-50%);z-index:var(--plan-message);display:flex;align-items:center;gap:var(--sp-3);width:max-content;max-width:calc(100vw - 24px);padding:var(--sp-3) var(--sp-4);background:var(--bg2);color:var(--text);font-size:var(--t-s);border:1px solid var(--border2);border-radius:var(--radius);box-shadow:var(--shadow-3)}');
            bloc.setAttribute('role', 'status');
            bloc.innerHTML = '<span>C’est plus long que d’habitude.</span><button type="button" class="btn btn-primary btn-sm">Réessayer</button>';
            bloc.querySelector('button').addEventListener('click', () => location.reload());
            document.body.appendChild(bloc);
            veille = setInterval(() => { if (!attend()) retirer(); }, 500);
        });
        // L'erreur a son propre écran, avec son propre bouton.
        window.addEventListener('api:retour', retirer);
    })();

    /* ── ROB-04 : un changement fait sur un autre appareil ──────────
     * Une série suivie, retirée ou lue depuis le téléphone n'apparaissait
     * sur l'ordinateur qu'après un rechargement manuel — rien ne le disait.
     *
     * Le journal du compte (`events`) dit déjà ce qui s'est passé. On note
     * le dernier événement connu quand l'onglet passe en arrière-plan ; au
     * retour (après 30 s au moins), un événement plus récent ne peut venir
     * que d'AILLEURS : cet onglet ne faisait rien pendant ce temps.
     *
     * La page peut s'actualiser elle-même (la bibliothèque le fait) en
     * annulant l'événement `inko:changements-ailleurs` ; sinon, un bandeau
     * propose de recharger. Rien dans les lecteurs : on ne coupe pas une
     * lecture pour ça. Une seule requête, et seulement au retour. */
    (function changementsAilleurs() {
        const DELAI_MIN = 30000;
        const pageDeLecture = /\/(chapitre|lecture|localreader)\.html$/.test(location.pathname);
        let connu = null, cacheLe = 0;
        const connecte = () => !!window.API?.isLoggedIn?.();
        async function dernier() {
            const l = await window.API.me.events(1);
            return Array.isArray(l) && l[0] ? String(l[0].id) : '';
        }
        /** Aussi appelé par synchro.js, quand le PC a apporté du neuf au téléphone. */
        window.MH.changementsAilleurs = () => {
            const ev = new CustomEvent('inko:changements-ailleurs', { cancelable: true });
            window.dispatchEvent(ev);
            if (ev.defaultPrevented || pageDeLecture) return;
            window.MH.bandeau?.('Des changements ont été faits sur un autre appareil.',
                { action: 'Recharger', onAction: () => location.reload(), duree: 15000 });
        };
        document.addEventListener('visibilitychange', async () => {
            if (!connecte()) return;
            if (document.visibilityState === 'hidden') {
                cacheLe = Date.now();
                try { connu = await dernier(); } catch (e) { connu = null; }
                return;
            }
            if (connu == null || !cacheLe || Date.now() - cacheLe < DELAI_MIN) return;
            let id;
            try { id = await dernier(); } catch (e) { return; }
            if (!id || id === connu) return;
            connu = id;
            window.MH.changementsAilleurs();
        });
    })();

    window.MH.updateLibBadge = function () {
        let n = 0; try { n = +localStorage.getItem('inko_lib_newcount') || 0; } catch (e) { window.MH?.err?.('global.js', e); }
        document.querySelectorAll('#navLibBadge, #navLibBadgeM').forEach(b => {
            if (n > 0) { b.textContent = n > 99 ? '99+' : String(n); b.hidden = false; }
            else { b.hidden = true; }
            // Un nombre collé sur « Bibliothèque » s'annonce « Bibliothèque 5 ».
            // Cinq quoi ? On le dit sur le LIEN, et on tait la pastille.
            b.setAttribute('aria-hidden', 'true');
            const lien = b.closest('a');
            if (lien) {
                // Un texte caché, pas un `aria-label` : il remplacerait le nom
                // visible, et « cliquer sur Bibliothèque 5 » à la voix ne
                // trouverait plus le lien (WCAG 2.5.3).
                let dit = lien.querySelector('.nav-badge-dit');
                if (!dit) { dit = document.createElement('span'); dit.className = 'sr-only nav-badge-dit'; lien.appendChild(dit); }
                dit.textContent = n > 0 ? ` — ${n} série${n > 1 ? 's' : ''} avec des chapitres non lus` : '';
            }
        });
    };

    /* ── DS-10 : la réserve sous la barre d'onglets suit sa hauteur réelle ──
     *
     * Tout ce qui s'ancre au-dessus d'elle la suit : elle grandit en grand texte
     * et en langue plus longue. Mesurée sans l'encoche, que chaque règle ajoute par
     * env() — et republiée à chaque changement. Retirée quand la barre est masquée.
     */
    // Grand texte d'Android : il grossit après les feuilles de style. Six mots coupés se lisent moins bien que six mots un peu plus petits.
    function ajusterOnglets(nav) {
        const mesurer = () => Math.min(1, ...[...nav.querySelectorAll('.mnav-label')].map((l) => (l.scrollWidth > l.clientWidth ? (l.clientWidth - 1) / l.scrollWidth : 1)));
        nav.style.removeProperty('--onglets-part'); nav.classList.remove('serree'); let part = mesurer(); if (part < 1) { nav.classList.add('serree'); part = mesurer(); }   // d'abord, « Plus » cède de la place à « Bibliothèque »
        if (part > 0 && part < 1) nav.style.setProperty('--onglets-part', Math.max(.7, part).toFixed(3));
    }
    /** MOB-34 : le titre rapetisse un peu pour tenir ; au-delà, coquille.css le met sur deux lignes. */ function ajusterTitre(t) { if (!t) return; t.style.removeProperty('--titre-part'); t.classList.add('une-ligne'); const p = t.clientWidth / t.scrollWidth; if (p < 1) t.style.setProperty('--titre-part', Math.max(.8, p - .01).toFixed(3)); t.classList.toggle('une-ligne', p > .8); }
    function reserverHauteurBarre(nav) {
        const racine = document.documentElement;
        const mesurer = () => {
            ajusterOnglets(nav); const s = getComputedStyle(nav), h = nav.offsetHeight - (parseFloat(s.paddingBottom) || 0);
            if (h > 0 && s.display !== 'none') racine.style.setProperty('--mh-barre-onglets', Math.ceil(h) + 'px');
            else racine.style.removeProperty('--mh-barre-onglets');
        };
        mesurer(); document.fonts?.ready?.then(mesurer);   // la police de secours est plus large
        if ('ResizeObserver' in window) new ResizeObserver(mesurer).observe(nav);
        window.addEventListener('resize', mesurer, { passive: true });
    }

    /* ── Navigation mobile (barre du bas, sous 840 px) ─────────────
       Le header masque sa nav sous 840 px : cette barre app-like
       prend le relais. Masquée pendant la lecture (immersion). */
    function renderMobileNav(activePage) {
        if (activePage === 'chapitre') return;            // lecture : plein écran
        if (document.getElementById('inkoMobileNav')) return;
        const dessin = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
        const I = {
            home:   '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V12h6v10"/>',
            book:   '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/>',
            lib:    '<path d="m16 6 4 14"/><path d="M12 6v14"/><path d="M8 8v12"/><path d="M4 4v16"/>',
            search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
            user:   '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
            menu:   '<line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/>',
        };
        const item = (href, id, label, svg, extra = '') =>
            `<a href="${href}" class="mnav-item ${activePage === id ? 'active' : ''}" aria-label="${label}">
                <span class="mnav-icon">${dessin(svg)}${extra}</span><span class="mnav-label">${label}</span>
            </a>`;
        const nav = document.createElement('nav');
        nav.id = 'inkoMobileNav';
        nav.className = 'mobile-nav';
        // Meme raison que le <nav> de l'en-tete : deux reperes « navigation »
        // sans nom sont deux reperes qu'on ne peut pas distinguer.
        nav.setAttribute('aria-label', 'Navigation du bas');
        // Audit NAV1/M2 : « Plus » = déclencheur tactile de la palette de
        // commandes — sans lui, Journal, Sources, Statistiques et Collections
        // étaient injoignables sur mobile/tablette (la palette n'était
        // accessible que par Ctrl/Cmd+K, inexistant au toucher).
        nav.innerHTML =
            item('accueil.html', 'accueil', 'Accueil', I.home) +
            item('catalogue.html', 'catalogue', 'Catalogue', I.book) +
            item('bibliotheque.html', 'bibliotheque', 'Bibliothèque', I.lib,
                 '<span class="nav-badge" id="navLibBadgeM" hidden></span>') +
            item('recherche.html', 'recherche', 'Recherche', I.search) +
            item('profil.html', 'profil', 'Profil', I.user) +
            `<button type="button" class="mnav-item" id="mnavMore" aria-label="Plus de sections" aria-haspopup="dialog">
                <span class="mnav-icon">${dessin(I.menu)}</span><span class="mnav-label">Plus</span>
            </button>`;
        document.body.appendChild(nav);
        nav.querySelector('#mnavMore')?.addEventListener('click', () => window.MH.openCommandPalette());
        reserverHauteurBarre(nav);

        // IX.7 : un appui sur l'onglet DÉJÀ actif remonte en haut de liste,
        // puis recharge au second appui. C'est le comportement attendu sur
        // Android, et son absence est sensible : le seul moyen de remonter une
        // liste de 268 cartes était de la faire défiler à l'envers.
        //
        // Sans cette interception, le lien recharge la page — donc un aller
        // simple vers le haut, mais au prix de tout retélécharger, et en
        // perdant filtres et position. Remonter d'abord, recharger seulement si
        // on insiste, c'est distinguer les deux intentions.
        nav.querySelector('.mnav-item.active')?.addEventListener('click', (e) => {
            const dejaEnHaut = (window.scrollY || document.documentElement.scrollTop || 0) < 4;
            if (dejaEnHaut) return;                 // second appui : on laisse recharger
            e.preventDefault();
            window.scrollTo({ top: 0, behavior: 'smooth' });
        });
    }

    // ── Vérification des nouveaux chapitres ──
    // Interroge toutes les œuvres suivies, met à jour le badge et notifie.
    // { force } ignore le throttle ; { silent } supprime les toasts.
    let _checkInFlight = false;
    window.MH.checkUpdates = async function ({ force = false, silent = false } = {}) {
        if (!window.API?.isLoggedIn()) { if (!silent) MH.toast('Connecte-toi pour suivre tes séries'); return null; }
        if (_checkInFlight) return null;
        _checkInFlight = true;
        setRefreshSpinning(true);
        // Retour immédiat au clic manuel : le scan peut durer (toutes les sources).
        if (!silent && force) MH.toast('Recherche de nouveaux chapitres…');
        try {
            const lang = window.Storage?.getPref('readingLang') || 'fr,en';
            const data = await API.me.scanUpdates({ lang, force }, ({ faits, total }) => {
                window.dispatchEvent(new CustomEvent('updates:progress', { detail: { faits, total } }));
                document.querySelectorAll('#btnRefresh').forEach(b => {
                    b.title = total ? `Vérification des nouveaux chapitres : ${faits} / ${total}` : 'Vérification en cours…';
                    b.dataset.progress = total ? String(Math.round(faits / total * 100)) : '';
                    b.style.setProperty('--refresh-pct-n', total ? String(faits / total) : '0');
                });
            });
            const ups = data.updates || [];
            const newCount = ups.filter(u => u.unreadCount > 0).length;
            const fresh    = ups.filter(u => u.hasNew);
            try {
                localStorage.setItem('inko_lib_newcount', String(newCount));
                localStorage.setItem('inko_lib_lastcheck', String(Date.now()));
            } catch (e) { window.MH?.err?.('global.js', e); }
            window.MH.updateLibBadge();
            try { window.dispatchEvent(new CustomEvent('updates:checked', { detail: data })); } catch (e) { window.MH?.err?.('global.js', e); }
            if (!silent) {
                const echecs = (data.failures || []).length;
                if (echecs && force) {
                    setTimeout(() => MH.toast(`${echecs} série${echecs > 1 ? 's' : ''} n’ont pas pu être vérifiée${echecs > 1 ? 's' : ''} (source indisponible) — détail dans Bibliothèque › Mises à jour`), 2600);
                }
                if (fresh.length) {
                    const names = fresh.slice(0, 2).map(u => u.title).filter(Boolean).join(', ');
                    MH.toast(`Nouveaux chapitres : ${names}${fresh.length > 2 ? ` (+${fresh.length - 2})` : ''}`);
                } else if (force && newCount > 0) {   // d'elle-même, le badge suffit
                    MH.toast(`${newCount} série(s) avec des chapitres non lus`);
                } else if (force) {
                    // BUG-13 : le serveur garde 15 min entre deux scans complets
                    // et rend alors le DERNIER résultat connu (`frais: false`).
                    // Annoncer « Tout est à jour ✓ » serait faux : rien n'a été
                    // vérifié à l'instant. On dit ce qui s'est réellement passé.
                    if (data && data.frais === false) {
                        const min = Math.ceil((data.prochainScanDansMs || 0) / 60000);
                        MH.toast(`Déjà vérifié récemment — nouvelle recherche possible dans ${min} min`);
                    } else {
                        MH.toast('Tout est à jour');
                    }
                }
            }
            return data;
        } catch (e) {
            if (!silent && force) {
                // Message clair selon la cause réelle (le scan est long par nature)
                const msg = e.network || /délai|too long|met trop de temps/i.test(e.message || '')
                    ? 'Certaines sources sont lentes — réessaie dans un moment.'
                    : 'Actualisation impossible : ' + (e.message || 'erreur');
                MH.toast(msg);
            }
            return null;
        } finally {
            _checkInFlight = false;
            setRefreshSpinning(false);
        }
    };

    function setRefreshSpinning(on) {
        document.querySelectorAll('#btnRefresh').forEach(b => {
            b.classList.toggle('spinning', on);
            b.disabled = on;
            // `disabled` + une animation ne disent RIEN à un lecteur d'écran :
            // le bouton devient injoignable, sans qu'on sache pourquoi. Le scan
            // peut durer plusieurs dizaines de secondes (toutes les sources).
            b.setAttribute('aria-busy', String(on));
            if (on) b.setAttribute('aria-label', 'Vérifier : recherche de nouveaux chapitres en cours…');
            else majTitreRefresh();
        });
    }

    /**
     * Le bouton dit QUAND il a cherché pour la dernière fois.
     *
     * `inko_lib_lastcheck` était écrit à chaque scan et n'était jamais relu
     * pour l'affichage. On appuyait donc sans savoir si le dernier passage
     * datait de deux minutes ou de trois jours — et comme le serveur garde
     * quinze minutes entre deux scans complets, appuyer trop tôt ne fait rien
     * de visible. Le bouton portait alors toute la faute.
     */
    function majTitreRefresh() {
        let quand = 0;
        try { quand = +localStorage.getItem('inko_lib_lastcheck') || 0; } catch (e) { quand = 0; }
        const base = 'Vérifier les nouveaux chapitres de mes séries';   // UX-02 : vérifier = chapitres
        const texte = quand
            ? `${base} — dernière recherche ${window.MH.relTime(new Date(quand).toISOString())}`
            : `${base} — jamais recherché`;
        document.querySelectorAll('#btnRefresh').forEach(b => {
            b.title = texte;
            b.setAttribute('aria-label', texte);
        });
    }
    window.MH.majTitreRefresh = majTitreRefresh;

    // Au lancement : une fois par session, en silence.
    async function launchUpdateCheck() {
        try { if (sessionStorage.getItem('inko_launch_checked')) return; } catch (e) { window.MH?.err?.('global.js', e); }
        if (!window.API?.isLoggedIn()) return;
        try { sessionStorage.setItem('inko_launch_checked', '1'); } catch (e) { window.MH?.err?.('global.js', e); }
        window.MH.checkUpdates({ silent: false });
    }

    /* ── Comptes connectés (AniList) ───────────────
       Composant unifié, partagé par profil et paramètres. */
    function ensureAniList() {
        return new Promise((resolve) => {
            if (window.AniList) return resolve();
            const s = document.createElement('script');
            s.src = '/assets/js/anilist.js'; s.defer = true;
            s.onload = () => resolve(); s.onerror = () => resolve();
            document.body.appendChild(s);
        });
    }

    // Cartes des comptes connectés : profil et paramètres seulement.
    window.MH.renderConnections = async function (el, opts) {
        if (!el) return;
        await Promise.all([ensureAniList(), MH.charger('assets/js/connexions.js')]);
        return window.MH.renderConnections(el, opts);
    };

    /* ── Reprendre la lecture (bouton « Continuer » du header) ── */
    let _lastReadPromise = null;
    window.MH.lastReadTarget = function () {
        if (_lastReadPromise) return _lastReadPromise;
        _lastReadPromise = (async () => {
            if (!window.API?.isLoggedIn?.()) return null;
            try {
                const progress = await API.me.progress();
                // BUG-11 : sans source, `readerHref` retombait sur la source
                // COURANTE — et c'est elle qui décide du LECTEUR. Un roman
                // Gutenberg repris depuis une session ouverte sur WeebCentral
                // ouvrait donc le lecteur d'images :
                //   501 /api/sources/gutenberg/chapters/2701%3Afull/pages
                // Relevé depuis `parametres`, `notifications` et `import` : ce
                // bouton est dans l'en-tête commun, le défaut était global.
                //
                // On saute les entrées sans source plutôt que d'en inventer
                // une. Reprendre la lecture précédente est plus utile que
                // d'ouvrir la mauvaise ; aucune entrée exploitable = bouton
                // masqué, ce que `refreshContinueButton` fait déjà.
                const entries = Object.entries(progress)
                    .map(([id, p]) => ({ mangaId: id, ...p }))
                    .filter(e => e.chapterId && e.source)
                    .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
                if (!entries.length) return null;
                const e = entries[0];
                return { href: window.MH.readerHref(e.mangaId, e.chapterId, e.source), mangaId: e.mangaId };
            } catch (err) { return null; }
        })();
        return _lastReadPromise;
    };
    window.MH.refreshContinueButton = async function () {
        const btn = document.getElementById('btnContinue');
        if (!btn) return;
        const last = await window.MH.lastReadTarget();
        btn.hidden = !last;
        // Retenu pour la page suivante : le bouton y est dès l'affichage, et ne
        // pousse plus ceux du dessous en arrivant.
        try { localStorage.setItem('inko_a_reprendre', last ? '1' : ''); } catch (e) { window.MH.err('global.js:reprendre', e); }
        if (last) btn.title = 'Reprendre ma dernière lecture (clic droit : choisir)';
    };

    // ── Ajout à une liste depuis une carte (audit AMEL-39) ───
    // L'ajout n'était possible que depuis la fiche série : constituer une liste
    // en parcourant le catalogue demandait d'ouvrir chaque titre puis de
    // revenir. Le geste est délégué ICI (et non dans catalogue.js) pour que
    // n'importe quelle page affichant des cartes en bénéficie sans y penser.
    document.addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-addlist]');
        if (!btn) return;
        e.preventDefault(); e.stopPropagation();
        if (!window.API?.isLoggedIn?.()) { MH.toast('Connecte-toi pour utiliser les listes'); return; }

        try { await MH.charger('assets/js/ajout-liste.js'); }
        catch (err) { MH.toast('Listes indisponibles hors ligne'); return; }
        window.MH.ajouterAListe(btn.dataset);
    });

    // ── Choix parmi les lectures récentes (audit AMEL-30) ────
    // Les entrées sont enrichies en parallèle avec leur titre : un menu qui
    // n'afficherait que des identifiants n'aiderait pas à choisir.
    function fermerMenuReprise() { document.getElementById('mhContinueMenu')?.remove(); }

    // Un menu ouvert au clavier (Maj+F10, touche Menu : Chromium émet alors
    // `contextmenu` sur l'élément qui a le focus) doit se parcourir au clavier.
    // Celui de la reprise s'ouvrait bien, mais laissait le focus sur le bouton :
    // ajouté en fin de <body>, il n'était atteint par Tab qu'après TOUT le
    // reste de la page, sans flèches malgré son `role="menu"`, et Échap
    // perdait le focus au lieu de le rendre au bouton.
    //
    // DS-05 : le même clavier pour TOUS les menus — déroulants de la fiche,
    // « ⋯ » du lecteur, pastilles du profil, menu contextuel des cartes.
    // Chacun tenait Échap à sa façon, aucun les flèches. Ici :
    //   ↓ ↑ Début Fin   d'une entrée à l'autre (en boucle, sans les entrées
    //                   masquées ou désactivées) ;
    //   une lettre      la prochaine entrée qui commence par elle ;
    //   Échap           ferme et rend le focus à l'ouvrant ;
    //   Tab             ferme (un menu n'est pas un arrêt de tabulation).
    // Appelable à chaque ouverture : un menu qui reste dans la page n'empile
    // pas ses écouteurs, il change seulement d'ouvrant et de fermeture.
    window.MH.menuClavier = function (menu, declencheur, fermer, { focus = true } = {}) {
        if (!menu) return;
        menu._mhMenu = { declencheur, fermer };
        if (!menu.hasAttribute('role')) menu.setAttribute('role', 'menu');
        const items = () => [...menu.querySelectorAll('[role^="menuitem"]')]
            // Masquée par `hidden` ou par la feuille de style (entrée « téléphone » au bureau).
            .filter((el) => !el.disabled && !el.closest('[hidden]') && getComputedStyle(el).display !== 'none');
        const aller = (i) => { const l = items(); if (l.length) l[(i + l.length) % l.length].focus(); };
        if (!menu._mhClavier) {
            menu._mhClavier = true;
            menu.addEventListener('keydown', (e) => {
                const { declencheur: d, fermer: f } = menu._mhMenu;
                // Les raccourcis de la page (lecteur : « a », flèches…) ne
                // doivent pas agir pendant qu'on choisit dans le menu.
                if (e.key !== 'Tab' && (e.key.startsWith('Arrow') || e.key.length === 1
                    || ['Home', 'End', 'PageUp', 'PageDown'].includes(e.key))) e.stopPropagation();
                const l = items(), i = l.indexOf(/** @type {HTMLElement} */ (document.activeElement));
                const rendre = () => { f?.(); if (d && d.isConnected) d.focus(); };
                if (e.key === 'ArrowDown') { e.preventDefault(); aller(i + 1); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); aller(i < 0 ? -1 : i - 1); }
                else if (e.key === 'Home' || e.key === 'PageUp') { e.preventDefault(); aller(0); }
                else if (e.key === 'End' || e.key === 'PageDown') { e.preventDefault(); aller(-1); }
                else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); rendre(); }
                else if (e.key === 'Tab') rendre();
                else if (e.key.length === 1 && /\S/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
                    // Le premier mot qui commence par la lettre, après l'entrée
                    // courante : « S » deux fois passe de « Synchroniser » à
                    // « Supprimer ». Les icônes en tête ne comptent pas.
                    // « e » trouve aussi « Épingler ».
                    const plat = (t) => t.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('fr');
                    const lettre = plat(e.key);
                    const debut = (el) => plat((el.textContent || '').replace(/^[^\p{L}\p{N}]+/u, '').trim());
                    for (let k = 1; k <= l.length; k++) {
                        const el = l[(i + k + l.length) % l.length];
                        if (debut(el).startsWith(lettre)) { e.preventDefault(); el.focus(); break; }
                    }
                }
            });
        }
        if (focus) aller(0);
    };

    // ARC-01 : le menu lui-même est dans menu-reprise.js.
    async function ouvrirMenuReprise(btn) {
        try { await MH.charger('assets/js/menu-reprise.js'); }
        catch (e) { MH.toast('Lectures récentes indisponibles'); return; }
        return window.MH.ouvrirMenuReprise(btn);
    }

    /* ── Navigation principale (UXD-21) ───────────────────────
       Dès 840 px, coquille.css en fait une barre latérale : chaque
       page y a son icône et son mot. Les commandes (reprendre, vérifier…) y
       descendent aussi, ce qui laisse trois icônes en haut. Les lecteurs
       gardent la rangée de mots et leurs commandes dans l'en-tête. */
    const aReprendre = () => { try { return !!localStorage.getItem('inko_a_reprendre'); } catch (e) { return false; } };
    const outilsHTML = (classe) => {
        const mot = (icone, texte) => window.MH.icon(icone, 18) + (classe ? '' : `<span class="rail-mot">${texte}</span>`);
        return `<button type="button" class="${classe}" id="btnContinue" title="Reprendre ma dernière lecture" aria-haspopup="menu" aria-keyshortcuts="Shift+F10"${aReprendre() ? '' : ' hidden'}>${mot('play', 'Reprendre')}</button>
            <button type="button" class="${classe}" id="btnRefresh" title="Vérifier les nouveaux chapitres de mes séries" aria-label="Vérifier les nouveaux chapitres de mes séries">${mot('refresh', 'Vérifier')}</button>
            <button type="button" class="${classe}" id="btnIncognito" title="Lecture privée : rien n’est noté dans l’historique">${mot('incognito', 'Lecture privée')}</button>`;
    };
    const navigationHTML = (page) => {
        const lecteur = page === 'chapitre';
        // Une page qui a sa propre entrée l'allume, même si elle appartient à
        // l'onglet d'une autre au téléphone (Téléchargements, sous Bibliothèque).
        if (DANS_LA_BARRE.includes(nomPage())) page = nomPage();
        // Une page sans entrée (l'aide, l'historique) allume celle dont elle
        // dépend, la plus proche dans son chemin.
        else if (!ENTREES.includes(page)) page = ascendants(nomPage()).reverse().find((n) => n !== 'accueil' && ENTREES.includes(n)) || page;
        const lien = (id, mot, icone, { cle = '', actif = page === id, plus = '', attr = '' } = {}) =>
            `<a href="${id}.html" class="${actif ? 'active' : ''}"${actif ? ` aria-current="${id === nomPage() ? 'page' : 'true'}"` : ''}${attr}>${lecteur ? '' : window.MH.icon(icone, 18)}<span class="rail-mot"${cle ? ` data-i18n="nav.${cle}"` : ''}>${mot}</span>${plus}</a>`;
        const hasard = lien('catalogue', 'Aléatoire', 'dice', { cle: 'random', actif: false, attr: ' id="navRandom" role="button"' });
        return lien('accueil', 'Accueil', 'home', { cle: 'home' })
            + lien('catalogue', 'Catalogue', 'catalogue', { cle: 'catalog', actif: ['catalogue', 'serie', 'chapitre'].includes(page) })
            + lien('bibliotheque', 'Bibliothèque', 'book', { cle: 'library', plus: '<span class="nav-badge" id="navLibBadge" hidden></span>' })
            + lien('notes', 'Journal', 'bookmark')
            + (lecteur ? hasard : lien('collections', 'Mes listes', 'folder') + lien('downloads', 'Téléchargements', 'download') + lien('stats', 'Statistiques', 'chart'))
            + lien('sources', 'Sources', 'puzzle', { cle: 'sources' })
            + (lecteur ? '' : `<div class="rail-outils" role="group" aria-label="Commandes">${outilsHTML('')}${hasard}</div>
            <div class="rail-bas">${lien('parametres', 'Paramètres', 'gear')}
            <button type="button" id="railBascule">${window.MH.icon('volet', 18)}<span class="rail-mot"></span></button></div>`);
    };
    function majRail() {
        const b = document.getElementById('railBascule');
        if (!b) return;
        const replie = document.documentElement.dataset.rail === 'replie';
        b.querySelector('.rail-mot').textContent = replie ? 'Déplier' : 'Replier';
        b.setAttribute('aria-expanded', String(!replie));
    }

    /* ── Header HTML ─────────────────────────────────────── */
    const headerHTML = (activePage) => {
        const u = window.API?.user;
        // Mode local : plus de connexion/déconnexion — juste le profil.
        const userBlock = u ? `
          <a href="profil.html" class="header-user" title="${esc(u.username)}">
            <div class="header-avatar">${u.photo
                // CPT-14 : la photo importée ; la lettre revient si elle ne charge pas.
                ? `<img src="${esc(window.API.auth.photoDe(u.photo))}" alt="" data-repli="lettre" data-repli-lettre="${esc(u.avatar || u.username[0].toUpperCase())}">`
                : esc(u.avatar || u.username[0].toUpperCase())}</div>
            <div class="user-label">${esc(u.username)}<span class="user-sublabel">Ma bibliothèque</span></div>
          </a>` : '';

        // Cloche de notifications (connecté) + accès admin (role admin)
        const bell = u ? `
          <div class="notif-wrap">
            <button class="header-icon-btn" id="btnNotif" title="Notifications" aria-haspopup="true" aria-expanded="false" aria-controls="notifDropdown">${window.MH.icon('bell', 18)}<span id="notifBadge" hidden></span></button>
            <div id="notifDropdown" role="group" aria-label="Notifications" hidden></div>
          </div>` : '';
        // L'administration vivra dans une app dédiée (Inko Admin) — pas de
        // page admin dans l'app de lecture.
        const adminBtn = '';

        return `
        <header class="site-header" data-tauri-drag-region>
          <a href="accueil.html" class="header-logo">
            <img src="/assets/img/icon.svg" alt="Inko" class="logo-icon">
            <span class="logo-text">Inko</span>
          </a>
          <!-- Nomme : une page porte plusieurs reperes de navigation — celui-ci,
               la barre du telephone, et jusqu'a quatre dans la colonne du profil.
               Sans nom, un lecteur d'ecran les annonce tous « navigation », et la
               navigation par reperes ne sert plus a rien : on ne peut pas choisir
               ou aller. -->
          <nav class="header-nav" aria-label="Navigation principale">${navigationHTML(activePage)}
          </nav>
          <div class="header-search">
            <span class="header-search-icon">${window.MH.icon('search', 14)}</span>
            <input type="text" enterkeyhint="search" id="headerSearch" placeholder="Rechercher un manga…" data-i18n-ph="nav.search_ph" autocomplete="off">
            <div class="search-dropdown" id="searchDropdown"></div>
          </div>
          <div class="header-actions">
            ${activePage === 'chapitre' ? outilsHTML('header-icon-btn') : ''}
            <button class="header-icon-btn" id="btnMusic" title="Musique"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="18" height="18"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg></button>
            ${bell}
            ${adminBtn}
            ${userBlock}
          </div>
        </header>`;
    };

    /* ── Footer HTML ─────────────────────────────────────── */
    const footerHTML = `
    <footer class="site-footer">
      <!-- UXD-45 : une application, pas un site. Quatre colonnes de liens
           faisaient mille pixels de haut au téléphone, sous chaque page ; il
           reste une rangée. La page « Aide » mène au signalement d'un bug
           (HUB-02), et la page « Système de style » est un outil de
           développement (ARC-10) : aucune des deux n'a sa place ici. -->
      <nav class="footer-liens" aria-label="À propos d’Inko">
        <a href="import.html">Importer un fichier</a>
        <a href="aide.html">Centre d’aide</a>
        <button type="button" class="footer-lien" data-aide-raccourcis>Raccourcis clavier (?)</button>
        <a href="versions.html">Versions</a>
        <a href="reference-api.html">Référence de l’API</a>
        <a href="confidentialite.html">Confidentialité</a>
        <a href="https://github.com/Abdoulrazack1/Inko/blob/main/LICENSE" target="_blank" rel="noopener noreferrer">Licence</a>
        <a href="https://github.com/Abdoulrazack1/Inko" target="_blank" rel="noopener noreferrer">Code source</a>
      </nav>
      <!-- La liste se remplit seule (MH.choixLangue, dans i18n.js). -->
      <label class="footer-lang"><span data-i18n="common.language">Langue</span>
        <select class="footer-langue" data-langues></select></label>
    </footer>`;

    /* ── i18n : moteur complet déplacé dans assets/js/i18n.js (audit N40 v2) ──
       Traduction runtime par texte source (dictionnaire exact + motifs +
       MutationObserver) — chargé par toutes les pages, y compris celles sans
       global.js. MH.t / MH.applyI18n / MH.loadI18n / MH.setLang y sont définis. */

    /* ── Inject header & footer ──────────────────────────── */
    // ── Barre de titre custom (app desktop premium, fenêtre sans bordure OS) ──
    // Ne s'affiche QUE dans l'app Tauri (window.__TAURI__ présent). Dans le
    // navigateur, rien n'est injecté. Filet de sécurité : si l'IPC Tauri
    // n'était pas disponible, Alt+F4 ferme toujours et les bords restent
    // redimensionnables — la fenêtre ne peut pas devenir « bloquée ».
    function tauriWindow() {
        const T = window.__TAURI__;
        if (!T || !T.window) return null;
        try { return (T.window.getCurrentWindow || T.window.getCurrent)?.call(T.window) || null; }
        catch (e) { return null; }
    }
    function injectTitlebar() {
        if (!window.__TAURI__ || document.getElementById('inko-titlebar')) return;
        document.documentElement.classList.add('tauri-app');
        const bar = document.createElement('div');
        bar.id = 'inko-titlebar';
        bar.setAttribute('data-tauri-drag-region', '');
        bar.innerHTML = `
            <div class="tb-brand" data-tauri-drag-region>
                <img src="/assets/img/icon.svg" alt="" class="tb-logo" draggable="false">
                <span class="tb-title">Inko</span>
            </div>
            <div class="tb-controls">
                <button class="tb-btn" id="tbMin" title="Réduire" aria-label="Réduire">
                    <svg viewBox="0 0 12 12" width="11" height="11"><line x1="2" y1="6" x2="10" y2="6" stroke="currentColor" stroke-width="1.2"/></svg>
                </button>
                <button class="tb-btn" id="tbMax" title="Agrandir" aria-label="Agrandir">
                    <svg viewBox="0 0 12 12" width="11" height="11"><rect x="2.5" y="2.5" width="7" height="7" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>
                </button>
                <button class="tb-btn tb-close" id="tbClose" title="Fermer" aria-label="Fermer">
                    <svg viewBox="0 0 12 12" width="11" height="11"><line x1="3" y1="3" x2="9" y2="9" stroke="currentColor" stroke-width="1.3"/><line x1="9" y1="3" x2="3" y2="9" stroke="currentColor" stroke-width="1.3"/></svg>
                </button>
            </div>`;
        document.body.prepend(bar);
        const w = () => tauriWindow();
        bar.querySelector('#tbMin').onclick = () => { try { w()?.minimize(); } catch (e) { window.MH?.err?.('titlebar', e); } };
        bar.querySelector('#tbMax').onclick = () => { try { w()?.toggleMaximize(); } catch (e) { window.MH?.err?.('titlebar', e); } };
        bar.querySelector('#tbClose').onclick = () => { try { w()?.close(); } catch (e) { window.MH?.err?.('titlebar', e); } };
        // Double-clic sur la barre = agrandir/restaurer (comportement natif attendu)
        bar.addEventListener('dblclick', (e) => { if (e.target.closest('.tb-controls')) return; try { w()?.toggleMaximize(); } catch (err) { window.MH?.err?.('titlebar', err); } });
    }

    // ── Retour et fil d'Ariane (DS-11) ──────────────────────
    // Chaque page secondaire connaît sa page parente. Le bouton retour du
    // téléphone revient à la page précédente quand on vient d'Inko, sinon à
    // cette parente (et non plus toujours à l'accueil : un lien direct vers
    // « Sources » ramène aux paramètres). Sur grand écran, un fil d'Ariane
    // dit où l'on est et permet de remonter d'un cran.
    // Les racines sont les cinq onglets du bas : elles n'ont pas de retour.
    const RACINES = ['accueil', 'catalogue', 'bibliotheque', 'recherche', 'profil'];
    const TITRES = {
        accueil: 'Accueil', catalogue: 'Catalogue', bibliotheque: 'Bibliothèque', recherche: 'Recherche',
        profil: 'Profil', notes: 'Journal', sources: 'Sources', parametres: 'Paramètres',
        downloads: 'Téléchargements', import: 'Mes fichiers', collections: 'Mes listes', 'collection-detail': 'Liste',
        liste: 'Liste partagée', historique: 'Historique', tomes: 'Collection papier', calendrier: 'Calendrier des sorties', tendances: 'Tendances', parcours: 'Parcours de lecture', clubs: 'Clubs de lecture', stats: 'Statistiques', notifications: 'Notifications',
        versions: 'Quoi de neuf', systeme: 'Système de style', anilist: 'AniList', comparer: 'Comparer',
        confidentialite: 'Confidentialité', 'reference-api': 'Référence de l’API', localreader: 'Lecteur local', ecouter: 'Livre audio',
        u: 'Profil public', serie: 'Série', bienvenue: 'Bienvenue', aide: 'Centre d’aide', auteur: 'Auteur', genre: 'Genre',
    };
    const PARENTS = {
        notes: 'accueil', notifications: 'accueil', u: 'accueil',
        serie: 'catalogue', auteur: 'recherche', genre: 'catalogue', tendances: 'catalogue', parcours: 'tendances',
        downloads: 'bibliotheque', import: 'bibliotheque', collections: 'bibliotheque', clubs: 'bibliotheque', comparer: 'bibliotheque',
        suivi: 'bibliotheque', doublons: 'bibliotheque', tomes: 'bibliotheque', calendrier: 'bibliotheque', demenager: 'parametres',
        localreader: 'import', ecouter: 'import', 'collection-detail': 'collections', liste: 'collections',
        historique: 'profil', stats: 'profil', parametres: 'profil',
        sources: 'parametres', versions: 'parametres', systeme: 'parametres', anilist: 'parametres',
        confidentialite: 'parametres', 'reference-api': 'parametres', bienvenue: 'parametres', aide: 'parametres',
    };
    // Pages déjà dans l'en-tête du grand écran (pas de fil), ou qui ont le leur.
    const SANS_FIL = ['notes', 'sources', 'parametres', 'collection-detail', 'anilist', 'localreader'];
    // Les pages qui ont leur entrée dans la barre latérale du PC.
    const DANS_LA_BARRE = ['collections', 'downloads', 'stats'];
    const ENTREES = ['accueil', 'catalogue', 'serie', 'chapitre', 'bibliotheque', 'notes', 'sources', 'parametres', ...DANS_LA_BARRE];
    const nomPage = () => decodeURIComponent(location.pathname.split('/').pop() || 'index.html').replace(/\.html$/, '') || 'index';
    function ascendants(nom) {
        const out = [];
        for (let c = PARENTS[nom], n = 0; c && n < 6; c = PARENTS[c], n++) out.unshift(c);
        if (out[0] !== 'accueil' && nom !== 'accueil') out.unshift('accueil');
        return out;
    }
    // La page d'où l'on vient. Les pages imposent « no-referrer » (rien ne
    // fuit vers les sources), donc document.referrer est vide : on retient la
    // page courante dans sessionStorage, et chaque entrée de l'historique garde
    // sa précédente dans history.state, pour survivre au rechargement et aux
    // allers-retours du navigateur.
    let _prec;
    function precedente() {
        if (_prec !== undefined) return _prec;
        const ici = location.pathname + location.search;
        let st = history.state && typeof history.state === 'object' ? history.state.mhPrec : undefined;
        if (st === undefined) {
            st = null;
            try { const c = sessionStorage.getItem('mh-nav-cour'); if (c && c !== ici) st = c; } catch (e) { /* stockage fermé */ }
            try { history.replaceState(Object.assign({}, history.state, { mhPrec: st }), ''); } catch (e) { /* état refusé */ }
        }
        const retenir = () => { try { sessionStorage.setItem('mh-nav-cour', location.pathname + location.search); } catch (e) { /* stockage fermé */ } };
        retenir();
        // Au départ, l'adresse a pu changer (filtres, recherche tapée) : on
        // retient celle qu'on quitte, pour que le fil y ramène tel quel.
        window.addEventListener('pagehide', retenir);
        return (_prec = st);
    }
    // … si c'est une page d'Inko qui a du sens comme parente.
    function pagePrecedente(nom) {
        const href = precedente();
        if (!href) return null;
        const ref = decodeURIComponent(href.split('?')[0].split('/').pop() || '').replace(/\.html$/, '');
        if (!TITRES[ref] || ref === nom || ascendants(ref).includes(nom)) return null;
        return { nom: ref, href };
    }
    function cheminAriane(nom) {
        const prec = pagePrecedente(nom);
        const liens = (prec ? [...ascendants(prec.nom), prec.nom] : ascendants(nom))
            .map((n) => ({ titre: TITRES[n], href: n + '.html' }));
        if (prec) liens[liens.length - 1].href = prec.href;
        return liens;
    }
    function titreCourant(nom) {
        return (document.title.split('—').slice(1).join('—') || TITRES[nom] || 'Inko').trim();
    }
    function revenir() {
        if (window.MH.navigation.remonter?.()) return;   // une page à deux niveaux (Paramètres)
        const nom = nomPage();
        if (history.length > 1 && precedente()) history.back();
        else location.href = (PARENTS[nom] || 'accueil') + '.html';
    }
    window.MH.navigation = { parentDe: (n) => PARENTS[n] || null, chemin: cheminAriane, revenir };

    function filAriane() {
        precedente();
        const nom = nomPage();
        const main = document.getElementById('main') || document.querySelector('main');
        if (!main || !PARENTS[nom] || SANS_FIL.includes(nom) || main.querySelector('.mh-ariane')) return;
        const nav = document.createElement('nav');
        nav.className = 'mh-ariane' + (DANS_LA_BARRE.includes(nom) ? ' mh-ariane--barre' : '');
        nav.setAttribute('aria-label', 'Fil d’Ariane');
        const ol = document.createElement('ol');
        for (const l of cheminAriane(nom)) {
            const li = document.createElement('li');
            const a = document.createElement('a');
            a.href = l.href;
            a.textContent = l.titre;
            li.append(a);
            ol.append(li);
        }
        const ici = document.createElement('li');
        ici.setAttribute('aria-current', 'page');
        ol.append(ici);
        nav.append(ol);
        main.prepend(nav);
        const maj = () => { ici.textContent = titreCourant(nom); };
        maj();
        const t = document.querySelector('title');
        if (t) new MutationObserver(maj).observe(t, { childList: true, characterData: true, subtree: true });
    }

    // ── Barre d'application (téléphone) ─────────────────────
    // Sur petit écran, l'en-tête devient une barre d'app : le titre de
    // l'écran, et un bouton retour sur les écrans secondaires (une fiche, un
    // réglage…). Une page est racine par son nom, pas par l'onglet qu'elle
    // allume : « Téléchargements » allume « Bibliothèque » mais a un retour.
    function barreApp(activePage) {
        const h = document.querySelector('.site-header');
        if (!h || h.querySelector('.appbar')) return;
        const nom = nomPage();
        const racine = RACINES.includes(nom) || (nom === 'index' && RACINES.includes(activePage));
        const el = document.createElement('div');
        el.className = 'appbar' + (racine ? ' appbar--racine' : '');
        // Classe plutôt que :has() — la WebView d'Android 8 ne le connaît pas.
        if (!racine) h.classList.add('avec-retour');
        const vers = TITRES[PARENTS[nom]] || 'Accueil';
        el.innerHTML = (racine ? '' : '<button type="button" class="appbar-retour" aria-label="Retour" title="Retour (' + vers + ')">'
            + '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg></button>')
            + '<span class="appbar-titre"></span>';
        h.querySelector('.header-logo')?.after(el);
        const titre = el.querySelector('.appbar-titre');
        const maj = () => { titre.textContent = titreCourant(nom); ajusterTitre(titre); };
        maj(); if (typeof ResizeObserver === 'function') { const r = new ResizeObserver(() => requestAnimationFrame(() => ajusterTitre(titre))); r.observe(el); r.observe(titre); } else window.addEventListener('resize', maj, { passive: true });   // la police et les boutons « ⋯ » arrivent après
        // Les fiches posent leur titre après chargement (« Inko — One Piece »).
        const t = document.querySelector('title');
        if (t) new MutationObserver(maj).observe(t, { childList: true, characterData: true, subtree: true });
        el.querySelector('.appbar-retour')?.addEventListener('click', revenir);
    }

    /* ── Le bandeau du mode invité ───────────────────────────
     *
     * Ce mode a un mode de panne, et il est plus grave que le problème
     * qu'il résout : OUBLIER qu'il est actif. On lit sa propre série
     * pendant une semaine, et rien n'est enregistré — pas de reprise,
     * pas de statistiques, pas de chapitres marqués, et aucun message
     * puisque le refus est silencieux par conception.
     *
     * D'où un bandeau PERMANENT, sur chaque page, qu'on ne peut pas
     * masquer — seulement désactiver le mode. Un bandeau qu'on peut
     * fermer serait fermé le premier jour.
     *
     * Et il reste posé entre deux démarrages : si on prête son téléphone
     * et que l'autre relance l'application, le mode doit toujours être
     * là. Un mode qui s'oublie tout seul protège exactement quand on n'en
     * a plus besoin.
     */
    function bandeauInvite() {
        const actif = (() => {
            try { return window.Storage?.getPref?.('modeInvite') === true; } catch (e) { return false; }
        })();
        document.getElementById('mhBandeauInvite')?.remove();
        document.documentElement.classList.toggle('mode-invite', actif);
        if (!actif) return;
        const b = document.createElement('div');
        b.id = 'mhBandeauInvite';
        b.className = 'mh-invite';
        b.setAttribute('role', 'status');
        b.innerHTML = '<span>Mode invité : cette lecture n’est pas enregistrée.</span>'
            + '<button type="button" class="btn btn-ghost btn-sm" id="mhInviteFin">Quitter le mode invité</button>';
        document.body.prepend(b);
        b.querySelector('#mhInviteFin').addEventListener('click', () => {
            try { window.Storage?.setPref?.('modeInvite', false); } catch (e) { /* rien */ }
            bandeauInvite();
            window.MH?.toast?.('Mode invité quitté — tes lectures sont de nouveau enregistrées.');
        });
    }
    window.MH.bandeauInvite = bandeauInvite;

    /* ── PLT-14 : une liseuse est reconnue, le mode liseuse est proposé ──
     *
     * Le mode liseuse (LEC-19) existe, mais il faut savoir qu'il est dans
     * les réglages. Sur une Kobo, une Kindle, une PocketBook ou une Boox,
     * on le propose une fois, dans une barre : « Activer » ou la fermer.
     * Rien n'est changé sans ce geste, et la question n'est plus reposée
     * ensuite (pref `encre_propose`), quelle que soit la réponse.
     */
    const LISEUSES = /\b(Kobo|Kindle|Silk\/|PocketBook|BOOX|Onyx|tolino|NOOK|reMarkable|Bigme|Meebook)\b/i;
    window.MH.estLiseuse = (ua = navigator.userAgent) => LISEUSES.test(String(ua || ''));
    function proposerLiseuse() {
        const S = window.Storage;
        if (!S?.getPref || !window.MH.estLiseuse()) return;
        if (S.getPref('encre') != null || S.getPref('encre_propose') === 'oui') return;
        S.setPref('encre_propose', 'oui');
        const bar = document.createElement('div');
        bar.className = 'undo-bar liseuse-propose';
        bar.setAttribute('role', 'status');
        const texte = document.createElement('span');
        texte.className = 'undo-bar-texte';
        texte.textContent = 'Écran de liseuse reconnu : passer en mode liseuse (noir et blanc, sans animation) ?';
        const oui = document.createElement('button');
        oui.type = 'button'; oui.className = 'undo-bar-action'; oui.textContent = 'Activer';
        const non = document.createElement('button');
        non.type = 'button'; non.className = 'undo-bar-close'; non.setAttribute('aria-label', 'Non merci'); non.insertAdjacentHTML('beforeend', MH.icon('fermer', 16));
        bar.append(texte, oui, non);
        oui.addEventListener('click', () => {
            S.setPref('encre', 'oui');
            window.Theme?.applyEncre?.('oui');
            bar.remove();
            window.MH.toast('Mode liseuse activé — Réglages › Apparence pour le couper.', 4000);
        });
        non.addEventListener('click', () => bar.remove());
        document.body.appendChild(bar);
    }

    // UX-12 / DSK-09 : « Confidentialité » et « Système » chargent global.js et
    // portent l'emplacement de l'en-tête, mais n'appelaient jamais initPage :
    // pas de navigation (aucun lien du tout sur « Système ») et, dans
    // l'application Windows, aucun bouton pour fermer ou déplacer la fenêtre.
    // Une page qui ne l'a pas appelé une fois ses propres scripts passés
    // reçoit donc l'en-tête commun.
    // ROB-03 : une attente écrite dans la page (`.mh-attente`) qui dure encore
    // après 5 s n'est plus un chargement ordinaire. On le dit, plutôt que de
    // laisser croire que la page est figée.
    document.addEventListener('DOMContentLoaded', () => setTimeout(() => {
        document.querySelectorAll('.mh-attente').forEach(el => {
            if (!el.isConnected || el.querySelector('.mh-attente-lent')) return;
            const s = document.createElement('span');
            s.className = 'mh-attente-lent';
            s.textContent = ' Le serveur met du temps à répondre…';
            el.appendChild(s);
        });
    }, 5000));

    let _pageInitialisee = false;
    document.addEventListener('DOMContentLoaded', () => setTimeout(() => {
        if (_pageInitialisee) return;
        if (document.getElementById('header-slot')) window.MH.initPage('');
        else injectTitlebar();
    }, 0));

    window.MH.initPage = function (activePage) {
        _pageInitialisee = true;
        injectTitlebar();
        const headerSlot = document.getElementById('header-slot');
        const footerSlot = document.getElementById('footer-slot');
        if (headerSlot) headerSlot.outerHTML = headerHTML(activePage);
        // Dans l'application, pas de pied de page de site : une app n'a pas
        // de « mentions en bas de page » sous chaque écran.
        const dansApp = document.documentElement.classList.contains('inko-app');
        if (footerSlot && !dansApp) footerSlot.innerHTML = footerHTML;
        (window.requestIdleCallback || setTimeout)(() => window.MH.choixLangue?.());
        barreApp(activePage);
        filAriane();
        injectSkipLink();
        applyAriaLabels();
        suivreArriveeImages();
        brancherInterrupteurs();
        memoriserDefilement();
        initSearch();
        initFooterButtons();
        initHeaderButtons();
        initNotifications();
        proposerLiseuse();
        bandeauInvite();
        showConsentBanner();
        if (window.MH.lang && window.MH.lang !== 'fr') window.MH.loadI18n();  // applique la traduction si ≠ FR
        bindGlobalShortcuts();
        initBackToTop();
        renderMobileNav(activePage);
        window.MH.updateLibBadge();
        majTitreRefresh();             // le bouton dit depuis quand il n'a pas cherché
        window.MH.loadSourceTypes();   // pré-charge les types pour le routage lecteur
        // Audit AMEL-111 : astuce contextuelle a la premiere visite de cette
        // page. Differee : elle ne doit pas concurrencer le chargement, ni
        // s'afficher pendant la visite guidee (que InkoTour ecarte lui-meme).
        if (activePage) setTimeout(() => window.InkoTour?.astuce?.(document.getElementById('novelWrap') ? 'lecture' : activePage), 2200);
        window.MH.syncDisabledSources();   // audit MD1 : état des sources suivi par compte
        // Check des nouveautés au lancement (pas pendant la lecture : priorité aux pages)
        if (activePage !== 'chapitre') launchUpdateCheck();

        // Re-render header au login/logout.
        // Un seul listener conservé : initPage() peut être rappelé (re-render),
        // on retire l'ancien avant d'attacher pour éviter l'accumulation (audit DF2).
        if (window.MH._authChangeHandler) {
            window.removeEventListener('auth:change', window.MH._authChangeHandler);
        }
        window.MH._authChangeHandler = () => {
            const oldHeader = document.querySelector('.site-header');
            if (!oldHeader) return;
            const wrapper = document.createElement('div');
            wrapper.innerHTML = headerHTML(activePage);
            // La session s'ouvre souvent APRÈS les premières frappes : le champ
            // de recherche est repris tel quel, avec son texte et son curseur.
            const champ = oldHeader.querySelector('#headerSearch');
            const actif = champ && document.activeElement === champ;
            const position = actif ? [champ.selectionStart, champ.selectionEnd] : null;
            const recherche = champ?.closest('.header-search');
            const neuf = wrapper.firstElementChild;
            const place = recherche && neuf.querySelector('.header-search');
            if (place) place.replaceWith(recherche);
            oldHeader.replaceWith(neuf);
            majRail();
            if (actif && place) { champ.focus({ preventScroll: true }); champ.setSelectionRange(...position); }
            barreApp(activePage);              // l'en-tête reconstruit perdait sa barre d'app
            if (!place) initSearch();
            initNotifications();
            applyAriaLabels();                  // ré-applique les aria-label au header reconstruit (audit A2)
            _lastReadPromise = null;            // recalcule selon le nouveau compte
            window.MH.refreshContinueButton();
        };
        window.addEventListener('auth:change', window.MH._authChangeHandler);
    };

    /* ── Notifications (cloche header) ───────────────────── */
    function setNotifBadge(n) {
        const b = document.getElementById('notifBadge');
        if (!b) return;
        if (n > 0) { b.textContent = n > 99 ? '99+' : n; b.hidden = false; }
        else b.hidden = true;
        // La pastille est un nombre nu, posé sur une icône : annoncé seul, il
        // ne veut rien dire. Le compte va donc sur le BOUTON, qui est ce qu'on
        // atteint au clavier. Et `aria-hidden` sur la pastille évite qu'il
        // soit lu deux fois.
        b.setAttribute('aria-hidden', 'true');
        const bouton = document.getElementById('btnNotif');
        if (bouton) {
            const texte = n > 0
                ? `Notifications — ${n > 99 ? 'plus de 99' : n} non lue${n > 1 ? 's' : ''}`
                : 'Notifications — aucune non lue';
            bouton.title = texte;
            bouton.setAttribute('aria-label', texte);
        }
    }
    // Le panneau de la cloche est dans cloche.js, chargé à sa première ouverture.
    async function renderNotifDropdown() {
        try { await MH.charger('assets/js/cloche.js'); }
        catch (e) { MH.toast('Notifications indisponibles hors ligne'); return; }
        return window.MH.remplirCloche(setNotifBadge);
    }
    /* ── FEA-22 : dire le doublon AU MOMENT de l'ajout ──────────
     *
     * Le bandeau de la bibliothèque (doublons.js) repère après coup une même
     * œuvre suivie sur deux sources. Au moment où l'on ajoute la seconde, on
     * le dit tout de suite — sans l'empêcher : suivre deux sources peut être
     * voulu (l'une est en avance, l'autre traduit en français).
     * Même normalisation que doublons.js, sur le miroir local de la
     * bibliothèque : aucun appel au serveur.
     */
    function normTitre(t) {
        return (t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '');
    }
    window.MH.dejaSuivieAilleurs = function (titre, source, mangaId) {
        const cle = normTitre(titre);
        if (cle.length < 3) return null;
        const lib = window.Storage?.getCachedLibrary?.();
        const favs = (lib && lib.favs) || [];
        return favs.find(f => f && String(f.mangaId) !== String(mangaId)
            && (f.source || '') !== (source || '') && normTitre(f.title) === cle) || null;
    };
    window.MH.signalerDoublonAjout = function (titre, source, mangaId) {
        const autre = window.MH.dejaSuivieAilleurs(titre, source, mangaId);
        if (!autre) return false;
        const nom = window.MH.sourceName ? window.MH.sourceName(autre.source) : autre.source;
        window.MH.toast(`Tu suis déjà « ${autre.title} » sur ${nom} — la bibliothèque te proposera de les fusionner.`, 6000);
        return true;
    };

    /* ── FEA-16 : reprise instantanée ──────────────────────────
     *
     * « Reprendre la lecture » (menu de la zone de notification de l'app de
     * bureau, ou toute adresse portant ?reprendre=1) ouvre directement la
     * dernière planche lue, sans passer par l'accueil. Le choix est le même
     * que celui de l'étagère « Reprendre » : la progression la plus récente.
     */
    function derniereLecture(progression) {
        return Object.entries(progression || {})
            .map(([mangaId, p]) => ({ mangaId, ...p }))
            .filter(e => e.chapterId)
            .sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0))[0] || null;
    }
    window.MH._derniereLecture = derniereLecture;   // exposé pour les tests
    (async function reprendreSiDemande() {
        let demande = false;
        try { demande = new URLSearchParams(location.search).get('reprendre') === '1'; } catch (e) { return; }
        if (!demande) return;
        // En mode local, la session s'ouvre APRÈS le chargement : on attend la
        // première authentification (API.ready), sinon rien n'est repris.
        try { await window.API?.ready; } catch (e) { /* vu ci-dessous */ }
        if (!window.API?.isLoggedIn?.()) return;
        try {
            const e = derniereLecture(await window.API.me.progress());
            if (e) { location.replace(window.MH.readerHref(e.mangaId, e.chapterId, e.source, e.page)); return; }
            window.MH.toast?.('Rien à reprendre pour l’instant');
        } catch (err) { window.MH?.err?.('global.js', err); }
    })();

    /* ── PLT-13 : raccourci « Prêter » ─────────────────────────
     *
     * Un appui long sur l'icône propose « Prêter (mode invité) » : on tend
     * son téléphone sans passer par les réglages. L'adresse porte ?invite=1 ;
     * on pose le mode, puis on recharge la page sans le paramètre, pour que
     * le bandeau du mode invité s'affiche comme d'habitude et qu'un
     * rechargement ne le repose pas.
     */
    (function inviteSiDemande() {
        let u;
        try { u = new URL(location.href); } catch (e) { return; }
        if (u.searchParams.get('invite') !== '1') return;
        try { window.Storage?.setPref?.('modeInvite', true); } catch (e) { return; }
        u.searchParams.delete('invite');
        location.replace(u.pathname + u.search + u.hash);
    })();

    function initNotifications() {
        // DSK-05 : dans l'app de bureau, annoncer les nouveautés fenêtre réduite.
        if (window.__TAURI__) MH.charger('assets/js/notifs-systeme.js').then(() => window.MH.notificationsBureau(), () => {});
        // PLT-06 / PLT-07 : fichiers et liens inko:// ouverts avec l'app de bureau.
        if (window.__TAURI__) MH.charger('assets/js/ouvrir-bureau.js').then(() => window.MH.ouvertureBureau(), () => {});
        const btn = document.getElementById('btnNotif');
        if (!btn || !window.API?.isLoggedIn?.()) return;
        const refreshBadge = () =>
            window.API.notifications.unread().then(d => setNotifBadge(d.unread || 0)).catch(() => {});
        refreshBadge();
        window.MH.refreshNotifBadge = refreshBadge;
        // Refonte notifications (audit G.1/G.4) : avant, le badge n'était requêté
        // qu'une fois par chargement de page. Sondage léger UNIQUEMENT onglet
        // visible + rafraîchissement immédiat quand l'onglet redevient actif ou
        // qu'un push arrive (message du Service Worker). Les listeners globaux ne
        // sont posés qu'une fois, même si le header est reconstruit (auth:change).
        if (!window.MH._notifPollBound) {
            window.MH._notifPollBound = true;
            setInterval(() => {
                if (document.visibilityState === 'visible' && window.API?.isLoggedIn?.()) window.MH.refreshNotifBadge?.();
            }, 75_000);
            document.addEventListener('visibilitychange', () => {
                if (document.visibilityState === 'visible' && window.API?.isLoggedIn?.()) window.MH.refreshNotifBadge?.();
            });
            try {
                navigator.serviceWorker?.addEventListener('message', (e) => {
                    if (e.data && e.data.type === 'notif:new') window.MH.refreshNotifBadge?.();
                });
            } catch (e) { window.MH?.err?.('global.js', e); }
        }
        const dd = document.getElementById('notifDropdown');
        if (!dd) return;   // header partiel : sans panneau, le bouton n'a rien à ouvrir

        // La cloche est un bouton À BASCULE, et rien ne le disait.
        //
        // Relevé en l'actionnant à la main, sur le vrai hub :
        //   · `aria-expanded` restait absent — ouvert ou fermé, un lecteur
        //     d'écran annonçait la même chose, et rien n'indiquait même qu'un
        //     panneau existait ;
        //   · Échap ne fermait pas. Tout le reste de l'application ferme sur
        //     Échap (la palette, les menus, les feuilles) : la cloche était
        //     l'exception, sans raison ;
        //   · le focus restait sur le `body`. Le panneau contient jusqu'à
        //     trente lignes ; pour les atteindre au clavier il fallait
        //     traverser tout l'en-tête à l'aveugle.
        const fermer = ({ rendreFocus = false } = {}) => {
            if (dd.hidden) return;
            dd.hidden = true;
            btn.setAttribute('aria-expanded', 'false');
            // On ne reprend le focus QUE si l'on ferme au clavier. Le reprendre
            // sur un clic ailleurs arracherait le curseur à ce qu'on vient de
            // viser.
            if (rendreFocus) btn.focus();
        };
        const ouvrir = () => {
            dd.hidden = false;
            btn.setAttribute('aria-expanded', 'true');
            renderNotifDropdown();
            // Le panneau se remplit de façon asynchrone : viser le focus avant
            // le rendu le poserait sur un « Chargement… » qui disparaît.
            setTimeout(() => {
                if (dd.hidden) return;
                if (!dd.hasAttribute('tabindex')) dd.setAttribute('tabindex', '-1');
                dd.focus({ preventScroll: true });
            }, 0);
        };
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (!dd.hidden) fermer(); else ouvrir();
        });
        document.addEventListener('click', (e) => {
            if (!dd.hidden && !e.target.closest('.notif-wrap')) fermer();
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && !dd.hidden) { e.preventDefault(); fermer({ rendreFocus: true }); }
        });
    }

    /* ── Marquer les couvertures qui arrivent ────────────────
     *
     * Le miroitement vit dans la feuille de style, sur `img[src*="/api/img"]`
     * — les images proxifiées, c'est-à-dire exactement les lentes. Il faut
     * ensuite l'ARRÊTER, sinon une page de cinquante couvertures garde
     * cinquante animations qui tournent pour rien une fois tout chargé.
     *
     * `load` et `error` ne remontent PAS : un écouteur posé sur `document`
     * ne les voit qu'en phase de capture. C'est la même raison qui fait
     * qu'un `play` doit être intercepté à la descente dans le lecteur de
     * musique.
     *
     * Et l'on rattrape celles déjà arrivées avant que ce code ne tourne :
     * une image servie par le cache disque revient en 46 ms, souvent avant
     * que l'écouteur ne soit en place. Sans ce rattrapage, elle miroiterait
     * sous une image parfaitement visible.
     */
    /* ── DS-09 : l'interrupteur commun est un vrai interrupteur ──
     *
     * `.toggle` était une <div> : ni atteignable au clavier, ni annoncée —
     * un lecteur d'écran lisait « Profil privé » sans dire qu'on pouvait le
     * changer, ni s'il était activé. Les pages gardent leur <div> et leur
     * clic ; ici on la rend focalisable (`role="switch"`), on tient
     * `aria-checked` en phase avec la classe `on`, et Espace ou Entrée
     * cliquent. Le nom vient du libellé de la ligne.
     */
    function brancherInterrupteurs() {
        if (window.MH._interrupteurs) return;
        window.MH._interrupteurs = true;
        const suivi = new MutationObserver((l) => l.forEach((m) => {
            const t = /** @type {HTMLElement} */ (m.target);
            t.setAttribute('aria-checked', String(t.classList.contains('on')));
        }));
        const preparer = () => document.querySelectorAll('.toggle:not([role])').forEach((t) => {
            t.setAttribute('role', 'switch');
            if (!t.hasAttribute('tabindex')) t.tabIndex = 0;
            t.setAttribute('aria-checked', String(t.classList.contains('on')));
            if (!t.hasAttribute('aria-label') && !t.hasAttribute('aria-labelledby')) {
                const ligne = t.closest('.privacy-item, .notif-item, .set-row, .pref-row, label');
                const nom = ligne?.querySelector('.privacy-name, .notif-name, .set-row-label, .pref-label');
                if (nom) {
                    if (!nom.id) nom.id = 'mhInter' + Math.random().toString(36).slice(2, 8);
                    t.setAttribute('aria-labelledby', nom.id);
                }
            }
            suivi.observe(t, { attributes: true, attributeFilter: ['class'] });
        });
        preparer();
        new MutationObserver(() => { if (document.querySelector('.toggle:not([role])')) preparer(); })
            .observe(document.body, { childList: true, subtree: true });
        document.addEventListener('keydown', (e) => {
            const t = /** @type {HTMLElement} */ (e.target);
            if (!t?.matches?.('.toggle[role="switch"]') || (e.key !== ' ' && e.key !== 'Enter')) return;
            e.preventDefault();
            t.click();
        });
    }

    function suivreArriveeImages() {
        if (window.MH._suiviImages) return;
        window.MH._suiviImages = true;

        const marquer = (img, echec) => {
            if (!img || img.tagName !== 'IMG') return;
            img.classList.add(echec ? 'img-echec' : 'img-arrivee');
            if (echec) poserSecours(img);
        };

        /**
         * Une couverture qui ne charge pas laissait un rectangle gris.
         *
         * `MH.placeholderCover` existait déjà, mais n'était appelé qu'au
         * RENDU, par `MH.cover(...)`, c'est-à-dire quand l'URL est ABSENTE.
         * Quand elle existe et échoue — source hors ligne, proxy qui refuse,
         * fichier disparu chez l'hébergeur — personne ne reprenait la main.
         * Mesuré sur le journal de lecture : une couverture sur onze.
         *
         * La graine est l'identifiant de l'œuvre quand la carte le pose,
         * sinon le texte de remplacement, sinon l'adresse elle-même : dans
         * les trois cas la même œuvre garde la même couleur et la même
         * initiale d'une page à l'autre, ce qui est tout l'intérêt.
         *
         * Le drapeau évite la boucle : si le secours lui-même échouait, on
         * n'en poserait pas un autre.
         */
        function poserSecours(img) {
            if (img.dataset.secoursPose) return;
            if ((img.currentSrc || img.src || '').startsWith('data:')) return;
            if (typeof window.MH?.placeholderCover !== 'function') return;
            // Hors des couvertures, un rectangle coloré serait un mensonge :
            // on ne remplace que ce qui EST une couverture d'œuvre.
            const dansUneCarte = img.closest('[data-id], .manga-card, .lib2-card,'
                + ' .reprise, .sim-card, .note-card, .nt-item, .history-entry');
            if (!dansUneCarte && !/\/api\/img|covers?/.test(img.src || '')) return;
            img.dataset.secoursPose = '1';
            // La page qui sait réparer (la bibliothèque) est prévenue : le
            // dessin n'est que l'attente d'une vraie couverture (audit COV-01).
            const carte = img.closest('[data-manga-id]');
            if (carte && /\/api\/img|^https?:/.test(img.getAttribute('src') || '')) {
                document.dispatchEvent(new CustomEvent('mh:couverture-absente', { detail: { mangaId: carte.dataset.mangaId } }));
            }
            const graine = img.dataset.seed
                || img.closest('[data-id]')?.dataset.id
                || img.alt
                || img.src;
            img.dataset.origine = img.getAttribute('src') || '';
            img.src = window.MH.placeholderCover(graine);
            prevoirEssai(img, DELAI_ESSAI);
        }

        /**
         * DS-03 : une couverture tombée ne revenait JAMAIS. Le dessin de
         * secours restait jusqu'au prochain chargement de la page, même quand
         * la panne n'avait duré que le temps d'un hoquet du réseau — un
         * téléphone qui change d'antenne, un hôte mis en pause deux minutes
         * par le proxy (image.controller.js, `hoteEnPause`).
         *
         * Un nouvel essai, donc, mais SANS toucher à l'image affichée : on
         * essaie l'adresse dans une image à part, et l'on ne remet la vraie
         * couverture que si elle arrive. Reposer l'adresse sur la carte
         * elle-même ferait, en cas de nouvel échec, une image cassée — le
         * secours ne se pose qu'une fois.
         *
         * Deux occasions seulement : une fois après un délai, puis au retour
         * du réseau (`online`). Pas de boucle : une source morte resterait
         * sinon martelée tant que la page est ouverte. Le proxy répond
         * `no-store` à un échec : le second essai repart bien au réseau.
         */
        const DELAI_ESSAI = 8000;
        const ESSAIS_MAX = 2;
        function prevoirEssai(img, delai) {
            const n = Number(img.dataset.essais || 0);
            if (n >= ESSAIS_MAX || !img.dataset.origine) return;
            img.dataset.essais = String(n + 1);
            setTimeout(() => reessayer(img), delai);
        }
        function reessayer(img) {
            const origine = img.dataset.origine;
            // Carte retirée de la page, ou image déjà rendue entre-temps.
            if (!origine || !img.isConnected || !img.dataset.secoursPose) return;
            const sonde = new Image();
            sonde.onload = () => {
                if (!img.isConnected || img.dataset.origine !== origine) return;
                delete img.dataset.secoursPose;
                delete img.dataset.origine;
                img.classList.remove('img-echec');
                img.src = origine;
            };
            sonde.src = origine;
        }
        window.addEventListener('online', () => {
            document.querySelectorAll('img[data-origine]').forEach((img) => prevoirEssai(img, 0));
        });
        document.addEventListener('load', (e) => marquer(e.target, false), true);
        document.addEventListener('error', (e) => marquer(e.target, true), true);

        const rattraper = () => {
            document.querySelectorAll('img[src*="/api/img"]').forEach((img) => {
                if (!img.complete) return;
                marquer(img, img.naturalWidth === 0);
            });
        };
        rattraper();
        // Les cartes arrivent après coup, au fil des réponses de l'API : on
        // rattrape aussi celles-là, sans réobserver à chaque mutation.
        let prevu = null;
        new MutationObserver(() => {
            if (prevu) return;
            prevu = setTimeout(() => { prevu = null; rattraper(); }, 250);
        }).observe(document.body, { childList: true, subtree: true });
    }

    /* ── Revenir là où on était ──────────────────────────────
     *
     * Ouvrir une série depuis la bibliothèque puis revenir renvoyait en haut
     * de page. Sur 495 séries, c'est une grande partie de la liste à refaire
     * défiler à chaque aller-retour.
     *
     * Le navigateur sait pourtant le faire — mais seulement sur Précédent.
     * L'application, elle, navigue par `location.href`, ce qui est une
     * navigation NEUVE : de son point de vue, il n'y a rien à restaurer.
     *
     * La difficulté est le moment. Les listes se remplissent après coup, au
     * fil des réponses de l'API : restaurer trop tôt ne fait rien, la page
     * n'ayant pas encore sa hauteur. On réessaie donc tant que le document
     * grandit, et on s'arrête net dès que l'utilisateur touche à la molette —
     * lui reprendre la main sur son propre défilement serait pire que de la
     * lui avoir fait perdre.
     */
    const CLE_DEFIL = 'inko_defilement';
    window.MH.placeTenue = window.MH.placeTenue || false;   // une page qui retrouve sa place elle-même le dit ici
    function memoriserDefilement() {
        if (window.MH._defilementPose) return;
        window.MH._defilementPose = true;

        const cle = location.pathname + location.search;
        const lire = () => { try { return JSON.parse(sessionStorage.getItem(CLE_DEFIL) || '{}'); } catch (e) { return {}; } };
        const ecrire = (o) => { try { sessionStorage.setItem(CLE_DEFIL, JSON.stringify(o)); } catch (e) { /* stockage refusé */ } };

        const verser = () => {
            const y = window.scrollY || document.documentElement.scrollTop || 0;
            const tout = lire();
            if (y > 40) tout[cle] = y; else delete tout[cle];
            // Borné : sans cela, chaque recherche filtrée laisserait son entrée.
            const cles = Object.keys(tout);
            if (cles.length > 20) delete tout[cles[0]];
            ecrire(tout);
        };
        window.addEventListener('pagehide', verser);
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'hidden') verser();
        });

        const vise = lire()[cle];
        if (!vise) return;

        let abandonne = false;
        // Le moindre geste de l'utilisateur prime sur la restauration.
        ['wheel', 'touchstart', 'keydown'].forEach(ev =>
            window.addEventListener(ev, () => { abandonne = true; }, { once: true, passive: true }));

        const t0 = Date.now();
        (function essayer() {
            if (abandonne || window.MH.placeTenue) return;   // la bibliothèque a retrouvé sa série
            const max = document.documentElement.scrollHeight - window.innerHeight;
            if (max >= vise) { window.scrollTo(0, vise); return; }
            // Deux secondes : au-delà, la liste ne grandira plus, et insister
            // ferait sauter la page sous les yeux de quelqu'un qui lit déjà.
            if (Date.now() - t0 < 2000) setTimeout(essayer, 120);
        })();
    }

    /* ── Accessibilité : skip link + aria-labels (audit A1/A2) ── */
    function injectSkipLink() {
        if (document.querySelector('.skip-link')) return;
        const a = document.createElement('a');
        a.className = 'skip-link';
        // Audit A11Y-07 : la cible était `header.nextElementSibling`, une
        // heuristique de position — sur l'accueil elle déposait l'utilisateur
        // sur le carrousel, pas sur le contenu. Et href="#" laissait un lien
        // mort si le JS échouait. On vise désormais le vrai landmark <main>,
        // ajouté sur toutes les pages (audit A11Y-01), avec repli sur l'ancien
        // comportement pour les pages qui n'en auraient pas.
        a.href = '#main';
        a.textContent = 'Aller au contenu';
        a.addEventListener('click', (e) => {
            const target = document.getElementById('main')
                || document.querySelector('main')
                || document.querySelector('.site-header')?.nextElementSibling;
            if (!target) return;              // laisse l'ancre native opérer
            e.preventDefault();
            if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
            target.focus();
            target.scrollIntoView({ block: 'start' });
        });
        document.body.insertBefore(a, document.body.firstChild);
    }
    function applyAriaLabels() {
        // Les boutons-icônes du header ont un title : on le reflète en aria-label
        document.querySelectorAll('.header-icon-btn[title]:not([aria-label])').forEach(b => {
            b.setAttribute('aria-label', b.getAttribute('title'));
        });
        const search = document.getElementById('headerSearch');
        if (search && !search.getAttribute('aria-label')) search.setAttribute('aria-label', 'Rechercher un manga');
    }

    /* ── Bandeau de consentement (RGPD, audit P1/P6) ─────── */
    async function showConsentBanner() {
        try { if (localStorage.getItem('inko_consent')) return; } catch (e) { return; }
        // Ancré en bas, il changeait de hauteur quand les polices arrivaient : le
        // plus gros décalage des pages au téléphone. On les attend, une seconde
        // au plus.
        if (document.fonts?.ready) await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 1000))]);
        if (document.getElementById('inkoConsent')) return;
        MH.annonce({
            id: 'inkoConsent',
            texte: MH.html`Inko garde sur cet appareil ta session et tes préférences, pour fonctionner et synchroniser ta bibliothèque. Aucune télémétrie, aucune publicité. <a href="confidentialite.html">En savoir plus</a>`,
            actions: [{ id: 'inkoConsentOk', texte: 'J’ai compris', faire: () => { try { localStorage.setItem('inko_consent', '1'); } catch (e) { window.MH?.err?.('global.js', e); } } }],
        });
    }

    window.MH.enablePush = () => MH.charger('assets/js/notifs-systeme.js')
        .then(() => window.MH.activerPush(), () => { MH.toast('Notifications indisponibles hors ligne'); return false; });

    /* ── Recherche instantanée ───────────────────────────────
       ARC-01 : suggestions et clavier sont dans recherche-rapide.js, chargé
       quand on entre dans le champ. Sans lui (hors ligne), Entrée ouvre quand
       même la page de recherche. */
    function initSearch() {
        const input = document.getElementById('headerSearch');
        const dropdown = document.getElementById('searchDropdown');
        if (!input || !dropdown) return;
        // Audit R2 : le champ s'annonce comme « recherche avec suggestions »
        // avant même qu'on y entre.
        input.setAttribute('role', 'combobox');
        input.setAttribute('aria-expanded', 'false');
        input.setAttribute('aria-controls', 'searchDropdown');
        input.setAttribute('aria-autocomplete', 'list');
        dropdown.setAttribute('role', 'listbox');

        let pret = false;
        input.addEventListener('focus', function entrer() {
            MH.charger('assets/js/recherche-rapide.js').then(() => {
                if (pret) return;
                pret = true;
                input.removeEventListener('focus', entrer);
                window.MH.rechercheRapide(input, dropdown);
            }, () => { /* hors ligne : on réessaiera au prochain focus */ });
        });
        input.addEventListener('keydown', (e) => {
            if (!pret && e.key === 'Enter' && input.value.trim()) {
                window.location.href = `recherche.html?q=${encodeURIComponent(input.value.trim())}`;
            }
        });
    }

    /* ── Footer ──────────────────────────────────────────── */
    function initFooterButtons() {
        // (audit S15) handler newsletter retiré avec le formulaire — il
        // confirmait un succès sans jamais envoyer l'email nulle part.
        // (audit UX-03) handler `.footer-coming` retiré avec les trois liens
        // morts qu'il servait : le pied de page ne pointe plus que vers des
        // destinations réelles.
    }

    /* ── Header buttons ──────────────────────────────────── */
    let headerButtonsBound = false;
    function initHeaderButtons() {
        if (headerButtonsBound) return;
        headerButtonsBound = true;

        // (résidu .notif-dot retiré — audit N11/F.4 : gestionnaire mort d'une
        //  ancienne UI de notifications, la classe n'existait dans aucun DOM)

        // Bouton musique : ouvre/refocus la fenêtre popout (reste en lecture pendant la nav)
        document.addEventListener('click', e => {
            const btn = e.target.closest('#btnMusic');
            if (!btn) return;
            e.preventDefault();
            try { window.MH.openMusic?.(); } catch (err) { window.MH?.err?.('global.js:music', err); }
        });

        // Bouton actualiser : relance la vérification des nouveaux chapitres à la demande
        document.addEventListener('click', e => {
            const btn = e.target.closest('#btnRefresh');
            if (!btn) return;
            e.preventDefault();
            window.MH.checkUpdates({ force: true });
        });

        // Bouton « Continuer » (audit AMEL-30) : il n'ouvrait QUE la dernière
        // série lue. Or on lit souvent plusieurs séries en parallèle, et la
        // dernière ouverte n'est pas forcément celle qu'on veut reprendre —
        // parfois on l'a juste effleurée. Clic simple : la dernière, comme
        // avant. Clic maintenu ou clic droit : le choix parmi les récentes.
        document.addEventListener('click', async e => {
            const btn = e.target.closest('#btnContinue');
            if (!btn) return;
            e.preventDefault();
            if (document.getElementById('mhContinueMenu')) { fermerMenuReprise(); return; }
            const last = await window.MH.lastReadTarget();
            if (last) window.location.href = last.href;
            else MH.toast('Aucune lecture en cours pour le moment');
        });
        document.addEventListener('contextmenu', async e => {
            const btn = e.target.closest('#btnContinue');
            if (!btn) return;
            e.preventDefault();
            ouvrirMenuReprise(btn);
        });
        // Appui long au toucher : même geste, là où le clic droit n'existe pas.
        let appuiLong = null;
        document.addEventListener('touchstart', (e) => {
            const btn = e.target.closest('#btnContinue');
            if (!btn) return;
            appuiLong = setTimeout(() => ouvrirMenuReprise(btn), 480);
        }, { passive: true });
        ['touchend', 'touchmove', 'touchcancel'].forEach(ev =>
            document.addEventListener(ev, () => clearTimeout(appuiLong), { passive: true }));

        // UXD-21 : replier ou déplier la barre latérale ; le choix reste sur
        // cet appareil, un grand écran et un portable n'ont pas la même place.
        document.addEventListener('click', e => {
            if (!e.target.closest('#railBascule')) return;
            const choix = document.documentElement.dataset.rail === 'replie' ? 'large' : 'replie';
            try { localStorage.setItem('inko_rail', choix); } catch (err) { window.MH?.err?.('global.js:rail', err); }
            window.MH.poserRail();
        });
        window.addEventListener('rail:change', majRail);
        majRail();

        // Bouton incognito (lecture privée)
        document.addEventListener('click', e => {
            const btn = e.target.closest('#btnIncognito');
            if (!btn) return;
            e.preventDefault();
            window.MH.toggleIncognito();
        });
        window.MH.setIncognito(window.MH.isIncognito());   // applique l'état au chargement
        // Révèle le bouton si une lecture est en cours
        window.MH.refreshContinueButton();

        document.addEventListener('click', async e => {
            const btn = e.target.closest('#navRandom');
            if (!btn) return;
            // A11Y-13 : le lien menait à « # ». Il mène désormais au catalogue
            // (sans JavaScript, ou ouvert dans un nouvel onglet) ; un clic
            // simple tire une série au hasard, comme avant.
            if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button === 1) return;
            e.preventDefault();
            try {
                const data = await API.mangas.popular({ limit: 50 });
                const list = data.results || [];
                if (!list.length) return;
                const m = list[Math.floor(Math.random() * list.length)];
                MH.toast(`Lecture aléatoire : ${m.title} `);
                setTimeout(() => { window.location.href = `serie.html?id=${encodeURIComponent(m.id)}&source=${encodeURIComponent(API.sources.current)}`; }, 500);
            } catch (e) { MH.toastErreur(e, { quoi: 'Pas de série au hasard pour l’instant.' }); }
        });

        // ── Favoris : handler délégué unique (cœurs de cartes + bouton « + Suivre ») ──
        document.addEventListener('click', async e => {
            const btn = e.target.closest('[data-fav]');
            if (!btn) return;
            e.preventDefault();
            e.stopPropagation();
            if (!window.API?.isLoggedIn()) { MH.toast('Connecte-toi pour ajouter des favoris'); return; }
            const id = btn.dataset.fav;
            // Bouton icône (cœur) sur les cartes ET le hero ; bouton texte ailleurs
            const isIcon = btn.classList.contains('card-fav-btn') || btn.classList.contains('hero-fav-btn');
            const ctx = btn.closest('.manga-card') || btn.closest('.hero-inner');
            // La couverture enregistrée doit être l'URL DE LA SOURCE, jamais
            // celle du proxy. Lire `img.src` rend deux défauts d'un coup :
            //   · l'URL est déjà proxifiée (`/api/img?u=…`) ;
            //   · `.src` la résout en ABSOLU, donc figée sur l'origine du
            //     moment — `http://127.0.0.1:8088/api/img?u=…`.
            // Relevé en base avant correction : 83 favoris avec une couverture
            // proxifiée, dont 67 en absolu vers 127.0.0.1. Conséquences : les
            // couvertures cassent si le port change, et depuis un autre
            // appareil `127.0.0.1` désigne CET appareil, pas le hub.
            // Le bouton porte déjà l'URL brute dans `data-cover` (c'est ce que
            // fait le menu « ajouter à une liste », plus haut) : on la préfère,
            // et on ne retombe sur le `src` qu'en la dé-proxifiant.
            const brute = (u) => {
                if (!u) return null;
                const m = /\/api\/img\?u=([^&]+)/.exec(u);
                return m ? decodeURIComponent(m[1]) : u;
            };
            const meta = {
                title: ctx?.querySelector('.manga-card-title, .hero-title')?.textContent?.trim() || null,
                cover: btn.dataset.cover
                    || brute(ctx?.querySelector('.hero-poster, img')?.getAttribute('src'))
                    || null,
                source: API.sources.current,
            };
            const willFav = !btn.classList.contains('is-fav');
            btn.dataset.favTouched = '1';
            MH.vibrer?.(willFav ? 'succes' : 'selection');
            // Audit A11Y-08 : passe par le point unique, qui met aussi à jour
            // l'infobulle et aria-pressed (le clic ne le faisait pas non plus).
            if (isIcon) {
                MH.setFavButtonState(btn, willFav);
            } else {
                btn.classList.toggle('is-fav', willFav);
                btn.textContent = willFav ? 'Suivi' : '+ Suivre';
                btn.setAttribute('aria-pressed', String(willFav));
            }
            try {
                const r = willFav ? await API.me.addFavorite(id, meta) : await API.me.removeFavorite(id);
                // Met à jour le cache partagé
                const set = await MH.getFavSet();
                if (willFav) set.add(String(id)); else set.delete(String(id));
                // FEA-22 : déjà suivie sur une autre source ? On le dit tout de suite.
                if (willFav && !MH.signalerDoublonAjout(meta.title, meta.source, id)) MH.toast('Ajouté aux favoris');
                else MH.annulerRetrait(r && r.lot, 'Retiré des favoris', async () => {   // UX-09
                    (await MH.getFavSet()).add(String(id));
                    if (isIcon) MH.setFavButtonState(btn, true);
                    else { btn.classList.add('is-fav'); btn.textContent = 'Suivi'; btn.setAttribute('aria-pressed', 'true'); }
                });
            } catch (err) {
                // Rollback visuel en cas d'échec
                btn.classList.toggle('is-fav', !willFav);
                if (isIcon) btn.innerHTML = MH.heartIcon(!willFav);
                else        btn.textContent = !willFav ? 'Suivi' : '+ Suivre';
                MH.toastErreur(err);
            }
        });
    }

    /* ── Bouton flottant « Retour en haut » ─────────────── */
    let backTopBound = false;
    function initBackToTop() {
        if (backTopBound) return; backTopBound = true;
        const btn = document.createElement('button');
        btn.id = 'btnBackTop';
        btn.title = 'Retour en haut';
        btn.setAttribute('aria-label', 'Retour en haut');
        btn.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" width="20" height="20"><polyline points="18 15 12 9 6 15"/></svg>';
        btn.addEventListener('click', (e) => {
            window.scrollTo({ top: 0, behavior: 'smooth' });
            // Au clavier, il va disparaître sous le focus : le lien d'évitement le reçoit.
            if (!e.detail) document.querySelector('.skip-link')?.focus({ preventScroll: true });
        });
        document.body.appendChild(btn);
        const onScroll = () => {
            const show = window.scrollY > 600;
            btn.classList.toggle('vu', show);
        };
        window.addEventListener('scroll', onScroll, { passive: true });
        onScroll();
    }

    /* ── Télécommande : chargement à la demande ─────────── */
    // Le module n'est embarqué nulle part ailleurs que dans le lecteur. Les
    // trente autres pages ne le téléchargent que si on ouvre vraiment la
    // télécommande — c'est-à-dire quasiment jamais sur l'ordinateur, qui n'a
    // aucune raison de se piloter lui-même.
    window.MH.ouvrirTelecommande = async function () {
        if (!window.API?.isLoggedIn()) { MH.toast('Connecte-toi pour piloter un écran'); return; }
        // Le panneau s'ouvre DANS une feuille : sans feuille.js, que seules cinq
        // pages chargent, il rendait la main sans rien afficher (ARC-06).
        try {
            for (const [pret, src] of [['feuille', 'assets/js/feuille.js'], ['telecommande', 'assets/js/telecommande.js']]) {
                if (!window.MH[pret]) await MH.charger(src);
            }
        } catch (e) { MH.toast('Télécommande indisponible hors ligne'); return; }
        return window.MH.telecommande?.ouvrir();
    };

    /* ── Palette de commandes (Ctrl/Cmd+K) et aide « ? » ── */
    // Deux fenêtres qu'on ouvre au clavier : rien à payer tant qu'on ne les ouvre pas.
    window.MH.openCommandPalette = () => MH.charger('assets/js/palette.js')
        .then(() => window.MH.openCommandPalette(), () => MH.toast('Palette indisponible hors ligne'));
    window.MH.aideRaccourcis = () => MH.charger('assets/js/palette.js')
        .then(() => window.MH.aideRaccourcis(), () => MH.toast('Aide indisponible hors ligne'));

    /* ── Raccourcis clavier globaux ──────────────────────── */
    // UXD-12 : la liste d'un <select> dessinée par la page envoie ses touches au
    // document. Taper « n » pour trouver une ligne tournait le chapitre, et
    // Échap fermait la feuille avec la liste : elles s'arrêtent ici.
    window.addEventListener('keydown', (e) => {
        if (e.target?.tagName === 'OPTION' && e.target.closest('select')) e.stopPropagation();
    }, true);

    // Une page dont les listes sont dans le HTML lie la feuille elle-même : la largeur ne change pas après coup.
    if (window.CSS?.supports?.('appearance', 'base-select') && !document.querySelector('link[href$="listes.css"]')) {
        const l = document.createElement('link');
        l.rel = 'stylesheet'; l.href = 'assets/css/listes.css';
        document.head.appendChild(l);
    }

    let shortcutsBound = false;
    const touchesReservees = new Set();
    /** Une page déclare les touches qu'elle traite elle-même. */
    window.MH.reserverTouches = (touches) => { for (const t of touches) touchesReservees.add(t); };
    function bindGlobalShortcuts() {
        if (shortcutsBound) return;
        shortcutsBound = true;

        document.addEventListener('keydown', async (e) => {
            // Palette de commandes : Ctrl/Cmd + K (avant le filtre des modificateurs)
            if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
                e.preventDefault();
                window.MH.openCommandPalette();
                return;
            }
            // Ignore si saisie en cours ou combinaison avec modificateur
            const tag = (e.target.tagName || '').toUpperCase();
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || e.target.isContentEditable) {
                if (e.key === 'Escape') e.target.blur();
                return;
            }
            // Audit AMEL-82 : les touches sont remappables. Les raccourcis
            // etaient codes en dur dans ce switch — une lettre qui tombe mal
            // sur un clavier non-AZERTY, ou qui entre en conflit avec une
            // habitude, ne pouvait pas etre changee.
            if (e.key === 'Escape') return;
            // Une page qui a ses propres touches (les lecteurs) les garde :
            // dans le lecteur, B posait le signet ET partait vers la
            // bibliothèque, H ouvrait les réglages ET renvoyait à l'accueil.
            // Les deux écouteurs recevaient la même touche, le global d'abord.
            if (touchesReservees.has(e.key)) return;
            const action = MH.actionRaccourci(e.key);
            if (!action) return;
            e.preventDefault();
            await MH.executerRaccourci(action);
        });
    }
    /* ── Raccourcis remappables (audit AMEL-82) ──────────────
       Les touches vivaient en dur dans le `switch`. Sur un clavier non-AZERTY,
       ou face a une habitude prise ailleurs, aucune n'etait modifiable — et
       l'aide `?` les presentait comme immuables. */
    const RACCOURCIS = [
        { id: 'recherche',  defaut: '/', label: 'Rechercher' },
        { id: 'aleatoire',  defaut: 'r', label: 'Lecture aléatoire' },
        { id: 'reprendre',  defaut: 'c', label: 'Reprendre la lecture' },
        { id: 'bibliotheque', defaut: 'b', label: 'Ma bibliothèque' },
        { id: 'accueil',    defaut: 'h', label: 'Accueil' },
        // Le lecteur de musique est injecté sur TOUTES les pages et n'avait
        // aucune touche : il fallait viser une icône de 17 px dans l'en-tête.
        // Il passe par le même système remappable que le reste — coder la
        // touche en dur est précisément ce que l'audit AMEL-82 a corrigé.
        { id: 'musique',    defaut: 'm', label: 'Ouvrir ou fermer la musique' },
        { id: 'aide',       defaut: '?', label: 'Afficher cette aide' },
    ];
    const CLE_RACCOURCIS = 'raccourcis';
    function mapRaccourcis() {
        let perso = {};
        try { perso = JSON.parse(window.Storage?.getPref(CLE_RACCOURCIS) || '{}'); } catch (e) { perso = {}; }
        const m = {};
        for (const r of RACCOURCIS) {
            const touche = typeof perso[r.id] === 'string' ? perso[r.id] : r.defaut;
            if (touche) m[touche] = r.id;   // une touche vide desactive le raccourci
        }
        return m;
    }
    window.MH.raccourcis = () => RACCOURCIS.map(r => ({ ...r, touche: toucheDe(r.id) }));
    function toucheDe(id) {
        let perso = {};
        try { perso = JSON.parse(window.Storage?.getPref(CLE_RACCOURCIS) || '{}'); } catch (e) { perso = {}; }
        const r = RACCOURCIS.find(x => x.id === id);
        return typeof perso[id] === 'string' ? perso[id] : (r ? r.defaut : '');
    }
    window.MH.setRaccourci = function (id, touche) {
        let perso = {};
        try { perso = JSON.parse(window.Storage?.getPref(CLE_RACCOURCIS) || '{}'); } catch (e) { perso = {}; }
        // Une touche deja prise par une AUTRE action est liberee : deux actions
        // sur la meme touche rendraient l'une des deux inatteignable, en
        // silence.
        if (touche) {
            for (const k of Object.keys(perso)) if (k !== id && perso[k] === touche) perso[k] = '';
            for (const r of RACCOURCIS) if (r.id !== id && perso[r.id] === undefined && r.defaut === touche) perso[r.id] = '';
        }
        perso[id] = touche || '';
        window.Storage?.setPref(CLE_RACCOURCIS, JSON.stringify(perso));
    };
    window.MH.resetRaccourcis = function () {
        window.Storage?.setPref(CLE_RACCOURCIS, '{}');
    };
    window.MH.actionRaccourci = (touche) => mapRaccourcis()[touche] || null;
    document.addEventListener('click', (e) => {
        const lien = e.target.closest('[data-aide-raccourcis]');
        if (!lien) return;
        e.preventDefault();
        window.MH.executerRaccourci('aide');
    });
    window.MH.executerRaccourci = async function (action) {
        switch (action) {
            case 'recherche':    (document.getElementById('seInput') || document.getElementById('headerSearch'))?.focus(); break;
            case 'aleatoire':    document.getElementById('navRandom')?.click(); break;
            case 'bibliotheque': window.location.href = 'bibliotheque.html'; break;
            case 'accueil':      window.location.href = 'accueil.html'; break;
            case 'reprendre': {
                const last = await window.MH.lastReadTarget?.();
                if (last) window.location.href = last.href; else MH.toast('Aucune lecture en cours');
                break;
            }
            case 'musique': window.MH.openMusic?.(); break;
            case 'aide': window.MH.aideRaccourcis(); break;
        }
    };

    /* ── Mises à jour de l'app ─────────────────────────────
       N'existe que dans l'application installée : le serveur n'annonce une
       `version` que là. Ailleurs, le module n'est jamais demandé. */
    const avecMaj = (nom) => async (...args) => {
        await MH.charger('assets/js/mise-a-jour.js');
        return window.MH.appUpdates[nom](...args);
    };
    window.MH.appUpdates = {
        async check(options) {
            const h = await window.API.health();
            if (!h.version) return { current: null, latest: null, hasUpdate: false, echec: null };
            return avecMaj('check')(options);
        },
        install: avecMaj('install'),
        revenir: avecMaj('revenir'),
        download: avecMaj('download'),
    };
    (async function () {
        try {
            const h = await window.API.health();
            if (!h.version) return;
            await MH.charger('assets/js/mise-a-jour.js');
            await window.MH._maybeShowUpdateBar();
        } catch (e) { /* hors-ligne : au prochain lancement */ }
    })();

    /* ── Bandeau : base habituelle injoignable (repli embarqué) ── */
    (async function () {
        try {
            if (sessionStorage.getItem('inko_dbfb_seen')) return;
            const h = await window.API.health();
            if (!h.dbFallback || document.getElementById('dbFallbackBar')) return;
            MH.annonce({
                id: 'dbFallbackBar', ton: 'alerte',
                texte: 'Ta base de données habituelle est injoignable — Inko tourne sur une base temporaire (ta bibliothèque n’est pas perdue). Redémarre MySQL puis relance Inko pour la retrouver.',
                actions: [{ texte: 'OK', faire: () => { try { sessionStorage.setItem('inko_dbfb_seen', '1'); } catch (e) { window.MH?.err?.('global.js', e); } } }],
            });
        } catch (e) { window.MH?.err?.('global.js', e); }
    })();

    /* ── Retour de connexion AniList (redirection pleine page) ── */
    (function () {
        try {
            const q = new URLSearchParams(location.search);
            if (q.get('anilist') !== 'linked') return;
            q.delete('anilist');
            history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : ''));
            (async () => {
                await ensureAniList();
                if (!window.AniList?.isLinked()) return;
                try { await AniList.me(); } catch (e) { window.MH?.err?.('global.js', e); }
                MH.toast('AniList connecté');
                document.querySelectorAll('.conn-list').forEach(el => MH.renderConnections(el));
            })();
        } catch (e) { window.MH?.err?.('global.js', e); }
    })();

    /* ── Visite guidée (première ouverture) ─────────────────
       Chargée dynamiquement pour ne rien coûter aux lancements
       suivants. MH.startTour() la rejoue (Paramètres). */
    /* ── Les deux modules du doigt, chargés s'il y a un doigt ──
     * `une-main.js` et `tirer-rafraichir.js` commencent tous deux par
     *
     *     if (!matchMedia('(hover: none)').matches) return;
     *
     * — ils ne servent qu'au tactile. Le garde arrivait trop tard : sur
     * un bureau le fichier était demandé, reçu, analysé et exécuté pour
     * rendre la main aussitôt, et cela sur VINGT pages. 24 Ko payés à
     * chaque visite pour deux modules qui ne feront jamais rien.
     *
     * La même condition décide maintenant du chargement.
     *
     * Deux autres modules ont le même garde — `cartes-gestes.js` (28 Ko,
     * tactile) et `card-hover.js` (12 Ko, pointeur) — et ils RESTENT
     * déclarés par les pages. La raison : ils ne concernent que les
     * écrans à cartes, quatre ou cinq sur vingt-six. Les charger d'ici
     * les poserait aussi sur les réglages ou la confidentialité, où il
     * n'y a pas une carte à toucher. Mieux vaut un module en trop sur un
     * bureau qu'un module de gestes sur une page sans geste.
     *
     * Les deux fichiers restent dans le précache — `gen-precache.js` les
     * liste explicitement, comme `onboarding.js`. Ce qui est conditionnel
     * est le chargement, pas la disponibilité hors ligne : un appareil
     * qui en a besoin ne doit pas dépendre du réseau pour l'obtenir.
     *
     * Et les modules gardent leur garde interne. Elle protège d'une
     * double exécution si une page les inclut aussi en dur.
     */
    (function modulesDuDoigt() {
        if (!window.matchMedia || !matchMedia('(hover: none)').matches) return;
        for (const f of ['une-main.js', 'tirer-rafraichir.js', 'vibrations.js']) {
            if (document.querySelector(`script[src$="${f}"]`)) continue;
            const sc = document.createElement('script');
            sc.src = 'assets/js/' + f;
            sc.defer = true;
            document.head.appendChild(sc);
        }
    })();

    function loadTour(autostart) {
        return new Promise((resolve) => {
            if (window.InkoTour) return resolve();
            const sc = document.createElement('script');
            sc.src = 'assets/js/onboarding.js';
            sc.onload = resolve;
            document.head.appendChild(sc);
        });
    }
    window.MH.startTour = async function () { await loadTour(); window.InkoTour?.start(); };
    try {
        if (!localStorage.getItem('inko_tour_done')) loadTour(true); // autostart interne
        else {
            // Audit AMEL-111 : le module portait UNIQUEMENT la visite, il
            // n'etait donc jamais charge pour qui l'avait deja faite — et les
            // astuces contextuelles n'auraient existe pour personne. On le
            // charge aussi tant qu'il reste une page dont l'astuce n'a pas ete
            // vue, puis plus jamais.
            const vues = JSON.parse(localStorage.getItem('inko_astuces_vues') || '[]');
            const PAGES = ['catalogue', 'bibliotheque', 'serie', 'chapitre', 'lecture', 'stats', 'profil', 'notifications'];
            if (PAGES.some(p => !vues.includes(p))) loadTour(false);
        }
    } catch (e) { window.MH?.err?.('global.js', e); }

})();
