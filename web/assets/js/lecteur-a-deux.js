// lecteur-a-deux.js — la même page sur deux écrans (SOC-08)
//
// Chacun lit sur le sien, avec son compte et ses réglages ; tourner la page
// d'un côté la tourne de l'autre. Le hub ne garde que l'endroit où l'on est
// (server/lib/lecture-a-deux.js), et une demande y attend le changement suivant.
//
// Chargé quand il sert : le menu « ⋯ », un lien d'invitation (`avec=`), ou une
// séance qui continue d'un chapitre à l'autre.
//
// `L` est l'état du lecteur, en LECTURE SEULE : seul chapitre.js le modifie.
window.MHLecteur = window.MHLecteur || {};
window.MHLecteur.aDeux = function (L) {
    'use strict';
    const MH = window.MH, API = window.API;
    // SOC-08 : `attendre` reste ouverte jusqu'au prochain changement, 25 s au plus.
    const { appel } = API.sources;
    API.aDeux = {
        ouvrir:    (lieu)       => appel('POST', '/me/a-deux', lieu, { sansFile: true }),
        rejoindre: (code)       => appel('POST', '/me/a-deux/' + encodeURIComponent(code) + '/rejoindre', {}, { sansFile: true }),
        attendre:  (code, moi, v) => appel('GET', '/me/a-deux/' + encodeURIComponent(code) + '?moi=' + encodeURIComponent(moi) + '&v=' + v, null, { timeout: 40000 }),
        aller:     (code, d)    => appel('PUT', '/me/a-deux/' + encodeURIComponent(code), d, { sansFile: true }),
        quitter:   (code, moi)  => appel('DELETE', '/me/a-deux/' + encodeURIComponent(code) + '?moi=' + encodeURIComponent(moi), undefined, { sansFile: true }),
    };
    const CLE = 'inko_a_deux', PERIME = 60000;
    // En défilement, aller à une page fait passer par celles d'avant : elles ne
    // sont pas un choix, et les renvoyer ferait se battre les deux écrans.
    const CALME = 1500, ENVOI = 250;

    /** @type {{code:string, moi:string, manga:string}|null} */
    let seance = null;
    let etat = null, calmeJusque = 0, minuterie = 0, panneau = null;

    // ── D'un chapitre au suivant ────────────────────────────
    // sessionStorage : l'onglet, et lui seul. Un lecteur rouvert demain ne doit
    // tirer personne ; passé une minute sans nouvelle, la séance n'est plus là.
    const garder = () => { try { if (seance) sessionStorage.setItem(CLE, JSON.stringify({ ...seance, le: Date.now() })); else sessionStorage.removeItem(CLE); } catch (e) { /* noop */ } };
    function gardee() {
        try { const s = JSON.parse(sessionStorage.getItem(CLE) || 'null'); return s && Date.now() - s.le < PERIME ? s : null; } catch (e) { return null; }
    }
    const ici = () => ({ chapitre: String(L.currentChap.id), page: L.currentPage });
    const adresse = (lieu, code) => 'chapitre.html?' + new URLSearchParams({ manga: lieu.manga, chapter: lieu.chapitre, source: lieu.source, page: String(lieu.page), ...(code ? { avec: code } : {}) });

    // ── Ce que l'autre a fait ───────────────────────────────
    /** L'autre a tourné : on le suit. En double page, sa planche est peut-être déjà sous les yeux. */
    function suivre(lieu) {
        if (lieu.chapitre !== String(L.currentChap.id)) { garder(); location.href = adresse(lieu); return; }
        const p = Math.min(lieu.page, L.totalPages);
        if (p === L.currentPage || (L.readMode === 'double' && p === L.doubleBase + 1)) return;
        calmeJusque = L.readMode === 'scroll' ? Date.now() + CALME : 0;
        clearTimeout(minuterie);
        L.annulerEnchainement();
        window.goToPage(p);
    }
    const nom = (m) => m.nom || 'Ton autre appareil';
    function recevoir(r, premiere) {
        const avant = etat;
        etat = r;
        if (avant) {
            const compte = (e) => e.autres.length;
            if (compte(r) > compte(avant)) MH.toast(`${nom(r.autres[r.autres.length - 1])} lit avec toi`);
            else if (compte(r) < compte(avant)) MH.toast(r.autres.length ? 'Quelqu’un est parti' : 'Tu lis de nouveau seul');
        }
        peindre();
        if (!r.deMoi && (premiere || !avant || r.v !== avant.v)) suivre(r.lieu);
    }

    async function ecouter() {
        const s = seance;
        let pannes = 0;
        while (seance === s) {
            try {
                const r = await API.aDeux.attendre(s.code, s.moi, etat.v);
                if (seance !== s) return;
                pannes = 0;
                garder();
                recevoir(r);
            } catch (e) {
                if (seance !== s) return;
                if (e.status === 404 || e.status === 401) { finir(); MH.toast('La lecture à deux est terminée'); return; }
                // Un hub qui redémarre a oublié la séance ; un Wi-Fi qui cligne, non.
                if (++pannes > 6) { finir(); MH.toast('Lecture à deux interrompue : le hub ne répond plus'); return; }
                await new Promise((ok) => { setTimeout(ok, 1000 * pannes); });
            }
        }
    }

    // ── Ce que je fais ──────────────────────────────────────
    /** chapitre.js le dit à chaque page affichée. */
    function page() {
        if (!seance || !etat) return;
        clearTimeout(minuterie);
        minuterie = window.setTimeout(dire, Math.max(0, calmeJusque - Date.now()) + ENVOI);
    }
    async function dire() {
        const s = seance, lieu = ici();
        if (!s || (etat.lieu.chapitre === lieu.chapitre && etat.lieu.page === lieu.page)) return;
        try {
            const r = await API.aDeux.aller(s.code, { moi: s.moi, ...lieu });
            if (seance === s && r.v >= etat.v) { etat = r; peindre(); }
        } catch (e) { /* l'attente en cours dira si la séance est finie */ }
    }

    // ── Commencer, entrer, partir ───────────────────────────
    function lancer(r) {
        seance = { code: r.code, moi: r.moi || seance?.moi, manga: String(L.manga.id) };
        garder();
        etat = null;
        recevoir(r, true);
        ecouter();
    }
    async function commencer() {
        lancer(await API.aDeux.ouvrir({ mangaId: String(L.manga.id), source: API.sources.current, ...ici() }));
    }
    async function entrer(code) {
        const r = await API.aDeux.rejoindre(code);
        if (r.lieu.manga !== String(L.manga.id)) {
            // Une autre série : on y va, et la séance reprend là-bas.
            seance = { code: r.code, moi: r.moi, manga: r.lieu.manga };
            garder();
            location.href = adresse(r.lieu);
            return;
        }
        lancer(r);
    }
    function finir() {
        seance = null; etat = null;
        clearTimeout(minuterie);
        garder();
        peindre();
    }
    async function partir() {
        const s = seance;
        finir();
        if (s) await API.aDeux.quitter(s.code, s.moi).catch(() => { /* le hub l'oubliera de lui-même */ });
    }

    /** À l'ouverture d'un chapitre : la séance de la page d'avant, ou le code du lien. */
    async function reprendre() {
        const s = gardee(), code = new URLSearchParams(location.search).get('avec');
        try {
            if (s && s.manga === String(L.manga.id) && (!code || code === s.code)) {
                seance = s;
                // v = 0 : la réponse est immédiate. Même chapitre, on suit la séance ;
                // un autre, c'est moi qui viens de tourner la dernière page.
                const r = await API.aDeux.attendre(s.code, s.moi, 0);
                etat = null;
                if (r.lieu.chapitre === String(L.currentChap.id)) { etat = r; recevoir(r, true); } else { etat = r; await dire(); peindre(); }
                garder();
                ecouter();
                return;
            }
            if (s) { seance = s; await partir(); }   // une autre série : l'autre continue sans moi
            if (code) {
                // Le code ne resservira pas : recharger la page ne fait pas entrer deux fois.
                const u = new URL(location.href);
                u.searchParams.delete('avec');
                history.replaceState(history.state, '', u);
                await entrer(code);
            }
        } catch (e) {
            finir();
            if (code || e.status !== 404) MH.toastErreur(e);
            else MH.toast('La lecture à deux est terminée');
        }
    }

    // ── La pastille : qui lit avec moi ──────────────────────
    const legende = () => (etat.autres.length ? 'Avec ' + etat.autres.map((m) => (m.nom || 'ton autre appareil')).join(', ') : 'En attente de l’autre écran');
    function peindre() {
        let b = document.getElementById('aDeuxPastille');
        if (!seance || !etat) { b?.remove(); if (panneau) { panneau.fermer(); panneau = null; } return; }
        if (!b) {
            // « Sur ton téléphone : page 6. Reprendre là » : on y est déjà, ensemble.
            document.getElementById('autreAppareil')?.remove();
            b = document.createElement('button');
            b.type = 'button'; b.id = 'aDeuxPastille'; b.className = 'a-deux-pastille';
            b.addEventListener('click', ouvrirPanneau);
            styles();
            document.getElementById('readerToolbar').appendChild(b);
        }
        b.classList.toggle('attend', !etat.autres.length);
        b.innerHTML = MH.html`<i aria-hidden="true"></i><span>${legende()}</span>`.toString();
        const l = document.getElementById('aDeuxQui');
        if (l) l.textContent = legende();
    }

    // ── Le panneau ──────────────────────────────────────────
    async function ouvrirPanneau() {
        if (!MH.feuille) await MH.charger('assets/js/feuille.js');
        styles();
        const boite = document.createElement('div');
        boite.className = 'a-deux';
        const actions = seance ? pendant(boite) : avant(boite);
        const f = MH.feuille({ titre: 'Lire à deux', hauteur: 'rapide', contenu: boite, actions, onFermeture: () => { panneau = null; } });
        panneau = f;
        return f;
    }
    function avant(boite) {
        boite.innerHTML = MH.html`<p>La même page sur deux écrans : quand l’un tourne la page, l’autre suit. Chacun garde son compte et ses réglages.</p>
            <form class="a-deux-code"><label for="aDeuxCode">J’ai reçu un code</label>
                <div><input class="set-input" id="aDeuxCode" maxlength="6" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-describedby="aDeuxErreur">
                <button class="btn btn-secondary">Rejoindre</button></div>
                <p class="a-deux-erreur" id="aDeuxErreur" role="alert"></p></form>`.toString();
        const essayer = async (quoi, b) => {
            const err = boite.querySelector('#aDeuxErreur');
            err.textContent = '';
            if (b) b.disabled = true;
            try { await quoi(); return true; }
            catch (e) { err.textContent = (e.status && e.message) || 'Le hub ne répond pas. Réessaie dans un instant.'; return false; }
            finally { if (b) b.disabled = false; }
        };
        const form = boite.querySelector('form');
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const code = form.querySelector('input').value.trim();
            if (code && await essayer(() => entrer(code), form.querySelector('button'))) panneau?.fermer();
        });
        return [{ libelle: 'Commencer ici', principal: true, onClick: async (f) => { if (await essayer(commencer)) { f.fermer(); ouvrirPanneau(); } } }];
    }
    function pendant(boite) {
        const lien = API.lien(adresse({ ...etat.lieu, ...ici() }, seance.code));
        boite.innerHTML = MH.html`<p id="aDeuxQui" role="status">${legende()}</p>
            <p class="a-deux-grand" aria-label="${'Code : ' + seance.code.split('').join(' ')}">${seance.code}</p>
            <p>Sur l’autre écran, ouvre un chapitre, puis « ⋯ », « Lire à deux », et tape ce code. Ou envoie le lien.</p>`.toString();
        return [
            { libelle: 'Arrêter', onClick: async (f) => { f.fermer(); await partir(); } },
            { libelle: 'Montrer le lien', principal: true, onClick: async (f) => {
                f.fermer();
                if (!MH.partagerLien) await MH.charger('assets/js/partage-qr.js');
                MH.partagerLien({ titre: 'Lire à deux', url: lien, aide: 'Scanne-le avec l’autre appareil : il s’ouvre à la même page.' }).catch((e) => MH.toastErreur(e));
            } },
        ];
    }

    /** La pastille pend sous la barre du lecteur : elle s'efface avec elle, et ne couvre pas la planche pendant qu'on lit. */
    function styles() {
        MH.poserStyle('a-deux-css', `
        .a-deux-pastille{position:absolute;top:calc(100% + 8px);left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:8px;max-width:min(320px,calc(100vw - 24px));min-height:44px;padding:0 16px;border:0;border-radius:var(--r-pastille);background:var(--bg2);color:var(--text);font:600 var(--t-s)/1.2 var(--font-body);box-shadow:var(--shadow-2);cursor:pointer}
        .a-deux-pastille span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
        .a-deux-pastille i{flex:none;width:8px;height:8px;border-radius:50%;background:var(--green)}
        .a-deux-pastille.attend i{background:var(--text3)}
        .a-deux p{margin:0 0 var(--sp-4);color:var(--text2);font-size:var(--t-s)}
        .a-deux .a-deux-grand{color:var(--text);font:700 var(--t-3xl)/1.1 var(--font-head);letter-spacing:.14em;text-align:center;user-select:all}
        .a-deux-code label{display:block;margin-bottom:var(--sp-2);font-weight:600}
        .a-deux-code div{display:flex;gap:var(--sp-2)}
        .a-deux-code input{flex:1;min-width:0;text-transform:uppercase;letter-spacing:.1em}
        .a-deux .a-deux-erreur{margin:var(--sp-2) 0 0;color:var(--hanko)}
        .a-deux-erreur:empty{display:none}`);
    }

    return { ouvrirPanneau, page, reprendre, peindre };
};
