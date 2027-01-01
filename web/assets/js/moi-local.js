// ============================================================
// moi-local.js — les données personnelles, sur le téléphone
// ------------------------------------------------------------
// Les sources du téléphone (`sources-embarquees.js`) lui permettent de TROUVER
// des œuvres. Ce module lui permet d'en GARDER quelque chose : favoris,
// progression, notes, listes, réglages, chapitres lus, statistiques.
//
// ── Ce que ça n'est pas ─────────────────────────────────────
//
// Ces données vivent sur cet appareil. Quand un PC est appairé, `synchro.js`
// les échange avec lui dès qu'il est joignable (boîte d'envoi + rapatriement) :
// le téléphone reste utilisable seul, et rattrape le PC ensuite — le modèle de
// Spotify. Sans PC appairé, elles ne quittent jamais l'appareil.
//
// ── Pourquoi localStorage, et ce que ça coûte ───────────────
//
// Le volume attendu est petit : quelques centaines de séries, quelques
// milliers de chapitres lus, soit des dizaines de kilo-octets. localStorage
// est synchrone, simple, et déjà utilisé par le reste de l'application.
//
// Sa limite (≈5 Mo) est réelle mais lointaine ; `place()` la surveille et
// `ecrire()` refuse proprement plutôt que de lever un `QuotaExceededError` au
// milieu d'un enregistrement. IndexedDB serait le pas suivant, si un jour un
// utilisateur atteint ce plafond.
(function () {
    'use strict';

    const CLE = 'inko_moi_local';
    const VERSION = 1;

    // ── Le magasin ──────────────────────────────────────────
    // Copie de `o` avec (ou sans) une clé venue de l'adresse demandée. Passer par
    // des paires, et non par `o[cle] = …`, garde une clé comme « __proto__ »
    // à l'état de simple donnée.
    const sans = (o, cle) => Object.fromEntries(Object.entries(o).filter(([c]) => c !== String(cle)));
    const avec = (o, cle, valeur) => Object.fromEntries([...Object.entries(o).filter(([c]) => c !== String(cle)), [String(cle), valeur]]);

    function vide() {
        return {
            version: VERSION,
            favorites: [],        // [{ mangaId, title, cover, source, category, addedAt }]
            progress: {},         // mangaId → { chapterId, chapter, page, totalPages, source, updatedAt }
            readChapters: {},     // mangaId → [{ chapterId, chapter, readAt }]  (format du serveur)
            notes: [],            // [{ id, mangaId, chapterId, chapter, page, text, createdAt }]
            lists: [],            // [{ id, name, items[], public, smart, createdAt }]
            bookmarks: [],
            library: {},          // mangaId → { status, rating }
            settings: {},
            events: [],           // journal local, borné
            anilistLinks: {},
            notifications: [],    // [{ id, title, body, lien, mangaId, at, lu }]
            notifPrefs: { everyHours: 4 },
            notifWatch: {},       // mangaId → false (séries en sourdine) ; absente : annoncée, comme sur le PC
            tempsLecture: {},     // 'AAAA-MM-JJ' → secondes lues ce jour-là
            tempsSeries: {},      // 'source|mangaId' → { s, dernier }  (STA-03)
            datesLecture: {},     // mangaId → { debut, fin, relectures }  (FIC-14)
            tomes: {},            // mangaId → { source, title, cover, total, tomes[] }  (BIB-17)
            mots: [],             // [{ langue, mot, definition, phrase, etape, du, … }]  (STA-10)
            ratings: {},          // mangaId → { rating (sur 10), review, updatedAt }
            profil: {},           // { username, avatar, photo } : comment la personne s'appelle ici
            migrations: [],       // changements de source encore annulables (migration-seul.js)
        };
    }

    let etat = null;

    /** STA-03 : même forme que `/me/stats/temps-series` du hub. */
    function tempsSeries(s) {
        const series = Object.entries(s.tempsSeries || {}).map(([k, v]) => {
            const i = k.indexOf('|'), source = k.slice(0, i), mangaId = k.slice(i + 1);
            const f = (s.favorites || []).find((x) => String(x.mangaId) === mangaId);
            const auteur = typeof f?.perso?.author === 'string' ? f.perso.author.trim() : '';
            return { mangaId, source: source || null, titre: f?.perso?.title || f?.title || null, auteur: auteur || null, secondes: Number(v.s) || 0, dernier: v.dernier || null };
        }).sort((a, b) => b.secondes - a.secondes).slice(0, 500);
        return { series, total: series.reduce((n, x) => n + x.secondes, 0) };
    }

    function lire() {
        if (etat) return etat;
        try {
            const brut = localStorage.getItem(CLE);
            etat = brut ? JSON.parse(brut) : vide();
        } catch (e) {
            // Stockage refusé (navigation privée) ou JSON corrompu : on repart
            // d'un magasin vide plutôt que de faire tomber toute l'application.
            // Perdre des favoris est grave ; ne plus démarrer l'est plus.
            etat = vide();
        }
        // Un magasin écrit par une version plus ancienne peut manquer des
        // sections. On complète plutôt que d'échouer à la première lecture.
        for (const [k, v] of Object.entries(vide())) if (etat[k] === undefined) etat[k] = v;
        // Les versions précédentes stockaient les chapitres lus comme de simples
        // identifiants, alors que toutes les pages attendent le format du
        // serveur ({ chapterId, … }) : en autonome, aucune coche « lu » ne
        // pouvait s'afficher. On convertit une fois, en place.
        for (const [m, l] of Object.entries(etat.readChapters || {})) {
            etat.readChapters[m] = (l || []).map(x => (x && typeof x === 'object') ? x : { chapterId: String(x), chapter: null, readAt: null });
        }
        return etat;
    }

    function ecrire() {
        try {
            localStorage.setItem(CLE, JSON.stringify(etat));
            return true;
        } catch (e) {
            // `QuotaExceededError` : on le DIT, plutôt que de laisser croire
            // que c'est enregistré. Une donnée perdue en silence est pire
            // qu'un message d'erreur.
            window.MH?.toast?.('Stockage plein — cette modification n’a pas pu être gardée.');
            window.MH?.err?.('moi-local.js', e);
            return false;
        }
    }

    /** Taille approximative, pour le panneau des réglages. */
    function place() {
        try { return (localStorage.getItem(CLE) || '').length; } catch (e) { return 0; }
    }

    const maintenant = () => new Date().toISOString();
    const tirage = () => Array.from(crypto.getRandomValues(new Uint8Array(4)), (n) => n.toString(36)).join('');
    const id = () => 'l' + Date.now().toString(36) + tirage();

    // Journal local : c'est lui qui alimente l'historique et les statistiques.
    // Borné, parce qu'un journal sans plafond finit par occuper toute la place
    // disponible — et l'audit avait déjà relevé ce défaut côté serveur (DB-06).
    const MAX_EVENEMENTS = 2000;
    function journal(type, donnees) {
        const s = lire();
        s.events.unshift({ id: id(), type, at: maintenant(), ...donnees });
        if (s.events.length > MAX_EVENEMENTS) s.events.length = MAX_EVENEMENTS;
    }

    // ── Les routes, telles que `api.js` les appelle ─────────
    //
    // On répond aux CHEMINS plutôt qu'à des noms de méthodes : `api.js`
    // construit déjà les URL, et dupliquer sa table ferait deux définitions à
    // maintenir — celle du hub et celle du téléphone.
    const ABSENT = Symbol('absent');

    // Le scan des sources, les notifications qu'il produit et les avis vivent
    // sur le PC ; rien ne les rapatrie (voir `synchro.js`).
    const DU_PC = new Set(['notifications', 'notif-prefs', 'notif-watch', 'updates', 'ratings']);

    // L'identifiant d'application AniList par défaut, le même que celui du
    // serveur. Le declarer ici permet a AniList de fonctionner sans hub —
    // c'etait sa SEULE dependance : `anilist.js` parle deja directement a
    // graphql.anilist.co, ou CORS est autorise.
    const ANILIST_CLIENT_ID_DEFAUT = '43908';

    // ── La forme des réponses ───────────────────────────────
    //
    // Les pages ne savent pas qui répond : PC ou téléphone, la forme doit être
    // la même. Elle ne l'était pas — `{ bookmarks: […] }` au lieu d'un tableau,
    // des statistiques aux noms différents — et les pages lisaient du vide.
    // On traduit à la SORTIE : le magasin garde son format, dont la
    // synchronisation dépend. `contrat-telephone.db.test.js` compare les deux.
    const nomCategorie = (v) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, 60) || null;
    /** Même forme que le PC (server/lib/etiquettes.js). */
    const etiquettesPropres = (l) => [...new Set((Array.isArray(l) ? l : []).map((x) => String(x ?? '').normalize('NFC').trim().replace(/^#+/, '').replace(/\s+/g, '-').toLowerCase()
        .replace(/[^\p{L}\p{N}_-]/gu, '').replace(/-{2,}/g, '-').replace(/^-|-$/g, '').slice(0, 24)).filter(Boolean))];
    const numero = (v) => (v == null || v === '' ? null : (Number.isFinite(+v) ? +v : v));
    const nul = (v) => (v === undefined || v === '' ? null : v);
    const fuseau = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) { return 'UTC'; } };
    /** Le jour de l'appareil, pas celui de Greenwich : 0 h 30 compte pour aujourd'hui. */
    function jourDe(d) {
        const x = new Date(d);
        return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
    }
    const FREQUENCES = [0, 4, 12, 24, 72];   // celles que la page propose (notif.controller.js)

    /** Posé ici (`mangaId`) ou venu du PC par la synchronisation (`id`). */
    const idItem = (x) => String(x.mangaId ?? x.id);

    const formes = {
        favori: (s) => (f) => ({
            etiquettes: [], archivedAt: null, category: null, cover: null, checkedAt: null, lastChapter: null, latestAt: null,
            perso: null, liees: [], saga: null, sagaRang: null, rappel: null, rythme: null, rythmeJours: null, unreadCount: null, source: null, title: null,
            ...f,
            status: (s.library[f.mangaId] || {}).status || f.status || null,
            notify: s.notifWatch[f.mangaId] !== false, groupee: false,
        }),
        progres: (p) => ({ ...p, chapter: numero(p.chapter) }),
        lu: (x) => ({ ...x, chapter: numero(x.chapter) }),
        liste: (l) => ({
            description: null, rules: null, smart: false, ...l,
            // Seul sur l'appareil : toute liste est à soi, sans invité (SOC-05).
            role: 'proprietaire', proprietaire: { id: null, nom: '' }, membres: [],
            isPublic: !!(l.isPublic !== undefined ? l.isPublic : l.public),
            // Les pages lisent `id`, comme le PC le rend : sans lui, chaque série
            // d'une liste faite au téléphone ouvrait une fiche « undefined ».
            items: (l.items || []).map((x) => ({ addedAt: null, cover: null, ...x, id: idItem(x) })),
            mangaIds: (l.items || []).map(idItem),
        }),
        note: (n) => ({
            kind: 'note', mood: null, couleur: null, page: null, chapterId: null, source: null, cover: null, mangaTitle: null,
            ...n,
            pinned: !!n.pinned, image: !!n.image, chapterNum: numero(n.chapterNum), updatedAt: n.updatedAt || n.createdAt,
        }),
        signet: (b) => ({
            mangaId: b.mangaId, chapterId: b.chapterId, source: nul(b.source), title: nul(b.title), cover: nul(b.cover),
            chapterNum: numero(b.chapterNum), page: b.page || 1, label: nul(b.label), note: b.note || '',
            at: new Date(b.at).getTime(),
        }),
        evenement: (s) => (e) => {
            const f = s.favorites.find((x) => String(x.mangaId) === String(e.mangaId)) || {};
            const p = s.progress[e.mangaId] || {};
            const meta = e.chapter == null ? null : { chapter: numero(e.chapter), ...(e.page ? { page: e.page } : {}) };
            return {
                id: e.id, type: e.type, mangaId: e.mangaId, source: f.source || p.source || null,
                chapterId: nul(e.chapterId), metadata: meta, at: e.at, origine: null, title: f.title || e.title || null,
            };
        },
        notification: (n) => ({
            id: n.id, type: n.type || 'chapter', title: n.title, body: n.body || '', link: n.link || n.lien || null,
            actor: null, image: n.image || null, read: !!n.lu, at: n.at, count: n.count || 1, archivedAt: n.archive || null,
        }),
    };

    // STA-10 : jours d'attente après 1, 2, 3… bonnes réponses (server/lib/mots.js).
    const PALIERS_MOTS = [1, 3, 7, 16, 35, 90, 180];
    function apresMot(etape, reponse) {
        if (reponse === 'encore') return { etape: 0, jours: 0 };
        const n = Math.min(PALIERS_MOTS.length, etape + (reponse === 'facile' ? 2 : 1));
        return { etape: n, jours: PALIERS_MOTS[n - 1] };
    }
    const joursApres = (cle, n) => { const d = new Date(cle + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

    function statistiques(s) {
        const lus = [].concat(...Object.values(s.readChapters));
        const mois = Date.now() - 30 * 86400000, an = Date.now() - 365 * 86400000;
        const heatmap = {};
        for (const x of lus) {
            const t = x.readAt ? new Date(x.readAt).getTime() : 0;
            if (t > an) { const j = jourDe(t); heatmap[j] = (heatmap[j] || 0) + 1; }
        }
        // Suites de jours : arithmétique sur les clés, à midi UTC, sans changement d'heure.
        const veille = (j) => { const d = new Date(j + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };
        let j = jourDe(Date.now()), current = 0, longest = 0;
        if (!heatmap[j]) j = veille(j);
        while (heatmap[j]) { current++; j = veille(j); }
        let suite = 0;
        for (const k of Object.keys(heatmap).sort()) { suite = heatmap[veille(k)] ? suite + 1 : 1; longest = Math.max(longest, suite); }
        return {
            totals: {
                favorites: s.favorites.length,
                library: s.favorites.filter((f) => formes.favori(s)(f).status).length,
                chapters_read: lus.length,
                chapters_this_month: lus.filter((x) => x.readAt && new Date(x.readAt).getTime() > mois).length,
                series_read: Object.values(s.readChapters).filter((l) => l.length).length,
                ratings: Object.keys(s.ratings).length,
            },
            heatmap, streak: { current, longest }, timezone: fuseau(), local: true,
        };
    }

    /** Ce qu'on a lu entre deux jours compris (STA-02). */
    function periode(s, du, au) {
        const series = new Set(), jours = new Set(), parSource = {};
        const sourceDe = (m) => (s.favorites.find((x) => String(x.mangaId) === m) || {}).source || (s.progress[m] || {}).source || 'inconnue';
        const compte = (src, cle) => { (parSource[src] = parSource[src] || { chapitres: 0, terminees: 0 })[cle]++; };
        let chapitres = 0, terminees = 0;
        for (const [m, l] of Object.entries(s.readChapters)) for (const x of l) {
            const j = x.readAt ? jourDe(x.readAt) : '';
            if (!j || j < du || j > au) continue;
            chapitres++; series.add(m); jours.add(j); compte(sourceDe(m), 'chapitres');
        }
        // STA-09 : séries passées à « Terminée » pendant la période.
        for (const [m, b] of Object.entries(s.library)) {
            const j = b.status === 'completed' && b.updatedAt ? jourDe(b.updatedAt) : '';
            if (!j || j < du || j > au) continue;
            terminees++; compte(sourceDe(m), 'terminees');
        }
        const mesures = Object.entries(s.tempsLecture).filter(([j]) => j >= du && j <= au);
        return { du, au, chapitres, series: series.size, jours: jours.size, terminees, parSource,
            secondes: mesures.length ? mesures.reduce((n, [, v]) => n + v, 0) : null };
    }

    /**
     * STA-06 : vitesse de lecture et temps pour rattraper. Même calcul que
     * `server/lib/vitesse-lecture.js` (90 jours, paquets de plus de 3 chapitres
     * à la même seconde ignorés, au moins 3 jours et 10 chapitres).
     */
    function vitesse(s) {
        const FENETRE = 90, depuis = jourDe(new Date(Date.now() - FENETRE * 86400000));
        const parSeconde = new Map();
        for (const l of Object.values(s.readChapters)) for (const x of l) {
            const t = x.readAt ? new Date(x.readAt).getTime() : NaN;
            if (!Number.isFinite(t) || jourDe(x.readAt) < depuis) continue;
            const sec = Math.floor(t / 1000);
            parSeconde.set(sec, (parSeconde.get(sec) || 0) + 1);
        }
        const parJour = new Map();
        for (const [sec, n] of parSeconde) if (n <= 3) { const j = jourDe(new Date(sec * 1000)); parJour.set(j, (parJour.get(j) || 0) + n); }
        let jours = 0, chapitres = 0, secondes = 0;
        for (const [j, v] of Object.entries(s.tempsLecture)) {
            const n = parJour.get(j) || 0;
            if (j < depuis || !n || !(v > 0)) continue;
            jours++; chapitres += n; secondes += v;
        }
        const spc = jours >= 3 && chapitres >= 10 ? Math.round(secondes / chapitres) : null;
        const series = s.favorites.filter((f) => Number(f.unreadCount) > 0 && !['completed', 'dropped'].includes((s.library[f.mangaId] || {}).status || f.status))
            .map((f) => ({ mangaId: f.mangaId, source: f.source || null, titre: f.title || null, nonLus: Number(f.unreadCount), secondes: spc ? Number(f.unreadCount) * spc : null }))
            .sort((a, b) => b.nonLus - a.nonLus);
        const total = series.reduce((n, f) => n + f.nonLus, 0);
        return { fenetre: FENETRE, secondesParChapitre: spc, jours, chapitres, secondes,
            rattrapage: { chapitres: total, secondes: spc ? total * spc : null, nombre: series.length, series: series.slice(0, 20) } };
    }

    /** Toutes les lectures, page par page : même contrat que le PC (STA-04). */
    function historique(s, q) {
        const plier = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        const cherche = plier(q.get('q')).trim(), avant = q.get('avant') ? +q.get('avant') : null, apres = q.get('apres');
        const tout = [];
        for (const [m, l] of Object.entries(s.readChapters)) {
            const f = s.favorites.find((x) => String(x.mangaId) === m) || {};
            const dansListe = f.title ? null : s.lists.flatMap((x) => x.items || []).find((x) => idItem(x) === m && x.title);
            const titre = f.title || (dansListe && dansListe.title) || null;
            if (cherche && !plier(titre).includes(cherche) && !plier(m).includes(cherche)) continue;
            for (const x of l) if (x.readAt) tout.push({
                mangaId: m, chapterId: x.chapterId, chapitre: numero(x.chapter), luLe: Math.floor(new Date(x.readAt).getTime() / 1000) * 1000,
                titre, cover: f.cover || null, source: f.source || (s.progress[m] || {}).source || null,
            });
        }
        tout.sort((a, b) => b.luLe - a.luLe || (a.chapterId < b.chapterId ? 1 : -1));
        const retenus = avant == null ? tout : tout.filter((x) => x.luLe < avant * 1000 || (apres && x.luLe === avant * 1000 && x.chapterId < apres));
        const lectures = retenus.slice(0, 60), der = lectures[lectures.length - 1];
        return { lectures, suite: retenus.length > 60 ? { avant: der.luLe / 1000, apres: der.chapterId } : null };
    }

    function repartition(s, nombre) {
        const n = Math.min(Math.max(nombre || 12, 1), 36), ici = new Date(), months = [], bySource = {};
        for (let i = n - 1; i >= 0; i--) months.push(jourDe(new Date(ici.getFullYear(), ici.getMonth() - i, 1)).slice(0, 7));
        let total = 0;
        for (const [m, l] of Object.entries(s.readChapters)) {
            const f = s.favorites.find((x) => String(x.mangaId) === m) || {};
            const source = f.source || (s.progress[m] || {}).source || 'inconnue';
            for (const x of l) {
                const i = x.readAt ? months.indexOf(jourDe(x.readAt).slice(0, 7)) : -1;
                if (i === -1) continue;
                (bySource[source] = bySource[source] || new Array(n).fill(0))[i]++;
                total++;
            }
        }
        return { months, bySource, total, genresAvailable: false };
    }

    function activite(s, jours) {
        const limite = Date.now() - Math.min(Math.max(jours || 60, 1), 365) * 86400000;
        const parJour = {};
        for (const [m, l] of Object.entries(s.readChapters)) {
            for (const x of l) {
                if (!x.readAt || new Date(x.readAt).getTime() < limite) continue;
                const jour = parJour[jourDe(x.readAt)] = parJour[jourDe(x.readAt)] || {};
                (jour[m] = jour[m] || []).push(numero(x.chapter));
            }
        }
        return {
            jours: Object.keys(parJour).sort().reverse().map((jour) => ({
                jour,
                series: Object.entries(parJour[jour]).map(([mangaId, ch]) => {
                    const f = s.favorites.find((x) => String(x.mangaId) === mangaId) || {};
                    const chs = [...new Set(ch.filter((x) => typeof x === 'number'))].sort((a, b) => a - b);
                    return { mangaId, titre: f.title || null, cover: f.cover || null, source: f.source || (s.progress[mangaId] || {}).source || null,
                        chapitres: chs.length, de: chs.length ? chs[0] : null, a: chs.length ? chs[chs.length - 1] : null };
                }).sort((a, b) => b.chapitres - a.chapitres),
            })),
        };
    }

    /** Sans PC : la personne telle que l'application la montre. */
    const personne = (s) => ({ id: 'appareil', username: 'Lecteur', role: 'user', local: true, ...s.profil });

    const PHOTO_MAX = 220000;    // comme le PC : 150 Ko d'image, écrits en base64
    /** Mêmes gestes et mêmes réponses que le compte d'un PC (CPT-14). */
    function profilLocal(s, method, p, c) {
        const avant = s.profil, garder = (n) => {
            s.profil = n;
            if (ecrire()) return { ok: true, user: personne(s) };
            s.profil = avant;
            throw new Error('Plus assez de place sur cet appareil pour garder cette photo.');
        };
        if (p === '/auth/profile') {
            if (method !== 'PUT') return ABSENT;
            const nom = String(c.username ?? personne(s).username).trim().slice(0, 50);
            if (nom.length < 2) throw new Error('Nom trop court (2 caractères min)');
            return garder({ ...avant, username: nom, avatar: String(c.avatar ?? avant.avatar ?? '').trim().slice(0, 8) || nom[0].toUpperCase() });
        }
        if (method === 'DELETE') { const { photo: _photo, ...reste } = avant; return garder(reste); }
        if (method !== 'PUT') return ABSENT;
        const image = String(c.image || '');
        if (image.length > PHOTO_MAX || !/^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(image)) throw new Error('Envoie une image JPEG, PNG ou WebP.');
        return garder({ ...avant, photo: image });
    }

    /** Même contrat que `/ratings/:id` du PC ; seul lecteur ici, il n'y a pas de moyenne à donner. */
    function noteLocale(s, method, mangaId, c) {
        const mienne = Object.prototype.hasOwnProperty.call(s.ratings, mangaId) ? s.ratings[mangaId] : null;
        if (method === 'GET') return { average: null, count: 0, mine: mienne && { rating: mienne.rating, review: mienne.review } };
        if (method === 'DELETE') s.ratings = sans(s.ratings, mangaId);
        else if (method === 'PUT') {
            const n = parseInt(c.rating, 10) * (c.scale === 5 ? 2 : 1);
            if (!(n >= 1 && n <= 10)) throw new Error('Note entre 1 et 10 requise (demi-étoiles)');
            // Une note seule ne dit rien de l'avis : on le garde.
            const review = c.review === undefined ? mienne?.review ?? null : String(c.review || '').slice(0, 20000) || null;
            s.ratings = avec(s.ratings, mangaId, { rating: n, review, updatedAt: maintenant() });
        } else return ABSENT;
        ecrire();
        return { ok: true };
    }

    /** Une copie ajoute, et ne remplace que ce qu'elle connaît plus récemment (copie-locale.js). Tout, ou rien. */
    function restaurer(s, fichier) {
        const C = window.InkoCopie, avant = { ...s }, apres = C.fusionner(s, C.lire(fichier));
        Object.assign(s, apres);
        if (!ecrire()) {
            Object.assign(s, avant);
            throw new Error('Plus assez de place sur cet appareil pour cette copie. Rien n’a été changé.');
        }
        // Sans cela, le prochain échange avec le PC effacerait ce qui vient de revenir.
        if (window.INKO_HUB) window.INKO_SYNCHRO?.toutRenvoyer();
        return { ok: true, fusionne: true, imported: C.compter(avant, apres) };
    }

    function repondre(method, chemin, corps) {
        const s = lire();
        const [p, requete] = String(chemin).split('?');
        const q = new URLSearchParams(requete || '');
        const seg = p.split('/').filter(Boolean);      // ['me', 'favorites', …]

        // ── AniList : la configuration vit sur l'appareil ──
        //
        // ⚠ La redirection OAuth est le point delicat. Dans l'app installee,
        // l'origine est `http://localhost` — pas l'adresse du hub. AniList
        // renvoie le jeton vers l'URI enregistree dans SON application, qui
        // doit donc inclure celle-ci. D'ou `redirectUri` calcule a partir de
        // l'origine reelle, et non recopie du serveur.
        if (seg[0] === 'anilist' && seg[1] === 'config') {
            if (method === 'GET') {
                const cid = (s.settings.anilistClientId || '').trim() || ANILIST_CLIENT_ID_DEFAUT;
                return {
                    configured: !!cid,
                    clientId: cid,
                    redirectUri: location.origin + '/anilist.html',
                    viaEnv: false,
                    builtin: cid === ANILIST_CLIENT_ID_DEFAUT,
                    authorizeBase: 'https://anilist.co/api/v2/oauth/authorize',
                    local: true,
                };
            }
            if (method === 'PUT') {
                s.settings.anilistClientId = ((corps || {}).clientId || '').trim();
                ecrire();
                return { ok: true };
            }
            return ABSENT;
        }

        // Tendances, séries proches, illustrations, tomes : le PC s'en charge
        // quand il est là. Seul, le téléphone demande lui-même.
        if (method === 'GET' && /^\/(?:artwork|anilist\/similar|tendances(?:\/saison)?|fiche\/(?:edition|couvertures|propositions(?:\/detail)?)|parcours\/[\w-]+\/couvertures)$/.test(p)) {
            if (window.INKO_HUB && !window.INKO_HORS_LIGNE) return ABSENT;
            return window.MH.charger('assets/js/anilist-seul.js').then(() => window.InkoAnilistSeul.repondre(p, q));
        }

        // Le nom, l'avatar et la photo. Avec un PC, c'est le compte qui les tient.
        if (!window.INKO_HUB && (p === '/auth/profile' || p === '/me/photo')) return profilLocal(s, method, p, corps || {});

        // Ma note et mon avis. PC joignable : c'est lui, avec la moyenne de ses lecteurs.
        if (seg[0] === 'ratings' && seg[1]) {
            if (window.INKO_HUB && !window.INKO_HORS_LIGNE) return ABSENT;
            return noteLocale(s, method, decodeURIComponent(seg[1]), corps || {});
        }

        // MOB-27 : les services de suivi. Avec un PC, les comptes sont chez lui.
        if ((seg[0] === 'me' && seg[1] === 'suivi') || (seg[0] === 'suivi' && seg[1] === 'config')) return window.INKO_HUB ? ABSENT : suiviSeul().then((S) => S.repondre(method, seg.slice(seg[0] === 'me' ? 2 : 1).map(decodeURIComponent), q, corps));

        if (!window.INKO_HUB && /^\/(?:auth\/profils(?:\/\w+)?|me\/parental|admin\/users\/\d+\/parental)$/.test(p)) return window.MH.charger('assets/js/profils-seul.js').then(() => window.InkoProfilsSeul.repondre(method, p, corps || {}));   // MOB-32
        if (!window.INKO_HUB && /^\/(?:lists\/[^/]+|me\/listes-suivies.*|me\/lists\/(?:copier|apercu))$/.test(p)) return window.MH.charger('assets/js/listes-seul.js').then(() => window.InkoListesSeul.repondre(method, seg, corps, lire(), ecrire));   // MOB-33
        if (seg[0] === 'me' && seg[1] === 'notif-canaux') return window.INKO_HUB ? ABSENT : canauxSeul().then((C) => C.repondre(method, seg[2], seg[3], corps));   // MOB-30

        if (seg[0] !== 'me') return ABSENT;
        const quoi = seg[1];
        const arg = seg[2] ? decodeURIComponent(seg[2]) : null;
        const sous = seg[3] || null;

        // Appairé et PC joignable : ce que lui seul possède vient de lui. Le
        // magasin répondait d'abord, donc du vide, à la place du PC.
        if (DU_PC.has(quoi) && window.INKO_HUB && !window.INKO_HORS_LIGNE) return ABSENT;

        switch (quoi) {

        // ── Favoris ────────────────────────────────────────
        case 'favorites': {
            // La corbeille vit aussi sur le téléphone (audit DAT-01) : mêmes
            // routes, mêmes réponses que le PC.
            const nouveauLot = () => 'local-' + Date.now().toString(36) + '-' + tirage();
            const jeter = (ids, lot) => {
                const cibles = new Set(ids.map(String));
                const partis = s.favorites.filter((x) => cibles.has(String(x.mangaId)));
                const limite = Date.now() - 30 * 86400000;
                s.corbeille = (s.corbeille || []).filter((c) => c.at > limite)
                    .concat(partis.map((f) => ({ lot, at: Date.now(), favori: f })));
                s.favorites = s.favorites.filter((x) => !cibles.has(String(x.mangaId)));
                return partis.length;
            };
            if (arg === 'corbeille') {
                if (method === 'GET') {
                    const lots = new Map();
                    (s.corbeille || []).slice().reverse().forEach((c) => {
                        if (!lots.has(c.lot)) lots.set(c.lot, { lot: c.lot, supprimeLe: new Date(c.at).toISOString(), nombre: 0, apercu: [], mangaIds: [] });
                        const l = lots.get(c.lot);
                        l.nombre++; l.mangaIds.push(c.favori.mangaId);
                        if (l.apercu.length < 5) l.apercu.push(c.favori.title || c.favori.mangaId);
                    });
                    return { dureeJours: 30, lots: [...lots.values()] };
                }
                if (method === 'POST' && sous === 'restaurer') {
                    const { lot, mangaIds } = corps || {};
                    const veux = (c) => (lot && c.lot === lot) || (Array.isArray(mangaIds) && mangaIds.map(String).includes(String(c.favori.mangaId)));
                    let restaures = 0, dejaPresents = 0;
                    (s.corbeille || []).filter(veux).forEach((c) => {
                        if (s.favorites.some((x) => String(x.mangaId) === String(c.favori.mangaId))) dejaPresents++;
                        else { s.favorites.push(c.favori); restaures++; }
                    });
                    s.corbeille = (s.corbeille || []).filter((c) => !veux(c));
                    ecrire();
                    return { ok: true, restaures, dejaPresents };
                }
                return ABSENT;
            }
            if (method === 'GET') return s.favorites.map(formes.favori(s));
            if (method === 'POST' && arg === 'bulk-remove') {
                const ids = [...new Set(((corps || {}).mangaIds || []).map(String))];
                if (!ids.length || Number((corps || {}).confirmer) !== ids.length) return { ok: false };
                const lot = nouveauLot();
                const retires = jeter(ids, lot);
                ecrire();
                return { ok: true, retires, nonTrouves: ids.length - retires, lot: retires ? lot : null };
            }
            if (method === 'POST' && !arg) {
                const f = corps || {};
                if (!f.mangaId) return { ok: false };
                const dejaLa = s.favorites.find((x) => String(x.mangaId) === String(f.mangaId));
                if (dejaLa) Object.assign(dejaLa, f);
                else s.favorites.unshift({ ...f, addedAt: maintenant() });
                journal('favorite', { mangaId: f.mangaId, title: f.title });
                ecrire();
                return { ok: true };
            }
            if (method === 'DELETE' && arg) {
                const lot = nouveauLot();
                const retires = jeter([arg], lot);
                ecrire();
                return { ok: true, lot: retires ? lot : null };
            }
            if (method === 'PUT' && sous === 'meta') {
                const f = s.favorites.find((x) => String(x.mangaId) === String(arg));
                if (f) {
                    if (!f.title && (corps || {}).title) f.title = corps.title;
                    if (!f.cover && (corps || {}).cover) f.cover = corps.cover;
                    ecrire();
                }
                return { ok: true, modifie: !!f };
            }
            if (method === 'PUT' && sous === 'perso') {
                const f = s.favorites.find((x) => String(x.mangaId) === String(arg));
                if (!f) return { ok: false };
                f.perso = Object.keys(corps || {}).length ? { ...corps } : null;
                ecrire();
                return { ok: true, perso: f.perso };
            }
            if (method === 'PUT' && sous === 'sources') {   // BIB-09
                const f = s.favorites.find((x) => String(x.mangaId) === String(arg));
                if (!f) return { ok: false };
                f.liees = ((corps || {}).sources || []).filter((l, i, t) => l.source !== f.source && t.findIndex((x) => x.source === l.source) === i).slice(0, 5);
                ecrire();
                return { ok: true, liees: f.liees };
            }
            if (method === 'PUT' && sous === 'category') {
                const f = s.favorites.find((x) => String(x.mangaId) === String(arg));
                if (f) { f.category = (corps || {}).category || null; ecrire(); }
                return { ok: true };
            }
            if (method === 'PUT' && sous === 'archive') {   // BIB-20
                const f = s.favorites.find((x) => String(x.mangaId) === String(arg));
                if (f) { f.archivedAt = (corps || {}).archive === true ? f.archivedAt || maintenant() : null; ecrire(); }
                return { ok: true, archivedAt: f ? f.archivedAt : null };
            }
            if (method === 'POST' && (arg === 'category-bulk' || arg === 'etiquettes')) {
                const d = corps || {}, vises = new Set((d.mangaIds || []).map(String));
                const series = s.favorites.filter((x) => vises.has(String(x.mangaId)));
                if (arg === 'category-bulk') {
                    const category = nomCategorie(d.category);
                    for (const f of series) f.category = category;
                    ecrire();
                    return { ok: true, count: series.length, category };
                }
                const ajouter = etiquettesPropres(d.ajouter), retirer = etiquettesPropres(d.retirer);
                let modifiees = 0;
                for (const f of series) {
                    const avant = f.etiquettes || [], apres = [...new Set([...avant.filter((e) => !retirer.includes(e)), ...ajouter])].slice(0, 12);
                    if (apres.join() !== avant.join()) { f.etiquettes = apres; modifiees++; }
                }
                ecrire();
                return { ok: true, modifiees };
            }
            return ABSENT;
        }

        // ── Catégories : renommer ou vider, sur toute la bibliothèque ──
        case 'categories': {
            const d = corps || {}, de = nomCategorie(arg === 'delete' ? d.name : d.from), vers = arg === 'delete' ? null : nomCategorie(d.to);
            if (method !== 'POST' || (arg !== 'rename' && arg !== 'delete')) return ABSENT;
            if (!de || (arg === 'rename' && !vers)) return { ok: false, count: 0 };
            const series = s.favorites.filter((f) => f.category === de);
            for (const f of series) f.category = vers;
            ecrire();
            return { ok: true, count: series.length };
        }

        // ── Changer une série de source ────────────────────
        // Avec un PC, c'est lui qui déménage : il connaît toutes les sources et
        // rien de ce qu'il range ne doit diverger ici.
        case 'migrate':
            if (window.INKO_HUB || !window.INKO_SOURCES_EMBARQUEES) return ABSENT;
            return window.MH.charger('assets/js/migration-seul.js').then(() => window.InkoMigrationSeul.repondre(method, arg, sous, q, corps, lire(), ecrire));

        // ── Sagas (BIB-15) : un nom et un rang sur des séries suivies ──
        case 'sagas': {
            if (method !== 'PUT' || arg) return ABSENT;
            const { nom, ancien, series = [] } = corps || {};
            if (!nom) return { ok: false };
            for (const f of s.favorites) if (f.saga === nom || (ancien && f.saga === ancien)) { f.saga = null; f.sagaRang = null; }
            let n = 0;
            for (const id of series) {
                const f = s.favorites.find((x) => String(x.mangaId) === String(id));
                if (f) { f.saga = nom; f.sagaRang = ++n; }
            }
            ecrire();
            return { ok: true, nom, count: n };
        }

        // ── Progression de lecture ─────────────────────────
        case 'progress': {
            if (method === 'GET' && !arg) {
                const out = {};
                for (const [m, p] of Object.entries(s.progress)) out[m] = formes.progres(p);
                return out;
            }
            if (method === 'GET' && sous === 'history') return [];
            if (method === 'PUT' && arg) {
                const d = corps || {};
                s.progress = avec(s.progress, arg, {
                    chapterId: d.chapterId, chapter: d.chapter, page: d.page,
                    totalPages: d.totalPages ?? null, source: d.source ?? null,
                    updatedAt: d.clientAt || maintenant(),
                });
                journal('read', { mangaId: arg, chapter: d.chapter, page: d.page });
                ecrire();
                return { ok: true };
            }
            if (method === 'DELETE' && arg) { s.progress = sans(s.progress, arg); ecrire(); return { ok: true }; }
            return ABSENT;
        }

        // ── Chapitres lus ──────────────────────────────────
        case 'read-chapters': {
            if (method === 'GET') {
                const out = {};
                for (const [m, l] of Object.entries(s.readChapters)) out[m] = l.map(formes.lu);
                return out;
            }
            const aLu = (l, cid) => l.some(x => x.chapterId === cid);
            const lusDe = (id) => new Map(Object.entries(s.readChapters)).get(String(id)) || [];
            if (method === 'POST' && !arg) {
                const d = corps || {};
                const liste = lusDe(d.mangaId), cid = String(d.chapterId), deja = aLu(liste, cid);
                if (deja === (d.read === false)) {
                    s.readChapters = avec(s.readChapters, d.mangaId, deja ? liste.filter((x) => x.chapterId !== cid) : [...liste, { chapterId: cid, chapter: d.chapter ?? null, readAt: maintenant() }]);
                    nonLus(s, d.mangaId, deja ? 1 : -1);
                }
                journal('chapter', { mangaId: d.mangaId, chapter: d.chapter });
                ecrire();
                return { ok: true };
            }
            if (method === 'POST' && arg === 'bulk') {
                const d = corps || {};
                const liste = lusDe(d.mangaId).slice(), avant = liste.length;
                for (const c of (d.chapters || [])) {
                    const cid = String(c.chapterId ?? c.id ?? c);
                    if (!aLu(liste, cid)) liste.push({ chapterId: cid, chapter: c.chapter ?? null, readAt: maintenant() });
                }
                s.readChapters = avec(s.readChapters, d.mangaId, liste);
                nonLus(s, d.mangaId, avant - liste.length);
                ecrire();
                return { ok: true, count: (d.chapters || []).length };
            }
            if (method === 'POST' && arg === 'unmark-bulk') {
                const d = corps || {};
                const retirer = new Set((d.chapterIds || []).map(String)), avant = lusDe(d.mangaId), reste = avant.filter((x) => !retirer.has(x.chapterId));
                s.readChapters = avec(s.readChapters, d.mangaId, reste);
                nonLus(s, d.mangaId, avant.length - reste.length);
                ecrire();
                return { ok: true };
            }
            return ABSENT;
        }

        // ── Notes de lecture ───────────────────────────────
        case 'notes': {
            if (method === 'GET' && arg === 'stats') {
                const moods = {};
                for (const n of s.notes) if (n.mood) moods[n.mood] = (moods[n.mood] || 0) + 1;
                return { total: s.notes.length, series: new Set(s.notes.map((n) => n.mangaId)).size, moods };
            }
            // STA-08 : l'image d'une note reçue du PC est restée là-bas (`true`).
            if (method === 'GET' && seg[3] === 'image') {
                const n = s.notes.find((x) => String(x.id) === arg);
                return n ? { image: typeof n.image === 'string' ? n.image : null } : ABSENT;
            }
            if (method === 'GET') {
                const m = q.get('manga') || q.get('mangaId');
                const cherche = (q.get('q') || '').trim().toLowerCase();
                const debut = +q.get('offset') || 0, limite = +q.get('limit') || 500;
                const l = s.notes.filter((n) => (!m || String(n.mangaId) === String(m))
                    && (!cherche || ((n.body || '') + ' ' + (n.mangaTitle || '')).toLowerCase().includes(cherche)))
                    .map(formes.note).sort((a, b) => (b.pinned - a.pinned) || String(b.createdAt).localeCompare(String(a.createdAt)));
                return { notes: l.slice(debut, debut + limite), total: l.length };
            }
            if (method === 'POST') {
                const n = { id: id(), createdAt: maintenant(), ...(corps || {}) };
                s.notes.unshift(n);
                ecrire();
                return { ok: true, id: n.id, note: formes.note(n) };
            }
            if (method === 'PUT' && arg) {
                const n = s.notes.find((x) => String(x.id) === arg);
                if (n) { Object.assign(n, corps || {}, { updatedAt: maintenant() }); ecrire(); }
                return { ok: !!n, note: n ? formes.note(n) : null };
            }
            if (method === 'DELETE' && arg) {
                const n = s.notes.find((x) => String(x.id) === arg);
                s.notes = s.notes.filter((x) => String(x.id) !== arg);   // un numéro, si la note vient du PC
                ecrire();
                return { ok: true, ...(typeof n?.image === 'string' ? { image: n.image } : {}) };
            }
            return ABSENT;
        }

        // ── Mots gardés en lisant (STA-10) ─────────────────
        // Mêmes règles que `server/lib/mots.js` ; la langue et le mot font la clé.
        case 'mots': {
            const parties = seg.slice(2).map(decodeURIComponent), propre = (v, max) => String(v ?? '').normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, max);
            const aujourdhui = jourDe(Date.now());
            const forme = (m) => ({ ...m, attente: { su: apresMot(m.etape, 'su').jours, facile: apresMot(m.etape, 'facile').jours } });
            if (method === 'GET') return { mots: s.mots.map(forme).sort((a, b) => a.du.localeCompare(b.du) || String(a.creeLe).localeCompare(String(b.creeLe)) || a.mot.localeCompare(b.mot)) };
            const c = corps || {}, langue = propre(parties[0] || c.langue || 'fr', 3).toLowerCase(), mot = propre(parties[1] ?? c.mot, 80);
            const m = s.mots.find((x) => x.langue === langue && x.mot === mot);
            if (method === 'POST' && !parties.length) {
                if (!/[\p{L}\p{N}]/u.test(mot)) throw new Error('Ce mot est vide.');
                const n = m || { langue, mot, definition: '', phrase: '', source: c.source || null, mangaId: c.mangaId || null, titre: propre(c.titre, 255) || null,
                    chapterId: c.chapterId ?? null, chapitre: c.chapitre != null && Number.isFinite(Number(c.chapitre)) ? Number(c.chapitre) : null,
                    etape: Math.min(PALIERS_MOTS.length, Math.max(0, c.etape || 0)), du: c.du || joursApres(aujourdhui, 1), vus: 0, creeLe: maintenant() };
                n.definition = n.definition || String(c.definition ?? '').trim().slice(0, 2000);
                n.phrase = n.phrase || propre(c.phrase, 400);
                if (!m) s.mots.push(n);
                ecrire();
                return { ok: true, deja: !!m, mot: forme(n) };
            }
            if (method === 'DELETE') {
                s.mots = s.mots.filter((x) => x !== m);
                ecrire();
                return { ok: !!m };
            }
            if (!m) throw new Error('Ce mot n’est pas dans ta liste.');
            if (method === 'PUT') m.definition = String(c.definition ?? '').trim().slice(0, 2000);
            else if (parties[2] === 'revoir') {
                m.vus += 1;
                // Revu avant son jour, un mot su ne prend pas d'avance.
                if (m.du <= aujourdhui || c.reponse === 'encore') {
                    const r = apresMot(m.etape, c.reponse);
                    m.etape = r.etape; m.du = joursApres(aujourdhui, r.jours);
                }
            } else return ABSENT;
            ecrire();
            return { ok: true, mot: forme(m) };
        }

        // ── Listes / collections ───────────────────────────
        case 'lists': {
            if (method === 'GET') return window.INKO_HUB || !s.lists.some((l) => l.rules) ? s.lists.map(formes.liste) : window.MH.charger('assets/js/listes-seul.js').then(() => window.InkoListesSeul.remplir(s.lists.map(formes.liste), s));
            if (method === 'POST' && !arg) {
                const l = { id: id(), items: [], createdAt: maintenant(), ...(corps || {}) };
                s.lists.unshift(l);
                ecrire();
                return formes.liste(l);
            }
            const liste = arg ? s.lists.find((x) => String(x.id) === String(arg)) : null;
            if (method === 'PUT' && liste && !sous) { Object.assign(liste, corps || {}); ecrire(); return formes.liste(liste); }
            if (method === 'DELETE' && arg && !sous) {
                s.lists = s.lists.filter((x) => String(x.id) !== String(arg));
                ecrire();
                return { ok: true };
            }
            if (method === 'POST' && liste && sous === 'items') {
                const it = corps || {};
                liste.items = liste.items || [];
                if (!liste.items.some((x) => idItem(x) === String(it.mangaId))) liste.items.push({ ...it, addedAt: maintenant() });
                ecrire();
                return { ok: true };
            }
            if (method === 'DELETE' && liste && sous === 'items') {
                const cible = seg[4] ? decodeURIComponent(seg[4]) : null;
                liste.items = (liste.items || []).filter((x) => idItem(x) !== String(cible));
                ecrire();
                return { ok: true };
            }
            if (method === 'PUT' && liste && sous === 'order') {
                const ordre = (corps || {}).mangaIds || [];
                const rang = (x) => { const i = ordre.indexOf(idItem(x)); return i < 0 ? ordre.length : i; };
                (liste.items || []).sort((a, b) => rang(a) - rang(b));
                ecrire();
                return { ok: true };
            }
            return ABSENT;
        }

        // ── Bibliothèque (statut / note personnelle) ───────
        case 'library': {
            if (method === 'GET') {
                return Object.entries(s.library).map(([mangaId, b]) => {
                    const f = s.favorites.find((x) => String(x.mangaId) === mangaId) || {};
                    return { mangaId, status: b.status || null, rating: null, addedAt: f.addedAt || b.updatedAt || null, updatedAt: b.updatedAt || f.addedAt || null };
                });
            }
            if (method === 'PUT' && arg) {
                s.library = avec(s.library, arg, { ...(s.library[arg] || {}), ...(corps || {}), updatedAt: maintenant() });
                ecrire();
                return { ok: true };
            }
            return ABSENT;
        }

        // ── Marque-pages ───────────────────────────────────
        case 'bookmarks': {
            // Un signet par chapitre : le reposer le déplace, comme sur le PC.
            const meme = (b, m, ch) => String(b.mangaId) === String(m) && String(b.chapterId) === String(ch);
            if (method === 'GET') return s.bookmarks.map(formes.signet);
            if (method === 'POST') {
                const b = corps || {};
                s.bookmarks = s.bookmarks.filter((x) => !meme(x, b.mangaId, b.chapterId));
                s.bookmarks.unshift({ ...b, id: id(), at: maintenant() });
                ecrire();
                return { ok: true };
            }
            if (method === 'DELETE' && arg && sous) {
                s.bookmarks = s.bookmarks.filter((b) => !meme(b, arg, decodeURIComponent(sous)));
                ecrire();
                return { ok: true };
            }
            return ABSENT;
        }

        // ── Réglages ───────────────────────────────────────
        case 'settings': {
            // Même défaut que le hub (SOC-01), rendu mais jamais écrit : il ne doit
            // pas écraser le réglage d'un compte existant à la synchronisation.
            const rendre = () => ({ privacy: { privateProfile: true }, ...s.settings });
            if (method === 'GET') return rendre();
            if (method === 'PUT') { s.settings = { ...s.settings, ...(corps || {}) }; ecrire(); return rendre(); }
            return ABSENT;
        }

        // ── Liens AniList ──────────────────────────────────
        case 'anilist-links': {
            if (method === 'GET') return { ...s.anilistLinks };
            if (method === 'PUT') { s.anilistLinks = { ...s.anilistLinks, ...(corps || {}) }; ecrire(); return { ok: true }; }
            return ABSENT;
        }

        // ── Journal, statistiques ──────────────────────────
        case 'events': {
            if (method !== 'GET') return ABSENT;
            const limite = +q.get('limit') || 200;
            return s.events.slice(0, limite).map(formes.evenement(s));
        }

        // ── Temps de lecture ───────────────────────────────
        //
        // Compte par JOUR plutot que par session : c'est ce que la page de
        // statistiques affiche, et une session qui traverse minuit serait
        // sinon impossible a repartir.
        case 'temps-lecture': {
            if (method === 'GET') {
                const jours = +q.get('jours') || 30;
                const limite = Date.now() - jours * 86400000;
                const retenus = Object.entries(s.tempsLecture)
                    .filter(([j]) => new Date(j).getTime() > limite)
                    .sort((a, b) => a[0].localeCompare(b[0]));
                const totalSecondes = Object.values(s.tempsLecture).reduce((n, x) => n + x, 0);
                return { mesure: totalSecondes > 0, totalSecondes, fenetre: jours, parJour: retenus.map(([jour, secondes]) => ({ jour, secondes })) };
            }
            if (method === 'POST') {
                // Borne haute : un onglet laisse ouvert toute la nuit
                // enverrait des heures de « lecture » qui n'ont pas eu lieu.
                // Au-dela de dix minutes d'un coup, on ne croit plus le
                // compteur — c'est l'appelant qui doit envoyer souvent.
                const sec = Math.max(0, Math.min(600, Number((corps || {}).secondes) || 0));
                if (!sec) return { ok: true, ignore: true };
                const jour = jourDe(Date.now());
                s.tempsLecture[jour] = (s.tempsLecture[jour] || 0) + sec;
                // STA-03 : la même tranche, rangée aussi par série.
                const m = typeof corps?.mangaId === 'string' ? corps.mangaId.slice(0, 191) : '';
                if (m) {
                    const k = `${String(corps.source || '').slice(0, 64)}|${m}`;
                    const t = s.tempsSeries[k] || { s: 0 };
                    s.tempsSeries[k] = { s: t.s + sec, dernier: jour };
                }
                ecrire();
                return { ok: true };
            }
            return ABSENT;
        }

        case 'stats': {
            if (method !== 'GET') return ABSENT;
            if (arg === 'periode') return periode(s, q.get('du') || '', q.get('au') || '');
            if (arg === 'vitesse') return vitesse(s);   // STA-06
            if (arg === 'temps-series') return tempsSeries(s);   // STA-03
            return arg === 'distribution' ? repartition(s, +q.get('months')) : statistiques(s);
        }

        case 'history': {
            if (method === 'GET' && !arg) return historique(s, q);
            if (method !== 'DELETE' || !arg) return ABSENT;
            // L'identifiant vient de l'adresse : les tables sont refaites par
            // entrées, il n'y devient jamais une propriété écrite directement.
            const ch = q.get('chapterId');
            const lus = new Map(Object.entries(s.readChapters));
            const reste = ch ? (lus.get(arg) || []).filter((x) => x.chapterId !== ch) : [];
            if (reste.length) lus.set(arg, reste); else lus.delete(arg);
            s.readChapters = Object.fromEntries(lus);
            // Comme le PC : la position n'est effacée que si elle pointe ce chapitre.
            const positions = new Map(Object.entries(s.progress));
            if (!ch || String((positions.get(arg) || {}).chapterId) === ch) positions.delete(arg);
            s.progress = Object.fromEntries(positions);
            s.events = s.events.filter((e) => String(e.mangaId) !== arg || (ch && String(e.chapterId) !== ch));
            ecrire();
            return { ok: true };
        }

        case 'journal':
            return method === 'GET' && arg === 'activite' ? activite(s, +q.get('jours')) : ABSENT;

        case 'ratings':
            return method === 'GET' ? Object.entries(s.ratings).map(([mangaId, n]) => ({ mangaId, ...n })).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))) : ABSENT;

        // FIC-14 : début, fin et relectures d'une série. Même contrat que le PC.
        // BIB-17 : la collection papier. Mêmes règles que le PC : on pose, on
        // complète, on retire ; la série part avec son dernier tome.
        case 'tomes': {
            const tous = s.tomes || {}, bornes = (n) => Number.isInteger(n) && n >= 0 && n <= 999;
            const forme = (id) => ({ mangaId: id, source: null, title: null, cover: null, total: null, tomes: [], ...tous[id] });
            if (method === 'GET') return arg ? forme(arg) : Object.keys(tous).map(forme).sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'fr'));
            if (method !== 'PUT' || !arg) return ABSENT;
            const c = corps || {}, f = forme(arg), par = new Map(f.tomes.map((x) => [x.numero, x]));
            for (const n of c.oter || []) par.delete(n);
            for (const p of c.poser || []) {
                if (!bornes(p.numero)) return ABSENT;
                const x = { prix: null, preteA: null, preteLe: null, isbn: null, acheteLe: null, ...par.get(p.numero), ...p };
                par.set(p.numero, x.preteA ? x : { ...x, preteA: null, preteLe: null });
            }
            const suite = { mangaId: arg, source: c.source || f.source, title: c.title || f.title, cover: c.cover || f.cover,
                total: 'total' in c ? c.total || null : f.total, tomes: [...par.values()].sort((a, b) => a.numero - b.numero) };
            s.tomes = suite.tomes.length ? avec(tous, arg, suite) : sans(tous, arg);
            ecrire();
            return suite;
        }

        case 'dates-lecture': {
            if (!arg) return ABSENT;
            const toutes = s.datesLecture || {};
            if (method === 'GET') {
                const d = toutes[arg] || {};
                const lus = (s.readChapters[arg] || []).map((x) => x.readAt).filter(Boolean).sort();
                const b = s.library[arg] || {};
                return { debut: d.debut || null, fin: d.fin || null, relectures: d.relectures || 0,
                    suggestion: { debut: lus.length ? jourDe(lus[0]) : null, fin: b.status === 'completed' && b.updatedAt ? jourDe(b.updatedAt) : null } };
            }
            if (method === 'PUT') {
                const c = corps || {}, jour = (j) => (typeof j === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(j) ? j : null);
                const d = { debut: jour(c.debut), fin: jour(c.fin), relectures: Math.min(999, Math.max(0, Math.round(+c.relectures || 0))) };
                if (d.debut && d.fin && d.debut > d.fin) return ABSENT;
                s.datesLecture = d.debut || d.fin || d.relectures ? avec(toutes, arg, d) : sans(toutes, arg);
                ecrire();
                return { ok: true, ...d };
            }
            if (method === 'DELETE') { s.datesLecture = sans(toutes, arg); ecrire(); return { ok: true }; }
            return ABSENT;
        }

        // ── Mises à jour des séries suivies ────────────────
        case 'updates':
            // Une série, ou toutes à la demande : le téléphone cherche lui-même (MOB-28).
            if (arg === 'scan' || q.get('manga')) return veilleSeule().then((V) => V.repondre(method, arg, q, corps));
            return method === 'GET'
                ? { updates: [], failures: [], scanned: 0, skipped: 0, repris: 0, checkedAt: null, frais: false, local: true, raison: 'sans-hub' }
                : ABSENT;

        // ── Notifications ──────────────────────────────────
        //
        // Sans PC seulement : appairé, elles viennent de lui (`DU_PC`), et le
        // `VeilleWorker` Android les y lit pour les afficher dans le systeme.
        case 'notifications': {
            // MAJ-07 : une notification reportée revient, non lue, à l'heure dite.
            const maintenant = Date.now();
            s.notifications.forEach((n) => { if (n.reporteA && n.reporteA <= maintenant) { delete n.reporteA; n.lu = false; } });
            const visibles = s.notifications.filter((n) => !n.reporteA && !n.archive);
            if (method === 'GET' && arg === 'unread') {
                return { unread: visibles.filter((n) => !n.lu).length };
            }
            if (method === 'GET' && !arg) {
                const limite = +q.get('limit') || 30;
                const debut = +q.get('offset') || 0;
                const liste = q.get('archives') === '1' ? s.notifications.filter((n) => n.archive && !n.reporteA) : visibles;
                return {
                    items: liste.slice(debut, debut + limite).map(formes.notification),
                    total: liste.length,
                    unread: visibles.filter((n) => !n.lu).length,
                };
            }
            if (method === 'POST' && sous === 'reporter') {
                const n = s.notifications.find((x) => String(x.id) === String(arg));
                const h = Number(corps?.heures);
                if (!n || ![1, 3, 24, 168].includes(h)) return ABSENT;
                n.reporteA = maintenant + h * 3600e3; n.lu = false; delete n.archive; ecrire();
                return { ok: true, jusqua: new Date(n.reporteA).toISOString() };
            }
            if (method === 'PUT' && sous === 'archive') {
                const n = s.notifications.find((x) => String(x.id) === String(arg));
                if (!n) return ABSENT;
                if (corps?.archive === true) { n.archive = new Date().toISOString(); n.lu = true; } else delete n.archive;
                ecrire();
                return { ok: true, archive: !!n.archive };
            }
            if (method === 'POST' && arg === 'read-all') {
                s.notifications.forEach((n) => { n.lu = true; });
                ecrire();
                return { ok: true };
            }
            if (method === 'POST' && sous === 'read') {
                const n = s.notifications.find((x) => String(x.id) === String(arg));
                if (n) { n.lu = true; ecrire(); }
                return { ok: true };
            }
            return ABSENT;
        }

        // DEC-08 : sans PC, l'alerte d'une recherche enregistrée se range ici.
        case 'recherches': {
            if (method !== 'POST' || arg !== 'alerte' || (window.INKO_HUB && !window.INKO_HORS_LIGNE)) return ABSENT;
            const m = window.MHCriteres?.message(corps || {});
            if (!m) return ABSENT;
            const { groupKey, ...n } = m;
            // Une alerte non lue de la même recherche est remplacée, comme sur le hub.
            s.notifications = s.notifications.filter((x) => x.lu || x.groupe !== groupKey);
            deposerNotification({ ...n, groupe: groupKey, cle: groupKey + '|' + maintenant() });
            return { ok: true };
        }

        case 'notif-prefs': {
            if (method === 'GET') {
                return {
                    everyHours: FREQUENCES.includes(s.notifPrefs.everyHours) ? s.notifPrefs.everyHours : 4, calme: null, resume: null, categories: {}, lastScan: null, retentionDays: null, choices: FREQUENCES,
                    local: true,   // ni heures calmes ni résumé du jour : c'est le PC qui les tient
                    followed: s.favorites.length, watched: s.favorites.filter((f) => s.notifWatch[f.mangaId] !== false).length,
                };
            }
            if (method === 'PUT') {
                // Seulement ce que la page propose, zéro (« jamais ») compris.
                const h = Number((corps || {}).everyHours);
                if (!FREQUENCES.includes(h)) return ABSENT;
                s.notifPrefs = { everyHours: h };
                try { localStorage.removeItem('inko_veille_quand'); } catch (e) { /* au pire, le rythme d'avant une fois */ }
                ecrire();
                return { ok: true, everyHours: h };
            }
            return ABSENT;
        }

        case 'notif-watch': {
            if (method !== 'PUT' || !arg) return ABSENT;
            if ((corps || {}).notify) s.notifWatch = sans(s.notifWatch, arg);
            else s.notifWatch = avec(s.notifWatch, arg, false);
            ecrire();
            return { ok: true };
        }

        // ── Historique ─────────────────────────────────────
        case 'clear-history': {
            if (method !== 'POST') return ABSENT;
            const jours = (corps || {}).days;
            if (!jours) s.events = [];
            else {
                const limite = Date.now() - jours * 86400000;
                s.events = s.events.filter((e) => new Date(e.at).getTime() > limite);
            }
            ecrire();
            return { ok: true };
        }

        // ── Export / import ────────────────────────────────
        case 'export':
            // Relié au PC, c'est lui qui a tout ; ici, on n'a que ce qu'il a envoyé.
            if (window.INKO_HUB && !window.INKO_HORS_LIGNE) return ABSENT;
            return method === 'GET' ? { version: VERSION, exporte: maintenant(), source: 'local', donnees: JSON.parse(JSON.stringify(s)) } : ABSENT;

        case 'backups':   // MBM-05
            return window.INKO_HUB ? ABSENT : sauvegardes().then((S) => S.repondre(method, arg, seg[3]));

        case 'import': {
            if (method !== 'POST') return ABSENT;
            const fichier = corps && typeof corps === 'object' ? corps : {};
            // Le PC relit lui-même ses propres copies, et le téléphone reçoit le résultat.
            if (window.INKO_HUB && !window.INKO_HORS_LIGNE && !fichier.donnees) return ABSENT;
            // L'état d'avant se garde d'abord. S'il ne peut pas l'être, l'import a lieu quand même.
            return sauvegardes().then((S) => (window.INKO_HUB ? null : S.garder(fichier.avant === 'restauration' ? 'restauration' : 'import'))).catch(() => null)
                .then((sauvegarde) => ({ ...restaurer(s, fichier), ...(sauvegarde ? { sauvegarde } : {}) }));
        }

        default:
            return ABSENT;
        }
    }

    /**
     * Depose une notification locale. Appelee par la couche native quand le
     * `VeilleWorker` trouve un nouveau chapitre — c'est la SEULE facon d'en
     * creer sans serveur.
     *
     * Bornee a 200 : une serie tres suivie en produirait des centaines par an,
     * et une liste sans plafond finit par saturer le stockage.
     */
    function deposerNotification(n) {
        const s = lire();
        const cle = n.cle || String(n.mangaId || '') + '|' + String(n.chapter || n.title || '');
        // Le greffon peut redeposer la meme chose apres un redemarrage : un
        // doublon ferait croire a deux chapitres.
        if (s.notifications.some((x) => x._cle === cle)) return false;
        s.notifications.unshift({ id: id(), at: maintenant(), lu: false, _cle: cle, ...n });
        if (s.notifications.length > 200) s.notifications.length = 200;
        ecrire();
        return true;
    }

    // ── Suivi sans PC (suivi-seul.js), chargé seulement s'il sert ──
    const suiviSeul = () => window.MH.charger('assets/js/suivi-regles.js').then(() => window.MH.charger('assets/js/suivi-seul.js')).then(() => window.InkoSuiviSeul);
    const suiviGarde = () => { try { return (!window.INKO_HUB && localStorage.getItem('inko_suivi_seul')) || ''; } catch (e) { return ''; } };
    /** Un chapitre lu, un statut ou une note : la série associée part vers son service. */
    function suivre(method, chemin, c) {
        const seg = String(chemin).split('?')[0].split('/').filter(Boolean);
        const lu = method === 'POST' && seg[1] === 'read-chapters' && seg[2] !== 'unmark-bulk' && c?.read !== false;
        const champ = lu ? 'chapitre' : method !== 'PUT' ? null : seg[0] === 'ratings' ? 'note' : seg[1] === 'library' ? 'statut' : null;
        if (champ && suiviGarde()) suiviSeul().then((S) => S.signaler(lu ? c.mangaId : decodeURIComponent(seg[seg.length - 1]), champ)).catch((e) => window.MH?.err?.('moi-local.js', e));
    }
    if (suiviGarde().includes('"attente"')) setTimeout(() => { suiviSeul().then((S) => S.tourner()).catch(() => { /* au prochain lancement */ }); }, 4000);

    const sauvegardes = () => window.MH.charger('assets/js/copie-locale.js').then(() => window.MH.charger('assets/js/sauvegardes-seules.js')).then(() => window.InkoSauvegardesSeules);
    // ── Nouveaux chapitres sans PC (veille-seule.js) ──
    const canauxSeul = () => window.MH.charger('assets/js/canaux-regles.js').then(() => window.MH.charger('assets/js/canaux-seul.js')).then(() => window.InkoCanauxSeul);
    const relies = () => { try { return localStorage.getItem('inko_canaux'); } catch (e) { return null; } };
    const veilleSeule = () => Promise.resolve(relies() && canauxSeul()).then(() => window.MH.charger('assets/js/nouveautes-regles.js')).then(() => window.MH.charger('assets/js/veille-seule.js')).then(() => window.InkoVeilleSeule);
    /** Le compteur suit la lecture entre deux vérifications, comme sur le PC. */
    function nonLus(s, mangaId, delta) {
        const f = delta && s.favorites.find((x) => String(x.mangaId) === String(mangaId));
        if (f && typeof f.unreadCount === 'number') f.unreadCount = Math.max(0, f.unreadCount + delta);
    }
    // De lui-même, quand c'est dû. Pas pendant une lecture : ses pages passent d'abord.
    const du = (cle) => { try { return Date.now() >= (+localStorage.getItem(cle) || 0); } catch (e) { return false; } };
    if (!window.INKO_HUB && window.INKO_AUTONOME && !/(?:chapitre|lecture|ecouter)\.html$/.test(location.pathname)) {
        const rate = (e) => window.MH?.err?.('moi-local.js', e);
        if (du('inko_veille_quand') && lire().favorites.length) setTimeout(() => { veilleSeule().then((V) => V.passer()).catch(rate); }, 6000);
        if (du('inko_sauvegarde_quand')) setTimeout(() => { sauvegardes().then((S) => S.passer()).catch(rate); }, 4000);
    }

    window.INKO_MOI_LOCAL = {
        disponible: true,
        deposerNotification,
        repondre(method, chemin, corps) { const r = repondre(method, chemin, corps); suivre(method, chemin, corps); return r; },
        personne: () => personne(lire()),
        ABSENT,
        place,
        _etat: lire,
        _ecrire: ecrire,
        _reinitialiser() { etat = vide(); ecrire(); },
    };
})();
