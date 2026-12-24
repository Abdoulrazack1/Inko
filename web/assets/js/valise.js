// valise.js — « Valise de voyage » (DL-09)
//
// Avant un trajet sans réseau, on veut emporter de quoi lire sans passer une
// demi-heure à choisir série par série. On donne une taille (500 Mo, 1 Go,
// 2 Go, 5 Go) et la page remplit la valise avec ce qu'on lira probablement :
//
//   · d'abord les séries en cours, la plus récemment lue en tête ;
//   · puis les séries rangées « À lire », depuis le premier chapitre.
//
// Les chapitres sont pris À TOUR DE RÔLE, un par série : avec un seul
// passage série par série, la première avalerait toute la place et un
// voyage de huit heures se résumerait à une seule histoire. Les premières
// séries gardent un léger avantage (deux chapitres par tour pour les trois
// plus récentes), puisque ce sont elles qu'on reprendra d'abord.
//
// Le poids d'un chapitre vient de Downloads.poidsChapitre (ce que la série,
// ou à défaut l'appareil, a déjà pesé). C'est une estimation : la valise
// l'annonce comme telle et laisse une marge de 5 %.
//
// Rien ne part sans validation : on montre le plan (séries, chapitres,
// taille), puis tout passe par la file de téléchargement habituelle, avec ses
// propres règles (Wi-Fi, secteur) et sans rien dupliquer.
(function () {
    'use strict';

    const MO = 1048576;
    const TAILLES = [
        { octets: 500 * MO, libelle: '500 Mo' },
        { octets: 1024 * MO, libelle: '1 Go' },
        { octets: 2048 * MO, libelle: '2 Go' },
        { octets: 5120 * MO, libelle: '5 Go' },
    ];
    const MARGE = 0.95;
    const SERIES_EN_COURS = 8;
    const SERIES_A_LIRE = 4;
    const PAR_SERIE_MAX = 200;

    function taille(octets) {
        if (octets >= 1024 * MO) return (octets / (1024 * MO)).toFixed(1).replace('.', ',') + ' Go';
        return Math.max(1, Math.round(octets / MO)) + ' Mo';
    }

    /**
     * Les séries candidates, dans l'ordre où on les lira probablement.
     * progression : { [mangaId]: { chapter, source, updatedAt } }
     * favoris : [{ mangaId, source, title, cover, status }]
     */
    function candidates(progression, favoris, /** @type {any} */ estRoman = () => false) {
        const fiches = new Map((favoris || []).map(f => [f.mangaId, f]));
        const vues = new Set();
        const enCours = Object.entries(progression || {})
            .map(([mangaId, p]) => ({ mangaId, ...p }))
            .filter(p => p.source && !estRoman(p.source) && Number.isFinite(parseFloat(p.chapter)))
            .filter(p => !['completed', 'dropped'].includes(fiches.get(p.mangaId)?.status))
            .sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0))
            .slice(0, SERIES_EN_COURS)
            .map(p => {
                vues.add(p.mangaId);
                const f = fiches.get(p.mangaId) || {};
                return { mangaId: p.mangaId, source: p.source, position: parseFloat(p.chapter), titre: f.title || '', cover: f.cover || '', raison: 'en cours' };
            });
        const aLire = (favoris || [])
            .filter(f => f.status === 'planned' && f.source && !estRoman(f.source) && !vues.has(f.mangaId))
            .slice(0, SERIES_A_LIRE)
            .map(f => ({ mangaId: f.mangaId, source: f.source, position: -1, titre: f.title || '', cover: f.cover || '', raison: 'à lire' }));
        return [...enCours, ...aLire];
    }

    /**
     * Les chapitres qui suivent la position, un par numéro (la langue
     * préférée d'abord), dans l'ordre, sans ceux déjà sur l'appareil.
     */
    function suivants(chapitres, position, dejaLa, langue = '') {
        const num = (c) => parseFloat(c.chapter), parNumero = new Map();
        const vaut = (c) => (dejaLa.has(c.id) ? 2 : 0) + (langue && c.lang === langue ? 1 : 0);
        (chapitres || []).filter(c => c && c.id && Number.isFinite(num(c)) && num(c) > position).forEach(c => {
            const avant = parNumero.get(num(c));
            if (!avant || vaut(c) > vaut(avant)) parNumero.set(num(c), c);
        });
        return [...parNumero.values()].sort((a, b) => num(a) - num(b))
            .filter(c => !dejaLa.has(c.id)).slice(0, PAR_SERIE_MAX);
    }

    /**
     * Remplit la valise. series : [{ mangaId, titre, poids, chapitres }]
     * où chapitres est déjà filtré par `suivants`. Rend le plan.
     */
    function remplir(series, budget) {
        const plafond = Math.floor(budget * MARGE);
        const restes = series.map((s, rang) => ({ s, rang, file: [...(s.chapitres || [])], pris: [] }))
            .filter(r => r.file.length && r.s.poids > 0);
        let octets = 0, bouge = true;
        while (bouge) {
            bouge = false;
            for (const r of restes) {
                const parTour = r.rang < 3 ? 2 : 1;
                for (let i = 0; i < parTour && r.file.length; i++) {
                    if (octets + r.s.poids > plafond) break;
                    r.pris.push(r.file.shift());
                    octets += r.s.poids;
                    bouge = true;
                }
            }
        }
        const parSerie = restes.filter(r => r.pris.length).map(r => ({
            mangaId: r.s.mangaId, source: r.s.source, titre: r.s.titre, cover: r.s.cover, raison: r.s.raison,
            chapitres: r.pris, octets: r.pris.length * r.s.poids,
            de: r.pris[0].chapter, a: r.pris[r.pris.length - 1].chapter,
        }));
        return { parSerie, octets, chapitres: parSerie.reduce((n, s) => n + s.chapitres.length, 0), budget };
    }

    function versFile(plan) {
        return plan.parSerie.flatMap(s => s.chapitres.map(c => ({
            chapterId: c.id, mangaId: s.mangaId, chapterNum: c.chapter,
            mangaTitle: s.titre, cover: s.cover, source: s.source,
        })));
    }

    async function preparer(budget) {
        const api = window.API, D = window.Downloads;
        const estRoman = (s) => !!window.MH?.isNovelSource?.(s);
        const [prog, favs, deja] = await Promise.all([
            api.me.progress().catch(() => ({})),
            api.me.favorites().catch(() => []),
            D.list().catch(() => []),
        ]);
        const dejaLa = new Set((deja || []).map(c => c.chapterId));
        const langues = window.Storage?.getPref?.('readingLang') || 'fr,en';
        const langue = String(langues).split(',')[0];
        const series = [];
        for (const c of candidates(prog, favs, estRoman)) {
            try {
                const r = await api.mangas.chaptersFor(c.source, c.mangaId, { lang: langues });
                const chapitres = suivants(r.results || [], c.position, dejaLa, langue);
                if (!chapitres.length) continue;
                const { octets, base } = await D.poidsChapitre(c.mangaId);
                series.push({ ...c, chapitres, poids: octets, base });
            } catch (e) { /* source muette : la suivante */ }
        }
        const plan = remplir(series, budget);
        plan.estime = series.some(s => s.base === 'defaut');
        return plan;
    }

    function rendu(plan) {
        const M = window.MH;
        if (!plan.chapitres) return String(M.html`<p class="valise-vide">Rien à emporter pour l'instant : aucune série en cours ni rangée « À lire » n'a de chapitre à télécharger.</p>`);
        const lignes = plan.parSerie.map(s => M.html`<li class="valise-serie">
            <span class="valise-titre">${s.titre || 'Série sans titre'}</span>
            <span class="valise-detail">${s.chapitres.length > 1 ? `chapitres ${s.de} à ${s.a}` : `chapitre ${s.de}`} · ${taille(s.octets)} · ${s.raison}</span>
        </li>`);
        return String(M.html`<p class="valise-total" id="valiseTotal">${plan.chapitres} chapitre${plan.chapitres > 1 ? 's' : ''}, environ ${taille(plan.octets)} sur ${taille(plan.budget)}.</p>
            ${plan.estime ? M.html`<p class="valise-note">Taille estimée : cet appareil n'a pas encore assez de téléchargements pour la mesurer.</p>` : ''}
            <ul class="valise-liste" id="valiseListe">${lignes}</ul>`);
    }

    async function ouvrir() {
        const M = window.MH;
        // Un appui juste après l'ouverture de la page précède la session.
        await window.API?.ready?.catch(() => false);
        if (!window.API?.isLoggedIn?.()) { M.toast?.('Connecte-toi pour préparer une valise.', 'info'); return; }
        if (!M.feuille) await M.charger('assets/js/feuille.js');
        const choix = Number(window.Storage?.getPref?.('valiseTaille')) || TAILLES[2].octets;
        const boutons = TAILLES.map(t => M.html`<button type="button" class="valise-taille" data-octets="${t.octets}" aria-pressed="${t.octets === choix ? 'true' : 'false'}">${t.libelle}</button>`);
        let plan = null;
        const f = M.feuille({
            titre: 'Valise de voyage',
            contenu: String(M.html`<p class="valise-intro">Choisis une taille : la valise se remplit avec les prochains chapitres de tes séries en cours, puis de celles rangées « À lire ».</p>
                <div class="valise-tailles" role="group" aria-label="Taille de la valise">${boutons}</div>
                <div class="valise-plan" id="valisePlan" aria-live="polite"></div>`),
            actions: [
                { libelle: 'Annuler', onClick: ({ fermer }) => fermer() },
                { libelle: 'Tout télécharger', principal: true, onClick: ({ fermer }) => {
                    if (!plan?.chapitres) return;
                    const n = window.DlFile.ajouter(versFile(plan));
                    M.toast?.(n ? `${n} chapitre${n > 1 ? 's' : ''} ajouté${n > 1 ? 's' : ''} à la file.` : 'Ces chapitres étaient déjà dans la file.', 'success');
                    fermer();
                } },
            ],
        });
        const zone = f.corps.querySelector('#valisePlan');
        const ok = f.corps.closest('.mh-feuille').querySelector('[data-f="1"]');
        ok.id = 'valiseOk';
        ok.disabled = true;
        async function calculer(octets) {
            f.corps.querySelectorAll('.valise-taille').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.octets) === octets)));
            window.Storage?.setPref?.('valiseTaille', String(octets));
            ok.disabled = true;
            zone.textContent = 'Je cherche ce que tu liras probablement…';
            try {
                plan = await preparer(octets);
                zone.innerHTML = rendu(plan);
            } catch (e) {
                plan = null;
                zone.textContent = 'Impossible de préparer la valise pour l\'instant.';
                M.err?.('valise.js', e);
            }
            ok.disabled = !plan?.chapitres;
        }
        f.corps.querySelectorAll('.valise-taille').forEach(b => b.addEventListener('click', () => calculer(Number(b.dataset.octets))));
        calculer(choix);
        return f;
    }

    window.MHValise = { TAILLES, taille, candidates, suivants, remplir, versFile, preparer, rendu, ouvrir };
})();
