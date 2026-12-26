// ============================================================
// site/demo.js — l'application essayée dans un navigateur, sans rien installer (HUB-11)
// ------------------------------------------------------------
// C'est la vraie application du téléphone, sans PC. Ce fichier prend seulement
// la place des sources : quelques œuvres dessinées ou écrites pour ça, ou du
// domaine public, livrées avec la page. Rien n'est demandé à un autre site (la
// CSP posée par gen-site.js l'interdit), et ce que fait le visiteur reste dans
// son navigateur.
// ============================================================
(function () {
    'use strict';

    // ── Les œuvres ──────────────────────────────────────────
    const DESSIN = 'Dessinée pour cette démonstration.';
    /** [titre, genres, résumé, terminée, chapitres] ; la couverture porte le même numéro. */
    const DESSINEES = [
        ['Le Passeur de lune', ['Aventure', 'Fantastique'], 'Chaque nuit, une barque traverse la baie avec la lune à son bord. Cette fois, elle n’arrive pas.', false, 12],
        ['Kaze no Uta', ['Tranche de vie'], 'Sur une colline où le vent ne tombe jamais, Nao répare des cerfs-volants et apprend à en laisser partir.', true, 8],
        ['Les Encres du Nord', ['Historique', 'Drame'], 'Un peintre et sa messagère remontent la montagne pour rendre une encre qui n’aurait pas dû quitter le temple.', false, 21],
        ['Atelier Yoru', ['Tranche de vie', 'Mystère'], 'Un atelier n’ouvre que la nuit. On y dépose un objet cassé et un secret, et l’on ne reprend que l’objet.', false, 5],
        ['Minuit à Kanda', ['Policier', 'Science-fiction'], 'Le dernier train est passé depuis une heure. Quelqu’un attend pourtant sur le quai.', true, 16],
        ['Sabre de papier', ['Action', 'Aventure'], 'Elle plie des grues avec les lettres de défi qu’elle reçoit. Il en manque une pour en faire mille.', false, 34],
        ['La Librairie des brumes', ['Fantastique'], 'Les livres de cette librairie changent de fin avec le temps qu’il fait.', false, 9],
        ['Orchidée noire', ['Drame', 'Romance'], 'Deux fleuristes, une seule serre, et une orchidée que personne n’a plantée.', true, 14],
    ].map(([title, tags, resume, fini, n], i) => ({ i, id: 'dessin-' + i, title, tags, description: resume + ' ' + DESSIN, status: fini ? 'completed' : 'ongoing', n, year: 2019 + (i % 6), author: 'Inko', cover: `demo/couverture-${i}.svg` }));

    const SCENES = [
        ['vague', 'Sous la vague au large de Kanagawa', 'Katsushika Hokusai, vers 1830'], ['oies', 'Pleine lune à Takanawa', 'Utagawa Hiroshige, vers 1831'],
        ['pont', 'Le quai aux bambous, pont Kyōbashi', 'Utagawa Hiroshige, 1857'], ['prunier', 'Femme admirant un prunier en fleur la nuit', 'Suzuki Harunobu, vers 1766'],
        ['planche-lecteurs', 'Manji-ō sōhitsu gafu', 'Katsushika Hokusai, 1843'], ['planche-guerrier', 'Hokusai Manga, volume 15', 'Katsushika Hokusai, 1878'],
    ];
    const ESTAMPES = { id: 'estampes', title: 'Estampes du Japon', author: 'Hokusai, Hiroshige, Harunobu', tags: ['Beaux-arts', 'Historique'], status: 'completed', year: 1857, cover: 'assets/img/scenes/vague.webp',
        description: 'Six œuvres du domaine public, reproduites par le Metropolitan Museum of Art.' };

    const FABLES = { id: 'fables', title: 'Fables choisies', author: 'Jean de La Fontaine', tags: ['Poésie', 'Classique'], status: 'completed', year: 1668, cover: 'demo/couverture-6.svg',
        description: 'Quatre fables du premier recueil, dans le domaine public. Règle la taille du texte, écoute-les, surligne un vers.' };
    const VERS = [
        ['La Cigale et la Fourmi', ['La Cigale, ayant chanté|Tout l’été,|Se trouva fort dépourvue|Quand la bise fut venue.|Pas un seul petit morceau|De mouche ou de vermisseau.', 'Elle alla crier famine|Chez la Fourmi sa voisine,|La priant de lui prêter|Quelque grain pour subsister|Jusqu’à la saison nouvelle.', '« Je vous paierai, lui dit-elle,|Avant l’août, foi d’animal,|Intérêt et principal. »|La Fourmi n’est pas prêteuse ;|C’est là son moindre défaut.', '« Que faisiez-vous au temps chaud ?|Dit-elle à cette emprunteuse.|— Nuit et jour à tout venant|Je chantais, ne vous déplaise.|— Vous chantiez ? j’en suis fort aise.|Eh bien ! dansez maintenant. »']],
        ['Le Corbeau et le Renard', ['Maître Corbeau, sur un arbre perché,|Tenait en son bec un fromage.|Maître Renard, par l’odeur alléché,|Lui tint à peu près ce langage :', '« Hé ! bonjour, Monsieur du Corbeau.|Que vous êtes joli ! que vous me semblez beau !|Sans mentir, si votre ramage|Se rapporte à votre plumage,|Vous êtes le Phénix des hôtes de ces bois. »', 'À ces mots le Corbeau ne se sent pas de joie ;|Et pour montrer sa belle voix,|Il ouvre un large bec, laisse tomber sa proie.', 'Le Renard s’en saisit, et dit : « Mon bon Monsieur,|Apprenez que tout flatteur|Vit aux dépens de celui qui l’écoute :|Cette leçon vaut bien un fromage, sans doute. »', 'Le Corbeau, honteux et confus,|Jura, mais un peu tard, qu’on ne l’y prendrait plus.']],
        ['La Grenouille qui se veut faire aussi grosse que le Bœuf', ['Une Grenouille vit un Bœuf|Qui lui sembla de belle taille.|Elle, qui n’était pas grosse en tout comme un œuf,|Envieuse, s’étend, et s’enfle, et se travaille,|Pour égaler l’animal en grosseur,', 'Disant : « Regardez bien, ma sœur ;|Est-ce assez ? dites-moi ; n’y suis-je point encore ?|— Nenni. — M’y voici donc ? — Point du tout. — M’y voilà ?|— Vous n’en approchez point. » La chétive pécore|S’enfla si bien qu’elle creva.', 'Le monde est plein de gens qui ne sont pas plus sages :|Tout bourgeois veut bâtir comme les grands seigneurs,|Tout petit prince a des ambassadeurs,|Tout marquis veut avoir des pages.']],
        ['Le Rat de ville et le Rat des champs', ['Autrefois le Rat de ville|Invita le Rat des champs,|D’une façon fort civile,|À des reliefs d’ortolans.', 'Sur un tapis de Turquie|Le couvert se trouva mis.|Je laisse à penser la vie|Que firent ces deux amis.', 'Le régal fut fort honnête,|Rien ne manquait au festin ;|Mais quelqu’un troubla la fête|Pendant qu’ils étaient en train.']],
    ];

    // ── Une source, dans la forme que rendent les autres ────
    const absolue = (u) => new URL(u, location.href).href;
    const jour = (n) => new Date(Date.now() - n * 86400e3).toISOString();
    const forme = (o) => ({ id: o.id, title: o.title, titleAlt: '', author: o.author, authors: [o.author], description: o.description, status: o.status, year: o.year, tags: o.tags,
        cover: absolue(o.cover), coverLarge: absolue(o.cover), coverThumb: absolue(o.cover), contentRating: 'safe', langs: ['fr'], lastChapter: String(o.n || (o === FABLES ? VERS.length : 2)) });
    const introuvable = () => Object.assign(new Error('Introuvable dans la démonstration.'), { status: 404 });

    function source(id, name, type, oeuvres, chapitres, lire) {
        const page = (l, p) => ({ total: l.length, results: l.slice(p.offset, p.offset + p.limit).map(forme) });
        const trouver = (x) => { const o = oeuvres.find((w) => w.id === x); if (!o) throw introuvable(); return o; };
        return {
            id, name, type, lang: 'fr', version: '1.0.0', nsfw: false, baseUrl: '', description: 'Livrée avec la démonstration.',
            capabilities: ['popular', 'latest', 'search', 'manga', 'chapters', type === 'novel' ? 'text' : 'pages', 'tags'],
            popular: async (p) => page(oeuvres, p),
            latest: async (p) => page([...oeuvres].reverse(), p),
            search: async (p) => {
                const q = String(p.q || '').toLowerCase(), genres = [].concat(p.genres || []);
                return page(oeuvres.filter((o) => (o.title + ' ' + o.author).toLowerCase().includes(q) && genres.every((g) => o.tags.includes(g))), p);
            },
            tags: async () => [...new Set(oeuvres.flatMap((o) => o.tags))].sort().map((t) => ({ id: t, name: t })),
            get: async (x) => forme(trouver(x)),
            chapters: async (x) => { const r = chapitres(trouver(x)).reverse(); return { total: r.length, results: r }; },
            lire,
        };
    }
    const chapitre = (id, n, title, age) => ({ id, chapter: n, volume: null, title, lang: 'fr', pages: 0, publishedAt: jour(age), publishAt: jour(age) });

    const IMAGES = source('demo', 'Démonstration', 'manga', [...DESSINEES, ESTAMPES],
        (o) => (o === ESTAMPES
            ? [chapitre('estampes~1', 1, 'La mer et la lune', 40), chapitre('estampes~2', 2, 'Les planches de Hokusai', 33)]
            : Array.from({ length: o.n }, (_, k) => chapitre(`${o.id}~${k + 1}`, k + 1, null, (o.n - k) * 7 - 5))),
        async (c) => {
            const [o, n] = c.split('~');
            if (o === 'estampes') return { pages: (n === '1' ? SCENES.slice(0, 4) : SCENES.slice(4)).map(([f], i) => ({ page: i + 1, url: absolue(`assets/img/scenes/${f}.webp`) })) };
            const d = DESSINEES.find((x) => x.id === o);
            if (!d) throw introuvable();
            return { pages: Array.from({ length: 6 }, (_, i) => ({ page: i + 1, url: absolue(`demo/planche-${(d.i * 5 + Number(n) * 7 + i) % 24}.svg`) })) };
        });
    const TEXTES = source('demo-textes', 'Démonstration, textes', 'novel', [FABLES],
        () => VERS.map(([titre], k) => chapitre('fables~' + (k + 1), k + 1, titre, 30)),
        async (c) => {
            const v = VERS[Number(c.split('~')[1]) - 1];
            if (!v) throw introuvable();
            return { title: v[0], content: v[1].map((s) => `<p>${s.split('|').join('<br>').replace(/« /g, '«\u00a0').replace(/ ([»?!;:])/g, '\u00a0$1')}</p>`).join('') };
        });
    const SOURCES = [IMAGES, TEXTES];

    // ── À la place de sources-embarquees.js ─────────────────
    const parId = (id) => SOURCES.find((s) => s.id === id) || null;
    const fiche = (s) => ({ id: s.id, name: s.name, lang: s.lang, baseUrl: '', embarquee: true, adresse: null, depot: null, serveur: null, isolee: false, hotes: null, nsfw: false,
        contenu: 'sur', version: s.version, type: s.type, unit: 'chapter', description: s.description, capabilities: s.capabilities, sorts: null, filters: null, imageHosts: [], cacheTtl: null });

    async function repondre(path) {
        const [chemin, requete] = String(path).split('?'), p = new URLSearchParams(requete || '');
        const page = { limit: Number(p.get('limit')) || 20, offset: Number(p.get('offset')) || 0 };
        if (chemin === '/sources') return SOURCES.map(fiche);
        if (chemin === '/search-all') {
            const q = (p.get('q') || '').trim();
            return { query: q, groups: q ? await Promise.all(SOURCES.map(async (s) => { const r = await s.search({ q, ...page }); return { source: s.id, sourceName: s.name, lang: s.lang, items: r.results, total: r.total }; })) : [] };
        }
        const m = /^\/(?:sources\/([^/]+)\/)?(mangas|chapters)(?:\/(.*))?$/.exec(chemin);
        if (!m) return undefined;
        const s = parId(decodeURIComponent(m[1] || IMAGES.id)), suite = m[3] || '';
        if (!s) throw introuvable();
        if (m[2] === 'chapters') return s.lire(decodeURIComponent(suite.replace(/\/(pages|text)$/, '')));
        if (suite === 'popular' || suite === 'latest') return s[suite](page);
        if (suite === 'search') return s.search({ q: p.get('q') || p.get('title') || '', genres: [...p.getAll('includedTags'), ...p.getAll('includedTags[]')], ...page });
        if (suite === 'tags') return s.tags();
        const [, id, chapitres] = /^([^/]+)(\/chapters)?$/.exec(suite) || [];
        if (!id) return undefined;
        return chapitres ? s.chapters(decodeURIComponent(id)) : s.get(decodeURIComponent(id));
    }
    window.INKO_SOURCES_EMBARQUEES = { disponible: true, liste: SOURCES, parId, defaut: IMAGES, pret: Promise.resolve(), connait: (id) => !!parId(id), repondre, fiche };

    // Un complément facultatif (AniList) ne se demande pas : la CSP le refuserait en criant.
    const demander = window.fetch.bind(window);
    window.fetch = (r, o) => (new URL(r && r.url ? r.url : r, location.href).origin === location.origin || /^(data|blob):/.test(String(r))
        ? demander(r, o) : Promise.reject(new TypeError('La démonstration ne contacte aucun site.')));

    // ── Une bibliothèque déjà commencée, la première fois ───
    try {
        if (localStorage.getItem('inko_demo')) return;
        const suivie = (o, i, plus) => ({ mangaId: o.id, title: o.title, cover: absolue(o.cover), source: o === FABLES ? 'demo-textes' : 'demo', status: 'reading', addedAt: jour(40 - i), lastChapter: o.n || 2, checkedAt: jour(0), tags: o.tags, ...plus });
        const lu = (id, n, age) => ({ chapterId: `${id}~${n}`, chapter: String(n), readAt: jour(age) });
        const progres = (o, n, page, age) => ({ chapterId: `${o.id}~${n}`, chapter: String(n), page, totalPages: 6, source: 'demo', title: o.title, cover: absolue(o.cover), updatedAt: jour(age) });
        const [lune, vent, encres, atelier, kanda, sabre] = DESSINEES;
        const lus = { [lune.id]: [8, 7, 6, 5].map((n, k) => lu(lune.id, n, k + 1)), [sabre.id]: [27, 26, 25, 24, 23].map((n, k) => lu(sabre.id, n, k * 2 + 1)), [vent.id]: [8, 7, 6].map((n, k) => lu(vent.id, n, k * 3 + 9)) };
        const evenements = Object.entries(lus).flatMap(([mangaId, l]) => l.map((c) => ({ id: c.chapterId, type: 'read', at: c.readAt, mangaId, chapterId: c.chapterId, chapter: c.chapter, source: 'demo' })))
            .sort((a, b) => b.at.localeCompare(a.at));
        localStorage.setItem('inko_moi_local', JSON.stringify({
            version: 1, events: evenements,
            favorites: [suivie(lune, 0, { unreadCount: 3, latestAt: jour(2), rythme: 'hebdo', rythmeJours: 7 }), suivie(sabre, 1, { unreadCount: 6, latestAt: jour(0) }), suivie(atelier, 2, { unreadCount: 0 }), suivie(encres, 3, { status: 'planned', unreadCount: 0 }), suivie(vent, 4, { status: 'completed', unreadCount: 0 }), suivie(ESTAMPES, 5, { status: 'planned', unreadCount: 0 }), suivie(FABLES, 6, { unreadCount: 0 })],
            progress: { [lune.id]: progres(lune, 9, 3, .2), [sabre.id]: progres(sabre, 28, 5, 1), [atelier.id]: progres(atelier, 4, 2, 3) },
            readChapters: lus,
            lists: [{ id: 'soirs', name: 'Pour les soirs de pluie', description: 'À lire d’une traite.', public: false, smart: false, createdAt: jour(20), items: [vent, atelier, kanda].map((o, i) => ({ id: o.id, source: 'demo', title: o.title, cover: absolue(o.cover), addedAt: jour(20 - i) })) }],
            tempsLecture: Object.fromEntries(Array.from({ length: 12 }, (_, k) => [jour(k).slice(0, 10), 60 * (12 + (k * 17) % 31)])),
            ratings: { [vent.id]: { rating: 9, review: '', updatedAt: jour(8) } },
            profil: { username: 'Visiteur' },
        }));
        for (const [k, v] of Object.entries({ mh_source: 'demo', inko_autonome_vu: '1', inko_tour_done: '1', inko_demo: '1', inko_consent: '1', mh_eula_v2: JSON.stringify({ acceptedAt: Date.now(), version: 1 }) })) localStorage.setItem(k, v);
    } catch (e) { /* stockage refusé : la démonstration s'ouvre vide */ }
})();
