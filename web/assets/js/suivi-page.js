// ============================================================
// suivi-page.js — associer, comparer et envoyer (SUI-04 à SUI-06)
// ------------------------------------------------------------
// Écarts : pour chaque série associée, les deux versions côte à côte (statut,
// dernier chapitre lu, note). On touche celle qu'on garde. Inko ne recule
// jamais une progression : un chapitre plus avancé sur le service ne marque
// rien comme lu ici.
// À associer : les séries de la bibliothèque sans fiche sur ce service. Le
// hub propose la plus probable — d'abord dans la liste qu'on a déjà sur le
// service — et coche d'office les correspondances sûres.
// Envois : la file du hub. Ce qui part, ce qui est parti, ce qui n'est pas
// passé et pourquoi.
// ============================================================
(function () {
    'use strict';
    const $ = (id) => document.getElementById(id);
    const h = MH.html, s_ = (n) => (n > 1 ? 's' : '');
    const LOT = 30, MUR = 60, RELIRE = 5000;
    let services = [], svc = null, favs = [], liens = [], lignesEcarts = [], propositions = [], envois = [];
    let ongletActif = 'ecarts', aComparer = true, minuterie = null;

    function erreur(e) {
        const p = $('svErreur');
        const m = e ? MH.suivi.texte(e) : '';
        p.textContent = m; p.hidden = !m;
    }
    /** Rien n'a pu être chargé : la page le dit en grand, avec de quoi réessayer. */
    function panne(e) {
        $('svAucun').hidden = false;
        MH.poserEtatErreur('svAucun', e, { onRetry: () => { $('svAucun').hidden = true; init(); } });
    }
    const service = () => services.find((s) => s.id === svc);
    const pret = () => service()?.compte?.etat === 'ok';
    const lienSerie = (m, s) => `serie.html?id=${encodeURIComponent(m)}${s ? '&source=' + encodeURIComponent(s) : ''}`;
    const serie = (m) => favs.find((f) => f.mangaId === m) || {};
    function couverture(mangaId, cover) {
        const repli = MH.placeholderCover(mangaId);
        return h`<img class="sv-couv" src="${MH.brut(MH.cover(cover || serie(mangaId).cover, repli))}" data-repli="${MH.brut(repli)}" alt="" loading="lazy">`;
    }
    const titre = (l) => h`<a class="sv-titre" href="${lienSerie(l.mangaId, l.source)}">${l.titre}</a>`;

    // ── Onglets ──
    const ONGLETS = { ecarts: ['svOngletEcarts', 'svEcarts'], associer: ['svOngletAssocier', 'svAssocier'], envois: ['svOngletEnvois', 'svEnvois'] };
    function onglet(nom) {
        ongletActif = ONGLETS[nom] ? nom : 'ecarts';
        for (const [n, [bouton, zone]] of Object.entries(ONGLETS)) {
            $(bouton).setAttribute('aria-selected', String(n === ongletActif));
            $(zone).hidden = n !== ongletActif;
        }
        try { history.replaceState(null, '', '#' + ongletActif); } catch (e) { /* noop */ }
        if (ongletActif === 'ecarts' && aComparer) comparer();
        if (ongletActif === 'envois') chargerEnvois(); else clearTimeout(minuterie);
    }

    function peindreServices() {
        const z = $('svServices');
        z.hidden = services.length < 2;
        z.innerHTML = services.map((s) => h`<button type="button" class="sv-service" data-service="${s.id}" aria-pressed="${s.id === svc}">${s.nom}${s.compte.etat !== 'ok' || s.echecs ? h`<i class="sv-alerte" role="img" aria-label="à revoir"></i>` : ''}</button>`.toString()).join('');
    }
    function choisir(id) {
        svc = id;
        const s = service();
        peindreServices();
        $('svExpire').hidden = pret();
        $('svExpireTexte').textContent = pret() ? '' : `La connexion à ${s.nom} a expiré. Ce qui attend partira dès que le compte sera reconnecté.`;
        for (const b of ['svOngletEcarts', 'svOngletAssocier']) $(b).hidden = !pret();
        $('svAuto').checked = s.compte.auto !== false;
        aComparer = true;
        erreur(null);
        peindreAssocier();
        peindreEnvois();
    }

    function nonAssociees() {
        const pris = new Set(liens.filter((l) => l.service === svc).map((l) => `${l.manga_id}|${l.source}`));
        return favs.filter((f) => !pris.has(`${f.mangaId}|${f.source || ''}`));
    }

    async function charger() {
        const [f, l] = await Promise.all([API.me.favorites(), API.suivi.liens()]);
        favs = Array.isArray(f) ? f : [];
        liens = l.liens || [];
    }

    // ── SUI-05 : écarts ──
    /** Ce que l'on enverrait : les champs qui diffèrent, sans effacer une valeur que seul le service connaît. */
    function versService(l) {
        const e = {};
        for (const c of l.champs) if (l.inko[c] != null) e[c] = l.inko[c];
        if (l.absent && !e.statut) e.statut = l.inko.statut;
        return e;
    }
    const reprenable = (l) => !l.absent && l.champs.some((c) => c !== 'chapitre' && l.service[c] != null);

    const envoyer = (l) => API.suivi.ecrire(svc, l.distantId, versService(l));
    async function reprendre(l) {
        if (l.champs.includes('statut') && l.service.statut) await API.me.setLibrary(l.mangaId, l.service.statut);
        if (l.champs.includes('note') && l.service.note != null) await API.ratings.set(l.mangaId, { rating: Math.max(1, Math.min(10, Math.round(l.service.note))) });
    }

    async function comparer() {
        const s = service(), demande = svc;
        aComparer = false;
        $('svEcartsResume').textContent = `Comparaison avec ${s.nom}…`;
        $('svEcartsVide').hidden = true;
        $('svEcartsTout').hidden = true;
        $('svEcartsListe').innerHTML = Array.from({ length: 4 }, () => '<li class="sv-ligne sv-ecart" aria-hidden="true"><span class="sv-couv skeleton"></span></li>').join('');
        let r;
        try { r = await API.suivi.ecarts(demande); }
        catch (e) {
            if (demande !== svc) return;
            $('svEcartsListe').replaceChildren(); $('svEcartsResume').textContent = ''; aComparer = true; erreur(e); return;
        }
        if (demande !== svc) return;   // un autre service a été choisi entre-temps
        lignesEcarts = r.lignes || [];
        peindreEcarts(r);
    }

    function version(l, cote, nom) {
        const e = cote === 'inko' ? l.inko : l.service;
        const possible = cote === 'inko' || reprenable(l);
        const pied = possible ? `Garder ${nom}` : l.absent ? `Pas dans ta liste ${nom}` : 'Inko ne marque rien comme lu à ta place';
        return h`<button type="button" class="sv-version" data-garder="${cote}" ${possible ? '' : 'disabled'}>${l.absent && cote !== 'inko' ? '' : h`<dl>${l.champs.map((c) => h`<div class="sv-paire"><dt>${MH.suivi.CHAMPS[c]}</dt> <dd>${MH.suivi.valeur(c, e[c])}</dd></div>`)}</dl>`}<span class="sv-garder">${pied}</span></button>`;
    }

    function peindreEcarts(r) {
        const s = service(), n = lignesEcarts.length;
        const autres = r || {};
        $('svEcartsResume').textContent = (n ? `${n} série${s_(n)} diffère${n > 1 ? 'nt' : ''} de ${s.nom}.` : '')
            + (n && autres.identiques ? ` ${autres.identiques} identique${s_(autres.identiques)}.` : '')
            + (n && autres.nonAssociees ? ` ${autres.nonAssociees} pas encore associée${s_(autres.nonAssociees)}.` : '');
        $('svEcartsTout').hidden = n < 2;
        $('svToutReprendre').hidden = !lignesEcarts.some(reprenable);
        $('svEcartsListe').innerHTML = lignesEcarts.map((l, i) => h`<li class="sv-ligne sv-ecart" data-i="${i}">
            ${couverture(l.mangaId)}<div class="sv-texte">${titre(l)}</div>
            <div class="sv-versions">${version(l, 'inko', 'Inko')}${version(l, 'service', s.nom)}</div></li>`.toString()).join('');
        $('svEcartsVide').hidden = !!n;
        $('svEcartsResume').parentNode.hidden = !n;
        if (!n) {
            const reste = nonAssociees().length, aucune = reste === favs.length;
            MH.poserEtatVide('svEcartsVide', {
                icone: aucune ? 'lien' : 'check', titre: aucune ? 'Aucune série associée' : `Tout correspond avec ${s.nom}`,
                texte: aucune ? `Associe tes séries à leur fiche ${s.nom} pour comparer et envoyer ta progression.` : reste ? `${reste} série${s_(reste)} de ta bibliothèque n’${reste > 1 ? 'ont' : 'a'} pas encore de fiche ${s.nom}.` : '',
                actions: reste ? [{ libelle: 'Associer mes séries', onClick: () => onglet('associer') }] : [],
            });
        }
    }

    async function garder(bouton) {
        const li = bouton.closest('.sv-ecart'), l = lignesEcarts[Number(li.dataset.i)];
        const boutons = [...li.querySelectorAll('.sv-version')];
        boutons.forEach((b) => { b.disabled = true; });
        try {
            await (bouton.dataset.garder === 'inko' ? envoyer(l) : reprendre(l));
            lignesEcarts = lignesEcarts.filter((x) => x !== l);
            const suivant = Number(li.dataset.i);
            peindreEcarts(null);
            $('svEcartsListe').querySelectorAll('.sv-ligne')[Math.min(suivant, lignesEcarts.length - 1)]?.querySelector('.sv-version')?.focus();
        } catch (e) { MH.toastErreur(e); boutons.forEach((b) => { b.disabled = b.dataset.garder !== 'inko' && !reprenable(l); }); }
    }

    async function toutEnvoyer() {
        const s = service(), n = lignesEcarts.length;
        if (!n || !await MH.confirm(`Envoyer les valeurs d’Inko vers ${s.nom} pour ${n} série${s_(n)} ?`, { okText: 'Envoyer' })) return;
        try {
            await API.suivi.envoyer(svc, lignesEcarts.map((l) => ({ mangaId: l.mangaId, source: l.source })));
            aComparer = true;
            onglet('envois');
        } catch (e) { MH.toastErreur(e); }
    }
    async function toutReprendre() {
        const s = service(), cibles = lignesEcarts.filter(reprenable);
        if (!cibles.length || !await MH.confirm(`Reprendre dans Inko le statut et la note de ${s.nom} pour ${cibles.length} série${s_(cibles.length)} ?`, { okText: 'Reprendre' })) return;
        let ok = 0, ko = 0;
        for (const l of cibles) {
            $('svEcartsResume').textContent = `${ok + ko + 1} / ${cibles.length}…`;
            try { await reprendre(l); ok++; } catch (e) { ko++; }
        }
        MH.toast(`${ok} série${s_(ok)} mise${s_(ok)} à jour` + (ko ? `, ${ko} en échec` : ''));
        comparer();
    }

    // ── SUI-04 : association en lot ──
    function peindreAssocier() {
        const reste = nonAssociees();
        $('svNbAssocier').textContent = reste.length ? String(reste.length) : '';
        $('svAssocierResume').textContent = reste.length
            ? `${reste.length} série${s_(reste.length)} de ta bibliothèque sans fiche ${service().nom}.`
            : `Toute ta bibliothèque est associée à ${service().nom}.`;
        $('svProposer').hidden = !reste.length;
        $('svProposer').disabled = false;
        $('svPropositions').replaceChildren();
        $('svMur').hidden = false;
        $('svMur').innerHTML = reste.slice(0, MUR).map((f) => h`<li>${couverture(f.mangaId, f.cover)}</li>`.toString()).join('');
        propositions = [];
        majValider();
    }
    function majValider() {
        const n = propositions.filter((p) => p.coche).length;
        $('svValider').disabled = !n;
        $('svValider').textContent = n ? `Associer la sélection (${n})` : 'Associer la sélection';
    }

    async function proposerTout() {
        const reste = nonAssociees(), demande = svc;
        $('svProposer').disabled = true;
        erreur(null);
        propositions = [];
        $('svPropositions').replaceChildren();
        try {
            for (let i = 0; i < reste.length; i += LOT) {
                $('svAssocierResume').textContent = `Recherche des fiches… ${Math.min(i + LOT, reste.length)} / ${reste.length}`;
                const lot = reste.slice(i, i + LOT).map((f) => ({ mangaId: f.mangaId, source: f.source || '', titre: f.title || f.mangaId }));
                const r = (await API.suivi.proposer(demande, lot)).propositions || [];
                if (demande !== svc) return;
                $('svMur').hidden = true;
                $('svProposer').hidden = true;
                $('svValider').hidden = false;
                for (const p of r) { p.coche = !!p.candidat && p.confiance >= 0.9; propositions.push(p); }
                $('svPropositions').insertAdjacentHTML('beforeend', r.map((p) => proposition(p, propositions.indexOf(p)).toString()).join(''));
                majValider();
            }
            const n = propositions.length, sures = propositions.filter((p) => p.coche).length;
            $('svAssocierResume').textContent = `${sures} fiche${s_(sures)} sûre${s_(sures)} sur ${n}, déjà cochée${s_(sures)}. Coche les autres si elles te vont.`;
        } catch (e) { erreur(e); $('svAssocierResume').textContent = ''; $('svProposer').hidden = false; $('svProposer').disabled = false; }
    }

    function proposition(p, i) {
        const c = p.candidat;
        if (!c) return h`<li class="sv-ligne sv-proposition">${couverture(p.mangaId)}<div class="sv-texte">${titre(p)}<p class="sv-detail">Aucune fiche trouvée. Associe-la depuis sa page, avec un autre titre.</p></div></li>`;
        const sure = p.confiance >= 0.9;
        return h`<li class="sv-proposition"><label class="sv-ligne">${couverture(p.mangaId)}
            <span class="sv-texte"><span class="sv-titre">${p.titre}</span><span class="sv-detail"><b>${c.titre + (c.annee ? ` (${c.annee})` : '')}</b> · <span class="sv-etiquette${sure ? ' sv-etiquette--sure' : ''}">${sure ? 'fiche sûre' : 'à vérifier'}</span>${p.sur === 'liste' ? h` · <span class="sv-etiquette">déjà dans ta liste</span>` : ''}</span></span>
            <input type="checkbox" class="sv-choix" data-i="${i}" ${p.coche ? 'checked' : ''}></label></li>`;
    }

    async function valider() {
        const choisies = propositions.filter((p) => p.coche && p.candidat);
        if (!choisies.length) return;
        $('svValider').disabled = true;
        try {
            const r = await API.suivi.lierEnLot(svc, choisies.map((p) => ({ mangaId: p.mangaId, source: p.source, distantId: p.candidat.id, distantTitre: p.candidat.titre })));
            MH.toast(`${r.associees} série${s_(r.associees)} associée${s_(r.associees)} à ${service().nom}`);
            await charger();
            $('svValider').hidden = true;
            aComparer = true;
            peindreAssocier();
            onglet('ecarts');
        } catch (e) { erreur(e); majValider(); }
    }

    // ── SUI-06 : la file d'envoi ──
    async function chargerEnvois() {
        clearTimeout(minuterie);
        try { envois = (await API.suivi.envois()).envois || []; }
        catch (e) { if (!envois.length) MH.poserEtatErreur($('svFile'), e, { onRetry: chargerEnvois }); return; }
        peindreEnvois();
        // La liste avance sous les yeux tant que quelque chose attend.
        if (ongletActif === 'envois' && envois.some((e) => e.service === svc && e.etat === 'attente')) minuterie = setTimeout(() => (document.hidden ? null : chargerEnvois()), RELIRE);
    }
    function duree(s) {
        return s < 60 ? 'dans un instant' : s < 3600 ? `dans ${Math.round(s / 60)} min` : `dans ${Math.round(s / 3600)} h`;
    }
    function dire(e) {
        const v = Object.keys(e.envoye || {});
        return v.length ? h`${v.map((c, i) => h`${i ? ' · ' : ''}${MH.suivi.CHAMPS[c]} <b>${MH.suivi.valeur(c, e.envoye[c])}</b>`)}` : 'Déjà à jour là-bas';
    }
    function ligneEnvoi(e) {
        const detail = e.etat === 'fait' ? dire(e) : e.erreur || 'Prêt à partir';
        const quand = e.etat === 'fait' ? MH.relTime(e.le) : e.etat === 'attente' ? (pret() ? duree(e.dans) : 'à la reconnexion') : '';
        return h`<li class="sv-ligne sv-envoi${e.erreur ? ' rate' : ''}" data-id="${e.id}">${couverture(e.mangaId, e.cover)}
            <div class="sv-texte">${titre(e)}<p class="sv-detail">${detail}</p></div>
            ${quand ? h`<span class="sv-quand">${quand}</span>` : h`<span class="sv-actions"><button type="button" class="btn btn-ghost btn-sm" data-rejouer aria-label="Réessayer : ${e.titre}">${MH.brut(MH.icon('refresh', 18))}<span>Réessayer</span></button><button type="button" class="df-plus" data-retirer aria-label="Retirer : ${e.titre}">${MH.brut(MH.icon('corbeille', 18))}</button></span>`}</li>`;
    }
    function peindreEnvois() {
        const miens = envois.filter((e) => e.service === svc), n = miens.filter((e) => e.etat !== 'fait').length;
        $('svNbEnvois').textContent = n ? String(n) : '';
        const groupe = (etat, nom, action) => {
            const l = miens.filter((e) => e.etat === etat);
            return l.length ? h`<div class="sv-groupe"><h2>${nom} <small>${l.length}</small></h2>${action && l.length > 1 ? MH.brut(action) : ''}</div><ul class="sv-lignes">${l.map(ligneEnvoi)}</ul>`.toString() : '';
        };
        if (miens.length) {
            $('svFile').innerHTML = groupe('echec', 'À revoir', '<button type="button" class="btn btn-secondary btn-sm" data-tout>Tout réessayer</button>') + groupe('attente', 'En attente') + groupe('fait', 'Envoyés');
        } else {
            MH.poserEtatVide('svFile', { icone: 'envoi', titre: 'Rien à envoyer', texte: 'Lis un chapitre d’une série associée : il passera ici avant de partir.' });
        }
    }
    async function surFile(ev) {
        const b = ev.target.closest('[data-rejouer], [data-retirer], [data-tout]');
        if (!b) return;
        const id = Number(b.closest('[data-id]')?.dataset.id);
        b.disabled = true;
        try {
            if (b.hasAttribute('data-retirer')) await API.suivi.retirerEnvoi(id);
            else await API.suivi.rejouer(id ? { id } : { service: svc });
            await chargerEnvois();
        } catch (e) { b.disabled = false; MH.toastErreur(e); }
    }
    async function regler() {
        const c = $('svAuto');
        try { await API.suivi.regler(svc, c.checked); service().compte.auto = c.checked; }
        catch (e) { c.checked = !c.checked; MH.toastErreur(e); }
    }

    async function init() {
        await (window.API?.ready || Promise.resolve());
        if (!API.isLoggedIn()) { erreur({ message: 'Connecte-toi pour relier ta bibliothèque à un service.' }); return; }
        try { services = (await MH.suivi.services()).filter((s) => s.compte); } catch (e) { panne(e); return; }
        if (!services.length) {
            $('svAucun').hidden = false;
            MH.poserEtatVide('svAucun', {
                signe: ['縁', 356], titre: 'Aucun service connecté',
                texte: 'Relie un compte de suivi, et ta progression s’y met à jour toute seule pendant que tu lis.',
                actions: [{ libelle: 'Connecter un service', href: 'parametres.html#cardComptes' }],
            });
            return;
        }
        try { await charger(); } catch (e) { panne(e); return; }
        const demande = new URLSearchParams(location.search).get('service');
        choisir(services.some((s) => s.id === demande) ? demande : services[0].id);
        $('svServices').addEventListener('click', (e) => {
            const b = e.target.closest('[data-service]');
            if (!b || b.dataset.service === svc) return;
            choisir(b.dataset.service);
            onglet(pret() ? ongletActif : 'envois');
            $('svServices').querySelector('[aria-pressed="true"]').focus();
        });
        $('svOngletEcarts').addEventListener('click', () => onglet('ecarts'));
        $('svOngletAssocier').addEventListener('click', () => onglet('associer'));
        $('svOngletEnvois').addEventListener('click', () => onglet('envois'));
        $('svEcartsListe').addEventListener('click', (e) => { const b = e.target.closest('.sv-version'); if (b) garder(b); });
        $('svPropositions').addEventListener('change', (e) => { const i = e.target.dataset.i; if (i !== undefined) { propositions[i].coche = e.target.checked; majValider(); } });
        $('svProposer').addEventListener('click', proposerTout);
        $('svValider').addEventListener('click', valider);
        $('svToutEnvoyer').addEventListener('click', toutEnvoyer);
        $('svToutReprendre').addEventListener('click', toutReprendre);
        $('svFile').addEventListener('click', surFile);
        $('svAuto').addEventListener('change', regler);
        document.addEventListener('visibilitychange', () => { if (!document.hidden && ongletActif === 'envois') chargerEnvois(); });
        $('svContenu').hidden = false;
        onglet(pret() ? location.hash.slice(1) : 'envois');
        if (ongletActif !== 'envois') chargerEnvois();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
