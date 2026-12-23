// downloads-page.js — Page de gestion des téléchargements hors-ligne (audit §6.1)
(function () {
    'use strict';

    document.addEventListener('DOMContentLoaded', async () => {
        MH.initPage('bibliotheque');
        if (!window.Downloads) {
            document.getElementById('dlBody').innerHTML = `<div class="dl-empty">Téléchargements non supportés par ce navigateur.</div>`;
            document.getElementById('dlBody').removeAttribute('aria-busy');
            return;
        }
        document.getElementById('dlPlus').addEventListener('click', (e) => menuPage(/** @type {HTMLElement} */ (e.currentTarget)));
        const pre = document.getElementById('dlPrechauffe');
        if (pre) {
            pre.checked = window.Storage?.getPref?.('prechauffe') === '1';
            pre.addEventListener('change', async () => {
                window.Storage?.setPref?.('prechauffe', pre.checked ? '1' : '0');
                if (!pre.checked) return;
                const r = await window.MH?.prechauffe?.lancer({ force: true }).catch(() => null);
                MH.toast?.(r?.lance
                    ? (r.ajoutes ? `${r.ajoutes} chapitre(s) mis en file` : 'Tes séries en cours sont déjà prêtes')
                    : 'Activé — les chapitres seront préparés la prochaine fois que l’appareil sera branché, en Wi-Fi');
            });
        }

        // FEA-13 : combien préparer par série. Propre à l'appareil (setPref seul).
        const parSerie = document.getElementById('dlPrechauffeN');
        if (parSerie) {
            parSerie.value = String(window.MH?.prechauffe?.parSerie?.() || 2);
            parSerie.addEventListener('change', async () => {
                window.Storage?.setPref?.('prechauffeN', parSerie.value);
                if (window.Storage?.getPref?.('prechauffe') !== '1') { MH.toast?.('Enregistré — coche « Préparer » pour l’activer'); return; }
                const r = await window.MH?.prechauffe?.lancer({ force: true }).catch(() => null);
                MH.toast?.(r?.lance && r.ajoutes ? `${r.ajoutes} chapitre(s) mis en file` : 'Enregistré');
            });
        }

        window.MHDlPage?.brancher(render);
        // DL-06 : dans l'application Android, le dossier où vont les chapitres.
        if (window.INKO_FOND) {
            MH.charger('assets/js/dl-dossier.js').then(() => MH.dlDossier.brancher(document.getElementById('dlDossier'), render))
                .catch((e) => MH.err?.('downloads-page.js', e));
        }
        document.getElementById('dlValise')?.addEventListener('click', () => window.MHValise?.ouvrir());
        const budget = document.getElementById('dlBudget');
        if (budget) {
            budget.value = String(window.Downloads.budget() || 0);
            if (!budget.value) budget.value = '0';
            budget.addEventListener('change', async () => {
                window.Storage?.setPref?.('dlBudget', budget.value);
                try {
                    const r = await window.Downloads.appliquerBudget();
                    if (r.evinces) render();
                    else if (+budget.value) MH.toast?.('Plafond enregistré');
                } catch (e) {
                    MH.toast?.('Plafond enregistré — il s’appliquera au prochain téléchargement en ligne');
                }
            });
        }
        // La file se redessine toute seule : elle avance sans que la page
        // soit touchee, et un ecran fige pendant un telechargement est
        // exactement ce qu'on vient verifier ici.
        // Un chapitre qui quitte la file vient d'arriver sur l'appareil : la
        // liste du dessous doit le montrer sans recharger la page.
        let enFile = window.DlFile?.liste().length || 0;
        window.DlFile?.surChangement(() => {
            window.MHFileVue?.rendre();
            const n = window.DlFile.liste().length;
            if (n < enFile) render();
            enFile = n;
        });
        window.MHFileVue?.rendre();
        const tri = document.getElementById('dlTri');
        tri.value = window.Storage?.getPref('dl_tri') || 'poids';
        tri.addEventListener('change', () => { window.Storage?.setPref('dl_tri', tri.value); ranger(); });
        document.getElementById('dlCherche').addEventListener('input', ranger);
        armerLot();
        render();
    });

    // ── Le menu de la page : les deux gestes rares ───────────
    async function menuPage(btn) {
        try { await MH.charger('assets/js/menu-contexte.js'); } catch (e) { MH.toastErreur(e); return; }
        const r = btn.getBoundingClientRect();
        MH.menuContexte({
            titre: 'Téléchargements', x: r.right, y: r.bottom, declencheur: btn,
            entrees: [
                { ico: 'zap', libelle: 'Retirer ce qui est déjà lu', act: purgerLus },
                null,
                { ico: 'corbeille', libelle: 'Tout supprimer', danger: true, act: toutSupprimer },
            ],
        });
    }
    async function toutSupprimer() {
        // Même raison que pour une série, et le chiffre pèse davantage ici :
        // c'est le geste le plus destructeur de la page.
        const combien = poidsTotal
            ? `Cela libérera ${MH.octets(poidsTotal)}, et les chapitres devront être retéléchargés.`
            : 'Les chapitres devront être retéléchargés.';
        if (!await MH.confirm('Supprimer TOUS les chapitres téléchargés ?', { danger: true, okText: 'Tout supprimer', message: combien })) return;
        const all = await window.Downloads.list();
        await Promise.all(all.map(c => window.Downloads.remove(c.chapterId)));
        MH.toast?.('Téléchargements supprimés');
        render();
    }

    // ── Libérer de la place : le déjà lu d'abord ─────────────
    // Le contexte vient du serveur (chapitres lus, position par série). Sans
    // lui — hors ligne — on ne sait pas ce qui a été lu : on ne supprime rien
    // plutôt que de risquer le chapitre qu'on gardait pour le train.
    async function contextePurge() {
        const [lus, prog] = await Promise.all([API.me.readChapters(), API.me.progress()]);
        const set = new Set();
        Object.values(lus || {}).forEach(l => (l || []).forEach(c => set.add(c.chapterId)));
        const position = {};
        Object.entries(prog || {}).forEach(([id, p]) => { const n = parseFloat(p.chapter); if (Number.isFinite(n)) position[id] = n; });
        return { lus: set, position };
    }
    async function purgerLus() {
        let contexte;
        try { contexte = await contextePurge(); } catch (e) {
            MH.toast?.('Impossible de savoir ce qui a été lu sans connexion : rien n’a été supprimé.');
            return;
        }
        const chapitres = await window.Downloads.list();
        const moyennes = new Map();
        try { (await window.Downloads.sizeByManga()).forEach(t => moyennes.set(t.mangaId, t.chapters ? t.bytes / t.chapters : 0)); } catch (e) { /* poids inconnus */ }
        const plan = window.Downloads.planPurge(chapitres, contexte, { poidsDe: (c) => moyennes.get(c.mangaId) || 0 });
        if (!plan.aSupprimer.length) {
            MH.toast?.('Aucun chapitre déjà lu à supprimer' + (plan.proteges ? ` — ${plan.proteges} chapitre(s) à lire gardé(s)` : ''));
            return;
        }
        const n = plan.aSupprimer.length;
        if (!await MH.confirm(`Supprimer ${n} chapitre${n > 1 ? 's' : ''} déjà lu${n > 1 ? 's' : ''} ?`, {
            okText: 'Supprimer',
            message: (plan.octets ? `Cela libérera environ ${MH.octets(plan.octets)}. ` : '')
                + (plan.proteges ? `Les ${plan.proteges} chapitre(s) qui te restent à lire sont gardés.` : 'Ce qui reste à lire est gardé.'),
        })) return;
        for (const c of plan.aSupprimer) await window.Downloads.remove(c.chapterId);
        MH.toast?.(`${n} chapitre(s) supprimé(s)`);
        render();
    }

    // Audit AMEL-78 : « 6 Mo utilises » ne dit pas PAR QUOI. Sans repartition,
    // liberer de la place revient a supprimer au hasard. La mesure lit les
    // reponses en cache : elle est differee apres le rendu, la page ne doit pas
    // attendre pour s'afficher.
    // Les poids mesures, gardes pour les confirmations de suppression.
    //
    // Sans cette memoire il faudrait remesurer au moment du clic — c'est-a-dire
    // relire des centaines de blobs dans le cache, et figer l'onglet pile au
    // moment ou l'utilisateur attend une reponse. La mesure differee a deja
    // tout lu : autant s'en servir.
    const poidsConnus = new Map();   // mangaId -> { bytes, estimated }
    let poidsTotal = null;           // null tant que rien n'a ete mesure

    async function mesurerPoids() {
        if (!window.Downloads?.sizeByManga) return;
        let tailles;
        try { tailles = await window.Downloads.sizeByManga(); } catch (e) { return; }
        const total = tailles.reduce((n, t) => n + t.bytes, 0);
        poidsTotal = total;
        tailles.forEach(t => poidsConnus.set(t.mangaId, { bytes: t.bytes, estimated: t.estimated }));
        tailles.forEach(t => {
            const el = document.querySelector(`[data-poids="${CSS.escape(t.mangaId)}"]`);
            if (!el) return;
            el.textContent = `${t.estimated ? '≈ ' : ''}${MH.octets(t.bytes)}`;
            if (t.estimated) el.title = 'Estimé d’après une partie des chapitres';
        });
        const somme = document.getElementById('dlSomme');
        if (somme && total) somme.textContent = ` · ${MH.octets(total)}`;
        // La plus lourde d'abord : c'est celle qu'on veut voir quand on cherche
        // de la place. Sans ce tri, la liste reste chronologique et la serie a
        // supprimer peut etre en bas.
        ranger();
    }

    // PAGE-12 : chercher et trier ce qui est sur l'appareil. On range et on masque
    // les groupes déjà affichés : rien n'est relu, la saisie reste immédiate.
    const plier = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    function ranger() {
        const corps = document.getElementById('dlBody'), outils = document.getElementById('dlOutils');
        const groupes = [...corps.querySelectorAll('.dl-group')];
        outils.hidden = groupes.length < 2;
        if (!groupes.length) return;
        const q = plier(document.getElementById('dlCherche').value.trim()), tri = document.getElementById('dlTri').value;
        const poids = (el) => poidsConnus.get(el.dataset.manga)?.bytes || 0;
        const ordre = {
            poids: (a, b) => poids(b) - poids(a),
            titre: (a, b) => a.dataset.titre.localeCompare(b.dataset.titre, undefined, { numeric: true }),
            recent: (a, b) => b.dataset.le - a.dataset.le,
            ancien: (a, b) => a.dataset.le - b.dataset.le,
        }[tri];
        let vus = 0;
        groupes.sort(ordre).forEach(el => {
            el.hidden = !!q && !outils.hidden && !plier(el.dataset.titre).includes(q);
            if (!el.hidden) vus++;
            corps.appendChild(el);
        });
        document.getElementById('dlTrouve').textContent = q && !outils.hidden ? (vus ? `${vus} série(s)` : 'Aucune série ne correspond') : '';
    }

    // PAGE-12 : plusieurs séries d'un coup. Le bouton dit combien de place on
    // reprend, avant de confirmer.
    const lot = new Set();
    function compterLot() {
        const connus = [...lot].map(id => poidsConnus.get(id)).filter(Boolean);
        const octets = connus.reduce((n, p) => n + p.bytes, 0);
        document.getElementById('dlLotCompte').textContent = lot.size
            ? `${lot.size} série(s) choisie(s)${connus.length === lot.size ? ` · ${MH.octets(octets)}` : ''}` : 'Choisis les séries à exporter ou supprimer';
        document.getElementById('dlLotSuppr').disabled = !lot.size;
        document.getElementById('dlLotCbz').disabled = !lot.size;
    }
    function modeLot(actif) {
        document.getElementById('dlChoisir').setAttribute('aria-pressed', String(actif));
        document.getElementById('dlChoisir').textContent = actif ? 'Annuler la sélection' : 'Sélectionner';
        document.getElementById('dlLot').hidden = !actif;
        document.getElementById('dlBody').classList.toggle('dl-en-lot', actif);
        if (!actif) { lot.clear(); document.querySelectorAll('.dl-coche').forEach(c => { c.checked = false; }); }
        compterLot();
    }
    function armerLot() {
        const corps = document.getElementById('dlBody');
        document.getElementById('dlChoisir').addEventListener('click', (e) => modeLot(e.currentTarget.getAttribute('aria-pressed') !== 'true'));
        corps.addEventListener('change', (e) => {
            if (!e.target.matches('.dl-coche')) return;
            lot[e.target.checked ? 'add' : 'delete'](e.target.value);
            compterLot();
        });
        // Seulement ce qui est affiché : un filtre actif limite le geste.
        document.getElementById('dlLotTout').addEventListener('click', () => {
            corps.querySelectorAll('.dl-group:not([hidden]) .dl-coche').forEach(c => { c.checked = true; lot.add(c.value); });
            compterLot();
        });
        document.getElementById('dlLotCbz').addEventListener('click', async (e) => {
            const b = e.currentTarget, libelle = b.textContent;
            b.disabled = true;
            try {
                const r = await window.Downloads.exporterCbzLot([...lot], {
                    onProgress: (fait, total) => { b.textContent = `Archive… ${fait} / ${total}`; },
                });
                const a = document.createElement('a');
                a.href = URL.createObjectURL(r.blob);
                a.download = r.nom;
                document.body.appendChild(a); a.click(); a.remove();
                setTimeout(() => URL.revokeObjectURL(a.href), 60000);
                const morceaux = [`${r.nom} : ${r.series} série(s), ${r.chapitres} chapitre(s), ${r.pages} page(s)`];
                if (r.manquantes) morceaux.push(`${r.manquantes} page(s) absente(s) du cache, non incluses`);
                if (r.ratees.length) morceaux.push(`${r.ratees.length} série(s) sans image, écartée(s)`);
                MH.toast?.(morceaux.join(' — '));
                modeLot(false);
            } catch (err) {
                MH.toast?.(err.message || 'Export impossible');
            } finally { b.textContent = libelle; compterLot(); }
        });
        document.getElementById('dlLotSuppr').addEventListener('click', async () => {
            const ids = [...lot];
            if (!await MH.confirm(`Supprimer les téléchargements de ${ids.length} série(s) ?`, { danger: true, okText: 'Supprimer',
                message: 'Seules les copies de cet appareil partent. Ta bibliothèque et ta progression restent.' })) return;
            let rates = 0;
            for (const id of ids) { try { await window.Downloads.removeManga(id); } catch (e) { rates++; MH.err?.('downloads-page.js', e); } }
            modeLot(false);
            MH.toast(rates ? `${rates} série(s) impossible(s) à supprimer` : 'Téléchargements supprimés');
            render();
        });
    }

    /**
     * « il y a 3 jours », en petit, avec la date exacte en infobulle.
     *
     * Rien si la date manque : un chapitre téléchargé par une version
     * antérieure n'a pas de `savedAt`, et inventer une date serait pire que
     * n'en montrer aucune.
     */
    function dateTelechargement(c) {
        if (!c || !c.savedAt) return '';
        const d = new Date(c.savedAt);
        if (Number.isNaN(d.getTime())) return '';
        const iso = d.toISOString();
        return MH.html`<span class="dl-date" title="${`Téléchargé le ${MH.fullDate(iso)}`}">${MH.relTime(iso)}</span>`;
    }

    // ── Le menu d'une série : l'emporter, la supprimer ───────
    async function menuSerie(btn, g) {
        try { await MH.charger('assets/js/menu-contexte.js'); } catch (e) { MH.toastErreur(e); return; }
        const r = btn.getBoundingClientRect();
        MH.menuContexte({
            titre: g.mangaTitle || g.mangaId, x: r.right, y: r.bottom, declencheur: btn,
            entrees: [
                { ico: 'envoi', libelle: 'Envoyer à ma liseuse', act: async () => {   // INT-06
                    const num = (c) => parseFloat(c.chapterNum) || 0;
                    try {
                        await MH.charger('assets/js/liseuse.js');
                        await MH.liseuse.chapitres([...g.chapters].sort((a, b) => num(a) - num(b)), g.mangaTitle || g.mangaId, (c, i) => window.Downloads.blobPage(c, i));
                    } catch (e) { MH.toastErreur(e); }
                } },
                ...(g.chapters.some(c => c.kind !== 'novel') ? [{ ico: 'archive', libelle: 'Exporter en CBZ', act: () => exporterCbz(btn, g.mangaId) }] : []),
                null,
                { ico: 'corbeille', libelle: 'Supprimer la série', danger: true, act: () => supprimerSerie(g.mangaId) },
            ],
        });
    }
    async function supprimerSerie(id) {
        // On dit CE QUE ÇA REPREND avant de détruire : sans le chiffre,
        // « faire de la place » revient à supprimer au hasard — et à
        // recommencer parce qu'on n'en a pas repris assez.
        const p = poidsConnus.get(id);
        const combien = p
            ? `Cela libérera ${p.estimated ? 'environ ' : ''}${MH.octets(p.bytes)}.`
            : 'Les chapitres devront être retéléchargés.';
        if (!await MH.confirm('Supprimer tous les chapitres de cette série ?', {
            danger: true, okText: 'Supprimer', message: combien })) return;
        await window.Downloads.removeManga(id);
        MH.toast?.('Série supprimée des téléchargements'); render();
    }
    async function exporterCbz(btn, id) {
        const compte = btn.closest('.dl-ghead').querySelector('.dl-gcount'), avant = compte.textContent;
        btn.disabled = true;
        try {
            const r = await window.Downloads.exporterCbz(id, {
                onProgress: (fait, total) => { compte.textContent = `Archive : ${Math.round(fait / total * 100)} %`; },
            });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(r.blob);
            a.download = r.nom;
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(a.href), 60000);
            MH.toast?.(`${r.nom} : ${r.chapitres} chapitre(s), ${r.pages} page(s)`
                + (r.manquantes ? ` — ${r.manquantes} page(s) absente(s) du cache, non incluses` : ''));
        } catch (e) {
            MH.toast?.(e.message || 'Export impossible');
        } finally { btn.disabled = false; compte.textContent = avant; }
    }

    // ── Reprendre : le chapitre qu'on lirait maintenant ──────
    // La position vient du compte. Sans réseau et sans copie, on propose le
    // premier chapitre gardé : c'est encore le plus probable.
    let positions = {};
    const numero = (c) => parseFloat(c.chapterNum) || 0;
    function aLire(chaps, mangaId) {
        const p = positions[mangaId], n = parseFloat(p?.chapter);
        if (!Number.isFinite(n)) return chaps[0];
        const fini = p.total > 0 && p.page >= p.total;
        return chaps.find(c => (fini ? numero(c) > n : numero(c) >= n)) || chaps[0];
    }
    const ouvertes = new Set();   // les séries dépliées, gardées quand la page se redessine

    function chapitreHTML(c) {
        const manque = c.kind !== 'novel' && c.incomplete && c.failed > 0 ? c.failed : 0;
        const num = c.chapterNum == null || c.chapterNum === '' ? '' : `${MH.unitLabel(c.source)} ${c.chapterNum}`;
        const nom = num || c.chapterTitle || 'Chapitre';
        return MH.html`<li class="dl-chap">
            <a class="grow" href="${MH.readerHref(c.mangaId, c.chapterId, c.source)}"><span>${nom}</span>
                ${num && c.chapterTitle && c.chapterTitle !== num ? MH.html`<small>${c.chapterTitle}</small>` : ''}
                ${c.auto ? MH.html`<small title="Préparé d’avance ; retiré une fois dépassé">d’avance</small>` : ''}
                ${manque ? MH.html`<small class="dl-manque" data-dlprog="${c.chapterId}">${`${manque} page${manque > 1 ? 's' : ''} manquante${manque > 1 ? 's' : ''}`}</small>` : ''}</a>
            ${MH.brut(dateTelechargement(c))}
            ${manque ? MH.html`<button type="button" class="btn btn-ghost btn-sm" data-retry="${c.chapterId}">Relancer</button>` : ''}
            <button type="button" class="df-plus" data-delchap="${c.chapterId}" aria-label="${`Supprimer le téléchargement de ${nom}`}" title="Supprimer ce téléchargement">${MH.brut(MH.icon('corbeille', 16))}</button>
        </li>`;
    }
    function groupeHTML(g, seul) {
        const chaps = [...(g.chapters || [])].sort((a, b) => numero(a) - numero(b));
        const titre = g.mangaTitle || g.mangaId, le = Math.max(0, ...chaps.map(c => new Date(c.savedAt || 0).getTime() || 0));
        const ouvert = seul || ouvertes.has(g.mangaId), suite = aLire(chaps, g.mangaId), n = chaps.length;
        const manque = chaps.filter(c => c.kind !== 'novel' && c.incomplete && c.failed > 0).length;
        const unite = MH.unitLabel(suite.source, { short: true }), num = MH.chapNum(suite.chapterNum);
        return MH.html`<section class="dl-group" data-manga="${g.mangaId}" data-titre="${titre}" data-le="${le}">
            <div class="dl-ghead">
                <input type="checkbox" class="dl-coche" value="${g.mangaId}" aria-label="${`Choisir : ${titre}`}"${lot.has(g.mangaId) ? MH.brut(' checked') : ''}>
                <img class="dl-gcover" src="${MH.brut(MH.cover(g.cover || chaps[0]?.cover || ''))}" alt="" loading="lazy" decoding="async" data-repli="cacher">
                <h2 class="dl-gtitle"><button type="button" aria-expanded="${String(ouvert)}">
                    <span class="dl-gnom">${titre}</span>
                    <span class="dl-gcount">${`${n} chapitre${n > 1 ? 's' : ''}${manque ? ` · ${manque} incomplet${manque > 1 ? 's' : ''}` : ''}`}</span></button></h2>
                <span class="dl-poids" data-poids="${g.mangaId}"></span>
                <a class="btn btn-ghost btn-sm dl-lire" href="${MH.readerHref(suite.mangaId, suite.chapterId, suite.source)}" aria-label="${`Lire ${titre}, ${unite} ${num}`}">${MH.brut(MH.icon('play', 14))}<span><i>${unite}</i> ${num}</span></a>
                <button type="button" class="df-plus" data-plus="${g.mangaId}" aria-haspopup="menu" aria-label="${`Actions pour ${titre}`}">${MH.brut(MH.icon('points', 18))}</button>
            </div>
            <ul class="dl-chaps"${ouvert ? '' : MH.brut(' hidden')}>${chaps.map(chapitreHTML)}</ul>
        </section>`;
    }

    /** Ce qui est gardé, et si le système peut l'effacer. */
    async function resumer(total, series) {
        const z = document.getElementById('dlStorage'), alertes = document.getElementById('dlAlertes');
        alertes.textContent = '';
        document.getElementById('dlPlus').hidden = !total;
        if (!total) { z.textContent = 'Garde des chapitres sur cet appareil pour les lire sans réseau.'; return; }
        z.innerHTML = MH.html`<strong>${`${total} chapitre${total > 1 ? 's' : ''}`}</strong><i> · </i><span>${`${series} série${series > 1 ? 's' : ''}`}</span><span id="dlSomme"></span>`;
        const st = await window.Downloads.storage().catch(() => null);
        if (!st || !st.quota) return;
        if (st.usage / st.quota > 0.8) {
            alertes.insertAdjacentHTML('beforeend', MH.html`<p class="dl-alerte">${`Il ne reste que ${MH.octets(Math.max(0, st.quota - st.usage))} pour Inko.`}</p>`.toString());
        }
        // P2.3 : dire si ces téléchargements SURVIVRONT. Le stockage d'un
        // WebView est effaçable par le système quand la place manque : se taire
        // serait une promesse qui casse dans le train, sans réseau pour
        // recommencer. Et rien à dire quand tout est protégé.
        if (st.persistant || !navigator.storage?.persist) return;
        alertes.insertAdjacentHTML('beforeend', '<p class="dl-alerte"><span>Le système peut les effacer s’il manque de place.</span> <button type="button" class="btn btn-ghost btn-sm" aria-label="Protéger ces téléchargements">Protéger</button></p>');
        const b = /** @type {HTMLButtonElement} */ (alertes.querySelector('button'));
        b.addEventListener('click', async () => {
            b.disabled = true;
            const ok = await window.Downloads.demanderPersistance();
            MH.toast?.(ok
                ? 'Téléchargements protégés — le système ne les effacera plus.'
                : 'Le système a refusé. Installer l’application (ou l’ouvrir plus souvent) rend la demande acceptable.');
            if (ok) b.closest('.dl-alerte').remove(); else b.disabled = false;
        });
    }

    async function render() {
        const body = document.getElementById('dlBody');
        const groups = await window.Downloads.byManga();
        const total = await window.Downloads.count();
        try { positions = (await API.me.progress()) || {}; } catch (e) { /* hors ligne : le premier chapitre gardé */ }
        resumer(total, groups.length);
        body.removeAttribute('aria-busy');

        if (!groups.length) {
            document.getElementById('dlOutils').hidden = true;
            body.textContent = '';
            // Une file au-dessus : des chapitres arrivent, la page n'est pas vide.
            if (!window.DlFile?.liste().length) {
                MH.poserEtatVide(body, {
                    signe: ['蔵', 205], titre: 'Rien n’est encore téléchargé',
                    texte: 'Sur la fiche d’une série ou dans un chapitre, touche l’icône de téléchargement.',
                    actions: [{ libelle: 'Ouvrir ma bibliothèque', href: 'bibliotheque.html' }],
                });
            }
            return;
        }

        body.innerHTML = MH.html`${groups.map(g => groupeHTML(g, groups.length === 1))}`;
        body.querySelectorAll('.dl-gtitle button').forEach(b => b.addEventListener('click', () => {
            const g = b.closest('.dl-group'), ouvrir = b.getAttribute('aria-expanded') !== 'true';
            b.setAttribute('aria-expanded', String(ouvrir));
            /** @type {HTMLElement} */ (g.querySelector('.dl-chaps')).hidden = !ouvrir;
            ouvertes[ouvrir ? 'add' : 'delete'](g.dataset.manga);
        }));

        for (const id of [...lot]) if (!groups.some(g => g.mangaId === id)) lot.delete(id);
        ranger();
        compterLot();
        body.querySelectorAll('[data-plus]').forEach(b => b.addEventListener('click', () => {
            const g = groups.find(x => x.mangaId === b.dataset.plus);
            if (g) menuSerie(b, g);
        }));
        // Supprimer un chapitre téléchargé était un clic unique, sans
        // confirmation et sans retour arrière.
        //
        // Ici, « annuler » ne peut pas rendre les octets : ils sont partis du
        // cache. La seule façon de revenir en arrière est de RETÉLÉCHARGER,
        // ce qui prend du temps et du réseau — et peut être une très
        // mauvaise surprise en données mobiles. Le bouton dit donc ce qu'il
        // fait plutôt que « Annuler » : la barre annonce la suppression, le
        // bouton annonce le téléchargement. On ne promet pas gratuit ce qui
        // ne l'est pas.
        body.querySelectorAll('[data-delchap]').forEach(b => b.addEventListener('click', async () => {
            const id = b.dataset.delchap;
            // Les métadonnées AVANT la suppression : après, il n'y a plus
            // rien à partir de quoi reconstruire.
            let meta = null;
            try { meta = await window.Downloads.get(id); } catch (e) { MH.err?.('downloads-page.js', e); }
            await window.Downloads.remove(id);
            render();

            const pages = (meta?.pages || []);
            if (!pages.length) { MH.toast?.('Chapitre supprimé'); return; }
            const quoi = meta.chapterNum ? `Chapitre ${meta.chapterNum}` : 'Chapitre';
            MH.annuler(`${quoi} supprimé — ${pages.length} page(s).`, {
                libelle: 'Retélécharger',
                surAnnulation: async () => {
                    await window.Downloads.download(
                        { mangaId: meta.mangaId, chapterId: id, chapterNum: meta.chapterNum,
                          mangaTitle: meta.mangaTitle, cover: meta.cover, source: meta.source },
                        pages.map(u => ({ url: u })));
                    MH.toast?.('Chapitre retéléchargé');
                    render();
                },
            });
        }));
        // Relance d'un téléchargement incomplet : re-fetch UNIQUEMENT les pages
        // manquantes (les pages déjà en cache sont sautées par download()).
        body.querySelectorAll('[data-retry]').forEach(b => b.addEventListener('click', async () => {
            const id = b.dataset.retry;
            const meta = await window.Downloads.get(id);
            if (!meta || !(meta.pages || []).length) { MH.toast?.('Ce chapitre ne peut pas être relancé. Supprime-le, puis télécharge-le à nouveau.', 5200); return; }
            b.disabled = true; b.textContent = '…';
            const prog = body.querySelector(`[data-dlprog="${CSS.escape(id)}"]`);
            try {
                const r = await window.Downloads.download(
                    { mangaId: meta.mangaId, chapterId: id, chapterNum: meta.chapterNum,
                      mangaTitle: meta.mangaTitle, cover: meta.cover, source: meta.source },
                    meta.pages.map(u => ({ url: u })),
                    (d, n) => { if (prog) prog.textContent = `${Math.round(d / n * 100)}%`; }
                );
                MH.toast?.(r?.failed ? `Toujours ${r.failed} page(s) manquante(s)` : 'Chapitre complété');
            } catch (e) {
                if (e.message === '__cancelled__') MH.toast?.('Relance annulée');
                else MH.toastErreur(e, { quoi: 'Téléchargement impossible.' });
            }
            render();
        }));

        mesurerPoids();
        verifierIntegrite(groups);
    }

    // Après l'affichage, et un chapitre à la fois : la vérification lit le
    // cache planche par planche, elle ne doit ni retarder la page ni la
    // saturer. Si elle trouve un écart avec ce qui est affiché, on redessine
    // — l'avertissement et « Relancer » sont alors ceux qui existaient déjà.
    let verificationEnCours = false;
    async function verifierIntegrite(groups) {
        if (verificationEnCours || !window.Downloads?.verifier) return;
        verificationEnCours = true;
        let ecart = false;
        try {
            for (const g of groups) {
                for (const c of g.chapters || []) {
                    if (c.kind === 'novel') continue;
                    const r = await window.Downloads.verifier(c.chapterId);
                    const affiche = c.incomplete ? (c.failed || 0) : 0;
                    if (r && r.manquantes !== affiche) ecart = true;
                }
            }
        } catch (e) { window.MH?.err?.('downloads-page.js', e); }
        verificationEnCours = false;
        if (ecart) {
            window.MH?.toast?.('Des planches ont disparu du stockage : relance les chapitres signalés.');
            render();
        }
    }
})();
