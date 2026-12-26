// ============================================================
// copie-locale.js — rendre au téléphone ce que contient une copie (MOB-22)
// ------------------------------------------------------------
// Deux fichiers portent la bibliothèque : celui que le téléphone écrit (son
// magasin tel quel, sous `donnees`) et celui du PC (des tables, noms en
// minuscules_soulignées). Le téléphone relit les deux.
//
// Une copie est plus ancienne que ce qu'on a sous la main : elle AJOUTE ce qui
// manque, et ne remplace que ce qu'elle connaît plus récemment. Avant, elle
// écrasait la position d'une série par une position de l'an dernier.
//
// Le fichier vient de n'importe où : chaque champ est relu, rien n'est recopié
// en bloc, et une ligne illisible est laissée de côté.
//
// Chargé à la demande par moi-local.js.
// ============================================================
(function () {
    'use strict';
    const MAX_EVENEMENTS = 2000;
    const objet = (v) => {
        if (typeof v === 'string' && /^[[{]/.test(v)) { try { v = JSON.parse(v); } catch (e) { return null; } }
        return v && typeof v === 'object' ? v : null;
    };
    const dico = (v) => { const o = objet(v); return o && !Array.isArray(o) ? o : {}; };
    const lignes = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object' && !Array.isArray(x)) : []);
    const nombre = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
    const quand = (v) => { const t = v == null ? NaN : new Date(v).getTime(); return Number.isNaN(t) ? 0 : t; };
    /** Un jour écrit par le PC est minuit CHEZ LUI, en heure universelle : douze heures plus tard, c'est le bon jour partout. */
    const jour = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : quand(v) ? new Date(quand(v) + 12 * 3600 * 1000).toISOString().slice(0, 10) : null);
    /** Une table rangée par série. */
    const parSerie = (l, faire) => Object.fromEntries(l.filter((x) => x.manga_id).map((x) => [String(x.manga_id), faire(x)]));
    const grouper = (l, cle) => { const m = new Map(); for (const x of l) if (x[cle] != null) m.set(String(x[cle]), [...(m.get(String(x[cle])) || []), x]); return m; };

    const duTelephone = (d) => !!(d && typeof d === 'object' && d.donnees && typeof d.donnees === 'object');

    /** Le fichier d'un PC, dans la forme du magasin du téléphone. */
    function duPc(d) {
        const T = dico(d.tables), table = (nom, ancien) => lignes(T[nom] || d[ancien]);
        const favoris = table('favorites', 'favorites').filter((f) => f.manga_id), statuts = [...favoris, ...lignes(d.library)].filter((f) => f.status);
        const lus = grouper(table('read_chapters', 'readChapters'), 'manga_id'), poses = grouper(table('list_items', 'listItems'), 'list_id'), tomes = grouper(table('tomes'), 'manga_id');
        const papier = new Map(table('collection_papier').map((x) => [String(x.manga_id), x]));
        return {
            favorites: favoris.map((f) => ({ mangaId: f.manga_id, source: f.source ?? null, title: f.title ?? null, cover: f.cover ?? null, category: f.category ?? null, addedAt: f.added_at ?? null,
                archivedAt: f.archived_at ?? null, status: f.status ?? null, etiquettes: objet(f.etiquettes) || [], perso: objet(f.perso), liees: objet(f.liees) || [], saga: f.saga ?? null, sagaRang: nombre(f.saga_rang) })),
            library: parSerie(statuts, (f) => ({ status: f.status, updatedAt: f.status_updated_at ?? null })),
            notifWatch: Object.fromEntries(favoris.filter((f) => f.notify != null && !Number(f.notify)).map((f) => [f.manga_id, false])),
            progress: parSerie(table('progress', 'progress'), (p) => ({ chapterId: p.chapter_id, chapter: nombre(p.chapter_number), page: nombre(p.page) || 1, totalPages: nombre(p.total_pages), source: p.source ?? null, updatedAt: p.updated_at ?? null })),
            readChapters: Object.fromEntries([...lus].map(([m, l]) => [m, l.map((x) => ({ chapterId: x.chapter_id, chapter: nombre(x.chapter_number), readAt: x.read_at ?? null }))])),
            // Avant AMEL-47, une note était sur 5 : le fichier dit laquelle des deux échelles il parle.
            ratings: parSerie(table('ratings', 'ratings'), (n) => ({ rating: Number(n.rating) * (d.tables || d.ratingScale === 10 ? 1 : 2), review: n.review ?? null, updatedAt: n.updated_at ?? null })),
            notes: table('reading_notes').map((n) => ({ id: 'lp' + n.id, mangaId: n.manga_id, source: n.source ?? null, mangaTitle: n.manga_title ?? null, cover: n.cover ?? null, chapterId: n.chapter_id ?? null, chapterNum: nombre(n.chapter_num),
                page: nombre(n.page), body: n.body ?? '', mood: n.mood ?? null, kind: n.kind || 'note', pinned: !!n.pinned, couleur: n.couleur ?? null, createdAt: n.created_at ?? null, updatedAt: n.updated_at ?? null, ...(typeof n.image === 'string' ? { image: n.image } : {}) })),
            bookmarks: table('bookmarks').map((b) => ({ id: `lp${b.manga_id}|${b.chapter_id}`, mangaId: b.manga_id, chapterId: b.chapter_id, source: b.source ?? null, title: b.title ?? null, cover: b.cover ?? null,
                chapterNum: nombre(b.chapter_num), page: nombre(b.page) || 1, label: b.label ?? null, note: b.note ?? '', at: b.created_at ?? null })),
            lists: table('lists', 'lists').map((l) => ({ id: 'lp' + l.id, name: l.name, description: l.description ?? null, rules: objet(l.rules), smart: !!objet(l.rules), createdAt: l.created_at ?? null,
                items: (poses.get(String(l.id)) || []).sort((a, b) => (a.position || 0) - (b.position || 0)).map((x) => ({ mangaId: x.manga_id, source: x.source ?? null, title: x.title ?? null, cover: x.cover ?? null, addedAt: x.added_at ?? null })) })),
            mots: table('mots_rencontres').map((m) => ({ langue: m.langue, mot: m.mot, definition: m.definition || '', phrase: m.phrase || '', source: m.source ?? null, mangaId: m.manga_id ?? null, titre: m.titre ?? null,
                chapterId: m.chapter_id ?? null, chapitre: nombre(m.chapter_number), etape: nombre(m.etape) || 0, du: jour(m.du) || jour(new Date()), vus: nombre(m.vus) || 0, creeLe: m.cree_le ?? null })),
            tomes: Object.fromEntries([...new Set([...papier.keys(), ...tomes.keys()])].map((m) => {
                const p = papier.get(m) || {};
                return [m, { mangaId: m, source: p.source ?? null, title: p.title ?? null, cover: p.cover ?? null, total: nombre(p.total),
                    tomes: (tomes.get(m) || []).map((t) => ({ numero: nombre(t.numero), prix: nombre(t.prix), preteA: t.prete_a ?? null, preteLe: jour(t.prete_le), isbn: t.isbn ?? null, acheteLe: jour(t.achete_le) })) }];
            })),
            datesLecture: parSerie(table('dates_lecture'), (x) => ({ debut: jour(x.debut), fin: jour(x.fin), relectures: nombre(x.relectures) || 0 })),
            tempsLecture: Object.fromEntries(table('reading_time').filter((x) => jour(x.day)).map((x) => [jour(x.day), nombre(x.seconds) || 0])),
            tempsSeries: Object.fromEntries(table('reading_time_series').map((x) => [`${x.source || ''}|${x.manga_id}`, { s: nombre(x.seconds) || 0, dernier: jour(x.last_day) }])),
            settings: dico(T.user_settings ? dico(lignes(T.user_settings)[0]).data : d.settings),
        };
    }

    const lire = (fichier) => (duTelephone(fichier) ? fichier.donnees : Array.isArray(fichier.favorites) && fichier.favorites.some((f) => f && f.mangaId) ? fichier
        : fichier.tables || ['favorites', 'library', 'progress', 'readChapters', 'ratings'].some((k) => Array.isArray(fichier[k])) ? duPc(fichier) : fichier);

    // ── Mêler ──────────────────────────────────────────────
    /**
     * Deux tables par série ; `trancher` choisit quand les deux connaissent la série.
     * @param {any} ici @param {any} copie @param {(ici: any, copie: any) => any} [trancher]
     */
    function meler(ici, copie, trancher = (a) => a) {
        const m = new Map(Object.entries(dico(ici)));
        for (const [k, v] of Object.entries(dico(copie))) if (v != null) m.set(k, m.has(k) ? trancher(m.get(k), v) : v);
        return Object.fromEntries(m);
    }
    const recent = (a, b) => (quand(dico(b).updatedAt) > quand(dico(a).updatedAt) ? b : a);
    /** Deux listes : ce que la copie a de plus, d'après ce que chaque ligne dit d'elle-même. */
    function ajouter(ici, copie, ...cles) {
        const vus = cles.map((c) => new Set(lignes(ici).map(c)));
        return [...lignes(ici), ...lignes(copie).filter((x) => {
            if (cles.some((c, i) => c(x) != null && vus[i].has(c(x)))) return false;
            cles.forEach((c, i) => vus[i].add(c(x)));
            return true;
        })];
    }
    const serie = (x) => String(x.mangaId ?? x.id);
    const avecSerie = (l) => lignes(l).filter((x) => x.mangaId != null && String(x.mangaId).length <= 191);

    /** Le magasin `s` et la copie `d`, ensemble. Ne modifie ni l'un ni l'autre. */
    function fusionner(s, d) {
        const lus = meler(s.readChapters, Object.fromEntries(Object.entries(dico(d.readChapters)).map(([m, l]) => [m, (Array.isArray(l) ? l : []).map((x) => (x && typeof x === 'object' ? x : { chapterId: String(x), chapter: null, readAt: null }))])),
            (a, b) => ajouter(a, b, (x) => String(x.chapterId)));
        // Une liste de même nom est la même : elle reçoit les séries qui lui manquaient.
        const listes = lignes(d.lists), noms = new Map(listes.map((l) => [l.name, l])), ids = new Map(listes.map((l) => [String(l.id), l]));
        const lists = ajouter(lignes(s.lists).map((l) => { const c = ids.get(String(l.id)) || noms.get(l.name); return c ? { ...l, items: ajouter(l.items, c.items, serie) } : l; }), listes, (l) => String(l.id), (l) => l.name);
        const p = dico(d.profil), photo = /^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(p.photo || '') && p.photo.length <= 220000 ? p.photo : undefined;
        const profil = { ...(typeof p.username === 'string' ? { username: p.username.slice(0, 50) } : {}), ...(typeof p.avatar === 'string' ? { avatar: p.avatar.slice(0, 8) } : {}), ...(photo ? { photo } : {}) };
        return {
            favorites: ajouter(s.favorites, avecSerie(d.favorites), serie),
            notes: ajouter(s.notes, avecSerie(d.notes), (n) => (n.id == null ? null : String(n.id)), (n) => JSON.stringify([serie(n), n.chapterId ?? null, n.page ?? null, n.body ?? n.text ?? ''])),
            bookmarks: ajouter(s.bookmarks, avecSerie(d.bookmarks), (b) => `${b.mangaId}|${b.chapterId}`),
            mots: ajouter(s.mots, lignes(d.mots).filter((m) => m.langue && m.mot && m.du), (m) => `${m.langue}:${m.mot}`),
            events: ajouter(s.events, lignes(d.events).filter((e) => e.id && e.at), (e) => String(e.id)).sort((a, b) => quand(b.at) - quand(a.at)).slice(0, MAX_EVENEMENTS),
            lists,
            progress: meler(s.progress, d.progress, recent),
            readChapters: lus,
            library: meler(s.library, d.library, recent),
            ratings: meler(s.ratings, Object.fromEntries(Object.entries(dico(d.ratings)).filter(([, n]) => n && n.rating >= 1 && n.rating <= 10)), recent),
            tomes: meler(s.tomes, Object.fromEntries(Object.entries(dico(d.tomes)).filter(([, t]) => Array.isArray(dico(t).tomes))), (a, b) => ({ ...a, total: a.total ?? b.total, tomes: ajouter(a.tomes, b.tomes, (t) => Number(t.numero)).sort((x, y) => x.numero - y.numero) })),
            datesLecture: meler(s.datesLecture, d.datesLecture, (a, b) => ({ debut: a.debut || b.debut || null, fin: a.fin || b.fin || null, relectures: Math.max(a.relectures || 0, b.relectures || 0) })),
            // Un même jour compté des deux côtés est le même jour : on garde le plus long, sans additionner.
            tempsLecture: meler(s.tempsLecture, d.tempsLecture, (a, b) => Math.max(Number(a) || 0, Number(b) || 0)),
            tempsSeries: meler(s.tempsSeries, d.tempsSeries, (a, b) => ({ s: Math.max(a.s || 0, b.s || 0), dernier: String(a.dernier || '') > String(b.dernier || '') ? a.dernier : b.dernier })),
            notifWatch: meler(s.notifWatch, d.notifWatch),
            anilistLinks: meler(s.anilistLinks, d.anilistLinks),
            settings: { ...s.settings, ...dico(d.settings) },
            profil: { ...profil, ...s.profil },
        };
    }

    /** Ce qui vient d'arriver, pour le message de fin. */
    const compter = (avant, apres) => ({
        favorites: apres.favorites.length - avant.favorites.length,
        progress: Object.entries(apres.progress).filter(([m, p]) => JSON.stringify(p) !== JSON.stringify(avant.progress[m])).length,
        readChapters: Object.values(apres.readChapters).flat().length - Object.values(avant.readChapters).flat().length,
    });

    window.InkoCopie = { duTelephone, lire, fusionner, compter };
})();
