// widgets.js — ce que l'écran d'accueil du téléphone montre d'Inko (P3.5, PLT-12)
// ------------------------------------------------------------
// Dans l'APK seulement (build-mobile-www.js). Un widget est réveillé par le
// lanceur, souvent sans page ni réseau : il ne demande rien, c'est la page qui
// lui pousse ce qu'elle sait. Elle ne fait AUCUN appel pour ça : elle redonne
// ce que l'accueil et les lecteurs viennent d'obtenir. Les phrases (« 3 chapitres
// à lire · hier ») se composent côté Android, à l'heure où elles sont lues.
//
// Un écran d'accueil se voit par-dessus l'épaule : ni catégorie cachée, ni série
// réservée aux adultes. La lecture privée s'arrête plus haut, dans les lecteurs.
(function () {
    'use strict';
    const W = window.Capacitor?.Plugins?.InkoWidget, N = window.INKO_NATIF;
    if (!N || !W?.maj) return;
    const FILE = 'inko_widget_file', MAX = 6;   // six entrées tiennent sur le plus grand

    /** Une panne de widget n'interrompt jamais ce qu'on faisait. */
    async function doucement(f) {
        try { return await f(); } catch (e) { window.MH?.err?.('widgets.js', e); return null; }
    }

    // `encodeURIComponent` laisse passer !'()*~, que RaccourcisPlugin refuse : sur
    // six identifiants réalistes, cinq étaient rejetés, dont « k-on! ». L'appui
    // ouvrait alors l'application sans rien dire. On encode donc plus strictement
    // du côté qui FABRIQUE le lien, sans élargir le garde-fou de l'autre côté.
    function encoderStrict(v) {
        return encodeURIComponent(String(v)).replace(/[!'()*~]/g,
            (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
    }
    const lien = (page, params) => `/${page}?` + Object.entries(params).map(([k, v]) => `${k}=${encoderStrict(v ?? '')}`).join('&');
    const versSerie = (id, source) => lien('serie.html', { id, source });

    // ── Les couvertures : une clé dans les données, l'image à part ──
    const adresses = new Map();
    /** Le nom de fichier de l'image côté Android : deux FNV-1a, 16 chiffres. */
    function cleDe(url) {
        let a = 0x811c9dc5, b = 0x1000193;
        for (let i = 0; i < url.length; i++) {
            const c = url.charCodeAt(i);
            a = Math.imul(a ^ c, 0x01000193);
            b = Math.imul(b ^ c, 0x5bd1e995);
        }
        return [a, b].map((n) => (n >>> 0).toString(16).padStart(8, '0')).join('');
    }
    function couverture(brute) {
        if (!brute || /^(data|blob):/.test(brute)) return '';
        const u = window.MH?.proxify?.(brute) || brute;
        const url = u.startsWith('/') ? (window.INKO_HUB || '') + u : u;
        if (!/^https?:/.test(url)) return '';
        const cle = cleDe(url);
        adresses.set(cle, url);
        return cle;
    }
    /** Android répond avec les images qu'il n'a pas : on les lui fait chercher, une par une. */
    async function completer(r) {
        let toutes = true;
        for (const cle of r?.manquent || []) {
            const url = adresses.get(cle);
            if (url && (await W.couverture({ cle, url, agent: navigator.userAgent }))?.ok === false) toutes = false;
        }
        return toutes;
    }

    const montrable = (id, f, source) => !window.MH?.cachees?.discrete?.(f)
        && !window.MH?.cachees?.serieCachee?.(id)
        && !window.MH?.isAdultManga?.(f, source);
    const pousser = (type, donnees) => doucement(async () => completer(await W.maj({ type, donnees: JSON.stringify(donnees) })));

    // ── Ce que chaque page sait ─────────────────────────────
    N.widgets = {
        /** Un lecteur vient d'enregistrer sa position. */
        lecture({ manga, source, chapitre, page = 0, pages = 0, pct = 0, lecteur = 'chapitre.html' }) {
            if (!manga?.id || !chapitre?.id || !montrable(manga.id, manga, source)) return null;
            return doucement(async () => completer(await W.majReprise({
                titre: manga.title || 'Inko', chapitre: String(chapitre.chapter ?? ''), page, pages, pct,
                lien: lien(lecteur, { manga: manga.id, chapter: chapitre.id, source }),
                cle: couverture(manga.cover),
            })));
        },
        /** Un chapitre fini : il quitte « Nouveaux chapitres » et compte pour l'objectif. */
        lu: (mangaId) => doucement(() => W.lu({ serie: String(mangaId) })),
        /** La déconnexion, un autre profil : l'écran d'accueil ne dit plus rien. */
        oublier() {
            enCours = '';
            try { localStorage.removeItem(FILE); } catch (e) { /* stockage refusé */ }
            return doucement(() => W.oublier());
        },
        /** La même image pour la voix (ROM-07) : sa clé, et où la trouver. */
        vignette(brute) { const cle = couverture(brute); return cle ? { cle, url: adresses.get(cle) } : null; },
        etat: () => doucement(() => W.etat()),
        poser: (type) => doucement(async () => (await W.poser({ type })).ok),
    };

    function nouveautes(series) {
        const l = series.filter((f) => montrable(f.mangaId, f, f.source));
        return pousser('nouveautes', {
            total: l.length,
            entrees: l.slice(0, MAX).map((f) => ({
                t: f.perso?.title || f.title || '', n: Number(f.unreadCount) || 0, le: f.latestAt ? new Date(f.latestAt).getTime() : 0,
                l: versSerie(f.mangaId, f.source), c: couverture(f.perso?.cover || f.cover),
            })),
        });
    }

    /** La file change depuis n'importe quelle fiche : on la relit, sans rien pousser si elle n'a pas bougé. */
    let enCours = '';
    async function file() {
        const l = (window.UserData?.file?.() || []).filter((e) => montrable(e.id, null, e.source));
        const donnees = { total: l.length, entrees: l.slice(0, MAX).map((e) => ({ t: e.title || '', l: versSerie(e.id, e.source), c: couverture(e.cover) })) };
        const texte = JSON.stringify(donnees);
        if (enCours === texte) return;
        try { if (localStorage.getItem(FILE) === texte) return; } catch (e) { /* stockage refusé : on pousse à chaque fois */ }
        enCours = texte;
        // Oubliée d'abord : si une couverture manque, l'ancienne file resterait notée
        // comme affichée, et y revenir ne repeindrait plus le widget.
        try { localStorage.removeItem(FILE); } catch (e) { /* idem */ }
        const complet = await pousser('file', donnees);
        if (enCours !== texte) return;
        enCours = '';
        // Retenue une fois les couvertures là : page quittée ou réseau coupé
        // avant, la prochaine page reprend où l'on en était.
        if (complet) try { localStorage.setItem(FILE, texte); } catch (e) { /* idem */ }
    }

    /** Un compte par jour, pas un total : le widget refait la somme quand le jour change. */
    function objectif(stats) {
        const jours = {}, d = new Date(), deux = (n) => String(n).padStart(2, '0');
        let dernier = '';
        for (let i = 0; i < 7; i++) {
            const k = `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`, n = (stats?.heatmap || {})[k] || 0;
            if (n) { jours[k] = n; dernier = dernier || k; }
            d.setDate(d.getDate() - 1);
        }
        return pousser('objectif', { jours, dernier, cible: window.MH?.objectifHebdo?.() || 0, serie: stats?.streak?.current || 0 });
    }

    document.addEventListener('accueil:nouveautes', (e) => { nouveautes(/** @type {CustomEvent} */ (e).detail); });
    document.addEventListener('accueil:stats', (e) => { objectif(/** @type {CustomEvent} */ (e).detail); });
    // Les widgets parlent la langue d'Inko, pas celle du téléphone.
    const parler = () => doucement(() => W.langue?.({ code: window.MH?.lang || 'fr' }));
    window.addEventListener('load', parler);
    window.addEventListener('i18n:change', parler);
    const siConnecte = () => { if (window.API?.isLoggedIn?.()) file(); };
    window.addEventListener('load', () => setTimeout(siConnecte, 1500));
    document.addEventListener('visibilitychange', () => { if (document.hidden) siConnecte(); });
})();
