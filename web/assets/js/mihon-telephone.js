// mihon-telephone.js — les extensions Mihon, sur le téléphone sans PC (SRC-13)
//
// Chargé UNIQUEMENT dans l'APK, avant `sources-embarquees.js`. Le module natif
// `android/moteur-mihon` charge les extensions ; ici, leurs sources prennent la
// forme de celles d'Inko, et la feuille « Extensions » leur parle comme à un
// serveur nommé « telephone ».
(function () {
    'use strict';
    const N = window.Capacitor?.Plugins?.InkoMihon;
    if (!N) return;

    const PREFIXE = 'tel-', IMAGES = `${location.origin}/_inko_mihon_/`, PAGES_MAX = 60, FRAIS = 10 * 60_000;

    async function demander(action, donnees = {}) {
        // CNF-08 : sans hub, c'est le téléphone qui contacterait la source.
        if (window.MH?.modeStrict?.() && !['sources', 'montrer', 'retirer', 'reglages', 'regler'].includes(action)) {
            throw Object.assign(new Error('Mode strict : sans PC connecté, le téléphone ne contacte pas les sources lui-même. Connecte un PC, ou désactive le mode strict.'), { code: 'MODE_STRICT' });
        }
        try { return await N.demander({ action, donnees }); }
        catch (e) { throw Object.assign(new Error(e?.message || 'L’extension a échoué.'), { status: 502 }); }
    }

    // Mihon désigne une série par son adresse. Dans les liens d'Inko, elle voyage
    // en base64url : ni barre, ni point d'interrogation.
    function coder(t) {
        let s = '';
        for (const o of new TextEncoder().encode(t)) s += String.fromCharCode(o);
        return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }
    const decoder = (b) => new TextDecoder().decode(Uint8Array.from(atob(b.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));

    /** Mihon rend des pages de taille libre ; Inko demande « limit » à partir de « offset ». */
    function decoupeur(source) {
        const listes = new Map();
        return (type, q, { limit = 20, offset = 0 } = {}) => {
            const cle = `${type}|${q}`;
            let l = listes.get(cle);
            if (!l || (!offset && Date.now() - l.ne > FRAIS)) {
                if (listes.size > 20) listes.delete(listes.keys().next().value);
                listes.set(cle, l = { ne: Date.now(), series: [], page: 0, suite: true, file: Promise.resolve() });
            }
            const debut = +offset || 0, fin = debut + Math.min(100, +limit || 20);
            // Deux demandes de suite ne lisent pas la même page deux fois.
            const tour = l.file.then(async () => {
                while (l.suite && l.series.length < fin && l.page < PAGES_MAX) {
                    const r = await demander('page', { source, type, page: l.page + 1, q });
                    l.page++;
                    const deja = new Set(l.series.map((s) => s.url)), neuves = r.series.filter((s) => !deja.has(s.url));
                    l.series.push(...neuves);
                    l.suite = r.suite && neuves.length > 0;
                }
                return { total: l.series.length + (l.suite ? 1 : 0), results: l.series.slice(debut, fin).map((s) => carte(source, s)) };
            });
            l.file = tour.catch(() => { /* l'appelant reçoit l'erreur, la suite réessaie */ });
            return tour;
        };
    }

    function carte(source, s) {
        const cover = s.couverture ? `${IMAGES}couverture/${source}/${coder(s.couverture)}` : null;
        return {
            id: coder(s.url), title: s.titre, titleAlt: '', author: s.auteur || '', description: s.description || '', status: s.statut || null,
            year: null, demographic: null, tags: s.genres || [], cover, coverLarge: cover, coverThumb: cover, langs: [],
        };
    }

    // Comme Mihon : ce que la fiche d'une extension ne redit pas, on le garde de
    // la liste d'où l'on vient. Sinon, une série perdait sa couverture en s'ouvrant.
    const CLE_VUES = 'inko_mihon_vues', VUES_MAX = 60;
    const vues = () => { try { return JSON.parse(sessionStorage.getItem(CLE_VUES) || '{}'); } catch (e) { return {}; } };
    function retenir(source, r) {
        const tout = vues();
        for (const c of r.results) { delete tout[source + c.id]; tout[source + c.id] = c; }
        try { sessionStorage.setItem(CLE_VUES, JSON.stringify(Object.fromEntries(Object.entries(tout).slice(-VUES_MAX)))); } catch (e) { /* mémoire refusée ou pleine */ }
        return r;
    }
    function completer(fiche, vue) {
        const vide = (v) => !v || (Array.isArray(v) && !v.length);
        return vue ? Object.fromEntries(Object.entries(fiche).map(([k, v]) => [k, vide(v) ? vue[k] ?? v : v])) : fiche;
    }

    /** Un chapitre porte aussi sa série : le rouvrir après un redémarrage demande les deux. */
    const SEP = '.';
    function source(x) {
        const lots = decoupeur(x.id), lire = async (...a) => retenir(x.id, await lots(...a));
        return {
            id: PREFIXE + x.id, name: `${x.nom} (${x.lang === 'multi' ? 'ALL' : x.lang.toUpperCase()})`, lang: x.lang, type: 'manga', unit: 'chapter', version: x.version, baseUrl: x.adresse,
            nsfw: x.contenu === 'adulte', contenu: x.contenu, description: 'Par les extensions Mihon, sur ce téléphone.',
            capabilities: ['popular', 'latest', 'search', 'manga', 'chapters', 'pages'],
            sorts: x.recents ? ['popularity', 'latest'] : ['popularity'], filters: [],
            popular: (p) => lire('POPULAR', '', p),
            latest: (p) => lire(x.recents ? 'LATEST' : 'POPULAR', '', p),
            search: ({ q, title, filters = {}, ...p } = /** @type {any} */ ({})) => {
                const t = String(q || title || '').trim();
                return t ? lire('SEARCH', t, p) : lire(filters.sort === 'latest' && x.recents ? 'LATEST' : 'POPULAR', '', p);
            },
            get: async (id) => ({ ...completer(carte(x.id, await demander('fiche', { source: x.id, url: decoder(id) })), vues()[x.id + id]), id }),
            async chapters(id) {
                const { chapitres } = await demander('chapitres', { source: x.id, url: decoder(id) });
                const results = chapitres.map((c) => ({
                    id: id + SEP + coder(c.url), chapter: c.numero >= 0 ? c.numero : 0, volume: null, title: c.nom, lang: '',
                    pages: 0, scanlator: c.equipe, publishedAt: c.date,
                }));
                return { total: results.length, results };
            },
            async pages(id) {
                const [serie, chapitre] = id.split(SEP);
                const { nombre } = await demander('pages', { source: x.id, serie: decoder(serie), chapitre: decoder(chapitre) });
                return { pages: Array.from({ length: nombre }, (_, i) => ({ page: i + 1, url: `${IMAGES}page/${x.id}/${serie}/${chapitre}/${i}` })) };
            },
            tags: async () => [],
        };
    }

    async function brancher() {
        const { sources } = await demander('sources');
        window.INKO_SOURCES_EMBARQUEES.poser(PREFIXE, sources.filter((x) => x.visible).map(source));
    }

    /** Ce que la feuille « Extensions » demande d'ordinaire au hub. */
    async function repondre(method, path, body) {
        const [chemin, requete] = path.split('?'), quoi = chemin.split('/').pop();
        if (method === 'GET') return demander('extensions', { frais: /frais=1/.test(requete || '') });
        if (quoi === 'depots') return demander(body.retirer ? 'depotRetirer' : 'depot', { url: body.url });
        for (const id of body.ids) await demander(body.action, { id, langues: body.langues });
        await brancher();
        return { ok: true };
    }

    const sources = async () => (await demander('sources')).sources.map((x) => ({ id: x.id, nom: x.nom, lang: x.lang, nsfw: x.contenu === 'adulte', choisie: x.visible }));
    const montrer = async (visibles) => { await demander('montrer', { visibles }); await brancher(); };

    // Les réglages qu'une extension propose pour elle-même, dans la forme du hub (reglages-sources.js).
    const reglages = (id) => demander('reglages', { source: id.slice(PREFIXE.length) });
    async function enregistrerReglages(id, valeurs) {
        await demander('regler', { source: id.slice(PREFIXE.length), valeurs });
        await brancher();   // la langue ou l'adresse ont pu changer : les listes gardées repartent de zéro
    }

    /**
     * La carte de la page Sources, dans l'app. Rien à installer avant : le
     * téléphone charge lui-même les extensions. Celles du PC s'installent sur
     * le PC : un appareil relié n'y fait pas entrer de programme (SEC-27).
     */
    async function peindre(bouton, ouvrir) {
        const toutes = await sources().catch(() => []), n = toutes.filter((x) => x.choisie).length;
        document.getElementById('mihonDetail').textContent = n ? `${n} source${n > 1 ? 's' : ''} dans ton catalogue, sur ce téléphone.`
            : 'Toutes les extensions de Mihon et Komikku, à installer d’un clic. Sans PC.';
        if (window.INKO_HUB) {
            const pc = document.createElement('span');
            pc.textContent = 'Celles de ton PC s’installent depuis le PC, sur cette même page.';
            document.getElementById('mihonDetail').append(' ', pc);
        }
        document.getElementById('mihonActions').innerHTML = '';
        bouton('Parcourir les extensions', () => ouvrir('telephone'));
        if (toutes.length) bouton('Gérer', async () => window.MHServeurs.choisir({ interne: true, garder: montrer }, await sources()), 'btn-ghost');
    }

    window.INKO_MIHON = { brancher, repondre, peindre, reglages, enregistrerReglages, attendue: (id) => String(id).startsWith(PREFIXE) };
})();
