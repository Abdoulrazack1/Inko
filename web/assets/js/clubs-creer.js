// ============================================================
// clubs-creer.js — la feuille d'un club : créer, changer (SOC-09)
// ------------------------------------------------------------
// Créer, depuis une fiche : avec qui, à quel rythme, jusqu'où. Le découpage
// se voit pendant qu'on règle, avant d'inviter qui que ce soit.
//
// Changer, depuis la page du club : les étapes une par une (un nom d'arc, le
// chapitre où elle finit, sa date) et les invités.
//
// Expose window.MHClubFeuille = { creer, changer }.
// ============================================================
(function () {
    'use strict';
    const MH = window.MH, E = () => window.MHClubEtapes;
    const CADENCES = [['7', 'Chaque semaine'], ['14', 'Toutes les deux semaines'], ['30', 'Chaque mois'], ['1', 'Chaque jour'], ['0', 'Sans date']];

    const styles = () => MH.poserStyle('clf-css', `
        .clf h3 { margin: var(--sp-5) 0 var(--sp-3); font-size: var(--t-l); }
        .clf h3:first-child { margin-top: 0; }
        .clf-note { margin: 0; color: var(--text2); font-size: var(--t-s); line-height: 1.5; }
        .clf-nom + .clf-note { margin-top: var(--sp-3); }
        .clf-gens { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: var(--sp-2); margin: 0; padding: 0; list-style: none; }
        .clf-gens label { display: flex; align-items: center; gap: var(--sp-3); min-height: 56px; padding: 0 var(--sp-3); border-radius: var(--r-carte); background: var(--bg3); font-weight: 600; cursor: pointer; }
        .clf-gens span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
        .clf-gens input { flex: none; width: 20px; height: 20px; margin: 0; accent-color: var(--accent); }
        .clf-gens i { display: grid; flex: none; width: 32px; height: 32px; border-radius: 50%; background: var(--bg4); font-size: var(--t-s); font-style: normal; place-items: center; }
        .clf-rythme { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--sp-3); }
        .clf-rythme label, .clf-nom { display: block; color: var(--text2); font-size: var(--t-s); font-weight: 600; }
        .clf-rythme .champ, .clf-nom .champ { width: 100%; height: 48px; margin-top: var(--sp-1); }
        .clf-bilan { display: flex; align-items: center; gap: var(--sp-4); margin: var(--sp-5) 0; padding: var(--sp-4); border-radius: var(--r-carte); background: var(--bg3); }
        .clf-bilan strong { flex: none; font-family: var(--font-head); font-size: var(--t-3xl); line-height: 1; font-variant-numeric: tabular-nums; }
        .clf-bilan p { margin: 0; font-size: var(--t-m); line-height: 1.4; }
        .clf-etapes { display: grid; gap: var(--sp-4); margin: 0; padding: 0; list-style: none; }
        .clf-etapes li { display: grid; grid-template-columns: minmax(0, 1fr) 104px 164px; gap: var(--sp-2); }
        .clf-etapes .champ { width: 100%; height: 44px; min-width: 0; }
        .clf-etapes small { display: block; margin-bottom: var(--sp-1); color: var(--text2); font-size: var(--t-xs); }
        .clf-bas { display: flex; flex-wrap: wrap; gap: var(--sp-2); margin-top: var(--sp-3); }
        @media (max-width: 640px) { .clf-etapes li { grid-template-columns: 104px minmax(0, 1fr); } .clf-etapes li > :first-child { grid-column: 1 / -1; } }
        html[data-theme="contrast"] .clf-gens label, html[data-theme="contrast"] .clf-bilan, html[data-encre] .clf-gens label, html[data-encre] .clf-bilan { border: 1px solid var(--text); background: var(--bg); }`);

    const initiale = (nom) => ([...String(nom || '?').trim()][0] || '?').toUpperCase();
    const gens = (foyer, choisis) => MH.html`<ul class="clf-gens">${foyer.map((m) => MH.html`<li><label><i aria-hidden="true" data-no-i18n>${initiale(m.nom)}</i><span data-no-i18n>${m.nom}</span>
        <input type="checkbox" data-membre="${m.id}"${choisis.includes(m.id) ? MH.brut(' checked') : ''}></label></li>`)}</ul>`;
    const invites = (corps) => [...corps.querySelectorAll('[data-membre]')].filter((c) => c.checked).map((c) => Number(c.dataset.membre));
    const phraseDe = (e) => (e?.data?.error ? MH.toast(e.data.error, 4200) : MH.toastErreur(e));

    async function preparer() {
        styles();
        const [{ membres = [] }] = await Promise.all([
            window.API.me.foyer().catch((e) => { if (e.status === 404) return {}; throw e; }),   // sur l'appareil seul : pas de foyer
            MH.feuille ? null : MH.charger('assets/js/feuille.js'),
            window.MHClubEtapes ? null : MH.charger('assets/js/clubs-etapes.js'),
        ]);
        return membres;
    }

    /** @param {{mangaId:string, source:string, titre:string, cover?:string, chapitres:any[], lu?:number}} o */
    async function creer(o) {
        let foyer, deja = [];
        try { foyer = await preparer(); if (foyer.length) deja = (await window.API.me.clubs()).clubs || []; } catch (e) { MH.toastErreur(e); return null; }
        const corps = document.createElement('div');
        corps.className = 'clf';
        const fermer = [{ libelle: 'Fermer', principal: true, onClick: (f) => f.fermer() }];
        if (!foyer.length) {
            corps.innerHTML = MH.html`<p class="clf-note">Tu es seul sur ce hub pour l’instant. Invite quelqu’un depuis l’administration, puis reviens ici.</p>`.toString();
            return MH.feuille({ titre: 'Lire à plusieurs', hauteur: 'rapide', contenu: corps, actions: fermer });
        }
        const existant = deja.find((c) => c.mangaId === o.mangaId);
        if (existant) { location.href = `clubs.html?id=${existant.id}`; return null; }
        const numeros = o.chapitres.map((c) => parseFloat(c.chapter)).filter(Number.isFinite);
        if (!numeros.length) { MH.toast('Les chapitres de cette série ne sont pas encore chargés.'); return null; }
        const fin = Math.max(...numeros), premier = Math.min(...numeros), suivant = numeros.filter((n) => n > (o.lu || 0)).sort((a, b) => a - b)[0] ?? premier;
        const tomes = E().aDesTomes(o.chapitres);
        corps.innerHTML = MH.html`
            <h3>Avec qui ?</h3>${gens(foyer, foyer.length === 1 ? [foyer[0].id] : [])}
            <h3>À quel rythme ?</h3>
            <div class="clf-rythme">
                <label>Une étape, c’est<select class="champ" id="clfPar">${tomes ? MH.html`<option value="tome">un tome</option>` : ''}${[1, 3, 5, 10, 12, 20, 30, 50].map((n) => MH.html`<option value="${n}"${!tomes && n === 10 ? MH.brut(' selected') : ''}>${n === 1 ? 'un chapitre' : `${n} chapitres`}</option>`)}</select></label>
                <label>À finir<select class="champ" id="clfJours">${CADENCES.map(([v, l]) => MH.html`<option value="${v}">${l}</option>`)}</select></label>
                <label>Du chapitre<input class="champ" id="clfDu" type="number" inputmode="decimal" step="any" min="${premier}" max="${fin}" value="${suivant}"></label>
                <label>Au chapitre<input class="champ" id="clfAu" type="number" inputmode="decimal" step="any" min="${premier}" max="${fin}" value="${fin}"></label>
            </div>
            <div class="clf-bilan" id="clfBilan" role="status"></div>
            <label class="clf-nom">Nom du club (facultatif)<input class="champ" id="clfNom" maxlength="80" autocomplete="off"></label>
            <p class="clf-note">Tes invités verront où tu en es dans cette série, et toi où ils en sont. La discussion d’une étape s’ouvre à qui l’a finie.</p>`.toString();
        const q = (id) => /** @type {any} */ (corps.querySelector('#' + id));
        let etapes = [];
        const calculer = () => {
            const par = q('clfPar').value;
            etapes = E().decouper(o.chapitres, { du: parseFloat(q('clfDu').value), au: parseFloat(q('clfAu').value), par: par === 'tome' ? par : Number(par), jours: Number(q('clfJours').value) });
            const derniere = etapes[etapes.length - 1];
            q('clfBilan').innerHTML = (!etapes.length ? MH.html`<p>Aucun chapitre entre ces deux numéros.</p>`
                : MH.html`<strong>${etapes.length}</strong><p>${etapes.length > 1 ? 'étapes, une discussion pour chacune.' : 'étape et sa discussion.'}${derniere.pour ? MH.html` <span>${etapes.length > 1 ? 'La dernière est à finir pour le' : 'À finir pour le'} ${MH.date(derniere.pour + 'T12:00:00', 'longue')}.</span>` : ''}</p>`).toString();
        };
        corps.addEventListener('input', calculer);
        calculer();
        let envoi = false;
        return MH.feuille({ titre: `Lire « ${o.titre} » à plusieurs`, hauteur: 'edition', contenu: corps, actions: [
            { libelle: 'Annuler', onClick: (f) => f.fermer() },
            { libelle: 'Inviter', principal: true, onClick: async (f) => {
                const membres = invites(corps);
                if (!membres.length) { MH.toast('Choisis au moins une personne.'); corps.querySelector('[data-membre]').focus(); return; }
                if (!etapes.length || envoi) return;
                envoi = true;
                try {
                    const { club } = await window.API.me.creerClub({ mangaId: o.mangaId, source: o.source || undefined, titre: o.titre, cover: /^https?:/.test(o.cover || '') ? o.cover : undefined, nom: q('clfNom').value.trim() || undefined, etapes, membres });
                    f.fermer();
                    location.href = `clubs.html?id=${club.id}`;
                } catch (e) { phraseDe(e); envoi = false; }
            } },
        ] });
    }

    /** @param {any} club  @param {(club: any) => void} surFait */
    async function changer(club, surFait) {
        let foyer;
        try { foyer = await preparer(); } catch (e) { MH.toastErreur(e); return null; }
        const corps = document.createElement('div');
        corps.className = 'clf';
        // La première garde son début ; les autres commencent où la précédente finit.
        const debut = club.etapes[0].du;
        let etapes = club.etapes.map((e) => ({ ...e }));
        const lignes = () => etapes.map((e, i) => MH.html`<li data-rang="${i}">
            <label><small>Étape ${i + 1}</small><input class="champ" data-c="nom" maxlength="80" autocomplete="off" value="${e.nom || ''}" placeholder="Nom de l’arc (facultatif)"></label>
            <label><small>Au chapitre</small><input class="champ" data-c="au" type="number" inputmode="decimal" step="any" min="0" value="${e.au}"></label>
            <label><small>À finir pour</small><input class="champ" data-c="pour" type="date" value="${e.pour || ''}"></label></li>`);
        const peindre = () => {
            corps.querySelector('#clfEtapes').innerHTML = MH.html`${lignes()}`.toString();
            corps.querySelector('#clfMoins').hidden = etapes.length < 2;
        };
        corps.innerHTML = MH.html`<label class="clf-nom">Nom du club (facultatif)<input class="champ" id="clfNom" maxlength="80" autocomplete="off" value="${club.nom || ''}"></label>
            <h3>Les étapes</h3><ol class="clf-etapes" id="clfEtapes"></ol>
            <div class="clf-bas"><button type="button" class="btn btn-secondary btn-sm" id="clfPlus">Ajouter une étape</button><button type="button" class="btn btn-ghost btn-sm" id="clfMoins">Retirer la dernière</button></div>
            <h3>Avec qui ?</h3>${gens(foyer, club.membres.map((m) => m.id))}`.toString();
        peindre();
        const relever = () => {
            etapes = [...corps.querySelectorAll('[data-rang]')].map((li, i) => ({ ...etapes[i], nom: li.querySelector('[data-c="nom"]').value.trim(), au: parseFloat(li.querySelector('[data-c="au"]').value), pour: li.querySelector('[data-c="pour"]').value || null }));
        };
        corps.querySelector('#clfPlus').addEventListener('click', () => {
            relever();
            const n = etapes.length, d = etapes[n - 1], avant = n > 1 ? etapes[n - 2] : null;
            const long = Math.max(1, Math.round(d.au - (avant ? avant.au : debut - 1))), jours = avant?.pour && d.pour ? E().ecart(avant.pour, d.pour) : 7;
            etapes.push({ nom: '', au: d.au + long, pour: d.pour ? E().apres(d.pour, jours) : null });
            peindre();
            corps.querySelector('#clfEtapes li:last-child input').focus();
        });
        corps.querySelector('#clfMoins').addEventListener('click', () => { relever(); etapes.pop(); peindre(); corps.querySelector('#clfPlus').focus(); });
        return MH.feuille({ titre: 'Modifier le club', hauteur: 'edition', contenu: corps, actions: [
            { libelle: 'Annuler', onClick: (f) => f.fermer() },
            { libelle: 'Enregistrer', principal: true, onClick: async (f) => {
                relever();
                // Le début d'une étape se déduit : le chapitre qui suit la fin de la précédente.
                const envoi = etapes.map((e, i) => {
                    const avant = i ? etapes[i - 1].au : null, connu = club.etapes.find((x) => x.au === e.au && avant !== null && x.du > avant && x.du - avant <= 1);
                    return { nom: e.nom || undefined, du: i ? (connu ? connu.du : Math.floor(avant) + 1) : Math.min(debut, e.au), au: e.au, pour: e.pour || undefined };
                });
                try {
                    const r = await window.API.me.changerClub(club.id, { nom: corps.querySelector('#clfNom').value.trim(), etapes: envoi, membres: invites(corps) });
                    f.fermer();
                    surFait(r.club);
                    MH.toast('Club enregistré');
                } catch (e) { phraseDe(e); }
            } },
        ] });
    }

    window.MHClubFeuille = { creer, changer };
})();
