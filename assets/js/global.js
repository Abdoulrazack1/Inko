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
    // La règle ESLint `inko/innerhtml-echappe` (outillage/regles-eslint/) signale les
    // gabarits non étiquetés dont une valeur n'est pas manifestement sûre,
    // et test/unit/sec11-gabarit-html.test.js tient leur nombre en cliquet.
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
        home:      '<path d="M3 11.5 12 4l9 7.5"/><path d="M5 10v10h14V10"/>',
        catalogue: '<path d="M4 5a2 2 0 0 1 2-2h7v18H6a2 2 0 0 0-2 2z"/><path d="M13 3h5a2 2 0 0 1 2 2v16a2 2 0 0 0-2-2h-5"/>',
        book:      '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
        search:    '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
        chart:     '<path d="M3 3v18h18"/><rect x="7" y="11" width="3" height="6"/><rect x="12" y="7" width="3" height="10"/><rect x="17" y="13" width="3" height="4"/>',
        folder:    '<path d="M4 5h5l2 3h9v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/>',
        puzzle:    '<path d="M10 3h4v3a2 2 0 1 0 4 0V6h3v4h-1a2 2 0 1 0 0 4h1v4h-4v-1a2 2 0 1 0-4 0v1H6v-4h1a2 2 0 1 0 0-4H6V6h4z"/>',
        gear:      '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
        dice:      '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.3" fill="currentColor" stroke="none"/><circle cx="16" cy="16" r="1.3" fill="currentColor" stroke="none"/><circle cx="16" cy="8" r="1.3" fill="currentColor" stroke="none"/><circle cx="8" cy="16" r="1.3" fill="currentColor" stroke="none"/>',
        play:      '<polygon points="6 4 20 12 6 20 6 4" fill="currentColor" stroke="none"/>',
        bell:      '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>',
        pin:       '<path d="M9 4h6l-1 7 4 3v2H6v-2l4-3z"/><path d="M12 16v4"/>',
        upload:    '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 9l5-5 5 5"/><path d="M12 4v12"/>',
        download:  '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/>',
        grid:      '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/>',
        bookmark:  '<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
        moon:      '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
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
        target:    '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/>',
    };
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
            // Masqué visuellement, lisible par les lecteurs d'écran
            _liveRegion.style.cssText = 'position:absolute;width:1px;height:1px;margin:-1px;' +
                'padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0';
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
        jourHeure: { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' },
    };
    /**
     * @param {string|number|Date} v
     * @param {'courte'|'longue'|'mois'|'moisCourt'|'jourHeure'} role
     * Une date absente ou illisible rend '' — jamais « Invalid Date »,
     * qui s'est déjà affiché tel quel dans des interfaces.
     */
    // I18N-03 : dates, heures et nombres étaient formatés en fr-FR codé en dur —
    // « févr. 2026 » restait tel quel dans l'interface anglaise. Un seul point
    // décide de la locale d'affichage ; les TRIS (localeCompare) n'en dépendent pas.
    window.MH.locale = () => (window.MH.lang === 'en' ? 'en-GB' : 'fr-FR');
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
            const map = {}, units = {}, noms = {};
            (list || []).forEach(s => {
                map[s.id] = s.type || 'manga';
                units[s.id] = s.unit || 'chapter';
                // SRC-02 : dire « WeebCentral ne répond pas » et non
                // « weebcentral ». On lit le nom au même endroit et au même
                // moment que le type — un second cache divergerait.
                if (s.name) noms[s.id] = s.name;
            });
            window.MH._sourceTypes = map;
            window.MH._sourceUnits = units;
            window.MH._sourceNoms = noms;
            _sourceTypesAt = Date.now();
        } catch (e) { window.MH._sourceTypes = window.MH._sourceTypes || {}; }
        return window.MH._sourceTypes;
    };
    window.addEventListener('source:change', () => { _sourceTypesAt = 0; });
    // Nom lisible d'une source. Retombe sur l'identifiant, qui reste
    // compréhensible (« sushiscan »), plutôt que sur un vide.
    window.MH.sourceName = function (id) {
        return (window.MH._sourceNoms && window.MH._sourceNoms[id]) || id || '';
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
        return t === 'novel' || t === 'book';   // les deux ouvrent le lecteur de texte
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
        const fichier = window.MH.isNovelSource(src) ? 'lecture.html' : 'chapitre.html';
        const pos = Number(page) > 1 ? `&page=${Math.floor(Number(page))}` : '';
        return `${fichier}?manga=${encodeURIComponent(mangaId)}&chapter=${encodeURIComponent(chapterId)}&source=${encodeURIComponent(src)}${pos}`;
    };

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

    // Injecte les animations (GSAP) sur toutes les pages — décoratif, non bloquant.
    // Sauté si l'utilisateur préfère les mouvements réduits.
    (function loadMotion() {
        if (document.getElementById('inko-motion-js')) return;
        if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

        // IX.14 : GSAP et ScrollTrigger — 114 Ko et du temps de calcul — pour
        // des animations d'apparition au défilement. Sur un téléphone, ce
        // temps de calcul se prend sur le défilement lui-même, c'est-à-dire
        // sur le seul geste qui compte. Les TRANSITIONS CSS restent : elles
        // sont gratuites et portent l'essentiel du retour visuel.
        if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) return;
        const add = (src, id, onload) => {
            const s = document.createElement('script');
            s.src = src; if (id) s.id = id; s.defer = true; if (onload) s.onload = onload;
            (document.body || document.documentElement).appendChild(s);
            return s;
        };
        add('/assets/vendor/gsap.min.js', 'inko-gsap-js', () => {
            add('/assets/vendor/ScrollTrigger.min.js', 'inko-st-js', () => {
                add('/assets/js/motion.js', 'inko-motion-js');
            });
        });
    })();

    /* ── Toast ───────────────────────────────────────────── */
    window.MH.toast = function (msg, duration = 2500) {
        const el = document.createElement('div');
        el.className = 'toast';
        el.setAttribute('role', 'alert');          // lecteurs d'écran (audit A12)
        el.setAttribute('aria-live', 'assertive');
        el.textContent = msg;
        Object.assign(el.style, {
            position: 'fixed', bottom: '24px', right: '24px', zIndex: '9999',
            background: '#ff6b1a', color: '#fff', padding: '10px 18px',
            borderRadius: '8px', fontSize: '13.5px', fontWeight: '500',
            boxShadow: '0 4px 16px rgba(255,107,26,.4)', opacity: '1',
            transition: 'opacity .3s', pointerEvents: 'none',
            fontFamily: '-apple-system, BlinkMacSystemFont, sans-serif',
        });
        document.body.appendChild(el);
        setTimeout(() => { el.style.opacity = '0'; setTimeout(() => el.remove(), 300); }, duration);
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
    if (!document.getElementById('mh-bandeau-css')) {
        const sb = document.createElement('style');
        sb.id = 'mh-bandeau-css';
        sb.textContent = `
        .mh-bandeau{position:fixed;left:12px;right:12px;z-index:2147482000;
            display:flex;align-items:center;gap:10px;
            background:var(--glass-bg,#26262b);color:var(--text,#eee);
            -webkit-backdrop-filter:var(--glass-blur);backdrop-filter:var(--glass-blur);
            border:1px solid var(--glass-border,#333);border-radius:12px;
            padding:10px 6px 10px 14px;font-size:13.5px;line-height:1.35;
            box-shadow:var(--glass-inner),0 8px 28px rgba(0,0,0,.45);
            opacity:0;transform:translateY(14px);
            transition:opacity var(--transition),transform var(--transition);
            /* Deux déclarations, et c'est voulu : env() est du Chrome 69. Le
               WebView d'Android 8 ne sait pas la lire, jette la seconde, et
               garde la première — sans ce doublon il jetterait bottom tout
               entier et le bandeau irait se coller EN HAUT de l'écran. */
            bottom:12px;
            bottom:calc(12px + var(--mh-barre-onglets, 0px) + env(safe-area-inset-bottom, 0px))}
        .mh-bandeau.visible{opacity:1;transform:none}
        .mh-bandeau-txt{flex:1 1 auto;min-width:0}
        .mh-bandeau-action{flex:0 0 auto;
            min-height:44px;min-width:64px;padding:0 14px;
            background:transparent;border:0;border-radius:8px;
            color:var(--accent,#c1531b);font-weight:700;font-size:13.5px;
            font-family:inherit;cursor:pointer}
        .mh-bandeau-action:active{background:rgba(255,255,255,.08)}
        @media (min-width: 901px){
            .mh-bandeau{left:24px;right:auto;max-width:min(460px,60vw)}
        }`;
        document.head.appendChild(sb);
    }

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
        txt.textContent = message;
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
        let ignorerPop = false;

        function retirer(entree) {
            const i = pile.indexOf(entree);
            if (i === -1) return;            // déjà fermée : idempotent
            pile.splice(i, 1);
            try { entree.fermerReel(); } catch (e) { window.MH?.err?.('global.js', e); }
            // On rend l'entrée poussée à l'ouverture, sans que ce retour ne
            // referme quoi que ce soit une seconde fois.
            ignorerPop = true;
            try { history.back(); } catch (e) { ignorerPop = false; }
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
                try { history.pushState({ mhSurcouche: pile.length }, ''); }
                catch (e) { window.MH?.err?.('global.js', e); }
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
            if (ignorerPop) { ignorerPop = false; return; }
            if (!pile.length) return;        // rien à nous : navigation normale
            const e = pile.pop();
            try { e.fermerReel(); } catch (err) { window.MH?.err?.('global.js', err); }
        });
    })();

    /* ── Modales premium (remplacent alert/confirm/prompt natifs) ────
       Aucune fenêtre système : overlay glass, animé, clavier (Entrée/Échap),
       promesses. MH.confirm → bool, MH.prompt → string|null, MH.alert → void. */
    if (!document.getElementById('mhModalStyles')) {
        const st = document.createElement('style');
        st.id = 'mhModalStyles';
        st.textContent = `
        @keyframes mhVeilIn{from{opacity:0}to{opacity:1}}
        @keyframes mhModalIn{from{opacity:0;transform:translateY(10px) scale(.98)}to{opacity:1;transform:none}}
        /* Affichage instantané et garanti (aucune animation d'entrée dont
           dépend la visibilité). Fondu de sortie via .closing uniquement. */
        .mh-modal-veil{position:fixed;top:0;right:0;bottom:0;left:0;z-index:2147482000;display:flex;align-items:center;justify-content:center;padding:20px;
          background:color-mix(in srgb, var(--bg,#111) 55%, transparent);-webkit-backdrop-filter:blur(16px) saturate(1.4);backdrop-filter:blur(16px) saturate(1.4);
          opacity:1}
        .mh-modal-veil.closing{opacity:0;transition:opacity var(--transition)}
        .mh-modal{width:min(420px,94vw);background:var(--bg2,#1a1a1e);border:1px solid var(--border,#333);border-radius:18px;
          padding:24px 24px 20px;box-shadow:0 24px 70px -18px rgba(0,0,0,.55)}
        .mh-modal-title{font-family:var(--font-head,inherit);font-size:17px;font-weight:700;color:var(--text,#eee);margin-bottom:8px}
        .mh-modal-msg{font-size:13.5px;line-height:1.55;color:var(--text2,#bbb);white-space:pre-line}
        .mh-modal-input{width:100%;margin-top:14px;background:var(--bg3,#222);border:1px solid var(--border2,#3a3a3a);color:var(--text,#eee);
          border-radius:10px;padding:11px 13px;font-size:14px;outline:none;transition:border-color var(--transition)}
        .mh-modal-input:focus{border-color:var(--accent,#c1531b)}
        .mh-modal-actions{display:flex;gap:9px;justify-content:flex-end;margin-top:20px}
        .mh-modal-btn{border:none;cursor:pointer;border-radius:10px;padding:9px 18px;font-size:13px;font-weight:600;transition:filter var(--transition),background var(--transition)}
        .mh-modal-btn.ghost{background:var(--bg3,#222);color:var(--text2,#bbb)}
        .mh-modal-btn.ghost:hover{color:var(--text,#eee)}
        .mh-modal-btn.primary{background:var(--accent,#c1531b);color:#fff}
        .mh-modal-btn.primary:hover{filter:brightness(1.08)}
        .mh-modal-btn.danger{background:var(--hanko,#a83232);color:#fff}
        .mh-modal-btn.danger:hover{filter:brightness(1.1)}`;
        document.head.appendChild(st);
    }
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
     * Retourne la fonction qui libère — à appeler quand le dialogue part.
     */
    window.MH.piegerFocus = function (dialogue, { surEchap, origine } = {}) {
        if (!dialogue) return () => {};
        const venaitDe = origine || document.activeElement;
        if (!dialogue.hasAttribute('tabindex')) dialogue.tabIndex = -1;

        // `offsetParent` écarte ce qui est masqué ; l'élément actif est gardé
        // même s'il ne l'a pas, sinon on perd la position courante.
        const focusables = () => [...dialogue.querySelectorAll(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]),'
            + ' textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
            .filter((el) => el.offsetParent !== null || el === document.activeElement);

        (focusables()[0] || dialogue).focus({ preventScroll: true });

        function surTouche(e) {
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
            // Le focus revient d'où l'on venait, au lieu de tomber sur <body>.
            // La fermeture peut passer par le bouton retour d'Android : quand
            // elle arrive, le focus est parfois déjà retombé sur <body>.
            const a = document.activeElement;
            if (venaitDe && venaitDe.isConnected
                && (!a || a === document.body || dialogue.contains(a))) {
                venaitDe.focus({ preventScroll: true });
            }
        };
    };

    function mhModal({ title, message, input, value, placeholder, okText, cancelText, danger, showCancel }) {
        return new Promise((resolve) => {
            const veil = document.createElement('div');
            veil.className = 'mh-modal-veil';
            const inputHtml = input
                ? `<input class="mh-modal-input" type="text" value="${(value || '').replace(/"/g, '&quot;')}" placeholder="${(placeholder || '').replace(/"/g, '&quot;')}">`
                : '';
            veil.innerHTML = `
                <div class="mh-modal" role="dialog" aria-modal="true">
                    ${title ? `<div class="mh-modal-title">${esc(title)}</div>` : ''}
                    ${message ? `<div class="mh-modal-msg">${esc(message)}</div>` : ''}
                    ${inputHtml}
                    <div class="mh-modal-actions">
                        ${showCancel ? `<button class="mh-modal-btn ghost" data-act="cancel">${esc(cancelText || 'Annuler')}</button>` : ''}
                        <button class="mh-modal-btn ${danger ? 'danger' : 'primary'}" data-act="ok">${esc(okText || 'OK')}</button>
                    </div>
                </div>`;
            document.body.appendChild(veil);
            const inp = veil.querySelector('.mh-modal-input');
            // L'animation CSS (mhVeilIn / mhModalIn) joue seule à l'insertion :
            // pas de toggle de classe ni de rAF → affichage garanti.
            const libererFocus = window.MH.piegerFocus(veil.querySelector('.mh-modal'),
                { surEchap: () => onCancel() });
            // Le champ passe avant le premier bouton : on vient écrire.
            if (inp) { inp.focus(); inp.select(); }
            // P2.7 : la modale pousse une entrée d'historique, pour que le
            // bouton retour d'Android l'annule au lieu de quitter la page.
            // Un retour matériel vaut ANNULATION — jamais confirmation : on ne
            // valide pas une suppression parce que quelqu'un a voulu revenir.
            let fini = false;
            const fermerReel = (result) => {
                if (fini) return;
                fini = true;
                veil.classList.add('closing');
                setTimeout(() => veil.remove(), 160);
                document.removeEventListener('keydown', onKey);
                libererFocus();
                resolve(result);
            };
            const rendre = window.MH.retour
                ? window.MH.retour.pousser(() => fermerReel(input ? null : false))
                : null;
            const close = (result) => {
                if (fini) return;
                if (rendre) { fermerReel(result); rendre(); }
                else fermerReel(result);
            };
            const onOk = () => close(input ? (inp ? inp.value : '') : true);
            const onCancel = () => close(input ? null : false);
            // Échap est tenu par le piège de focus, avec le reste du clavier.
            function onKey(e) {
                if (e.key === 'Enter' && (input || !showCancel)) { e.preventDefault(); onOk(); }
            }
            document.addEventListener('keydown', onKey);
            veil.querySelector('[data-act="ok"]').onclick = onOk;
            veil.querySelector('[data-act="cancel"]')?.addEventListener('click', onCancel);
            veil.addEventListener('click', (e) => { if (e.target === veil) onCancel(); });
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
        const full = Math.floor(rating);
        const half = (rating % 1) >= 0.5;
        let html = '<span class="stars">';
        for (let i = 0; i < 5; i++) {
            if (i < full) html += '★';
            else if (i === full && half) html += '½';
            else html += '<span style="opacity:.25">★</span>';
        }
        return html + '</span>';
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
    window.MH.isAdultManga = function (m, srcNsfw) {
        return !!srcNsfw || /^(erotica|pornographic|adult|hentai|nsfw|smut)$/i.test((m && m.contentRating) || '');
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
        return `<svg viewBox="0 0 24 24" width="17" height="17" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
    };

    // Cache du jeu d'IDs favoris de l'utilisateur connecté
    window.MH._favSet = null;
    window.MH.getFavSet = async function (force) {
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
        <div class="src-muette" style="grid-column:1/-1;text-align:center;padding:38px 20px;color:var(--text2)">
            <div style="font-size:15px;font-weight:600;color:var(--text);margin-bottom:6px">
                ${window.MH.esc(nom)} n'a renvoyé aucune ${window.MH.esc(quoi)}
            </div>
            <div style="font-size:13px;line-height:1.6;max-width:440px;margin:0 auto 16px">
                Aucun filtre n'est actif : ce n'est donc pas ta recherche. Le site est
                peut-être momentanément indisponible, ou il a changé et la source doit
                être mise à jour.
            </div>
            <div style="display:flex;gap:9px;justify-content:center;flex-wrap:wrap">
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
        if (t.classList.contains('nt-cover')) { t.style.display = 'none'; return; }
        // SEC-03 : les derniers `onerror=` en attribut deviennent un attribut
        // de DONNÉES, lu ici. Ce qui permet à la CSP d'interdire tout
        // gestionnaire en ligne (`script-src-attr 'none'`) :
        //   data-repli="cacher"   → l'image s'efface, sa place reste ;
        //   data-repli="masquer"  → l'image sort de la mise en page ;
        //   data-repli="data:…"   → image de secours (une seule fois) ;
        //   data-repli-parent=".x" + data-repli="noimg" → classe sur le parent.
        const r = t.dataset.repli;
        if (!r) return;
        if (r === 'cacher') t.style.visibility = 'hidden';
        else if (r === 'masquer') t.style.display = 'none';
        else if (r === 'noimg') t.closest(t.dataset.repliParent || '*')?.classList.add('noimg');
        else if (r.startsWith('data:') && !t.dataset.repliPose) { t.dataset.repliPose = '1'; t.src = r; }
    }, true);

    // SEC-03 : une carte cliquable qui n'est pas un lien (`data-href`) — le
    // `onclick="location.href=…"` en attribut est interdit par la CSP. Entrée
    // et Espace l'ouvrent aussi : au clavier, une carte était inatteignable.
    const ouvrirCarte = (e) => {
        const c = e.target.closest?.('[data-href]');
        if (!c || e.target.closest('a, button, input, select, textarea')) return;
        if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        location.href = c.dataset.href;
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
    window.MH.etatVide = function ({ icone, titre, texte, reference, actions = [], densite, grille, niveau = 2 } = {}) {
        const h = `h${Math.min(6, Math.max(1, Number(niveau) || 2))}`;
        const boutons = actions.map((a, i) => a.href
            ? `<a class="btn ${i === 0 ? 'btn-primary' : 'btn-ghost'} btn-sm" href="${esc(a.href)}">${esc(a.libelle)}</a>`
            : `<button class="btn ${i === 0 ? 'btn-primary' : 'btn-ghost'} btn-sm" data-vide-act="${i}">${esc(a.libelle)}</button>`
        ).join('');

        const el = document.createElement('div');
        el.className = 'mh-etat-vide'
            + (densite === 'compact' ? ' mh-etat-vide--compact' : '')
            + (grille ? ' mh-etat-vide--grille' : '');
        el.innerHTML = `
            ${icone ? `<div class="mh-vide-ico" aria-hidden="true">`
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
        el.innerHTML = '';
        const v = window.MH.etatVide(options);
        el.appendChild(v);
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
    window.MH.annuler = function (message, { surAnnulation, libelle = 'Annuler' } = {}) {
        if (typeof surAnnulation !== 'function') return null;
        window.MH.fermerAnnulation();

        const bar = document.createElement('div');
        bar.className = 'undo-bar';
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
        fermer.textContent = '✕';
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
            body: n.body, mood: n.mood, kind: n.kind, createdAt: n.createdAt,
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
        { id: 'lue',         ico: '✓', libelle: 'Marquer la série comme lue' },
        { id: 'telecharger', ico: '⤓', libelle: 'Télécharger le prochain chapitre' },
        { id: 'favori',      ico: '♥', libelle: 'Ajouter ou retirer des favoris' },
        { id: 'liste',       ico: '＋', libelle: 'Ajouter à une liste' },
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
        const nomSource = src ? src.charAt(0).toUpperCase() + src.slice(1) : 'La source';
        const brut = String(e.message || '').trim();
        // Règle 1 : jamais de code technique à l'écran. Il va au diagnostic.
        const duServeur = brut && !CODE_TECHNIQUE.test(brut) ? brut : '';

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

        // HUB_INJOIGNABLE — le réseau, pas le serveur
        if (e.horsLigne || e.network || st === 0) {
            return {
                icone: '📡', code: 'HUB_INJOIGNABLE',
                titre: 'Impossible de joindre le serveur',
                texte: duServeur || 'Vérifie que le PC est allumé et sur le même réseau.',
                actions: [...reessayer, { libelle: 'Mes téléchargements', href: 'downloads.html' }],
            };
        }
        // APPAREIL_REVOQUE — le compte est bon, c'est l'appareil qui est sorti
        if (st === 401 && e.data?.code === 'APPAREIL_REVOQUE') {
            return {
                icone: '🔌', code: 'APPAREIL_REVOQUE',
                titre: 'Cet appareil a été déconnecté',
                texte: 'Il a été retiré depuis le PC. Ré-appaire-le pour retrouver ta bibliothèque.',
                actions: [{ libelle: 'Ré-appairer', href: 'parametres.html#appareils' }],
            };
        }
        if (st === 401) {
            return {
                icone: '🔑', code: e.data?.code || 'SESSION',
                titre: 'Session terminée',
                texte: duServeur || 'Reconnecte-toi pour continuer.',
                actions: [{ libelle: 'Se connecter', href: 'connexion.html?retour=' + encodeURIComponent(location.pathname.replace(/^.*\//, '') + location.search) }],
            };
        }
        // SOURCE_LIMITEE — attendre suffit, ne pas proposer de réessayer tout de suite
        if (st === 429) {
            return {
                icone: '⏳', code: 'SOURCE_LIMITEE',
                titre: `${nomSource} limite les requêtes`,
                texte: duServeur || 'Réessaie dans un instant — la source refuse temporairement les appels.',
                actions: [...reessayer, ...ailleurs],
            };
        }
        // SOURCE_INDISPONIBLE — la panne est EN AMONT, pas chez nous
        if (st === 502 || st === 503 || st === 504) {
            const enPause = e.data?.code === 'SOURCE_EN_PAUSE';
            return {
                icone: '🌐', code: enPause ? 'SOURCE_EN_PAUSE' : 'SOURCE_INDISPONIBLE',
                titre: enPause ? `${nomSource} est au repos` : `${nomSource} ne répond pas`,
                texte: duServeur || 'Le site consulté est injoignable pour l’instant. Ce n’est pas ta connexion.',
                actions: [...reessayer, ...ailleurs],
            };
        }
        if (st >= 500) {
            return {
                icone: '⚠', code: 'SERVEUR',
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
            icone: '⚠', code: 'ERREUR',
            titre: duServeur ? 'Chargement impossible' : 'Chargement impossible',
            texte: duServeur || 'La requête n’a pas abouti.',
            actions: reessayer,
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
     * restés à `'Erreur : ' + e.message` — trente-neuf fois dans le dépôt.
     * C'est le même défaut, en plus court et en plus fréquent : « Erreur :
     * HTTP 504 » ou « Erreur : Failed to fetch » passent une seconde et demie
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

    window.MH.toastErreur = function (err, ctx = {}) {
        const m = window.MH.messageErreur(err, ctx);
        // Le TITRE seul, et pas « titre — texte ».
        //
        // La traduction se fait par correspondance exacte de la chaîne
        // française : une chaîne COMPOSÉE à l'exécution n'est dans aucun
        // dictionnaire, et resterait donc en français pour un lecteur
        // anglophone. Les titres, eux, sont des constantes, et ils portent
        // déjà le geste utile (« Impossible de joindre le serveur »,
        // « Session terminée »). Le détail et les actions restent l'affaire
        // de `poserEtatErreur`, qui dispose d'une vraie surface.
        window.MH.toast(m.titre, 3600);
        return m.code;
    };

    window.MH.poserEtatErreur = function (cible, err, ctx = {}) {
        const m = window.MH.messageErreur(err, ctx);
        const el = window.MH.poserEtatVide(cible, m);
        if (el) {
            el.setAttribute('role', 'alert');
            el.dataset.codeErreur = m.code;   // diagnostic, jamais affiché
        }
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
        // Visible aussi dans l'onglet Performance du navigateur, sans
        // avoir à lire le stockage.
        try { performance.measure('inko:contenu-utile:' + contenuDeja.page, { start: 0, end: performance.now() }); }
        catch (e) { /* API absente ou refusée : la mesure vit quand même */ }
        try {
            const l = JSON.parse(localStorage.getItem(CLE_CONTENU) || '[]');
            l.push(contenuDeja);
            localStorage.setItem(CLE_CONTENU, JSON.stringify(l.slice(-20)));
        } catch (e) { /* stockage refusé : on ne perd qu'un historique */ }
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
            : type === 'ligne'
            ? '<div class="mh-sq mh-sq-ligne" aria-hidden="true"><div class="skeleton mh-sq-vignette"></div>'
              + '<div class="mh-sq-lignes"><div class="skeleton mh-sq-t1"></div>'
              + '<div class="skeleton mh-sq-t2"></div></div></div>'
            // Le squelette porte les MÊMES trois rangées que la carte
            // réelle — titre, auteur, pied — sinon il ne réserve pas la
            // bonne hauteur et la grille saute au remplacement. Mesuré :
            // 352 px de squelette pour 344 px de carte tant qu'il lui
            // manquait la ligne d'auteur.
            : '<div class="manga-card mh-sq" aria-hidden="true">'
              + '<div class="manga-card-cover skeleton"></div>'
              + '<div class="manga-card-info">'
              // `&nbsp;` dans chaque barre : sans contenu, un `span` n'a
              // aucune hauteur et la rangée s'écrase. Avec, elle prend la
              // ligne de SA rangée réelle — donc la bonne hauteur, sans
              // recopier une seule valeur de l'échelle typographique.
              + '<div class="manga-card-title"><span class="skeleton">&nbsp;</span></div>'
              + '<div class="manga-card-author"><span class="skeleton">&nbsp;</span></div>'
              + '<div class="manga-card-pied"><div class="manga-card-meta">'
              + '<span class="skeleton">&nbsp;</span></div></div>'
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
        window.addEventListener('online', () => { if (bandeau) surRetour(); });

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
        if (navigator.onLine === false && !pageDeLecture) {
            // Ce bloc peut tourner après DOMContentLoaded (script en fin de
            // page, ou appelé depuis initPage) : ne pas attendre un événement
            // déjà passé.
            if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => surPerte());
            else surPerte();
        }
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
            const ev = new CustomEvent('inko:changements-ailleurs', { cancelable: true });
            window.dispatchEvent(ev);
            if (ev.defaultPrevented || pageDeLecture) return;
            window.MH.bandeau?.('Des changements ont été faits sur un autre appareil.',
                { action: 'Recharger', onAction: () => location.reload(), duree: 15000 });
        });
    })();

    window.MH.updateLibBadge = function () {
        let n = 0; try { n = +localStorage.getItem('inko_lib_newcount') || 0; } catch (e) { window.MH?.err?.('global.js', e); }
        document.querySelectorAll('#navLibBadge, #navLibBadgeM').forEach(b => {
            if (n > 0) { b.textContent = n > 99 ? '99+' : String(n); b.style.display = ''; }
            else { b.style.display = 'none'; }
            // Un nombre collé sur « Bibliothèque » s'annonce « Bibliothèque 5 ».
            // Cinq quoi ? On le dit sur le LIEN, et on tait la pastille.
            b.setAttribute('aria-hidden', 'true');
            const lien = b.closest('a');
            if (lien) {
                lien.setAttribute('aria-label', n > 0
                    ? `Bibliothèque — ${n} série${n > 1 ? 's' : ''} avec des chapitres non lus`
                    : 'Bibliothèque');
            }
        });
    };

    /* ── Navigation mobile (bottom bar, ≤1024px) ─────────────
       Le header masque sa nav sous 1024px : cette barre app-like
       prend le relais. Masquée pendant la lecture (immersion). */
    function renderMobileNav(activePage) {
        if (activePage === 'chapitre') return;            // lecture : plein écran
        if (document.getElementById('inkoMobileNav')) return;
        const I = {
            home:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V12h6v10"/></svg>',
            book:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/></svg>',
            lib:    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m16 6 4 14"/><path d="M12 6v14"/><path d="M8 8v12"/><path d="M4 4v16"/></svg>',
            search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>',
            user:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
            menu:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/></svg>',
        };
        const item = (href, id, label, svg, extra = '') =>
            `<a href="${href}" class="mnav-item ${activePage === id ? 'active' : ''}" aria-label="${label}">
                <span class="mnav-icon">${svg}${extra}</span><span class="mnav-label">${label}</span>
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
                 '<span class="nav-badge" id="navLibBadgeM" style="display:none"></span>') +
            item('recherche.html', 'recherche', 'Recherche', I.search) +
            item('profil.html', 'profil', 'Profil', I.user) +
            `<button type="button" class="mnav-item" id="mnavMore" aria-label="Plus de sections" aria-haspopup="dialog"
                style="background:none;border:none;font-family:inherit;cursor:pointer">
                <span class="mnav-icon">${I.menu}</span><span class="mnav-label">Plus</span>
            </button>`;
        document.body.appendChild(nav);
        nav.querySelector('#mnavMore')?.addEventListener('click', () => window.MH.openCommandPalette());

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
                    setTimeout(() => MH.toast(`${echecs} série${echecs > 1 ? 's' : ''} n'ont pas pu être vérifiée${echecs > 1 ? 's' : ''} (source indisponible) — détail dans Bibliothèque › Mises à jour`), 2600);
                }
                if (fresh.length) {
                    const names = fresh.slice(0, 2).map(u => u.title).filter(Boolean).join(', ');
                    MH.toast(`Nouveaux chapitres : ${names}${fresh.length > 2 ? ` (+${fresh.length - 2})` : ''}`);
                } else if (newCount > 0) {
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
                        MH.toast('Tout est à jour ✓');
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
            if (on) b.setAttribute('aria-label', 'Recherche de nouveaux chapitres en cours…');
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

    const CONN_LOGOS = {
        anilist: '<svg viewBox="0 0 24 24" fill="#02a9ff" width="22" height="22"><path d="M6.361 2.943 0 21.056h4.942l1.077-3.133H11.4l1.052 3.133H22.9c.71 0 1.1-.392 1.1-1.101V17.53c0-.71-.39-1.101-1.1-1.101h-6.483V4.045c0-.71-.392-1.102-1.101-1.102h-2.422c-.71 0-1.101.392-1.101 1.102v1.064l-.758-2.166zm2.324 5.948 1.688 5.018H7.144z"/></svg>',
    };

    // Rend les cartes de comptes connectés dans `el`. opts.onChange() après lien/délier.
    window.MH.renderConnections = async function (el, opts = {}) {
        if (!el) return;
        await ensureAniList();
        el.classList.add('conn-list');
        el.innerHTML = `
            <div class="conn-card" id="conn-anilist">
                <div class="conn-logo">${CONN_LOGOS.anilist}</div>
                <div class="conn-body">
                    <div class="conn-name">AniList <span class="conn-pill" id="conn-al-pill">…</span></div>
                    <div class="conn-desc" id="conn-al-desc">Synchronise automatiquement ta progression de lecture.</div>
                </div>
                <div class="conn-action" id="conn-al-action"></div>
            </div>`;
        const changed = () => { try { opts.onChange && opts.onChange(); } catch (e) { window.MH?.err?.('global.js', e); } };
        renderAniListConn(el, changed);
    };

    function pill(elId, label, kind) {
        const p = document.getElementById(elId);
        if (!p) return;
        p.textContent = label;
        p.className = 'conn-pill ' + (kind || '');
    }

    async function renderAniListConn(root, changed) {
        const action = document.getElementById('conn-al-action');
        const desc   = document.getElementById('conn-al-desc');
        if (!action || !window.AniList) { pill('conn-al-pill', 'Indisponible', 'muted'); return; }
        action.innerHTML = '';
        const cfg = await AniList.getConfig();
        if (!cfg.configured) {
            pill('conn-al-pill', 'À configurer', 'muted');
            const canConfig = window.API?.isLoggedIn?.() && !cfg.viaEnv;
            desc.innerHTML = canConfig
                ? `Crée un client sur <a href="https://anilist.co/settings/developer" target="_blank" rel="noopener" class="link-orange">anilist.co/settings/developer</a> ` +
                  `(Redirect URL : <code>${esc(cfg.redirectUri)}</code>), puis colle l'<strong>ID client</strong> :`
                : 'Client AniList non configuré.' + (cfg.viaEnv ? ' (défini par variable d’environnement)' : '');
            if (canConfig) {
                const wrap = document.createElement('div');
                wrap.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;width:100%';
                wrap.innerHTML = `<input type="text" id="al-cid" placeholder="ex: 12345" inputmode="numeric"
                    style="flex:1;min-width:140px;background:var(--bg3);border:1px solid var(--border2);color:var(--text);border-radius:8px;padding:8px 10px;font-size:13px">
                    <button class="btn btn-primary btn-sm" id="al-cid-save">Activer</button>`;
                action.appendChild(wrap);
                wrap.querySelector('#al-cid-save').onclick = async () => {
                    const v = wrap.querySelector('#al-cid').value.trim();
                    try { await API.anilist.setConfig(v); MH.toast('AniList configuré ✓'); AniList.clearConfigCache?.(); renderAniListConn(root, changed); }
                    catch (e) { MH.toastErreur(e); }
                };
            }
            return;
        }
        if (AniList.isLinked()) {
            const u = AniList.user();
            pill('conn-al-pill', 'Connecté', 'ok');
            desc.textContent = 'Lié à ' + (u?.name || 'ton compte AniList');
            if (!u) AniList.me().then(() => renderAniListConn(root, changed)).catch(() => {});
            const btn = document.createElement('button');
            btn.className = 'btn btn-ghost btn-sm conn-btn-danger';
            btn.textContent = 'Délier';
            btn.onclick = () => { AniList.disconnect(); MH.toast('AniList délié'); renderAniListConn(root, changed); changed(); };
            action.appendChild(btn);
        } else {
            pill('conn-al-pill', 'Non connecté', '');
            const btn = document.createElement('button');
            btn.className = 'btn btn-sm conn-btn-anilist';
            btn.textContent = 'Connecter';
            btn.onclick = async () => {
                btn.disabled = true; btn.textContent = 'Redirection vers AniList…';
                try { await AniList.connect(); }   // redirige la page ; ne revient pas
                catch (e) { btn.disabled = false; btn.textContent = 'Connecter'; MH.toastErreur(e); }
            };
            action.appendChild(btn);
        }
    }

    /* ── Connexion Google (Google Identity Services) ─────────
       Bouton « Sign in with Google » sur login/signup. */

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
        btn.style.display = last ? '' : 'none';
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

        let listes = [];
        try { listes = await API.me.lists(); } catch (err) { MH.toast('Listes indisponibles'); return; }

        const meta = {
            source: btn.dataset.src || undefined,
            title:  btn.dataset.title || undefined,
            cover:  btn.dataset.cover || undefined,
        };
        const id = btn.dataset.addlist;

        // Aucune liste : on propose d'en créer une plutôt que d'annoncer un
        // vide — c'est le premier usage, et il ne doit pas être un cul-de-sac.
        if (!listes.length) {
            const nom = await MH.prompt('Tu n’as pas encore de liste. Nom de la première ?',
                { placeholder: 'ex. À lire', okText: 'Créer et ajouter' });
            if (!nom || !nom.trim()) return;
            try {
                const l = await API.me.createList({ name: nom.trim() });
                await API.me.addToList(l.id, id, meta);
                MH.toast(`Ajouté à « ${nom.trim()} »`);
            } catch (err) { MH.toastErreur(err); }
            return;
        }

        const choix = await MH.prompt(`Ajouter « ${btn.dataset.title || id} » à une liste`, {
            message: listes.map((l, i) => `${i + 1}. ${l.name}`).join('\n') + `\n${listes.length + 1}. Nouvelle liste…`,
            value: '1', okText: 'Ajouter',
        });
        const n = parseInt(choix, 10);
        if (!(n >= 1 && n <= listes.length + 1)) return;

        try {
            let cible = listes[n - 1];
            if (n === listes.length + 1) {
                const nom = await MH.prompt('Nom de la nouvelle liste', { placeholder: 'ex. Pépites', okText: 'Créer' });
                if (!nom || !nom.trim()) return;
                cible = await API.me.createList({ name: nom.trim() });
            }
            await API.me.addToList(cible.id, id, meta);
            MH.toast(`Ajouté à « ${cible.name} »`);
        } catch (err) { MH.toastErreur(err); }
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
    window.MH.menuClavier = function (menu, declencheur, fermer) {
        const items = () => [...menu.querySelectorAll('[role="menuitem"]')];
        const aller = (i) => { const l = items(); if (l.length) l[(i + l.length) % l.length].focus(); };
        menu.addEventListener('keydown', (e) => {
            const l = items(), i = l.indexOf(document.activeElement);
            if (e.key === 'ArrowDown') { e.preventDefault(); aller(i + 1); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); aller(i < 0 ? -1 : i - 1); }
            else if (e.key === 'Home') { e.preventDefault(); aller(0); }
            else if (e.key === 'End') { e.preventDefault(); aller(-1); }
            else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fermer(); declencheur?.focus(); }
            else if (e.key === 'Tab') { fermer(); declencheur?.focus(); }
        });
        aller(0);
    };

    async function ouvrirMenuReprise(btn) {
        fermerMenuReprise();
        if (!window.API?.isLoggedIn?.()) { MH.toast('Connecte-toi pour retrouver tes lectures'); return; }
        let entrees = [];
        try {
            const progress = await API.me.progress();
            // Même filtre que `lastReadTarget` (BUG-11) : une entrée sans
            // source ouvrirait le mauvais lecteur, et `getFrom` refuse de
            // toute façon de la résoudre depuis BUG-01.
            entrees = Object.entries(progress)
                .map(([id, p]) => ({ mangaId: id, ...p }))
                .filter(e => e.chapterId && e.source)
                .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
                .slice(0, 6);
        } catch (e) { MH.toast('Lectures récentes indisponibles'); return; }
        if (!entrees.length) { MH.toast('Aucune lecture en cours pour le moment'); return; }

        const fiches = await Promise.allSettled(
            entrees.map(e => API.mangas.getFrom(e.source, e.mangaId)));

        // Repli sur le miroir local de la bibliothèque quand la source ne
        // répond pas : afficher « 01J76XYD7E91K8QP6CY0Y53900 » dans un menu de
        // reprise n'aide personne à choisir, alors que le titre est déjà connu
        // hors-ligne.
        let cache = [];
        try { cache = window.Storage?.getCachedLibrary?.()?.favs || []; } catch (e) { cache = []; }
        const titreDeSecours = (id) => cache.find(f => String(f.mangaId) === String(id));

        const menu = document.createElement('div');
        menu.id = 'mhContinueMenu';
        menu.className = 'mh-continue-menu';
        menu.setAttribute('role', 'menu');
        menu.innerHTML = entrees.map((e, i) => {
            const m = fiches[i].status === 'fulfilled' ? fiches[i].value : null;
            const secours = m ? null : titreDeSecours(e.mangaId);
            const titre = m?.title || secours?.title || e.mangaId;
            const unite = MH.unitLabel(e.source, { short: true });
            return `<a role="menuitem" class="mh-cm-item" href="${MH.readerHref(e.mangaId, e.chapterId, e.source)}">
                <img src="${MH.cover(m?.coverThumb, m?.cover, secours?.cover, MH.placeholderCover(e.mangaId))}" alt="" loading="lazy">
                <span class="mh-cm-txt">
                    <span class="mh-cm-title">${MH.esc(titre)}</span>
                    <span class="mh-cm-sub">${unite} ${MH.chapNum(e.chapter)} · ${MH.relTime(e.updatedAt)}</span>
                </span>
            </a>`;
        }).join('');

        const r = btn.getBoundingClientRect();
        menu.style.top  = (r.bottom + 8) + 'px';
        // Aligné à droite du bouton, borné à la fenêtre : près du bord droit,
        // un menu ancré à gauche déborderait hors de l'écran.
        menu.style.right = Math.max(8, window.innerWidth - r.right) + 'px';
        document.body.appendChild(menu);
        window.MH.menuClavier(menu, btn, fermerMenuReprise);

        // Fermeture au clic extérieur ou à Échap — enregistrées APRÈS coup pour
        // que le clic qui vient d'ouvrir le menu ne le referme pas aussitôt.
        setTimeout(() => {
            const dehors = (ev) => { if (!ev.target.closest('#mhContinueMenu')) { fermerMenuReprise(); nettoyer(); } };
            const echap  = (ev) => { if (ev.key === 'Escape') { fermerMenuReprise(); nettoyer(); } };
            const nettoyer = () => {
                document.removeEventListener('click', dehors);
                document.removeEventListener('keydown', echap);
            };
            document.addEventListener('click', dehors);
            document.addEventListener('keydown', echap);
        }, 0);
    }

    /* ── Header HTML ─────────────────────────────────────── */
    const headerHTML = (activePage) => {
        const u = window.API?.user;
        // Mode local : plus de connexion/déconnexion — juste le profil.
        const userBlock = u ? `
          <a href="profil.html" class="header-user" title="${esc(u.username)}">
            <div class="header-avatar">${esc(u.avatar || u.username[0].toUpperCase())}</div>
            <div class="user-label">${esc(u.username)}<span class="user-sublabel">Ma bibliothèque</span></div>
          </a>` : '';

        // Cloche de notifications (connecté) + accès admin (role admin)
        const bell = u ? `
          <div class="notif-wrap" style="position:relative;display:inline-flex">
            <button class="header-icon-btn" id="btnNotif" title="Notifications" aria-haspopup="true" aria-expanded="false" aria-controls="notifDropdown"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="18" height="18" style="vertical-align:middle"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg><span id="notifBadge" style="display:none;position:absolute;top:1px;right:1px;min-width:15px;height:15px;padding:0 3px;border-radius:8px;background:#b91c1c;color:#fff;font-size:9px;font-weight:700;line-height:15px;text-align:center"></span></button>
            <div id="notifDropdown" role="group" aria-label="Notifications" style="display:none;position:absolute;right:0;top:44px;width:330px;max-height:440px;overflow-y:auto;background:var(--bg2);border:1px solid var(--border);border-radius:14px;box-shadow:0 10px 40px rgba(0,0,0,.45);z-index:200"></div>
          </div>` : '';
        // L'administration vivra dans une app dédiée (Inko Admin) — pas de
        // page admin dans l'app de lecture.
        const adminBtn = '';

        return `
        <header class="site-header">
          <a href="accueil.html" class="header-logo">
            <img src="/assets/img/icon.svg" alt="Inko" class="logo-icon" style="width:28px;height:28px;border-radius:7px">
            <span class="logo-text">Inko</span>
          </a>
          <!-- Nomme : une page porte plusieurs reperes de navigation — celui-ci,
               la barre du telephone, et jusqu'a quatre dans la colonne du profil.
               Sans nom, un lecteur d'ecran les annonce tous « navigation », et la
               navigation par reperes ne sert plus a rien : on ne peut pas choisir
               ou aller. -->
          <nav class="header-nav" aria-label="Navigation principale">
            <a href="accueil.html" class="${activePage === 'accueil' ? 'active' : ''}" data-i18n="nav.home">Accueil</a>
            <a href="catalogue.html" class="${['catalogue','serie','chapitre'].includes(activePage) ? 'active' : ''}" data-i18n="nav.catalog">Catalogue</a>
            <a href="bibliotheque.html" class="${activePage === 'bibliotheque' ? 'active' : ''}" style="position:relative"><span data-i18n="nav.library">Bibliothèque</span><span class="nav-badge" id="navLibBadge" style="display:none"></span></a>
            <a href="notes.html" class="${activePage === 'notes' ? 'active' : ''}">Journal</a>
            <a href="catalogue.html" id="navRandom" role="button" data-i18n="nav.random">Aléatoire</a>
            <a href="sources.html" class="${activePage === 'sources' ? 'active' : ''}" data-i18n="nav.sources">Sources</a>
          </nav>
          <div class="header-search">
            <span class="header-search-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="14" height="14" style="vertical-align:middle"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg></span>
            <input type="text" id="headerSearch" placeholder="Rechercher un manga…" data-i18n-ph="nav.search_ph" autocomplete="off">
            <div class="search-dropdown" id="searchDropdown"></div>
          </div>
          <div class="header-actions">
            <button class="header-icon-btn" id="btnIncognito" title="Mode incognito (lecture privée)">${window.MH.icon('incognito', 17)}</button>
            <button class="header-icon-btn" id="btnContinue" title="Reprendre ma dernière lecture" aria-haspopup="menu" aria-keyshortcuts="Shift+F10" style="display:none"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="17" height="17" style="vertical-align:middle"><polygon points="6 4 20 12 6 20 6 4" fill="currentColor" stroke="none"/></svg></button>
            <button class="header-icon-btn" id="btnRefresh" title="Vérifier les nouveaux chapitres de mes séries" aria-label="Vérifier les nouveaux chapitres de mes séries"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="17" height="17" style="vertical-align:middle"><path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/><path d="M3 21v-5h5"/></svg></button>
            <button class="header-icon-btn" id="btnMusic" title="Musique (s'ouvre dans une fenêtre qui reste en lecture)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="18" height="18" style="vertical-align:middle"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg></button>
            ${bell}
            ${adminBtn}
            <a href="parametres.html" class="header-icon-btn ${activePage === 'parametres' ? 'active' : ''}" title="Paramètres" style="text-decoration:none"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="18" height="18" style="vertical-align:middle"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg></a>
            ${userBlock}
          </div>
        </header>`;
    };

    /* ── Footer HTML ─────────────────────────────────────── */
    const footerHTML = `
    <footer class="site-footer">
      <div class="footer-inner">
        <div class="footer-brand">
          <div class="footer-logo"><img src="/assets/img/icon.svg" alt="Inko" style="width:24px;height:24px;border-radius:6px;vertical-align:middle;margin-right:6px">Inko</div>
          <p class="footer-desc">Lecteur de mangas open-source. Découvre, lis et organise ta bibliothèque, sur toutes tes plateformes.</p>
          <!-- Audit S15 : formulaire newsletter retiré — il affichait
               « Inscription confirmée ! » sans jamais envoyer la donnée
               nulle part (aucune route serveur, aucun appel réseau). -->
        </div>
        <div class="footer-col">
          <!-- Cette colonne répétait la barre du haut : « Catalogue » y est
               déjà, et « Nouveautés » comme « Top » sont la même page avec
               un tri. Un pied de page qui redit la navigation n’aide
               personne et allonge la page de trois lignes mortes. Restent
               les deux destinations qui ne sont nulle part ailleurs. -->
          <h2>Tes fichiers</h2>
          <ul>
            <li><a href="import.html">Importer un fichier</a></li>
            <li><a href="downloads.html">Téléchargements</a></li>
          </ul>
        </div>
        <div class="footer-col">
          <h2>Projet</h2>
          <ul>
            <!-- Audit UX-03 : « Forum », « Discord » et « Contact » pointaient
                 vers href="#" et affichaient « Bientôt disponible » — trois
                 liens morts sur les 22 pages, pour des espaces qui n'existent
                 pas. Remplacés par les seuls canaux réels du projet. -->
            <li><a href="https://github.com/Abdoulrazack1/Inko" target="_blank" rel="noopener noreferrer">Code source</a></li>
            <li><a href="https://github.com/Abdoulrazack1/Inko/issues" target="_blank" rel="noopener noreferrer">Signaler un bug</a></li>
            <li><a href="https://github.com/Abdoulrazack1/Inko/releases" target="_blank" rel="noopener noreferrer">Versions</a></li>
            <!-- DOC-09 : pour les auto-hébergeurs et les auteurs d'extensions. -->
            <li><a href="reference-api.html">Référence de l’API</a></li>
            <!-- ARC-10 : « Système de style » (systeme.html) est un outil de
                 développement ; il n'est plus proposé à tous dans le pied de
                 page. La page reste accessible par son adresse. -->
          </ul>
        </div>
        <div class="footer-col">
          <h2>Légal</h2>
          <ul>
            <!-- Audit UX-04 : « Conditions » pointait vers la politique de
                 confidentialité. Deux libellés, une seule page : la licence
                 (Apache-2.0) est le vrai texte qui régit l'usage du logiciel. -->
            <li><a href="confidentialite.html">Confidentialité</a></li>
            <!-- UX-05 : l'aide des raccourcis se découvre ici aussi. -->
            <li><button type="button" class="footer-lien" data-aide-raccourcis>Raccourcis clavier (?)</button></li>
            <li><a href="https://github.com/Abdoulrazack1/Inko/blob/main/LICENSE" target="_blank" rel="noopener noreferrer">Licence</a></li>
          </ul>
        </div>
      </div>
      <div class="footer-bottom">
        <p>© 2026 Inko. Tous droits réservés. Données issues des sources installées (MangaDex, RoyalRoad, Gutenberg…).</p>
        <!-- Sélecteur restauré (audit N40 v2) : la traduction runtime par texte
             source (i18n.js) couvre désormais toute l'interface. -->
        <div class="footer-lang" style="display:flex;gap:8px;align-items:center;font-size:12px;color:var(--text3)">
          <span data-i18n="common.language">Langue</span>
          <button type="button" data-setlang="fr" class="footer-lang-btn">FR</button>
          <button type="button" data-setlang="en" class="footer-lang-btn">EN</button>
        </div>
      </div>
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

    // ── Barre d'application (téléphone) ─────────────────────
    // Sur petit écran, l'en-tête devient une barre d'app : le titre de
    // l'écran, et un bouton retour sur les écrans secondaires (une fiche, un
    // réglage…). Les cinq onglets du bas n'en ont pas : ce sont des racines.
    const RACINES = ['accueil', 'catalogue', 'bibliotheque', 'recherche', 'profil'];
    function barreApp(activePage) {
        const h = document.querySelector('.site-header');
        if (!h || h.querySelector('.appbar')) return;
        const racine = RACINES.includes(activePage);
        const el = document.createElement('div');
        el.className = 'appbar' + (racine ? ' appbar--racine' : '');
        // Classe plutôt que :has() — la WebView d'Android 8 ne le connaît pas.
        if (!racine) h.classList.add('avec-retour');
        el.innerHTML = (racine ? '' : '<button type="button" class="appbar-retour" aria-label="Retour">'
            + '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg></button>')
            + '<span class="appbar-titre"></span>';
        h.querySelector('.header-logo')?.after(el);
        const titre = el.querySelector('.appbar-titre');
        const maj = () => { titre.textContent = (document.title.split('—').slice(1).join('—') || 'Inko').trim(); };
        maj();
        // Les fiches posent leur titre après chargement (« Inko — One Piece »).
        const t = document.querySelector('title');
        if (t) new MutationObserver(maj).observe(t, { childList: true, characterData: true, subtree: true });
        el.querySelector('.appbar-retour')?.addEventListener('click', () => {
            if (history.length > 1 && document.referrer && new URL(document.referrer).origin === location.origin) history.back();
            else location.href = 'accueil.html';
        });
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
            + '<button type="button" class="btn btn-sm" id="mhInviteFin">Quitter le mode invité</button>';
        document.body.prepend(b);
        b.querySelector('#mhInviteFin').addEventListener('click', () => {
            try { window.Storage?.setPref?.('modeInvite', false); } catch (e) { /* rien */ }
            bandeauInvite();
            window.MH?.toast?.('Mode invité quitté — tes lectures sont de nouveau enregistrées.');
        });
    }
    window.MH.bandeauInvite = bandeauInvite;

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
        barreApp(activePage);
        injectSkipLink();
        applyAriaLabels();
        suivreArriveeImages();
        memoriserDefilement();
        initSearch();
        initFooterButtons();
        initHeaderButtons();
        initNotifications();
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
        if (activePage) setTimeout(() => window.InkoTour?.astuce?.(activePage), 2200);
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
            oldHeader.replaceWith(wrapper.firstElementChild);
            barreApp(activePage);              // l'en-tête reconstruit perdait sa barre d'app
            initSearch();
            initNotifications();
            applyAriaLabels();                  // ré-applique les aria-label au header reconstruit (audit A2)
            _lastReadPromise = null;            // recalcule selon le nouveau compte
            window.MH.refreshContinueButton();
        };
        window.addEventListener('auth:change', window.MH._authChangeHandler);
    };

    /* ── Notifications (cloche header) ───────────────────── */
    function notifTimeAgo(d) {
        const s = Math.floor((Date.now() - new Date(d).getTime()) / 1000);
        if (s < 60) return "à l'instant";
        const m = Math.floor(s / 60); if (m < 60) return `${m} min`;
        const h = Math.floor(m / 60); if (h < 24) return `${h} h`;
        const j = Math.floor(h / 24); if (j < 30) return `${j} j`;
        return window.MH.date(d, 'courte');
    }
    function setNotifBadge(n) {
        const b = document.getElementById('notifBadge');
        if (!b) return;
        if (n > 0) { b.textContent = n > 99 ? '99+' : n; b.style.display = ''; }
        else b.style.display = 'none';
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
    /* Rendu partagé d'une notification (audit N2) : la cloche déroulante et
       la page notifications.html dupliquaient le même gabarit (icône par
       type, image, titre, corps, horodatage) — toute évolution devait être
       répliquée aux deux endroits. Source unique désormais. */
    window.MH.notifIconName = t => ({
        reply: 'comment', mention: 'comment',
        chapter: 'book', new_chapter: 'book', badge: 'award',
    }[t] || 'bell');
    window.MH.notifItemHTML = function (n, { variant = 'page', timeAgo } = {}) {
        const ago = (timeAgo || notifTimeAgo)(n.at);
        const iconName = window.MH.notifIconName(n.type);
        /* Audit AMEL-53 : une série qui publie trois fois entre deux visites
           occupait trois lignes. Elle n'en occupe plus qu'une, et la pastille
           dit combien de parutions elle recouvre — l'information perdue par le
           regroupement est ainsi rendue, sans reprendre la place. */
        // `aria-label` et pas seulement `title` : un lecteur d'écran annoncerait
        // sinon « Nouveau chapitre 8 », qui ne veut rien dire.
        const pastille = n.count > 1
            ? `<span class="nt-count" title="${n.count} parutions regroupées" aria-label="${n.count} parutions regroupées">${n.count}</span>` : '';
        if (variant === 'dropdown') {
            return `
                <a href="${esc(n.link || '#')}" data-nid="${n.id}" style="display:flex;gap:10px;padding:11px 14px;border-bottom:1px solid var(--border);text-decoration:none;color:inherit;background:${n.read ? 'transparent' : 'rgba(255,140,66,.07)'}">
                    ${n.image
                        ? `<img class="nt-cover" src="${cover(n.image)}" alt="" loading="lazy" style="flex:0 0 auto;width:34px;height:46px;object-fit:cover;border-radius:6px;background:var(--bg3)">`
                        : `<div style="flex:0 0 auto;color:var(--accent-text, var(--accent))">${window.MH.icon(iconName, 16)}</div>`}
                    <div style="min-width:0">
                        <div style="font-size:12.5px;font-weight:600;line-height:1.3">${esc(n.title || '')}${pastille}</div>
                        ${n.body ? `<div style="font-size:11.5px;color:var(--text2);line-height:1.35;margin-top:2px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${esc(n.body)}</div>` : ''}
                        <div style="font-size:10.5px;color:var(--text3);margin-top:3px">${ago}</div>
                    </div>
                </a>`;
        }
        // variant 'page' (notifications.html)
        return `
            <a class="nt-item ${n.read ? '' : 'unread'}" href="${esc(n.link || '#')}" data-nid="${n.id}">
                ${n.image
                    ? `<img class="nt-cover" src="${cover(n.image)}" alt="" loading="lazy" style="width:38px;height:52px;object-fit:cover;border-radius:7px;background:var(--bg3);flex:0 0 auto">`
                    : `<div class="nt-ico" style="color:var(--accent-text, var(--accent))">${window.MH.icon(iconName, 18)}</div>`}
                <div class="nt-body">
                    <div class="nt-title">${esc(n.title || '')}${pastille}</div>
                    ${n.body ? `<div class="nt-text">${esc(n.body)}</div>` : ''}
                    <div class="nt-when">${ago}</div>
                </div>
            </a>`;
    };

    async function renderNotifDropdown() {
        const dd = document.getElementById('notifDropdown');
        if (!dd) return;
        dd.innerHTML = `<div style="padding:18px;text-align:center;color:var(--text3);font-size:13px">Chargement…</div>`;
        let data = { items: [], unread: 0 };
        try { data = await window.API.notifications.list(30); } catch (e) { window.MH?.err?.('global.js', e); }
        setNotifBadge(data.unread || 0);
        const head = `<div style="display:flex;align-items:center;justify-content:space-between;padding:12px 14px;border-bottom:1px solid var(--border)">
            <strong style="font-size:13.5px">Notifications</strong>
            <span style="display:flex;gap:12px;align-items:center">
                <button id="notifRefresh" title="Actualiser" aria-label="Actualiser les notifications" style="background:none;border:none;color:var(--text3);font-size:11.5px;cursor:pointer;display:inline-flex;align-items:center;gap:4px">↻ Actualiser</button>
                ${data.items.length ? `<button id="notifMarkAll" style="background:none;border:none;color:var(--accent-text, var(--orange));font-size:11.5px;cursor:pointer">Tout marquer lu</button>` : ''}
                <a href="notifications.html" style="color:var(--text3);font-size:11.5px;text-decoration:none">Voir tout →</a>
            </span></div>`;
        if (!data.items.length) {
            dd.innerHTML = head + `<div style="padding:26px 16px;text-align:center;color:var(--text3);font-size:13px">Aucune notification.</div>`;
        } else {
            dd.innerHTML = head + data.items.map(n => window.MH.notifItemHTML(n, { variant: 'dropdown' })).join('');
            dd.querySelector('#notifMarkAll')?.addEventListener('click', async (e) => {
                e.preventDefault(); e.stopPropagation();
                try { await window.API.notifications.markAll(); } catch (_) { window.MH?.err?.('global.js', _); }
                setNotifBadge(0); renderNotifDropdown();
            });
            dd.querySelectorAll('[data-nid]').forEach(a => {
                a.addEventListener('click', () => { window.API.notifications.markRead(a.dataset.nid).catch(() => {}); });
            });
        }
        // Bouton Actualiser (refonte notifications, audit G.2) — présent aussi à vide
        dd.querySelector('#notifRefresh')?.addEventListener('click', (e) => {
            e.preventDefault(); e.stopPropagation();
            renderNotifDropdown();
        });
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

    /* ── DSK-05 : une notification Windows quand Inko vit réduit ──
     *
     * L'app de bureau se réduit dans la zone de notification (AMEL-93), et la
     * cloche n'interroge le hub que page VISIBLE. Le scan de fond trouvait
     * donc de nouveaux chapitres que personne ne voyait avant de rouvrir la
     * fenêtre. Dans l'app de bureau seulement, fenêtre masquée, on consulte
     * les notifications non lues toutes les cinq minutes et on annonce celles
     * arrivées depuis — jamais l'historique, jamais deux fois.
     *
     * `choisirAnnonces` est pure : elle décide, le reste ne fait qu'appeler.
     */
    function choisirAnnonces(items, dejaVu) {
        const neuves = (items || []).filter(n => n && !n.read && Number(n.id) > dejaVu)
            .sort((a, b) => Number(a.id) - Number(b.id));
        const vu = neuves.reduce((m, n) => Math.max(m, Number(n.id)), dejaVu);
        if (!neuves.length) return { vu, annonces: [] };
        // Au-delà de trois, une seule annonce qui résume : pas une rafale.
        const annonces = neuves.length > 3
            ? [{ title: 'Inko', body: `${neuves.length} nouveautés dans ta bibliothèque` }]
            : neuves.map(n => ({ title: n.title || 'Inko', body: n.body || '' }));
        return { vu, annonces };
    }
    window.MH._choisirAnnonces = choisirAnnonces;   // exposé pour les tests

    function notificationsBureau() {
        const T = window.__TAURI__;
        if (!T || window.MH._notifBureau) return;
        window.MH._notifBureau = true;
        const envoyer = (o) => (T.notification?.sendNotification
            ? T.notification.sendNotification(o)
            : T.core?.invoke?.('plugin:notification|notify', { options: o }));
        let vu = -1;   // -1 : pas encore de point de départ
        const lire = async () => {
            if (!window.API?.isLoggedIn?.()) return null;
            try { return (await window.API.notifications.list(20)).items || []; } catch (e) { return null; }
        };
        // Point de départ : ce qui existe à l'ouverture est déjà dans la cloche.
        lire().then(items => { if (items) vu = choisirAnnonces(items, 0).vu; });
        setInterval(async () => {
            if (vu < 0 || document.visibilityState === 'visible') return;
            const items = await lire();
            if (!items) return;
            const r = choisirAnnonces(items, vu);
            vu = r.vu;
            for (const a of r.annonces) { try { await envoyer(a); } catch (e) { window.MH?.err?.('global.js', e); } }
            if (r.annonces.length) window.MH.refreshNotifBadge?.();
        }, 5 * 60 * 1000);
    }

    function initNotifications() {
        notificationsBureau();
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
            if (dd.style.display === 'none') return;
            dd.style.display = 'none';
            btn.setAttribute('aria-expanded', 'false');
            // On ne reprend le focus QUE si l'on ferme au clavier. Le reprendre
            // sur un clic ailleurs arracherait le curseur à ce qu'on vient de
            // viser.
            if (rendreFocus) btn.focus();
        };
        const ouvrir = () => {
            dd.style.display = 'block';
            btn.setAttribute('aria-expanded', 'true');
            renderNotifDropdown();
            // Le panneau se remplit de façon asynchrone : viser le focus avant
            // le rendu le poserait sur un « Chargement… » qui disparaît.
            setTimeout(() => {
                if (dd.style.display !== 'block') return;
                if (!dd.hasAttribute('tabindex')) dd.setAttribute('tabindex', '-1');
                dd.focus({ preventScroll: true });
            }, 0);
        };
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (dd.style.display !== 'none') fermer(); else ouvrir();
        });
        document.addEventListener('click', (e) => {
            if (dd.style.display === 'block' && !e.target.closest('.notif-wrap')) fermer();
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && dd.style.display === 'block') { e.preventDefault(); fermer({ rendreFocus: true }); }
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
                + ' .latte, .sim-card, .note-card, .nt-item, .history-entry');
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
            img.src = window.MH.placeholderCover(graine);
        }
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
            if (abandonne) return;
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
        const bar = document.createElement('div');
        bar.id = 'inkoConsent';
        // Ancre AU-DESSUS de la barre d'onglets, comme `.mh-bandeau` plus haut.
        //
        // Il valait `bottom:12px` : sur telephone, avec son z-index de 9999
        // contre 95 pour la barre, il se posait PAR-DESSUS elle et rendait les
        // onglets « Profil » et « Plus » inatteignables — mesure faite avec
        // `elementFromPoint` au centre de chaque onglet. Un bandeau qu'on doit
        // fermer pour atteindre la navigation, alors que le voisin `.mh-bandeau`
        // reglait deja exactement ce probleme avec `--mh-barre-onglets`.
        //
        // Doublon volontaire sur `bottom` : env() est du Chrome 69, et le
        // WebView d'Android 8 jette la declaration entiere au lieu de retomber
        // sur une valeur par defaut — meme raison qu'a la ligne ~478.
        bar.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;'
            + 'bottom:calc(12px + var(--mh-barre-onglets, 0px) + env(safe-area-inset-bottom, 0px));'
            + 'z-index:9999;max-width:760px;margin:0 auto;background:var(--bg2);'
            + 'border:1px solid var(--border);border-radius:14px;box-shadow:0 10px 40px rgba(0,0,0,.45);'
            + 'padding:14px 16px;display:flex;align-items:center;gap:14px;flex-wrap:wrap';
        bar.innerHTML = `
            <div style="flex:1;min-width:220px;font-size:13px;color:var(--text2);line-height:1.5">
                Inko stocke des données locales (session, préférences) pour fonctionner et synchroniser ta bibliothèque.
                Aucune télémétrie, aucune publicité. <a href="confidentialite.html" style="color:var(--accent-text);text-decoration:underline">En savoir plus</a>.
            </div>
            <button id="inkoConsentOk" class="btn btn-primary btn-sm">J'ai compris</button>`;
        document.body.appendChild(bar);
        bar.querySelector('#inkoConsentOk').addEventListener('click', () => {
            try { localStorage.setItem('inko_consent', '1'); } catch (e) { window.MH?.err?.('global.js', e); }
            bar.remove();
        });
    }

    /* ── Web Push : abonnement navigateur (audit §6.3) ───── */
    function urlB64ToUint8(base64) {
        const pad = '='.repeat((4 - base64.length % 4) % 4);
        const b64 = (base64 + pad).replace(/-/g, '+').replace(/_/g, '/');
        const raw = atob(b64);
        const arr = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
        return arr;
    }
    window.MH.enablePush = async function () {
        try {
            if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
                window.MH.toast?.('Push non supporté par ce navigateur'); return false;
            }
            const perm = await Notification.requestPermission();
            if (perm !== 'granted') { window.MH.toast?.('Notifications refusées'); return false; }
            const reg = await navigator.serviceWorker.ready;
            const { publicKey } = await window.API.notifications.vapid();
            if (!publicKey) { window.MH.toast?.('Push non configuré côté serveur'); return false; }
            const sub = await reg.pushManager.getSubscription()
                || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8(publicKey) });
            const j = sub.toJSON();
            await window.API.notifications.subscribe({ endpoint: j.endpoint, keys: j.keys });
            window.MH.toast?.('Notifications push activées ✓');
            return true;
        } catch (e) { window.MH.toast?.('Push : ' + e.message); return false; }
    };

    /* ── Live search ─────────────────────────────────────── */
    function initSearch() {
        const input    = document.getElementById('headerSearch');
        const dropdown = document.getElementById('searchDropdown');
        if (!input || !dropdown) return;

        // Audit R2 : sémantique ARIA combobox — le champ est annoncé comme
        // « recherche avec suggestions », le dropdown comme listbox, et
        // l'option active est suivie via aria-activedescendant.
        input.setAttribute('role', 'combobox');
        input.setAttribute('aria-expanded', 'false');
        input.setAttribute('aria-controls', 'searchDropdown');
        input.setAttribute('aria-autocomplete', 'list');
        dropdown.setAttribute('role', 'listbox');

        let selIdx = -1;   // option surlignée au clavier (audit R1)

        function openDropdown()  { dropdown.classList.add('open');    input.setAttribute('aria-expanded', 'true'); }
        function closeDropdown() { dropdown.classList.remove('open'); input.setAttribute('aria-expanded', 'false'); selIdx = -1; input.removeAttribute('aria-activedescendant'); }

        function options() { return [...dropdown.querySelectorAll('a.search-result-item')]; }
        function highlight() {
            const opts = options();
            opts.forEach((o, i) => {
                o.classList.toggle('kbd-active', i === selIdx);
                o.style.background = i === selIdx ? 'var(--bg4)' : '';
                o.setAttribute('aria-selected', i === selIdx ? 'true' : 'false');
            });
            if (selIdx >= 0 && opts[selIdx]) {
                input.setAttribute('aria-activedescendant', opts[selIdx].id);
                opts[selIdx].scrollIntoView({ block: 'nearest' });
            } else input.removeAttribute('aria-activedescendant');
        }

        function render(results, q) {
            selIdx = -1;
            if (!results.length) {
                window.MH.poserEtatVide(dropdown, {
                    titre: 'Aucun résultat', densite: 'compact',
                    texte: q ? `Rien ne correspond à « ${q} ».` : '',
                });
            } else {
                dropdown.innerHTML = results.map((m, i) => `
                  <a href="serie.html?id=${encodeURIComponent(m.id)}" class="search-result-item" role="option" id="searchOpt${i}" aria-selected="false">
                      <img src="${cover(m.coverThumb, m.cover)}" alt="" loading="lazy" data-repli="masquer">
                      <div class="search-result-info">
                          <div class="title">${esc(m.title)}</div>
                          <div class="meta">${esc(m.author || '')} ${m.year ? `· ${m.year}` : ''}</div>
                      </div>
                  </a>`).join('');
            }
            if (q && q.length > 0) {
                dropdown.innerHTML += `<a href="catalogue.html?q=${encodeURIComponent(q)}" class="search-result-item" role="option" id="searchOptAll" aria-selected="false" style="justify-content:center;color:var(--accent-text, var(--orange));font-size:12.5px;font-weight:500;border-top:1px solid var(--border);padding:10px">Voir tous les résultats →</a>`;
            }
            openDropdown();
        }

        let timeout, lastQ;
        let popularCache = null;   // audit R4 : les suggestions « populaires » du focus ne sont chargées qu'une fois
        // Audit R3 : quand le catalogue est en mode « Toutes les sources »,
        // la recherche rapide interroge l'agrégat multi-sources — fini le
        // « Aucun résultat » sur un titre présent sur une autre source.
        function allSourcesMode() {
            try { return localStorage.getItem('inko_cat_allsrc') === '1'; } catch (e) { return false; }
        }
        async function go(q) {
            lastQ = q;
            try {
                let results;
                if (q && allSourcesMode() && API.mangas.searchAll) {
                    const data = await API.mangas.searchAll(q, 4);
                    // Dédoublonne par titre normalisé, 6 suggestions max
                    const seen = new Set();
                    results = (data.results || []).filter(m => {
                        const k = (m.title || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
                        if (!k || seen.has(k)) return false;
                        seen.add(k); return true;
                    }).slice(0, 6);
                } else if (q) {
                    const data = await API.mangas.search({ q, limit: 6 });
                    results = data.results || [];
                } else {
                    if (!popularCache) popularCache = (await API.mangas.popular({ limit: 6 })).results || [];
                    results = popularCache;
                }
                if (q === lastQ) render(results, q);
            } catch(e) {
                dropdown.innerHTML = `<div style="padding:14px;text-align:center;color:#ef4444;font-size:12.5px">Erreur de recherche</div>`;
                openDropdown();
            }
        }

        input.addEventListener('focus', () => go(input.value.trim()));
        input.addEventListener('input', () => {
            clearTimeout(timeout);
            const q = input.value.trim();
            timeout = setTimeout(() => go(q), 250);
        });
        document.addEventListener('click', e => {
            if (!input.closest('.header-search').contains(e.target)) closeDropdown();
        });
        input.addEventListener('keydown', e => {
            const open = dropdown.classList.contains('open');
            // Audit R1 : navigation clavier dans les suggestions
            if (e.key === 'ArrowDown' && open) {
                e.preventDefault();
                selIdx = Math.min(options().length - 1, selIdx + 1);
                highlight(); return;
            }
            if (e.key === 'ArrowUp' && open) {
                e.preventDefault();
                selIdx = Math.max(-1, selIdx - 1);
                highlight(); return;
            }
            if (e.key === 'Escape') { closeDropdown(); input.blur(); return; }
            if (e.key === 'Enter') {
                const opts = options();
                if (open && selIdx >= 0 && opts[selIdx]) {
                    closeDropdown();
                    window.location.href = opts[selIdx].href;   // suggestion choisie au clavier
                    return;
                }
                if (input.value.trim()) {
                    closeDropdown();
                    window.location.href = `recherche.html?q=${encodeURIComponent(input.value.trim())}`;
                }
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
            } catch(e) { MH.toast('Erreur de chargement'); }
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
        btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" width="20" height="20"><polyline points="18 15 12 9 6 15"/></svg>';
        btn.style.cssText = 'position:fixed;right:20px;bottom:22px;z-index:900;width:42px;height:42px;border-radius:50%;border:1px solid var(--border);background:var(--orange);color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:0 6px 18px rgba(0,0,0,.35);opacity:0;transform:translateY(12px);pointer-events:none;transition:opacity var(--transition),transform var(--transition)';
        btn.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
        document.body.appendChild(btn);
        const onScroll = () => {
            const show = window.scrollY > 600;
            btn.style.opacity = show ? '1' : '0';
            btn.style.transform = show ? 'translateY(0)' : 'translateY(12px)';
            btn.style.pointerEvents = show ? 'auto' : 'none';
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
                if (window.MH[pret]) continue;
                await new Promise((ok, ko) => {
                    const sc = document.createElement('script');
                    sc.src = src;
                    sc.onload = ok; sc.onerror = ko;
                    document.head.appendChild(sc);
                });
            }
        } catch (e) { MH.toast('Télécommande indisponible hors ligne'); return; }
        return window.MH.telecommande?.ouvrir();
    };

    /* ── Palette de commandes (Ctrl/Cmd+K) ──────────────── */
    window.MH.openCommandPalette = function () {
        if (document.getElementById('cmdPalette')) return;
        const I = window.MH.icon;
        const nav = [
            { label: 'Accueil', icon: I('home'), go: 'accueil.html' },
            { label: 'Catalogue', icon: I('catalogue'), go: 'catalogue.html' },
            { label: 'Ma bibliothèque', icon: I('book'), go: 'bibliotheque.html' },
            { label: 'Journal de lecture', icon: I('bookmark'), go: 'notes.html' },
            { label: 'Recherche globale', icon: I('search'), go: 'recherche.html' },
            { label: 'Statistiques', icon: I('chart'), go: 'stats.html' },
            { label: 'Collections', icon: I('folder'), go: 'collections.html' },
            { label: 'Sources', icon: I('puzzle'), go: 'sources.html' },
            { label: 'Paramètres', icon: I('gear'), go: 'parametres.html' },
            { label: 'Lecture aléatoire', icon: I('dice'), act: () => document.getElementById('navRandom')?.click() },
            { label: 'Reprendre ma lecture', icon: I('play'), act: async () => { const t = await window.MH.lastReadTarget?.(); if (t) location.href = t.href; else MH.toast('Aucune lecture en cours'); } },
            { label: 'Télécommande', icon: I('play'), act: () => window.MH.ouvrirTelecommande() },
            // UX-05 : l'aide existait (touche ?) mais rien ne la montrait.
            { label: 'Raccourcis clavier (?)', icon: I('gear'), act: () => window.MH.executerRaccourci('aide') },
        ];
        const ov = document.createElement('div');
        ov.id = 'cmdPalette';
        ov.style.cssText = 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:10000;background:rgba(0,0,0,.55);backdrop-filter:blur(3px);display:flex;align-items:flex-start;justify-content:center;padding-top:12vh';
        ov.innerHTML = `<div style="width:560px;max-width:92vw;background:var(--bg2);border:1px solid var(--border);border-radius:14px;box-shadow:0 24px 70px rgba(0,0,0,.55);overflow:hidden">
            <input id="cmdInput" type="text" placeholder="Rechercher un manga, aller à une page…" autocomplete="off"
                style="width:100%;box-sizing:border-box;background:var(--bg3);border:none;border-bottom:1px solid var(--border);color:var(--text);font-size:15px;padding:16px 18px;outline:none">
            <div id="cmdList" style="max-height:52vh;overflow-y:auto"></div>
            <div style="padding:8px 14px;font-size:11px;color:var(--text3);border-top:1px solid var(--border);display:flex;gap:14px">
                <span><kbd>↑↓</kbd> naviguer</span><span><kbd>↵</kbd> ouvrir</span><span><kbd>Échap</kbd> fermer</span></div>
        </div>`;
        document.body.appendChild(ov);
        const input = ov.querySelector('#cmdInput');
        const list = ov.querySelector('#cmdList');
        let items = [], sel = 0, seq = 0;
        const close = () => ov.remove();
        ov.addEventListener('click', e => { if (e.target === ov) close(); });

        const rowHTML = (it, i) => `<div class="cmd-row" data-i="${i}" style="display:flex;align-items:center;gap:12px;padding:11px 16px;cursor:pointer;${i===sel?'background:var(--bg4)':''}">
            ${it.cover ? `<img src="${esc(it.cover)}" style="width:30px;height:40px;object-fit:cover;border-radius:4px" data-repli="cacher">` : `<span style="width:30px;text-align:center;font-size:17px">${it.icon||'•'}</span>`}
            <span style="flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:13.5px">${esc(it.label)}</span>
            ${it.tag ? `<span style="font-size:10.5px;color:var(--text3)">${esc(it.tag)}</span>` : ''}</div>`;
        const paint = () => {
            list.innerHTML = items.map(rowHTML).join('') || `<div style="padding:18px;color:var(--text3);font-size:13px;text-align:center">Aucun résultat</div>`;
            list.querySelectorAll('.cmd-row').forEach(r => {
                r.addEventListener('mouseenter', () => { sel = +r.dataset.i; highlight(); });
                r.addEventListener('click', () => run(items[+r.dataset.i]));
            });
        };
        const highlight = () => list.querySelectorAll('.cmd-row').forEach((r,i) => r.style.background = i===sel ? 'var(--bg4)' : '');
        const run = (it) => { if (!it) return; close(); if (it.act) it.act(); else if (it.go) location.href = it.go; };
        const filterNav = (q) => nav.filter(n => n.label.toLowerCase().includes(q.toLowerCase()));

        async function update() {
            const q = input.value.trim();
            if (!q) { items = nav.slice(); sel = 0; paint(); return; }
            items = filterNav(q); sel = 0; paint();
            const my = ++seq;
            try {
                const data = await API.mangas.search({ q, limit: 6 });
                if (my !== seq) return;
                const results = (data.results || []).map(m => ({
                    label: m.title, tag: m.author || '', cover: m.coverThumb || m.cover,
                    go: `serie.html?id=${encodeURIComponent(m.id)}&source=${encodeURIComponent(API.sources.current||'')}`,
                }));
                items = filterNav(q).concat(results); paint();
            } catch (e) { window.MH?.err?.('global.js', e); }
        }
        let t; input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(update, 220); });
        ov.addEventListener('keydown', e => {
            if (e.key === 'Escape') { e.preventDefault(); close(); }
            else if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(items.length-1, sel+1); highlight(); list.querySelector(`[data-i="${sel}"]`)?.scrollIntoView({block:'nearest'}); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel-1); highlight(); list.querySelector(`[data-i="${sel}"]`)?.scrollIntoView({block:'nearest'}); }
            else if (e.key === 'Enter') { e.preventDefault(); run(items[sel]); }
        });
        update();
        setTimeout(() => input.focus(), 30);
    };

    /* ── Raccourcis clavier globaux ──────────────────────── */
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
            if (e.key === 'Escape') { document.getElementById('mhShortcuts')?.remove(); return; }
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
        { id: 'aleatoire',  defaut: 'r', label: 'Lecture aleatoire' },
        { id: 'reprendre',  defaut: 'c', label: 'Reprendre la lecture' },
        { id: 'bibliotheque', defaut: 'b', label: 'Ma bibliotheque' },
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
            case 'recherche':    document.getElementById('headerSearch')?.focus(); break;
            case 'aleatoire':    document.getElementById('navRandom')?.click(); break;
            case 'bibliotheque': window.location.href = 'bibliotheque.html'; break;
            case 'accueil':      window.location.href = 'accueil.html'; break;
            case 'reprendre': {
                const last = await window.MH.lastReadTarget?.();
                if (last) window.location.href = last.href; else MH.toast('Aucune lecture en cours');
                break;
            }
            case 'musique': window.MH.openMusic?.(); break;
            case 'aide': toggleShortcutsHelp(); break;
        }
    };

    function toggleShortcutsHelp() {
        const ex = document.getElementById('mhShortcuts');
        if (ex) { ex.remove(); return; }
        // L'aide lit la configuration REELLE : la presenter en dur la ferait
        // mentir des la premiere personnalisation.
        const rows = window.MH.raccourcis()
            .filter(r => r.touche)
            .map(r => [r.touche, r.label])
            .concat([['Ctrl+K', 'Palette de commandes'], ['Echap', 'Fermer']]);
        const ov = document.createElement('div');
        ov.id = 'mhShortcuts';
        ov.style.cssText = 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:9999;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.55);backdrop-filter:blur(2px)';
        ov.innerHTML = `<div style="background:var(--bg2);border:1px solid var(--border);border-radius:14px;padding:22px 24px;min-width:300px;max-width:90vw;box-shadow:0 20px 60px rgba(0,0,0,.5)">
            <div style="font-family:var(--font-head);font-size:17px;font-weight:700;margin-bottom:14px">Raccourcis clavier</div>
            ${rows.map(([k, l]) => `<div style="display:flex;justify-content:space-between;align-items:center;gap:24px;padding:6px 0;font-size:13.5px;color:var(--text2)"><span>${l}</span><kbd style="background:var(--bg4);border:1px solid var(--border2);border-radius:6px;padding:2px 9px;font-family:var(--font-mono);color:var(--text)">${k}</kbd></div>`).join('')}
            <div style="text-align:right;margin-top:14px"><button class="btn btn-primary btn-sm" id="mhShortcutsClose">Fermer</button></div>
        </div>`;
        ov.addEventListener('click', (e) => { if (e.target === ov) ov.remove(); });
        document.body.appendChild(ov);
        document.getElementById('mhShortcutsClose')?.addEventListener('click', () => ov.remove());
    }

    /* ── Mises à jour de l'app (releases GitHub publiées par l'admin) ── */
    const UPDATE_EXE = 'https://github.com/Abdoulrazack1/Inko/releases/latest/download/Inko-Setup.exe';
    function cmpVer(a, b) {
        const pa = String(a || '0').replace(/^v/, '').split('.'), pb = String(b || '0').replace(/^v/, '').split('.');
        for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
            const d = (parseInt(pa[i], 10) || 0) - (parseInt(pb[i], 10) || 0);
            if (d) return d;
        }
        return 0;
    }
    /* ── Le résultat de la dernière interrogation de GitHub ──────
     *
     * Sans mémoire, chaque CHARGEMENT DE PAGE consommait un appel à l'API
     * GitHub. Le quota anonyme est de soixante par heure et par ADRESSE IP —
     * partagé, donc, avec tout ce qui interroge GitHub depuis le même réseau.
     * Une session de lecture soutenue l'épuisait, et l'app cessait alors de
     * voir les nouvelles versions.
     *
     * Six heures : assez pour qu'une journée de navigation coûte quatre
     * appels au lieu de deux cents, assez peu pour qu'une version publiée le
     * matin soit vue le jour même.
     */
    const CLE_MAJ = 'inko_maj_cache';
    const MAJ_TTL = 6 * 3600 * 1000;
    function lireCacheMaj() {
        try {
            const c = JSON.parse(localStorage.getItem(CLE_MAJ) || 'null');
            if (c && typeof c.latest === 'string' && typeof c.at === 'number') return c;
        } catch (e) { /* stockage refusé ou illisible */ }
        return null;
    }

    /**
     * DSK-02 : les notes d'une release GitHub (Markdown) en quelques lignes
     * lisibles dans une fenêtre de confirmation : titres, puces et emphase
     * retirés, liens réduits à leur texte, au plus huit lignes.
     */
    function resumerNotes(corps) {
        return String(corps || '').split(/\r?\n/)
            .filter(l => !/^\s{0,3}#{1,6}\s/.test(l))   // les titres de section ne sont pas des changements
            .map(l => l.replace(/^\s{0,3}([-*+]\s+|\d+[.)]\s+|>\s?)/, '')
                .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
                .replace(/[*_`]{1,3}([^*_`]+)[*_`]{1,3}/g, '$1')
                // Les balises, sans regex : « <scr<b>ipt> » en laisserait une derrière
                // elle. Un « < » seul (« Android < 8 ») garde son texte.
                .split('<').map((m, i) => (i ? m.slice(m.indexOf('>') + 1) : m)).join('').replace(/>/g, '')
                .trim())
            .filter(l => l && !/^[-=*_]{3,}$/.test(l) && !/^full changelog/i.test(l))
            .slice(0, 8)
            .map(l => (l.length > 140 ? l.slice(0, 139) + '…' : l));
    }
    window.MH._resumerNotes = resumerNotes;

    window.MH.appUpdates = {
        exeUrl: UPDATE_EXE,
        /* → { current, latest, hasUpdate, echec, deCache }
         *
         * `echec` porte la RAISON quand la vérification n'a pas abouti, et
         * c'est le point de tout ceci.
         *
         * Avant, un échec rendait `hasUpdate: false` — indiscernable d'un
         * « tu es à jour ». La page Paramètres affichait donc « Tu as la
         * dernière version ✓ » alors que GitHub n'avait pas répondu du tout.
         * Une vérification qui n'a pas eu lieu ne doit pas s'annoncer comme
         * rassurante ; c'est une affirmation qu'on n'a pas les moyens de
         * faire.
         *
         * `current` reste nul en développement (pas d'`APP_VERSION`, posé par
         * le lanceur Tauri) : là il n'y a rien à vérifier, et ce n'est pas un
         * échec.
         */
        async check({ forcer = false } = {}) {
            const h = await window.API.health();
            if (!h.version) return { current: null, latest: null, hasUpdate: false, echec: null };

            const verdict = (latest, echec, deCache, notes) => ({
                current: h.version, latest: latest || null,
                hasUpdate: !!latest && cmpVer(latest, h.version) > 0,
                echec: echec || null, deCache: !!deCache,
                notes: Array.isArray(notes) ? notes : [],
            });

            const cache = lireCacheMaj();
            if (!forcer && cache && Date.now() - cache.at < MAJ_TTL) return verdict(cache.latest, null, true, cache.notes);

            let reponse;
            try {
                const ctrl = new AbortController();
                const t = setTimeout(() => ctrl.abort(), 12000);
                reponse = await fetch('https://api.github.com/repos/Abdoulrazack1/Inko/releases/latest',
                    { headers: { Accept: 'application/vnd.github+json' }, signal: ctrl.signal });
                clearTimeout(t);
            } catch (e) {
                window.MH?.err?.('appUpdates.check', e);
                // Un relevé périmé vaut mieux que rien : il dit au moins ce
                // qui existait il y a quelques heures. Mais il est marqué.
                if (cache) return verdict(cache.latest, 'GitHub injoignable — relevé daté', true);
                return verdict('', 'GitHub injoignable');
            }

            // Le quota épuisé répond 403 avec un corps explicite. Le lire comme
            // « pas de nouvelle version » était l'erreur : c'est « je n'ai pas
            // pu regarder ».
            if (reponse.status === 403 || reponse.status === 429) {
                const reste = reponse.headers.get('x-ratelimit-remaining');
                const quota = reste === '0';
                const raison = quota
                    ? 'Quota GitHub épuisé — nouvelle tentative dans une heure'
                    : 'GitHub a refusé la requête (' + reponse.status + ')';
                if (cache) return verdict(cache.latest, raison + ' — relevé daté', true);
                return verdict('', raison);
            }
            if (!reponse.ok) {
                if (cache) return verdict(cache.latest, 'GitHub a répondu ' + reponse.status + ' — relevé daté', true);
                return verdict('', 'GitHub a répondu ' + reponse.status);
            }

            let latest = '', notes = [];
            try {
                const j = await reponse.json();
                latest = (j.tag_name || '').replace(/^v/, '');
                notes = resumerNotes(j.body);
            } catch (e) { window.MH?.err?.('appUpdates.check', e); }
            if (!latest) {
                if (cache) return verdict(cache.latest, 'Réponse GitHub inattendue — relevé daté', true);
                return verdict('', 'Réponse GitHub inattendue');
            }

            try { localStorage.setItem(CLE_MAJ, JSON.stringify({ latest, notes, at: Date.now() })); }
            catch (e) { /* stockage refusé : on vérifiera à nouveau, sans plus */ }
            return verdict(latest, null, false, notes);
        },
        download() { window.open(UPDATE_EXE, '_blank'); },
        // Télécharge ET installe directement (app desktop) : le backend récupère
        // l'installeur et le lance ; NSIS ferme Inko, met à jour, relance.
        // Repli navigateur si l'endpoint n'est pas dispo (hors app installée).
        async install(info) {
            // DSK-02 : on installait sans dire CE QUI change. Les notes de la
            // release (déjà reçues avec le numéro de version) passent avant
            // la question — c'est là qu'elles servent à décider.
            let r = info;
            if (!r) { try { r = await this.check(); } catch (e) { r = null; } }
            const notes = (r && r.notes) || [];
            const ok = await MH.confirm('Installer la mise à jour maintenant ?', {
                title: r && r.latest ? 'Inko v' + r.latest : undefined,
                message: (notes.length ? 'Ce qui change :\n' + notes.map(n => '• ' + n).join('\n') + '\n\n' : '')
                    + 'Inko va se fermer quelques secondes pour installer la nouvelle version, puis rouvrir automatiquement.',
                okText: 'Installer maintenant',
            });
            if (!ok) return;
            try {
                const r = await fetch((window.API?.base || '/api') + '/app/update', { method: 'POST' })
                    .then(x => x.json());
                if (r.ok) { MH.toast('Téléchargement de la mise à jour… Inko va redémarrer.', 6000); return; }
                throw new Error(r.error || 'échec');
            } catch (e) {
                // Pas d'app desktop (ou erreur) → téléchargement navigateur
                MH.toast('Téléchargement de l’installeur dans ton navigateur…');
                window.open(UPDATE_EXE, '_blank');
            }
        },
    };
    // Vérification À CHAQUE lancement (l'app desktop redémarre à chaque
    // ouverture ; l'appel GitHub est léger). Le bandeau reste tant que la
    // nouvelle version n'est pas installée ; « Plus tard » ne masque que
    // CETTE version — une version encore plus récente ré-affiche le bandeau.
    window.MH._maybeShowUpdateBar = async function () {
        try {
            if (document.getElementById('appUpdateBar')) return;
            const r = await MH.appUpdates.check();
            // L'échec reste MUET ici, délibérément : ce bandeau n'a pas été
            // demandé. Annoncer « impossible de vérifier » à chaque page
            // serait du bruit sur un problème que l'utilisateur ne peut pas
            // régler. La page Paramètres, elle, répond à un geste — et là
            // taire l'échec serait mentir, puisqu'on affichait « tu as la
            // dernière version » sans avoir rien pu vérifier.
            if (!r.hasUpdate) return;
            let dismissed = '';
            try { dismissed = localStorage.getItem('inko_upd_dismissed') || ''; } catch (e) { window.MH?.err?.('global.js', e); }
            if (dismissed && cmpVer(dismissed, r.latest) >= 0) return;   // déjà refusé cette version
            const bar = document.createElement('div');
            bar.id = 'appUpdateBar';
            bar.style.cssText = 'position:sticky;top:0;z-index:9997;background:#17161a;color:#fff;border-bottom:2px solid var(--accent,#c1531b);padding:10px 16px;font-size:13.5px;display:flex;gap:12px;align-items:center;justify-content:center;flex-wrap:wrap';
            bar.innerHTML = '<span>🎉 Une nouvelle version d’Inko est disponible — <strong>v' + esc(r.latest) + '</strong> (tu as la v' + esc(r.current) + ')</span>' +
                '<button id="updDl" style="background:#fff;border:none;color:#17161a;border-radius:8px;padding:6px 16px;cursor:pointer;font-size:12.5px;font-weight:700">⬇ Télécharger</button>' +
                '<button id="updLater" style="background:none;border:none;color:#fff;text-decoration:underline;cursor:pointer;font-size:12px">Plus tard</button>';
            bar.querySelector('#updDl').onclick = () => MH.appUpdates.install(r);
            bar.querySelector('#updLater').onclick = () => { bar.remove(); try { localStorage.setItem('inko_upd_dismissed', r.latest); } catch (e) { window.MH?.err?.('global.js', e); } };
            document.body.prepend(bar);
        } catch (e) { /* hors-ligne : au prochain lancement */ }
    };
    MH._maybeShowUpdateBar();

    /* ── Bandeau : base habituelle injoignable (repli embarqué) ── */
    (async function () {
        try {
            if (sessionStorage.getItem('inko_dbfb_seen')) return;
            const h = await window.API.health();
            if (!h.dbFallback || document.getElementById('dbFallbackBar')) return;
            const bar = document.createElement('div');
            bar.id = 'dbFallbackBar';
            bar.style.cssText = 'position:sticky;top:0;z-index:9998;background:#a83232;color:#fff;padding:10px 16px;font-size:13px;display:flex;gap:12px;align-items:center;justify-content:center;text-align:center';
            bar.innerHTML = '<span>Ta base de données habituelle est injoignable — Inko tourne sur une base temporaire (ta bibliothèque n’est pas perdue). Redémarre MySQL puis relance Inko pour la retrouver.</span>' +
                '<button style="background:rgba(255,255,255,.18);border:none;color:#fff;border-radius:8px;padding:5px 12px;cursor:pointer;font-size:12px">OK</button>';
            bar.querySelector('button').onclick = () => { bar.remove(); try { sessionStorage.setItem('inko_dbfb_seen', '1'); } catch (e) { window.MH?.err?.('global.js', e); } };
            document.body.prepend(bar);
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
                MH.toast('AniList connecté ✓');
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
        for (const f of ['une-main.js', 'tirer-rafraichir.js']) {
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
            const PAGES = ['catalogue', 'bibliotheque', 'serie', 'chapitre', 'stats', 'profil', 'notifications'];
            if (PAGES.some(p => !vues.includes(p))) loadTour(false);
        }
    } catch (e) { window.MH?.err?.('global.js', e); }

})();
