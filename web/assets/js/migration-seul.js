// ============================================================
// migration-seul.js — changer une série de source, sans PC (MBM-04)
// ------------------------------------------------------------
// Mêmes routes, mêmes réponses et mêmes règles que le PC
// (server/controllers/migration.controller.js, server/lib/appariement.js) :
// on propose des correspondances sans jamais choisir, on reporte par NUMÉRO de
// chapitre sans rien approcher, et tout se défait pendant sept jours.
// `migration-seul.test.js` compare les calculs à ceux du PC.
// Chargé à la demande par `moi-local.js`.
// ============================================================
(function () {
    'use strict';
    const FENETRE_JOURS = 7, JOUR = 86400000, DELAI = 12000;
    // Une photographie contient les chapitres lus d'une série : on n'en garde qu'un nombre raisonnable.
    const MAX_PHOTOS = 40;

    const erreur = (status, texte, code) => Object.assign(new Error(texte), { status, ...(code ? { code } : {}) });
    const copie = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));

    // ── Les calculs du PC (server/lib/appariement.js) ──
    const mots = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
    function scoreTitre(titre, recherche) {
        const t = mots(titre), q = mots(recherche);
        if (!q) return 9;
        if (t === q) return 0;
        if (t.replace(/ /g, '') === q.replace(/ /g, '')) return 1;
        if (t.startsWith(q + ' ')) return 2;
        if (t.startsWith(q)) return 3;
        if (t.includes(' ' + q + ' ') || t.endsWith(' ' + q)) return 4;
        if (t.includes(q)) return 5;
        const termes = q.split(' ').filter(Boolean);
        return termes.length > 1 && termes.every((x) => t.includes(x)) ? 6 : 7;
    }
    /** De 0 à 100. Ni l'année ni le nombre de chapitres de la série quittée ne sont connus : le titre décide. */
    const score = (titre, reference) => Math.max(0, Math.round((7 - scoreTitre(titre, reference)) / 7 * 60)) + 19;

    function numero(brut) {
        if (brut == null) return null;
        if (typeof brut === 'number') return Number.isFinite(brut) ? brut : null;
        const m = /(\d+(?:[.,]\d+)?)/.exec(String(brut).replace(/[vV]\d+\b/g, ' '));
        return m ? parseFloat(m[1].replace(',', '.')) : null;
    }
    function apparier(lus, cibles) {
        const parNumero = new Map(), reportes = [], absents = [], vus = new Set();
        for (const c of cibles || []) {
            const n = numero(c.number != null ? c.number : c.chapter);
            if (n != null && !parNumero.has(n)) parNumero.set(n, String(c.id != null ? c.id : c.chapterId));
        }
        for (const l of lus || []) {
            const n = numero(l.chapter);
            if (n == null || vus.has(n)) continue;
            vus.add(n);
            if (parNumero.has(n)) reportes.push({ numero: n, ancienId: String(l.chapterId), nouvelId: parNumero.get(n), readAt: l.readAt || null });
            else absents.push(n);
        }
        return { reportes, absents: absents.sort((a, b) => a - b) };
    }
    function variantes(titre) {
        const brut = String(titre || '').trim(), vues = new Set();
        if (!brut) return [];
        const latin = (t) => /[a-zA-ZÀ-ÿ]/.test(t);
        return [brut, ...brut.split(/[|｜/／]/).map((x) => x.trim()).filter((x) => x.length >= 2)]
            .filter((v) => !vues.has(v.toLowerCase()) && vues.add(v.toLowerCase()))
            .map((v, i) => ({ v, i }))
            .sort((a, b) => (a.i === 0 || b.i === 0 ? a.i - b.i : (+latin(b.v) - +latin(a.v)) || (a.i - b.i)))
            .map((x) => x.v);
    }

    /** Le mot qui porte le titre, pour une source que le titre entier laisse muette (« Yotsuba to! » / « Yotsuba&! »). */
    function motCle(titre) {
        const m = mots(titre).split(' ');
        const long = m.length < 2 ? '' : m.reduce((a, b) => (b.length > a.length ? b : a), '');
        return long.length >= 5 ? long : '';
    }

    const moteur = () => window.INKO_SOURCES_EMBARQUEES;
    const favoriDe = (s, id) => s.favorites.find((f) => String(f.mangaId) === String(id)) || null;
    function avecDelai(promesse) {
        let t;
        return Promise.race([promesse, new Promise((_, non) => { t = setTimeout(() => non(new Error('Cette source met trop de temps à répondre.')), DELAI); })])
            .finally(() => clearTimeout(t));
    }

    // ── 1. Où la série se trouve-t-elle ailleurs ? ──
    async function candidats(s, q) {
        const mangaId = q.get('mangaId') || '', fav = favoriDe(s, mangaId);
        const source = q.get('source') || fav?.source || '';
        if (!mangaId) throw erreur(400, 'mangaId requis');
        const titre = String(q.get('titre') || fav?.title || '').trim();
        if (!titre) throw erreur(400, 'Aucun titre connu pour cette œuvre : impossible de chercher ailleurs.', 'TITRE_INCONNU');
        await moteur().pret;
        const type = moteur().parId(source)?.type || null;
        const autres = moteur().liste.filter((x) => x.id !== source && x.capabilities.includes('search')
            && (!type || (x.type || 'manga') === type) && window.MH?.isSourceEnabled?.(x.id) !== false);
        const formes = variantes(titre).slice(0, 3), mot = motCle(titre), trouves = [], vus = new Set();
        await Promise.all(autres.map(async (x) => {
            let rendus = 0;
            for (const v of [...formes, mot]) {
                const secours = v === mot;
                if (secours && (!v || rendus)) continue;
                let r;
                try { r = await avecDelai(x.search({ q: v, limit: 6, offset: 0 })); } catch (e) { return; }   // une source en panne est une source de moins
                for (const m of (r.results || []).slice(0, 6)) {
                    if (secours && !mots(m.title).split(' ').includes(v)) continue;
                    rendus++;
                    const cle = JSON.stringify([x.id, m.id]);
                    if (vus.has(cle)) continue;
                    vus.add(cle);
                    trouves.push({ source: x.id, sourceNom: x.name || x.id, id: m.id, titre: m.title, cover: m.coverThumb || m.cover || null,
                        chapitres: m.chapters ?? null, annee: m.year ?? null, score: Math.max(...formes.map((f) => score(m.title, f))) });
                }
            }
        }));
        return {
            reference: { mangaId, source: source || null, titre, chapitresLus: (s.readChapters[mangaId] || []).length },
            candidats: trouves.sort((a, b) => b.score - a.score), sourcesInterrogees: autres.length,
        };
    }

    // ── 2. Déménager ──
    // Ce qui se range par série, d'un seul tenant.
    const PAR_SERIE = ['progress', 'readChapters', 'library', 'tomes', 'datesLecture', 'notifWatch', 'anilistLinks', 'ratings'];
    const deLaSerie = (id) => (x) => String(x.mangaId) === String(id);

    function photo(s, id) {
        const parSerie = {};
        for (const k of PAR_SERIE) if (s[k] && Object.prototype.hasOwnProperty.call(s[k], id)) parSerie[k] = copie(s[k][id]);
        const notesDe = s.notes.filter(deLaSerie(id)).map((n) => ({ id: n.id, source: n.source ?? null }));
        return { favori: copie(favoriDe(s, id)), rang: s.favorites.findIndex(deLaSerie(id)), parSerie, notes: notesDe,
            signets: copie(s.bookmarks.filter(deLaSerie(id))) };
    }
    const poser = (o, cle, v) => Object.fromEntries([...Object.entries(o || {}).filter(([c]) => c !== String(cle)), ...(v === undefined ? [] : [[String(cle), v]])]);
    const idItem = (x) => String(x.mangaId ?? x.id);

    async function lancer(s, corps, ecrire) {
        const { de, vers, conserver, lier } = corps || {};
        if (!de?.mangaId || !vers?.source || !vers?.mangaId) throw erreur(400, 'de.mangaId, vers.source et vers.mangaId sont requis');
        const garder = new Set(conserver || []), A = String(de.mangaId), B = String(vers.mangaId);
        if (!garder.size) throw erreur(400, 'Rien à conserver : la migration n’aurait aucun effet.');
        if (de.source === vers.source && A === B) throw erreur(400, 'La source d’arrivée est la source de départ.');
        if (!favoriDe(s, A) && !s.progress[A] && !(s.readChapters[A] || []).length) throw erreur(404, 'Rien à migrer pour cette œuvre.');

        await moteur().pret;
        const cible = moteur().parId(vers.source);
        if (!cible) throw erreur(404, `Source inconnue : ${vers.source}`);
        let chapitres;
        try {
            const r = await avecDelai(cible.chapters(B, { lang: 'fr,en' }));
            chapitres = Array.isArray(r) ? r : r.results || [];
        } catch (e) { throw erreur(502, 'La source d’arrivée n’a pas répondu. Réessaie dans un moment.', 'CIBLE_INJOIGNABLE'); }

        const { reportes, absents } = apparier(s.readChapters[A], chapitres);
        const parAncien = new Map(reportes.map((r) => [r.ancienId, r]));
        const avant = { de: photo(s, A), vers: A === B ? null : photo(s, B), listes: [], evenements: [] };
        const fav = favoriDe(s, A), dejaLa = A === B ? null : favoriDe(s, B);

        if (garder.has('favori') && fav) {
            const liees = [...(dejaLa?.liees || []), ...(lier && de.source ? [{ source: de.source, id: A }] : []), ...(fav.liees || [])]
                .filter((l, i, t) => l.source !== vers.source && t.findIndex((x) => x.source === l.source) === i).slice(0, 5);
            const pris = { mangaId: B, source: vers.source, title: vers.titre || fav.title, cover: vers.cover || fav.cover, liees };
            // Déjà suivie là-bas : ce qu'elle a de renseigné reste, le reste vient de l'ancienne.
            const neuf = dejaLa ? { ...fav, ...Object.fromEntries(Object.entries(dejaLa).filter(([, v]) => v != null && v !== '')), ...pris, category: fav.category || dejaLa.category || null }
                : { ...copie(fav), ...pris, unreadCount: null, latestAt: null, checkedAt: null };
            const rang = s.favorites.indexOf(fav);
            s.favorites = s.favorites.map((f, i) => (i === rang ? neuf : f)).filter((f) => f === neuf || (f !== dejaLa && String(f.mangaId) !== A));
            if (A !== B) {
                s.library = poser(poser(s.library, B, s.library[A] || s.library[B]), A);
                s.notifWatch = poser(poser(s.notifWatch, B, s.notifWatch[A] ?? s.notifWatch[B]), A);
            }
        }
        if (garder.has('chapitres_lus') && reportes.length) {
            const la = A === B ? [] : s.readChapters[B] || [], ids = new Set(la.map((x) => String(x.chapterId)));
            const venus = reportes.filter((r) => !ids.has(r.nouvelId)).map((r) => ({ chapterId: r.nouvelId, chapter: r.numero, readAt: r.readAt }));
            s.readChapters = poser(A === B ? s.readChapters : poser(s.readChapters, A), B, [...la, ...venus]);
        }
        if (garder.has('progression') && s.progress[A]) {
            // Le plus grand numéro reporté, sans la page : deux sources ne découpent pas les planches pareil.
            const p = s.progress[A], ici = numero(p.chapter);
            const meilleur = parAncien.get(String(p.chapterId)) || apparier([{ chapterId: p.chapterId, chapter: ici }], chapitres).reportes[0]
                || reportes.reduce((m, r) => (!m || r.numero > m.numero ? r : m), null);
            const la = A === B ? null : s.progress[B];
            if (meilleur && !(la && (numero(la.chapter) ?? -1) >= meilleur.numero)) {
                s.progress = poser(s.progress, B, { chapterId: meilleur.nouvelId, chapter: meilleur.numero, page: 1, totalPages: null, source: vers.source, updatedAt: new Date().toISOString() });
            }
            if (A !== B) s.progress = poser(s.progress, A);
        }
        if (garder.has('notes')) for (const n of s.notes) if (String(n.mangaId) === A) { n.mangaId = B; n.source = vers.source; }
        if (garder.has('notation') && A !== B && s.ratings?.[A]) {
            s.ratings = poser(poser(s.ratings, B, { ...s.ratings[A], review: s.ratings[A].review || s.ratings[B]?.review || null }), A);
        }
        let signetsPerdus = 0;
        if (garder.has('signets')) {
            const partis = s.bookmarks.filter(deLaSerie(A)), reste = s.bookmarks.filter((b) => String(b.mangaId) !== A);
            const venus = [];
            for (const b of partis) {
                const r = parAncien.get(String(b.chapterId)) || apparier([{ chapterId: b.chapterId, chapter: b.chapterNum }], chapitres).reportes[0];
                if (!r) { signetsPerdus++; continue; }
                venus.push({ ...b, mangaId: B, chapterId: r.nouvelId, chapterNum: r.numero, source: vers.source, title: vers.titre || b.title, cover: vers.cover || b.cover });
            }
            const pris = new Set(reste.filter(deLaSerie(B)).map((b) => String(b.chapterId)));
            s.bookmarks = [...reste, ...venus.filter((b) => !pris.has(String(b.chapterId)))];
        }
        if (A !== B) {
            // La série garde sa place dans les listes, son activité, ses tomes et ses dates.
            for (const l of s.lists) {
                const i = (l.items || []).findIndex((x) => idItem(x) === A);
                if (i < 0) continue;
                avant.listes.push({ id: l.id, items: copie(l.items) });
                const deja = l.items.some((x) => idItem(x) === B), x = l.items[i];
                const item = { ...x, mangaId: B, id: B, source: vers.source, title: vers.titre || x.title, cover: vers.cover || x.cover };
                l.items = deja ? l.items.filter((y) => y !== x) : l.items.map((y) => (y === x ? item : y));
            }
            for (const e of s.events) if (String(e.mangaId) === A) { avant.evenements.push(e.id); e.mangaId = B; }
            for (const k of ['tomes', 'datesLecture', 'anilistLinks']) if (s[k]?.[A] !== undefined) s[k] = poser(poser(s[k], B, s[k][B] ?? s[k][A]), A);
        }

        const id = 'm' + Date.now().toString(36) + crypto.getRandomValues(new Uint32Array(1))[0].toString(36), quand = Date.now();
        s.migrations = [{ id, at: quand, de: { source: de.source || fav?.source || null, mangaId: A }, vers: { source: vers.source, mangaId: B }, avant, reportes: reportes.length, absents: absents.length },
            ...(s.migrations || [])].filter((m) => quand - m.at < FENETRE_JOURS * JOUR).slice(0, MAX_PHOTOS);
        ecrire();
        return { id, migre: true, chapitresReportes: reportes.length, chapitresAbsents: absents, signetsPerdus, reversibleJusquA: new Date(quand + FENETRE_JOURS * JOUR).toISOString() };
    }

    // ── 3. Revenir en arrière ──
    function annuler(s, id, ecrire) {
        const m = (s.migrations || []).find((x) => x.id === id);
        if (!m) throw erreur(404, 'Migration introuvable.');
        if (Date.now() - m.at > FENETRE_JOURS * JOUR) throw erreur(409, `Passé ${FENETRE_JOURS} jours, une migration ne peut plus être annulée — ta lecture a repris depuis.`);
        const A = m.de.mangaId, B = m.vers.mangaId, a = m.avant;
        const photos = [[A, a.de], ...(a.vers ? [[B, a.vers]] : [])], ids = new Set([A, B]);
        s.favorites = s.favorites.filter((f) => !ids.has(String(f.mangaId)));
        for (const [, p] of photos.slice().sort((x, y) => x[1].rang - y[1].rang)) if (p.favori) s.favorites.splice(Math.min(Math.max(p.rang, 0), s.favorites.length), 0, p.favori);
        s.bookmarks = [...s.bookmarks.filter((b) => !ids.has(String(b.mangaId))), ...photos.flatMap(([, p]) => p.signets)];
        for (const [i, p] of photos) {
            for (const k of PAR_SERIE) s[k] = poser(s[k], i, p.parSerie[k]);
            const siennes = new Map(p.notes.map((n) => [n.id, n]));
            for (const n of s.notes) if (siennes.has(n.id)) { n.mangaId = i; n.source = siennes.get(n.id).source; }
        }
        for (const l of a.listes) { const x = s.lists.find((y) => y.id === l.id); if (x) x.items = l.items; }
        const siens = new Set(a.evenements);
        for (const e of s.events) if (siens.has(e.id)) e.mangaId = A;
        s.migrations = s.migrations.filter((x) => x !== m);
        ecrire();
        return { annulee: true, mangaId: A, source: m.de.source };
    }

    const annulables = (s) => ({
        fenetreJours: FENETRE_JOURS,
        migrations: (s.migrations || []).filter((m) => Date.now() - m.at < FENETRE_JOURS * JOUR).map((m) => ({
            id: m.id, manga_id: m.de.mangaId, source_avant: m.de.source, source_apres: m.vers.source, id_apres: m.vers.mangaId,
            reportes: m.reportes, absents: m.absents, created_at: new Date(m.at).toISOString(),
        })),
    });

    window.InkoMigrationSeul = {
        async repondre(method, arg, sous, q, corps, s, ecrire) {
            if (method === 'GET' && arg === 'candidats') return candidats(s, q);
            if (method === 'GET' && !arg) return annulables(s);
            if (method === 'POST' && !arg) return lancer(s, corps, ecrire);
            if (method === 'POST' && sous === 'annuler') return annuler(s, arg, ecrire);
            throw erreur(404, 'Adresse inconnue.');
        },
        _calculs: { score, numero, apparier, variantes, motCle },
    };
})();
