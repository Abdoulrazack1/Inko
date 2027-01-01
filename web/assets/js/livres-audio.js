// livres-audio.js — les livres audio gratuits de LibriVox (M27)
//
// La page « Livres audio » (ecouter.html sans livre) : chercher, filtrer par
// langue, reprendre un livre commencé. L'écoute, elle, est dans ecouter.js.
//
// Avec un PC, c'est lui qui cherche et qui relaie le son (server/lib/livres-audio.js).
// Seul, le téléphone va chez Internet Archive lui-même, avec les mêmes règles.
(function () {
    'use strict';
    const MH = window.MH, API = window.API;
    const PREFIXE = 'la-';
    const seul = () => Boolean(window.INKO_AUTONOME && (!window.INKO_HUB || window.INKO_HORS_LIGNE));
    const cle = (id) => PREFIXE + id;
    const lien = (id) => `ecouter.html?livre=${encodeURIComponent(id)}`;

    // ── Chercher et ouvrir, avec ou sans PC ─────────────────
    async function regles() {
        if (!window.InkoLivresAudio) await MH.charger('assets/js/livres-audio-regles.js');
        return window.InkoLivresAudio;
    }
    async function chezArchive(url) {
        // CNF-08 : en mode strict, le téléphone ne contacte personne lui-même.
        if (MH.modeStrict?.()) throw Object.assign(new Error('Mode strict : sans PC, ce téléphone ne contacte pas LibriVox lui-même.'), { code: 'MODE_STRICT' });
        const Http = window.Capacitor?.Plugins?.CapacitorHttp;
        let r;
        try {
            if (Http) r = await Http.request({ url, method: 'GET', connectTimeout: 25000, readTimeout: 25000 });
            else { const f = await fetch(url, { credentials: 'omit' }); r = { status: f.status, data: await f.text() }; }
        } catch (e) { throw Object.assign(new Error('LibriVox est injoignable.'), { status: 502 }); }
        if (r.status !== 200) throw Object.assign(new Error(`LibriVox a refusé (${r.status}).`), { status: r.status });
        try { return typeof r.data === 'string' ? JSON.parse(r.data) : r.data; } catch (e) { return null; }
    }
    async function chercher({ q = '', langue = '', page = 1 }) {
        if (!seul()) return API.sources.appel('GET', '/livres-audio?' + new URLSearchParams({ q, langue, page: String(page) }));
        const R = await regles();
        return R.lireRecherche(await chezArchive(R.adresseRecherche({ q, langue, page })), page);
    }
    const ouverts = new Map();
    /** Un livre et l'adresse d'écoute de chaque partie. `neuf` : les adresses d'avant ne valent plus. */
    function livre(id, neuf) {
        if (neuf) ouverts.delete(id);
        if (!ouverts.has(id)) {
            const p = (async () => {
                if (!seul()) {
                    const l = await API.sources.appel('GET', '/livres-audio/' + encodeURIComponent(id));
                    return { ...l, pochette: image(l.pochette), parties: l.parties.map((x) => ({ ...x, flux: API.base + x.flux })) };
                }
                const R = await regles();
                if (!R.ID.test(id)) throw Object.assign(new Error('Ce livre audio n’est pas chez LibriVox.'), { status: 404 });
                const l = R.lireLivre(await chezArchive(R.adresseLivre(id)), id);
                return { ...l, parties: l.parties.map((x) => ({ ...x, flux: R.adresseFichier(id, x.fichier) })) };
            })();
            ouverts.set(id, p);
            p.catch(() => ouverts.delete(id));
        }
        return ouverts.get(id);
    }
    /** Une couverture passe par le hub quand il y en a un. */
    const image = (u) => (!u || seul() ? u || '' : `${API.base}/img?u=${encodeURIComponent(u)}`);

    // ── La page ─────────────────────────────────────────────
    const $ = (id) => document.getElementById(id);
    /** Par où commencer : des auteurs du domaine public, dans la langue choisie. Ce sont des noms, ils ne se traduisent pas. */
    const PISTES = {
        fr: ['Jules Verne', 'Victor Hugo', 'Alexandre Dumas', 'Maupassant', 'Zola', 'La Fontaine'],
        en: ['Sherlock Holmes', 'Jane Austen', 'Charles Dickens', 'Edgar Allan Poe', 'Mark Twain', 'H. G. Wells'],
        es: ['Cervantes', 'Bécquer', 'Pérez Galdós', 'Rubén Darío', 'Horacio Quiroga'],
        de: ['Grimm', 'Goethe', 'Kafka', 'Schiller', 'Heine', 'Fontane'],
        it: ['Collodi', 'Dante', 'Pirandello', 'Manzoni', 'Salgari'],
        pt: ['Machado de Assis', 'Eça de Queirós', 'Camões', 'José de Alencar'],
    };
    let etat = { q: '', langue: '', page: 1 }, tour = 0;
    // Le WebView d'Android ne sait pas nommer le latin : il rend « la ».
    const LATIN = { de: 'Latein', es: 'Latín', it: 'Latino', pt: 'Latim' };
    const nomLangue = (c) => { try { const l = document.documentElement.lang || 'fr', n = new Intl.DisplayNames([l], { type: 'language' }).of(c); if (c === 'la' && n === c) return LATIN[l.slice(0, 2)] || 'Latin'; return n[0].toUpperCase() + n.slice(1); } catch (e) { return c; } };

    const carte = (l, avance) => MH.html`<li><a class="ec-carte" href="${lien(l.id)}">
        <span class="ec-vignette">${MH.brut(MH.icon('casque', 32))}<img src="${image(l.pochette)}" alt="" loading="lazy">${avance === undefined ? '' : MH.html`<span class="jauge"><i style="--part:${Math.max(2, Math.round(avance * 100))}%"></i></span>`}</span>
        <b>${l.titre}</b>${l.auteurs.length ? MH.html`<small>${l.auteurs.slice(0, 2).join(', ')}</small>` : ''}
        <small>${avance === undefined ? (l.duree ? MH.fichiersListe.duree(l.duree) : '') : `${Math.round(avance * 100)} % écouté`}</small></a></li>`;
    /** Une couverture absente laisse voir le casque dessous. */
    const surveiller = (zone) => zone.querySelectorAll('.ec-vignette img').forEach((i) => i.addEventListener('error', () => i.remove(), { once: true }));

    function enCours() {
        const l = Object.entries(MH.positions.toutes()).filter(([k, p]) => k.startsWith(PREFIXE) && p && p.titre && !p.fini)
            .sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, 6);
        $('ecEnCours').hidden = !l.length;
        $('ecEnCoursListe').innerHTML = MH.html`${l.map(([k, p]) => { const id = k.slice(PREFIXE.length); return carte({ id, titre: p.titre, auteurs: p.auteurs || [], pochette: `https://archive.org/services/img/${id}` }, p.avance || 0); })}`;
        surveiller($('ecEnCoursListe'));
    }
    async function remplir(suite) {
        const moi = ++tour, grille = $('ecGrille'), plus = /** @type {HTMLButtonElement} */ ($('ecPlusLivres'));
        etat.page = suite ? etat.page + 1 : 1;
        plus.disabled = true;
        $('ecEtat').innerHTML = '';
        if (!suite) {
            plus.hidden = true;
            grille.setAttribute('aria-busy', 'true');
            grille.innerHTML = MH.html`${Array.from({ length: 12 }, () => MH.html`<li class="ec-carte" aria-hidden="true"><span class="ec-vignette skeleton"></span></li>`)}`;
            history.replaceState(history.state, '', 'ecouter.html?' + new URLSearchParams({ ...(etat.q ? { q: etat.q } : {}), langue: etat.langue || 'toutes' }));
        }
        try {
            const r = await chercher(etat);
            if (moi !== tour) return;
            const vus = new Set([...grille.querySelectorAll('a')].map((a) => a.getAttribute('href')));
            const cartes = String(MH.html`${r.livres.filter((l) => !suite || !vus.has(lien(l.id))).map((l) => carte(l))}`);
            if (suite) grille.insertAdjacentHTML('beforeend', cartes); else grille.innerHTML = cartes;
            surveiller(grille);
            plus.hidden = !r.encore;
            $('ecCompte').textContent = r.total ? `${MH.nombre(r.total)} livre${r.total > 1 ? 's' : ''} audio` : '';
            if (!r.livres.length && !suite) {
                MH.poserEtatVide($('ecEtat'), { icone: 'casque', titre: 'Aucun livre audio trouvé', texte: etat.langue ? 'Essaie un autre mot, ou cherche dans toutes les langues.' : 'Essaie un autre mot : un titre ou un auteur.',
                    actions: etat.langue ? [{ libelle: 'Toutes les langues', onClick: () => { /** @type {HTMLSelectElement} */ ($('ecLangue')).value = ''; etat.langue = ''; remplir(false); } }] : [] });
            }
        } catch (e) {
            if (moi !== tour) return;
            if (suite) etat.page--; else { grille.innerHTML = ''; $('ecCompte').textContent = ''; }
            MH.poserEtatErreur($('ecEtat'), e, { onRetry: () => remplir(suite), ...(suite ? { densite: 'compact' } : {}) });
        } finally { if (moi === tour) { grille.removeAttribute('aria-busy'); plus.disabled = false; } }
    }
    async function catalogue(page) {
        const R = await regles(), p = new URLSearchParams(location.search), voulue = p.get('langue');
        etat = { q: p.get('q') || '', langue: voulue === 'toutes' ? '' : Object.hasOwn(R.LANGUES, voulue || '') ? voulue : Object.hasOwn(R.LANGUES, MH.lang) ? MH.lang : 'en', page: 1 };
        document.title = 'Inko — Livres audio';
        page.innerHTML = MH.html`
            <header class="ec-tete signe-genre" data-signe="話">
                <h1>Livres audio</h1>
                <p class="ec-phrase">Des classiques à écouter.</p>
                <form class="ec-cherche" id="ecCherche" role="search">
                    <input type="search" class="champ" id="ecMots" enterkeyhint="search" placeholder="Un titre, un auteur" aria-label="Chercher un livre audio" value="${etat.q}" autocomplete="off" maxlength="200">
                    <select class="champ" id="ecLangue" aria-label="Langue du livre"><option value="">Toutes les langues</option>${Object.keys(R.LANGUES).map((c) => MH.html`<option value="${c}">${nomLangue(c)}</option>`)}</select>
                </form>
                <p class="ec-credit">Lus par les bénévoles de LibriVox. Gratuits, sans compte.</p>
            </header>
            <nav class="ec-pistes" id="ecPistes" aria-label="Pour commencer"></nav>
            <section id="ecEnCours" aria-labelledby="ecEnCoursTitre" hidden><h2 id="ecEnCoursTitre">Reprendre l’écoute</h2><ul class="ec-grille" id="ecEnCoursListe"></ul></section>
            <div class="ec-barre"><p class="ec-compte" id="ecCompte" role="status"></p><a class="btn btn-ghost btn-sm" href="import.html">Mes fichiers audio</a></div>
            <ul class="ec-grille" id="ecGrille" aria-label="Livres audio"></ul>
            <div id="ecEtat"></div>
            <button type="button" class="btn btn-secondary ec-plus" id="ecPlusLivres" hidden>Afficher plus</button>`;
        const champ = /** @type {HTMLInputElement} */ ($('ecMots')), langue = /** @type {HTMLSelectElement} */ ($('ecLangue'));
        langue.value = etat.langue;
        let attente = null;
        const lancer = () => {
            clearTimeout(attente);
            const q = champ.value.trim();
            if (q === etat.q && langue.value === etat.langue) return;
            etat.q = q; etat.langue = langue.value;
            pistes();
            remplir(false);
        };
        const pistes = () => {
            const l = PISTES[etat.langue] || PISTES.en;
            $('ecPistes').innerHTML = MH.html`${l.map((n) => MH.html`<button type="button" class="puce" data-piste="${n}" aria-pressed="${String(n === etat.q)}">${n}</button>`)}`;
        };
        $('ecPistes').addEventListener('click', (e) => {
            const b = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-piste]'));
            if (!b) return;
            const n = b.dataset.piste;
            champ.value = n === etat.q ? '' : n;   // un second appui rend tout le catalogue
            lancer();
            /** @type {HTMLElement|null} */ ($('ecPistes').querySelector(`[data-piste="${CSS.escape(n)}"]`))?.focus();
        });
        pistes();
        $('ecCherche').addEventListener('submit', (e) => { e.preventDefault(); lancer(); });
        champ.addEventListener('input', () => { clearTimeout(attente); attente = setTimeout(lancer, 600); });
        langue.addEventListener('change', lancer);
        $('ecPlusLivres').addEventListener('click', () => remplir(true));
        enCours();
        MH.positions.recevoir().then(enCours).catch((e) => MH.err('livres-audio.js', e));
        await remplir(false);
    }
    MH.livresAudio = { chercher, livre, catalogue, cle, lien };
})();
