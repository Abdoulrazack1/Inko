// ============================================================
// mots.js — les mots gardés en lisant (STA-10), troisième vue du Journal
// ------------------------------------------------------------
// Une affiche dit combien de mots sont à revoir, la liste montre où en est
// chacun, et la révision prend l'écran : un mot, sa phrase, on cherche, on
// retourne la carte, on répond. Espace retourne ; 1, 2, 3 répondent.
//
// Les règles (quand un mot revient) sont dans `server/lib/mots.js` ; la page
// ne fait qu'écrire l'attente que le serveur donne pour chaque réponse.
// Mots, phrases et sens sont ceux du lecteur : `data-no-i18n` les protège de
// la traduction de l'interface.
// ============================================================
(function () {
    'use strict';
    if (window.MH?.mots) return;

    const TEINTE = 285, SIGNE = '語';
    const ETAPES = 7;
    const LANGUES = ['fr', 'en', 'ja', 'es', 'de', 'it', 'pt', 'ko', 'zh', 'ru'];
    const { html } = MH;

    let mots = null, zone = null, filtre = '', surChange = () => {};

    const cle = (m) => m.langue + ':' + m.mot;
    const aujourdhui = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    const joursJusqua = (du) => Math.max(0, Math.round((Date.parse(du) - Date.parse(aujourdhui())) / 864e5));
    const dans = (n) => (n <= 0 ? 'aujourd’hui' : n === 1 ? 'demain' : n < 30 ? `dans ${n} jours` : `dans ${Math.round(n / 30)} mois`);
    const aRevoir = () => mots.filter((m) => m.du <= aujourdhui());
    const nomLangue = (l) => { try { return new Intl.DisplayNames([document.documentElement.lang || 'fr'], { type: 'language' }).of(l) || l; } catch (e) { return l; } };
    const pluriel = (n, un, des) => `${MH.nombre(n)} ${n > 1 ? des : un}`;

    async function charger() {
        if (!mots) mots = (await API.me.mots())?.mots || [];
        return mots;
    }
    const remplacer = (m) => { const i = mots.findIndex((x) => cle(x) === cle(m)); if (i >= 0) mots[i] = m; else mots.push(m); };

    /** La phrase où le mot a été lu, le mot en gras. */
    function phrase(m) {
        const i = m.phrase.toLowerCase().indexOf(m.mot.toLowerCase());
        return i < 0 ? html`${m.phrase}` : html`${m.phrase.slice(0, i)}<b>${m.phrase.slice(i, i + m.mot.length)}</b>${m.phrase.slice(i + m.mot.length)}`;
    }
    const lienPassage = (m) => (m.mangaId && m.chapterId ? MH.readerHref(m.mangaId, m.chapterId, m.source)
        : m.mangaId && m.source !== 'fichier' ? `serie.html?id=${encodeURIComponent(m.mangaId)}&source=${encodeURIComponent(m.source || '')}` : '');
    const wiktionnaire = (m) => `https://${['fr', 'en', 'es', 'de', 'it', 'pt', 'ja', 'ko', 'zh', 'ru'].includes(m.langue) ? m.langue : 'fr'}.wiktionary.org/wiki/${encodeURIComponent(m.mot)}`;

    // ── La vue ─────────────────────────────────────────────
    function affiche() {
        const n = aRevoir().length, suivants = mots.filter((m) => m.du > aujourdhui()).map((m) => joursJusqua(m.du)).sort((a, b) => a - b);
        const prochain = suivants[0], ensemble = suivants.filter((x) => x === prochain).length;
        const suite = !suivants.length ? '' : ensemble > 1 ? `${MH.nombre(ensemble)} ${n ? 'autres ' : ''}mots reviennent ${dans(prochain)}.` : `${n ? 'Un autre' : 'Le prochain'} revient ${dans(prochain)}.`;
        return html`<section class="mt-affiche signe-genre" data-signe="${SIGNE}" style="${'--genre-h:' + TEINTE}">
            <h2>${n ? pluriel(n, 'mot à revoir', 'mots à revoir') : 'Rien à revoir aujourd’hui'}</h2>
            <p>${suite}</p>
            <button type="button" class="btn ${n ? 'btn-primary' : 'btn-secondary'}" data-reviser>${n ? 'Réviser' : 'Réviser quand même'}</button>
        </section>`;
    }
    function ligne(m, langues) {
        const n = joursJusqua(m.du);
        return html`<li class="mt-mot" data-cle="${cle(m)}">
            <h3 data-no-i18n lang="${m.langue}">${m.mot}</h3>
            <div class="mt-sens">
                ${m.definition ? html`<p data-no-i18n>${m.definition}</p>` : html`<button type="button" class="mt-ecrire" data-sens>Écrire son sens</button>`}
                ${m.phrase ? html`<p class="mt-phrase" data-no-i18n lang="${m.langue}">${phrase(m)}</p>` : ''}
                ${m.titre || langues > 1 ? html`<p class="mt-ou">${m.titre ? html`<span data-no-i18n>${m.titre}</span>` : ''}${langues > 1 ? html`<span>${nomLangue(m.langue)}</span>` : ''}</p>` : ''}
            </div>
            <div class="mt-quand"><span class="mt-etapes" aria-hidden="true">${Array.from({ length: ETAPES }, (_, i) => html`<i class="${i < m.etape ? 'fait' : ''}"></i>`)}</span><span>${dans(n)}</span></div>
            <button type="button" class="df-plus" data-menu aria-haspopup="menu" aria-label="${'Actions sur « ' + m.mot + ' »'}">${MH.brut(MH.icon('points', 18))}</button>
        </li>`;
    }
    function peindre() {
        if (!zone) return;
        surChange(mots);
        if (!mots.length) {
            MH.poserEtatVide(zone, {
                signe: ['語', TEINTE], titre: 'Aucun mot gardé', texte: 'Dans un roman, choisis un mot et touche « Garder ce mot ». Il revient ici de temps en temps, jusqu’à ce que tu le connaisses.',
                actions: [{ libelle: 'Ajouter un mot', onClick: () => editer() }],
            });
            return;
        }
        const q = filtre.toLowerCase(), langues = new Set(mots.map((m) => m.langue)).size;
        const vus = mots.filter((m) => !q || [m.mot, m.definition, m.phrase, m.titre].some((t) => String(t || '').toLowerCase().includes(q)))
            .sort((a, b) => a.du.localeCompare(b.du) || String(a.creeLe).localeCompare(String(b.creeLe)));
        zone.innerHTML = html`${q ? '' : affiche()}
            ${vus.length ? html`<ul class="mt-liste">${vus.map((m) => ligne(m, langues))}</ul>` : html`<p class="jr-astuce">Aucun mot ne correspond.</p>`}`.toString();
    }

    function surClic(e) {
        if (!zone || !mots) return;
        if (e.target.closest('[data-reviser]')) { reviser(); return; }
        const m = mots.find((x) => cle(x) === e.target.closest('[data-cle]')?.dataset.cle);
        if (!m) return;
        if (e.target.closest('[data-sens]')) editer(m);
        const b = e.target.closest('[data-menu]');
        if (b) menu(b, m);
    }
    async function menu(b, m) {
        try { if (!MH.menuContexte) await MH.charger('assets/js/menu-contexte.js'); } catch (e) { MH.toastErreur(e); return; }
        const r = b.getBoundingClientRect(), lien = lienPassage(m);
        MH.menuContexte({ x: r.right, y: r.bottom, declencheur: b, entrees: [
            { ico: 'crayon', libelle: m.definition ? 'Modifier son sens' : 'Écrire son sens', act: () => editer(m) },
            lien && { ico: 'book', libelle: 'Relire le passage', act: () => { location.href = lien; } },
            { ico: 'externe', libelle: 'Chercher sur le Wiktionnaire', act: () => window.open(wiktionnaire(m), '_blank', 'noopener,noreferrer') },
            null,
            { ico: 'corbeille', libelle: 'Supprimer', danger: true, act: () => supprimer(m) },
        ].filter((x) => x !== '') });
    }
    async function supprimer(m) {
        try {
            await API.me.retirerMot(m);
            mots = mots.filter((x) => x !== m);
            peindre();
            MH.annuler('Mot supprimé', { surAnnulation: async () => { remplacer((await API.me.garderMot(m)).mot); peindre(); } });
        } catch (e) { MH.toastErreur(e); }
    }

    // ── Écrire un mot, ou son sens ─────────────────────────
    /** Sans mot, on en ajoute un ; sinon on écrit son sens. `apres` reçoit le mot à jour. */
    function editer(m = null, apres = peindre) {
        const derniere = window.Storage?.getPref?.('mots_langue');
        const f = document.createElement('form');
        f.className = 'jr-editeur';
        f.innerHTML = html`${m ? html`<p class="mt-titre" data-no-i18n lang="${m.langue}">${m.mot}</p>${m.phrase ? html`<p class="mt-phrase" data-no-i18n lang="${m.langue}">${phrase(m)}</p>` : ''}` : html`
            <div class="jr-ed-ou mt-ed-ou"><label class="jr-ed-l">Mot <input id="mtMot" maxlength="80" autocomplete="off" required></label>
                <label class="jr-ed-l">Langue <select id="mtLangue" class="champ" data-no-i18n>${LANGUES.map((l) => html`<option value="${l}" ${l === (derniere || 'fr') ? 'selected' : ''}>${nomLangue(l)}</option>`)}</select></label></div>`}
            <label class="jr-ed-l">Son sens <textarea id="mtSens" rows="4" maxlength="2000" placeholder="Avec tes mots à toi">${m?.definition || ''}</textarea></label>
            ${m ? '' : html`<label class="jr-ed-l">Phrase <textarea id="mtPhrase" rows="2" maxlength="400" placeholder="Celle où tu l’as lu, si tu veux"></textarea></label>`}`.toString();
        const valeur = (id) => /** @type {HTMLInputElement} */ (f.querySelector(id))?.value.trim() || '';
        const enregistrer = async ({ fermer }) => {
            try {
                let r;
                if (m) r = await API.me.definirMot(m, valeur('#mtSens'));
                else {
                    if (!valeur('#mtMot')) { /** @type {HTMLElement} */ (f.querySelector('#mtMot')).focus(); return; }
                    r = await API.me.garderMot({ mot: valeur('#mtMot'), langue: valeur('#mtLangue'), definition: valeur('#mtSens'), phrase: valeur('#mtPhrase') });
                    window.Storage?.setPref?.('mots_langue', valeur('#mtLangue'));
                    MH.toast(r.deja ? 'Ce mot était déjà gardé' : 'Mot gardé : il revient demain');
                }
                if (r.mot) remplacer(r.mot);
                fermer();
                apres(r.mot);
            } catch (e) { MH.toastErreur(e); }
        };
        const feuille = MH.feuille({ titre: m ? 'Le sens de ce mot' : 'Ajouter un mot', hauteur: 'filtres', contenu: f, actions: [{ libelle: 'Enregistrer', principal: true, onClick: enregistrer }] });
        f.addEventListener('submit', (e) => { e.preventDefault(); enregistrer(feuille); });
        setTimeout(() => /** @type {HTMLElement} */ (f.querySelector(m ? '#mtSens' : '#mtMot'))?.focus(), 80);
    }

    // ── Réviser ────────────────────────────────────────────
    function reviser() {
        const dus = aRevoir(), file = (dus.length ? dus : [...mots].sort((a, b) => a.du.localeCompare(b.du))).slice(), total = file.length;
        let faits = 0, duPremierCoup = 0, retournee = false, occupe = false;
        const oublies = new Set();

        const ecran = document.createElement('div');
        ecran.className = 'mt-revision';
        ecran.setAttribute('role', 'dialog');
        ecran.setAttribute('aria-modal', 'true');
        ecran.setAttribute('aria-label', 'Révision');
        ecran.innerHTML = html`<header class="mt-rv-tete"><button type="button" class="btn btn-ghost" data-arreter>Arrêter</button>
                <progress max="${total}" value="0" aria-label="Avancement"></progress><span class="mt-rv-ou" role="status"></span></header>
            <div class="mt-rv-scene"></div>`.toString();
        document.body.append(ecran);
        document.body.classList.add('mt-revise');
        const scene = ecran.querySelector('.mt-rv-scene');

        const liberer = MH.piegerFocus(ecran, { surEchap: () => fermer() });
        const fermer = MH.surcouche(() => {
            liberer();
            document.removeEventListener('keydown', touches);
            document.body.classList.remove('mt-revise');
            ecran.remove();
            peindre();
        });
        const compter = () => {
            ecran.querySelector('progress').value = faits;
            ecran.querySelector('.mt-rv-ou').textContent = faits < total ? `${faits + 1} sur ${total}` : '';
        };

        function montrer() {
            compter();
            const m = file[0];
            if (!m) { finir(); return; }
            // En avance, seul un oubli change la date : inutile de proposer trois réponses.
            const avance = m.du > aujourdhui();
            const reponses = [['encore', 'Oublié', 'aujourd’hui'], ['su', 'Su', dans(avance ? joursJusqua(m.du) : m.attente.su)], !avance && ['facile', 'Facile', dans(m.attente.facile)]].filter(Boolean);
            scene.innerHTML = html`<article class="mt-carte${retournee ? ' retournee' : ''}">
                    <h2 data-no-i18n lang="${m.langue}">${m.mot}</h2>
                    ${m.phrase ? html`<p class="mt-phrase" data-no-i18n lang="${m.langue}">${phrase(m)}</p>` : ''}
                    ${retournee ? html`<div class="mt-reponse">${m.definition ? html`<p data-no-i18n>${m.definition}</p>` : html`<p class="mt-sans">Tu n’as pas encore écrit son sens.</p>
                        <p class="mt-gestes"><button type="button" class="btn btn-secondary btn-sm" data-sens>Écrire son sens</button><a class="btn btn-ghost btn-sm" href="${wiktionnaire(m)}" target="_blank" rel="noopener noreferrer">Wiktionnaire</a></p>`}</div>` : ''}
                </article>
                <div class="mt-choix">${retournee ? reponses.map(([k, nom, quand]) => html`<button type="button" class="${k === 'su' ? 'principal' : ''}" data-reponse="${k}"><b>${nom}</b><small>${quand}</small></button>`)
                    : html`<button type="button" class="principal" data-voir><b>Voir le sens</b></button>`}</div>`.toString();
            // L'espace enchaîne : voir, puis « Su ».
            /** @type {HTMLElement} */ (scene.querySelector('.principal')).focus({ preventScroll: true });
        }
        async function repondre(reponse) {
            const m = file[0];
            if (!m || occupe || !retournee) return;
            occupe = true;
            try {
                const r = await API.me.revoirMot(m, reponse);
                file.shift();
                if (r.mot) remplacer(r.mot);
                if (reponse === 'encore') { oublies.add(cle(m)); file.push(r.mot || m); } else { faits++; if (!oublies.has(cle(m))) duPremierCoup++; }
                retournee = false;
                montrer();
            } catch (e) { MH.toastErreur(e); } finally { occupe = false; }
        }
        function finir() {
            ecran.querySelector('.mt-rv-tete').hidden = true;
            const dates = mots.map((m) => joursJusqua(m.du)).filter((n) => n > 0).sort((a, b) => a - b);
            scene.innerHTML = html`<section class="mt-fin signe-genre" data-signe="済" style="--genre-h:150">
                <h2>${pluriel(total, 'mot revu', 'mots revus')}</h2>
                <p>${duPremierCoup === total ? (total > 1 ? 'Tous sus du premier coup.' : 'Su du premier coup.') : `${duPremierCoup} sur ${total} du premier coup.`}</p>
                ${dates.length ? html`<p>${`Prochaine révision ${dans(dates[0])}.`}</p>` : ''}
                <button type="button" class="btn btn-primary" data-arreter>Terminer</button></section>`.toString();
            /** @type {HTMLElement} */ (scene.querySelector('button')).focus({ preventScroll: true });
        }
        const voir = () => { if (!file[0] || retournee) return; retournee = true; montrer(); };
        ecran.addEventListener('click', (e) => {
            const el = /** @type {HTMLElement} */ (e.target);
            if (el.closest('[data-arreter]')) { fermer(); return; }
            if (el.closest('[data-sens]')) { editer(file[0], (m) => { if (m) file[0] = m; montrer(); }); return; }
            const r = el.closest('[data-reponse]');
            if (r) repondre(/** @type {HTMLElement} */ (r).dataset.reponse);
            else if (el.closest('[data-voir]') || (el.closest('.mt-carte') && !el.closest('a'))) voir();
        });
        function touches(e) {
            if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('.mh-feuille')) return;
            const k = { 1: 'encore', 2: 'su', 3: 'facile' }[e.key];
            if (k && scene.querySelector(`[data-reponse="${k}"]`)) { e.preventDefault(); repondre(k); }
        }
        document.addEventListener('keydown', touches);
        montrer();
    }

    MH.mots = {
        /** Pose la vue dans `cible`. `change` reçoit les mots à chaque changement. */
        async ouvrir(cible, { change, recherche = '' }) {
            if (zone !== cible) { zone = cible; cible.addEventListener('click', surClic); }
            filtre = recherche; surChange = change;
            await charger();
            peindre();
        },
        ajouter: () => editer(),
        fermer() { zone?.removeEventListener('click', surClic); zone = null; },
        _dans: dans,
    };
})();
