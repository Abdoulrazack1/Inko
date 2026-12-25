// ============================================================
// import-listes.js — reprendre sa liste d'ailleurs
// ------------------------------------------------------------
// Arriver sur Inko avec trois cents séries suivies ailleurs voulait dire les
// rechercher une par une. Et le jour où l'API d'AniList est coupée (la
// synchronisation existante en dépend), il ne reste que le fichier d'export.
//
// Formats lus :
//   · MyAnimeList : l'export « Manga List » (XML, souvent gzippé : .xml.gz) ;
//   · AniList : la collection de listes au format de son API
//     (`MediaListCollection` : lists[].entries[], celui que rendent les outils
//     d'export courants) ;
//   · Mihon / Tachiyomi : la sauvegarde .tachibk (protobuf gzippé, FEA-29) —
//     séries suivies, chapitres cochés, note du suivi et catégorie ;
//   · Goodreads, Hardcover, Open Library, StoryGraph : leur CSV (SUI-07,
//     listes-livres.js, chargé quand le fichier en est un).
//
// Pour chaque entrée, la série est cherchée sur la source choisie et retenue
// seulement si un titre (principal ou alternatif) correspond EXACTEMENT une
// fois normalisé. On ne devine pas : une série mal rapprochée irait
// encombrer la bibliothèque et fausser la progression, sans qu'on s'en
// aperçoive. Les entrées non retrouvées sont listées à la fin.
(function () {
    'use strict';

    const norm = (t) => (t || '').toLowerCase().normalize('NFD')
        .replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '');

    const STATUT_MAL = { reading: 'reading', completed: 'completed', 'on-hold': 'paused', dropped: 'dropped', 'plan to read': 'planned' };
    const STATUT_ANILIST = { CURRENT: 'reading', REPEATING: 'reading', COMPLETED: 'completed', PAUSED: 'paused', DROPPED: 'dropped', PLANNING: 'planned' };

    /** Note de l'export → échelle d'Inko (1 à 10), ou null. */
    function noteSurDix(n) {
        const v = Number(n);
        if (!Number.isFinite(v) || v <= 0) return null;
        return Math.max(1, Math.min(10, Math.round(v > 10 ? v / 10 : v)));   // AniList peut noter sur 100
    }

    function lireMal(xml) {
        const doc = new DOMParser().parseFromString(xml, 'application/xml');
        if (doc.querySelector('parsererror')) throw new Error('Fichier XML illisible');
        const txt = (el, sel) => (el.querySelector(sel)?.textContent || '').trim();
        return [...doc.querySelectorAll('myanimelist > manga')].map(m => ({
            // Un export de MANGAS dit `manga_title` ; `series_title` est le nom
            // des animes, gardé pour les outils qui l'emploient partout.
            titre: txt(m, 'manga_title, series_title'),
            titresAlt: [],
            statut: STATUT_MAL[txt(m, 'my_status').toLowerCase()] || null,
            chapitres: parseInt(txt(m, 'my_read_chapters'), 10) || 0,
            note: noteSurDix(txt(m, 'my_score')),
        })).filter(e => e.titre);
    }

    function lireAnilist(json) {
        const coll = json?.data?.MediaListCollection || json?.MediaListCollection || json;
        const listes = Array.isArray(coll?.lists) ? coll.lists : [];
        const entrees = [];
        for (const l of listes) {
            for (const e of l.entries || []) {
                const t = e.media?.title || {};
                const titres = [t.romaji, t.english, t.native, t.userPreferred, ...(e.media?.synonyms || [])].filter(Boolean);
                if (!titres.length) continue;
                entrees.push({
                    titre: titres[0],
                    titresAlt: [...new Set(titres.slice(1))],
                    statut: STATUT_ANILIST[e.status] || null,
                    chapitres: parseInt(e.progress, 10) || 0,
                    note: noteSurDix(e.score),
                });
            }
        }
        return entrees;
    }

    // ── Mihon / Tachiyomi (audit FEA-29) ───────────────────
    // Le chemin de migration des lecteurs Android de manga. La sauvegarde
    // (.tachibk, ou .proto.gz chez les anciennes versions) est un protobuf
    // gzippé. Pas de bibliothèque pour si peu : on ne lit que les champs utiles,
    // d'après le schéma de Mihon (data/backup/models) :
    //   Backup        1 backupManga[] · 2 backupCategories[] · 101 backupSources[]
    //   BackupManga   1 source (int64) · 3 title · 16 chapters[] · 17 categories[]
    //                 (l'« order » de la catégorie) · 18 tracking[] · 100 favorite
    //                 (vrai par défaut, donc absent quand vrai)
    //   BackupChapter 2 name · 4 read · 9 chapterNumber (float)
    //   BackupCategory 1 name · 2 order
    //   BackupSource  1 name · 2 sourceId
    //   BackupTracking 6 lastChapterRead (float) · 8 score (float)
    // Un champ inconnu est sauté, jamais une erreur : les versions ajoutent des
    // champs, elles n'en renumérotent pas.

    /** Décode un message : Map numéro → valeurs (BigInt, octets, ou fixed32/64 brut). */
    function protoChamps(o) {
        const champs = new Map();
        let i = 0;
        const varint = () => {
            let r = 0n, s = 0n, b;
            do {
                if (i >= o.length) throw new Error('Sauvegarde Mihon tronquée');
                b = o[i++]; r |= BigInt(b & 0x7f) << s; s += 7n;
            } while (b & 0x80);
            return r;
        };
        while (i < o.length) {
            const cle = Number(varint());
            const num = cle >>> 3, type = cle & 7;
            let v;
            if (type === 0) v = varint();
            else if (type === 2) {
                const n = Number(varint());
                if (i + n > o.length) throw new Error('Sauvegarde Mihon tronquée');
                v = o.subarray(i, i + n); i += n;
            } else if (type === 5) { v = { f32: new DataView(o.buffer, o.byteOffset + i, 4).getFloat32(0, true) }; i += 4; }
            else if (type === 1) { v = { f64: new DataView(o.buffer, o.byteOffset + i, 8).getFloat64(0, true) }; i += 8; }
            else throw new Error('Ce fichier n’est pas une sauvegarde Mihon lisible');
            if (!champs.has(num)) champs.set(num, []);
            champs.get(num).push(v);
        }
        return champs;
    }
    const texte = (v) => (v instanceof Uint8Array ? new TextDecoder().decode(v) : '');
    const premier = (c, n) => (c.get(n) || [])[0];
    const flottant = (v) => (v && typeof v.f32 === 'number' ? v.f32 : (v && typeof v.f64 === 'number' ? v.f64 : NaN));
    /** Entiers répétés, empaquetés ou non. */
    function entiers(c, n) {
        const out = [];
        for (const v of c.get(n) || []) {
            if (typeof v === 'bigint') out.push(v);
            else if (v instanceof Uint8Array) {
                let i = 0;
                while (i < v.length) {
                    let r = 0n, s = 0n, b;
                    do { b = v[i++]; r |= BigInt(b & 0x7f) << s; s += 7n; } while (b & 0x80 && i < v.length);
                    out.push(r);
                }
            }
        }
        return out;
    }

    function lireMihon(octets) {
        const b = protoChamps(octets);
        const sources = new Map((b.get(101) || []).map(v => protoChamps(v))
            .map(s => [String(premier(s, 2) ?? 0n), texte(premier(s, 1))]));
        const categories = new Map((b.get(2) || []).map(v => protoChamps(v))
            .map(c => [String(premier(c, 2) ?? 0n), texte(premier(c, 1))]));
        const entrees = [];
        for (const brut of b.get(1) || []) {
            const m = protoChamps(brut);
            if (premier(m, 100) === 0n) continue;           // gardée pour son historique, pas suivie
            const titre = texte(premier(m, 3)).trim();
            if (!titre) continue;
            let lus = 0, auMoinsUn = false;
            for (const cb of m.get(16) || []) {
                const ch = protoChamps(cb);
                if (premier(ch, 4) !== 1n) continue;
                auMoinsUn = true;
                const n = flottant(premier(ch, 9));
                if (Number.isFinite(n) && n > lus) lus = n;
            }
            let note = null;
            for (const tb of m.get(18) || []) {
                const t = protoChamps(tb);
                const dernier = flottant(premier(t, 6));
                if (!auMoinsUn && Number.isFinite(dernier) && dernier > lus) lus = dernier;
                const sc = noteSurDix(flottant(premier(t, 8)));
                if (sc && (!note || sc > note)) note = sc;
            }
            const cat = entiers(m, 17).map(o => categories.get(String(o))).find(Boolean) || null;
            entrees.push({
                titre, titresAlt: [],
                statut: lus > 0 ? 'reading' : 'planned',
                chapitres: lus,                    // 10.5 coché compte : le filtre est « ≤ »
                note,
                categorie: cat,
                sourceOrigine: sources.get(String(premier(m, 1) ?? 0n)) || null,
            });
        }
        return entrees;
    }

    /** Reconnaît le format et rend { format, entrees }. Des octets = Mihon. */
    function lireExport(texte) {
        if (texte instanceof Uint8Array) return { format: 'Mihon', entrees: lireMihon(texte) };
        const debut = String(texte || '').trimStart();
        if (debut.startsWith('<')) return { format: 'MyAnimeList', entrees: lireMal(debut) };
        const livres = /^[[{]/.test(debut) ? null : window.MH.listesLivres?.lire(debut);
        if (livres) return livres;
        let json;
        try { json = JSON.parse(debut); } catch (e) { throw new Error('Format non reconnu. Inko lit les exports de MyAnimeList, AniList, Mihon, Goodreads, Hardcover, Open Library et StoryGraph.'); }
        return { format: 'AniList', entrees: lireAnilist(json) };
    }

    /** Le résultat de recherche qui porte EXACTEMENT un des titres, ou null. */
    function correspondance(entree, resultats) {
        const voulus = new Set([entree.titre, ...(entree.titresAlt || [])].map(norm).filter(Boolean));
        return (resultats || []).find(m => [m.title, ...(m.altTitles || [])].some(t => voulus.has(norm(t)))) || null;
    }

    /**
     * Lit un fichier, gzippé ou non. Rend du texte (XML, JSON), ou les octets
     * quand le contenu est binaire (sauvegarde Mihon).
     */
    async function lireFichier(fichier) {
        let brut = new Uint8Array(await fichier.arrayBuffer());
        if (brut[0] === 0x1f && brut[1] === 0x8b) {
            if (typeof window.DecompressionStream === 'undefined') throw new Error('Ce navigateur ne sait pas ouvrir un .gz : décompresse le fichier d’abord');
            const flux = new Blob([brut]).stream().pipeThrough(new window.DecompressionStream('gzip'));
            brut = new Uint8Array(await new Response(flux).arrayBuffer());
        }
        // Un caractère de contrôle dans les premiers octets : c'est un binaire.
        // Une sauvegarde Mihon en a dès sa première série ; un texte, jamais.
        if (brut.subarray(0, 512).some((o) => o < 9 || o === 11 || o === 12 || (o > 13 && o < 32))) return brut;
        return new TextDecoder().decode(brut);
    }

    /** Cherche une série par ses titres, sur une source. */
    async function trouverSerie(e, source) {
        for (const q of [e.titre, ...(e.titresAlt || [])].slice(0, 2)) {
            const m = correspondance(e, (await window.API.mangas.searchFor(source, { q, limit: 8 })).results);
            if (m) return m;
        }
        return null;
    }

    /**
     * Où trouver cette entrée : [œuvre, source], ou null. Un livre passe par
     * les sources de livres l'une après l'autre ; un titre rangé en tomes est
     * d'abord un manga, sinon un roman en plusieurs volumes.
     */
    async function situer(e, cibles) {
        let panne = null, repondu = false;
        const essais = [
            ...(e.livre || !cibles.series ? [] : [[cibles.series, trouverSerie]]),
            ...(e.livre || e.tomes ? cibles.livres.map((s) => [s, window.MH.listesLivres.trouver]) : []),
        ];
        for (const [source, chercher] of essais) {
            try {
                const m = await chercher(e, source);
                if (m) return [m, source];
                repondu = true;
            } catch (err) { panne = err; }
        }
        // Une source en panne ne cache pas la réponse des autres ; si toutes le
        // sont, « introuvable » serait faux.
        if (panne && !repondu) throw panne;
        return null;
    }

    async function ranger(e, m, source) {
        const { me, ratings, mangas } = window.API;
        const cover = m.cover || m.coverThumb;
        await me.addFavorite(m.id, { source, title: m.title, cover });
        // Mihon : la catégorie suit (une étagère « Seinen » le reste ici).
        if (e.categorie) await me.setCategory(m.id, { category: e.categorie, title: m.title, cover, source });
        if (e.statut) await me.setLibrary(m.id, e.statut);
        if (e.note) await ratings.set(m.id, e.avis ? { rating: e.note, review: e.avis } : { rating: e.note });
        // Un avis sans note n'a pas de place dans les notes : il va au journal.
        else if (e.avis && !((await me.notes({ manga: m.id })).notes || []).some((n) => n.body === e.avis)) {
            await me.addNote({ mangaId: m.id, source, mangaTitle: m.title, cover, body: e.avis, kind: 'reflexion' });
        }
        if (e.debut || e.fin || e.relectures) await me.setDatesLecture(m.id, { debut: e.debut || undefined, fin: e.fin || undefined, relectures: e.relectures || 0 });
        if (!(e.chapitres > 0)) return;
        const c = await mangas.chaptersFor(source, m.id, {});
        const tous = Array.isArray(c) ? c : (c.results || c.chapters || []);
        if (e.livre) {      // lu en entier, et pas aujourd'hui : les statistiques gardent le bon jour
            if (tous.length) await me.markChaptersBulk(m.id, tous.map((x) => ({ chapterId: x.id, chapter: x.chapter })), e.luLe || undefined);
            return;
        }
        const lus = tous.filter((x) => parseFloat(x.chapter) <= e.chapitres);
        if (!lus.length) return;
        await me.markChaptersBulk(m.id, lus.map((x) => ({ chapterId: x.id, chapter: x.chapter })));
        const dernier = lus.reduce((a, b) => (parseFloat(a.chapter) >= parseFloat(b.chapter) ? a : b));
        await me.setProgress(m.id, { chapterId: dernier.id, chapter: dernier.chapter, page: 1, source });
    }

    /**
     * Importe les entrées. Deux à la fois : une source de scraping n'aime pas
     * qu'on lui envoie trois cents recherches d'un coup.
     * @param {object[]} entrees
     * @param {{series?: string, livres: string[]}} cibles
     * @param {{onProgress?: Function, arret?: () => boolean}} [options]
     */
    async function importer(entrees, cibles, { onProgress, arret } = {}) {
        const bilan = { importees: 0, introuvables: [], erreurs: [], faits: 0 };
        let i = 0;
        const ouvrier = async () => {
            while (i < entrees.length && !arret?.()) {
                const e = entrees[i++];
                try {
                    const ou = await situer(e, cibles);
                    if (ou) { await ranger(e, ...ou); bilan.importees++; } else bilan.introuvables.push(e.titre);
                } catch (err) { bilan.erreurs.push({ titre: e.titre, message: err.message }); }
                bilan.faits++;
                onProgress?.({ faits: bilan.faits, total: entrees.length, importees: bilan.importees });
            }
        };
        await Promise.all([ouvrier(), ouvrier()]);
        return bilan;
    }

    // ── La page : Paramètres et premier lancement ───────────
    const STATUTS = [['completed', 'Terminés'], ['reading', 'En cours'], ['planned', 'À lire'], ['paused', 'En pause'], ['dropped', 'Abandonnés']];
    const nb = (n, mot) => `${n.toLocaleString(MH.locale())} ${mot}${n > 1 ? 's' : ''}`;

    function resume({ format, entrees }) {
        const livres = entrees.filter((e) => e.livre).length, series = entrees.length - livres;
        const quoi = [livres && nb(livres, 'livre'), series && `${series.toLocaleString(MH.locale())} ${livres ? 'série' + (series > 1 ? 's' : '') + ' en tomes' : series > 1 ? 'séries' : 'série'}`].filter(Boolean).join(' et ');
        return format === 'Mihon' ? `${quoi} dans la sauvegarde Mihon` : `${quoi} dans l’export ${format}`;
    }

    async function proposer(zone, lu) {
        const { MH, API } = window;
        const avecRecherche = ((await API.sources.list().catch(() => [])) || []).filter((s) => (s.capabilities || []).includes('search'));
        const texte = (s) => s.type === 'novel' || s.type === 'book';
        const langue = (document.documentElement.lang || 'fr').slice(0, 2);
        // Les catalogues de livres d'abord, et ceux de la langue du lecteur : le
        // même titre existe parfois en version originale et en traduction.
        const rang = (s) => (s.type === 'book' ? 0 : 2) + (String(s.lang || '').startsWith(langue) ? 0 : 1);
        const pourLivres = avecRecherche.filter(texte).sort((a, b) => rang(a) - rang(b)), pourSeries = avecRecherche.filter((s) => !texte(s));
        const series = lu.entrees.some((e) => !e.livre), livres = lu.entrees.some((e) => e.livre || e.tomes);
        const compte = (s) => lu.entrees.filter((e) => e.statut === s).length;
        const statuts = STATUTS.filter(([s]) => compte(s));
        // Mihon : de quelles sources viennent-elles ? Aide à choisir la cible.
        const origines = new Map();
        lu.entrees.forEach((e) => { if (e.sourceOrigine) origines.set(e.sourceOrigine, (origines.get(e.sourceOrigine) || 0) + 1); });
        const detail = [...origines].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([nom, n]) => `${nom} ${n}`).join(' · ');
        const suivent = lu.format === 'Mihon' ? 'Statut, note, chapitres lus et catégorie suivent.' : livres ? 'Statut, note, avis et dates de lecture suivent.' : 'Statut, note et chapitres lus suivent.';

        zone.innerHTML = MH.html`<p class="il-titre">${resume(lu)}</p>
            ${detail ? MH.html`<p class="il-note">Lues sur ${detail}</p>` : ''}
            ${statuts.length > 1 ? MH.html`<fieldset class="il-statuts"><legend>Quoi importer</legend>${statuts.map(([s, l]) => MH.html`<label><input type="checkbox" value="${s}" checked> <span>${l}</span> <small>${compte(s)}</small></label>`)}</fieldset>` : ''}
            <div class="il-ou">
                ${livres ? MH.html`<label>Chercher les livres sur <select class="set-input" id="importListeLivres"><option value="">Toutes les sources de livres</option>${pourLivres.map((s) => MH.html`<option value="${s.id}">${s.name || s.id}</option>`)}</select></label>` : ''}
                ${series ? MH.html`<label>${livres ? 'Chercher les mangas sur' : 'Les retrouver sur'} <select class="set-input" id="importListeSource">${pourSeries.map((s) => MH.html`<option value="${s.id}" ${s.id === API.sources.current ? MH.brut('selected') : ''}>${s.name || s.id}</option>`)}</select></label>` : ''}
            </div>
            <p class="il-note">${livres ? 'Un livre n’est ajouté que si le titre et l’auteur correspondent.' : 'Une série n’est ajoutée que si son titre correspond exactement.'} ${suivent}</p>
            <div class="il-geste"><button type="button" class="btn btn-primary btn-sm" id="importListeGo"></button><span id="importListeEtat" role="status"></span></div>`.toString();

        const go = zone.querySelector('#importListeGo'), etat = zone.querySelector('#importListeEtat');
        const cases = [...zone.querySelectorAll('.il-statuts input')];
        const choisies = () => { const v = cases.filter((c) => c.checked).map((c) => c.value); return cases.length ? lu.entrees.filter((e) => v.includes(e.statut)) : lu.entrees; };
        const libeller = () => { const n = choisies().length; go.textContent = n ? `Importer ${nb(n, 'titre')}` : 'Importer'; go.disabled = !n || !avecRecherche.length; };
        cases.forEach((c) => c.addEventListener('change', libeller));
        libeller();

        let enCours = false, arret = false;
        go.addEventListener('click', async () => {
            if (enCours) { arret = true; go.disabled = true; go.textContent = 'Arrêt…'; return; }
            enCours = true; arret = false;
            const reglages = [...cases, ...zone.querySelectorAll('select')];
            reglages.forEach((x) => { x.disabled = true; });
            go.textContent = 'Arrêter'; go.classList.replace('btn-primary', 'btn-secondary');
            const unLivre = zone.querySelector('#importListeLivres')?.value;
            const liste = choisies(), bilan = await importer(liste, {
                series: zone.querySelector('#importListeSource')?.value,
                livres: unLivre ? [unLivre] : pourLivres.map((s) => s.id),
            }, { arret: () => arret, onProgress: (p) => { etat.textContent = `${p.faits} sur ${p.total} · ${nb(p.importees, 'trouvé')}`; } });
            zone.innerHTML = bilanHtml(bilan, liste.length, livres);
        });
    }

    function bilanHtml(b, total, livres) {
        const { MH } = window;
        const lien = (t) => MH.html`<li><a href="recherche.html?q=${encodeURIComponent(t)}">${t}</a></li>`;
        return MH.html`<p class="il-titre" role="status">${b.importees ? `${nb(b.importees, 'titre')} dans ta bibliothèque` : 'Aucun titre retrouvé'}</p>
            ${b.faits < total ? MH.html`<p class="il-note">Arrêté après ${b.faits} titres sur ${total}. Reprendre le même fichier ne crée pas de doublon.</p>` : ''}
            ${b.introuvables.length && livres ? MH.html`<p class="il-note">Les sources d’Inko ont surtout des livres libres de droits : un roman récent n’y est souvent pas.</p>` : ''}
            ${b.introuvables.length ? MH.html`<details class="il-reste"><summary>${nb(b.introuvables.length, 'introuvable')}</summary><ul>${b.introuvables.map(lien)}</ul></details>` : ''}
            ${b.erreurs.length ? MH.html`<details class="il-reste"><summary>${nb(b.erreurs.length, 'erreur')}</summary><ul>${b.erreurs.map((e) => MH.html`<li>${e.titre} : ${e.message}</li>`)}</ul></details>` : ''}
            ${b.importees ? MH.html`<a class="btn btn-secondary btn-sm" href="bibliotheque.html">Ouvrir la bibliothèque</a>` : ''}`.toString();
    }

    function brancher() {
        const btn = document.getElementById('btnImportListe');
        const champ = document.getElementById('importListeFichier');
        const zone = document.getElementById('importListeZone');
        if (!btn || !champ || !zone) return;
        btn.addEventListener('click', () => champ.click());
        champ.addEventListener('change', async () => {
            const f = champ.files?.[0];
            champ.value = '';
            if (!f) return;
            zone.hidden = false;
            try {
                const contenu = await lireFichier(f);
                if (typeof contenu === 'string' && !/^\s*[<{[]/.test(contenu)) {
                    await window.MH.charger('assets/js/csv.js');
                    await window.MH.charger('assets/js/listes-livres.js');
                }
                const lu = lireExport(contenu);
                if (!lu.entrees.length) { zone.textContent = `Aucun titre dans cet export ${lu.format}.`; return; }
                await proposer(zone, lu);
            } catch (e) { zone.textContent = e.message; }
        });
    }
    if (typeof document !== 'undefined' && document.addEventListener) {
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', brancher); else brancher();
    }

    window.MH = window.MH || {};
    window.MH.importListes = { lireExport, correspondance, noteSurDix, lireFichier, importer, norm, lireMihon };
})();
