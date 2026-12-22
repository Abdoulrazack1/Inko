// ============================================================
// suivi-page.js — associer en lot et comparer avec un service (SUI-04, SUI-05)
// ------------------------------------------------------------
// Écarts : pour chaque série associée, ce qui diffère entre Inko et le
// service (statut, dernier chapitre lu, note). On choisit le sens, série par
// série ou d'un coup. Inko ne recule jamais une progression : un chapitre
// plus avancé sur le service ne marque rien comme lu ici.
// À associer : les séries de la bibliothèque sans fiche sur ce service. Le
// hub propose la plus probable — d'abord dans la liste qu'on a déjà sur le
// service — et coche d'office les correspondances sûres.
// ============================================================
(function () {
    'use strict';
    const $ = (id) => document.getElementById(id);
    const el = (tag, props = {}, ...enfants) => {
        const n = document.createElement(tag);
        for (const [k, v] of Object.entries(props)) { if (k in n) n[k] = v; else n.setAttribute(k, v); }
        n.append(...enfants.filter((x) => x != null && x !== ''));
        return n;
    };
    const LOT = 30;
    let services = [], svc = null, favs = [], liens = [], lignesEcarts = [], propositions = [];

    function erreur(e) {
        const p = $('svErreur');
        const m = e ? MH.suivi.texte(e) : '';
        p.textContent = m; p.hidden = !m;
    }
    const service = () => services.find((s) => s.id === svc);
    const lienSerie = (m, s) => `serie.html?id=${encodeURIComponent(m)}${s ? '&source=' + encodeURIComponent(s) : ''}`;

    // ── Onglets ──
    function onglet(nom) {
        const ecarts = nom === 'ecarts';
        $('svOngletEcarts').setAttribute('aria-selected', String(ecarts));
        $('svOngletAssocier').setAttribute('aria-selected', String(!ecarts));
        $('svEcarts').hidden = !ecarts;
        $('svAssocier').hidden = ecarts;
        try { history.replaceState(null, '', ecarts ? '#ecarts' : '#associer'); } catch (e) { /* noop */ }
    }

    function nonAssociees() {
        const pris = new Set(liens.filter((l) => l.service === svc).map((l) => `${l.manga_id}|${l.source}`));
        return favs.filter((f) => !pris.has(`${f.mangaId}|${f.source || ''}`));
    }

    async function charger() {
        erreur(null);
        try {
            [favs, liens] = await Promise.all([
                API.me.favorites().then((a) => (Array.isArray(a) ? a : [])),
                API.suivi.liens().then((r) => r.liens || []),
            ]);
        } catch (e) { erreur(e); return; }
        peindreAssocier();
        comparer();
    }

    // ── SUI-05 : écarts ──
    function valeurs(champs, entree) {
        return champs.map((c) => `${MH.suivi.CHAMPS[c]} : ${MH.suivi.valeur(c, entree ? entree[c] : null)}`).join(' · ');
    }
    /** Ce que l'on enverrait : les champs qui diffèrent, sans effacer une valeur que seul le service connaît. */
    function versService(l) {
        const e = {};
        for (const c of l.champs) if (l.inko[c] != null) e[c] = l.inko[c];
        if (l.absent && !e.statut) e.statut = l.inko.statut;
        return e;
    }
    const reprenable = (l) => !l.absent && l.champs.some((c) => c !== 'chapitre' && l.service[c] != null);

    async function envoyer(l) {
        await API.suivi.ecrire(svc, l.distantId, versService(l));
    }
    async function reprendre(l) {
        if (l.champs.includes('statut') && l.service.statut) await API.me.setLibrary(l.mangaId, l.service.statut);
        if (l.champs.includes('note') && l.service.note != null) await API.ratings.set(l.mangaId, { rating: Math.max(1, Math.min(10, Math.round(l.service.note))) });
    }

    async function comparer() {
        const s = service();
        $('svEcartsResume').textContent = `Comparaison avec ${s.nom}…`;
        $('svEcartsListe').replaceChildren();
        $('svEcartsTout').hidden = true;
        let r;
        try { r = await API.suivi.ecarts(svc); }
        catch (e) { $('svEcartsResume').textContent = ''; erreur(e); return; }
        lignesEcarts = r.lignes || [];
        peindreEcarts(r);
    }

    function peindreEcarts(r) {
        const s = service();
        const ul = $('svEcartsListe');
        ul.replaceChildren();
        const n = lignesEcarts.length;
        $('svEcartsResume').textContent = (n ? `${n} série${n > 1 ? 's diffèrent' : ' diffère'} de ${s.nom}.` : `Tout correspond avec ${s.nom}.`)
            + (r && r.identiques ? ` ${r.identiques} identique${r.identiques > 1 ? 's' : ''}.` : '')
            + (r && r.nonAssociees ? ` ${r.nonAssociees} pas encore associée${r.nonAssociees > 1 ? 's' : ''}.` : '');
        $('svToutEnvoyer').textContent = `Tout envoyer vers ${s.nom}`;
        $('svEcartsTout').hidden = n < 2;
        for (const l of lignesEcarts) {
            const li = el('li', { className: 'sv-ligne' });
            const titre = el('a', { href: lienSerie(l.mangaId, l.source), className: 'sv-titre' }, l.titre);
            const detail = el('div', { className: 'sv-detail' },
                el('div', {}, el('span', { className: 'sv-cote' }, 'Inko'), valeurs(l.champs, l.inko)),
                el('div', {}, el('span', { className: 'sv-cote' }, s.nom), l.absent ? `absente de ta liste ${s.nom}` : valeurs(l.champs, l.service)));
            const actions = el('div', { className: 'sv-actions' });
            const b1 = el('button', { type: 'button', className: 'btn btn-secondary btn-sm' }, `Envoyer vers ${s.nom}`);
            const b2 = el('button', { type: 'button', className: 'btn btn-ghost btn-sm' }, 'Reprendre dans Inko');
            b2.disabled = !reprenable(l);
            if (b2.disabled) b2.title = l.absent ? 'Rien à reprendre : la série n’est pas sur le service.' : 'Inko ne marque pas de chapitres comme lus à partir d’un service.';
            const agir = (fn) => async () => {
                b1.disabled = b2.disabled = true;
                try { await fn(l); lignesEcarts = lignesEcarts.filter((x) => x !== l); li.remove(); peindreEcarts(null); }
                catch (e) { MH.toastErreur(e); b1.disabled = false; b2.disabled = !reprenable(l); }
            };
            b1.addEventListener('click', agir(envoyer));
            b2.addEventListener('click', agir(reprendre));
            actions.append(b1, b2);
            li.append(titre, detail, actions);
            ul.append(li);
        }
    }

    async function toutFaire(sens) {
        const s = service();
        const cibles = sens === 'envoyer' ? lignesEcarts.slice() : lignesEcarts.filter(reprenable);
        if (!cibles.length) return;
        const texte = sens === 'envoyer' ? `Envoyer les valeurs d’Inko vers ${s.nom} pour ${cibles.length} série${cibles.length > 1 ? 's' : ''} ?`
            : `Reprendre dans Inko le statut et la note de ${s.nom} pour ${cibles.length} série${cibles.length > 1 ? 's' : ''} ?`;
        if (!await MH.confirm(texte, { okText: sens === 'envoyer' ? 'Envoyer' : 'Reprendre' })) return;
        let ok = 0, ko = 0;
        for (const l of cibles) {
            $('svEcartsResume').textContent = `${ok + ko + 1} / ${cibles.length}…`;
            try { await (sens === 'envoyer' ? envoyer(l) : reprendre(l)); ok++; } catch (e) { ko++; }
        }
        MH.toast(`${ok} série${ok > 1 ? 's' : ''} mise${ok > 1 ? 's' : ''} à jour` + (ko ? `, ${ko} en échec` : ''));
        comparer();
    }

    // ── SUI-04 : association en lot ──
    function peindreAssocier() {
        const reste = nonAssociees();
        $('svNbAssocier').textContent = reste.length ? `(${reste.length})` : '';
        $('svAssocierResume').textContent = reste.length
            ? `${reste.length} série${reste.length > 1 ? 's' : ''} de ta bibliothèque sans fiche ${service().nom}.`
            : `Toute ta bibliothèque est associée à ${service().nom}.`;
        $('svProposer').disabled = !reste.length;
        $('svPropositions').replaceChildren();
        propositions = [];
        majValider();
    }
    function majValider() {
        const n = propositions.filter((p) => p.coche).length;
        $('svValider').disabled = !n;
        $('svValider').textContent = n ? `Associer la sélection (${n})` : 'Associer la sélection';
    }

    async function proposerTout() {
        const reste = nonAssociees();
        const bouton = $('svProposer');
        bouton.disabled = true;
        erreur(null);
        propositions = [];
        $('svPropositions').replaceChildren();
        try {
            for (let i = 0; i < reste.length; i += LOT) {
                $('svAssocierResume').textContent = `Recherche des fiches… ${Math.min(i + LOT, reste.length)} / ${reste.length}`;
                const lot = reste.slice(i, i + LOT).map((f) => ({ mangaId: f.mangaId, source: f.source || '', titre: f.title || f.mangaId }));
                const r = (await API.suivi.proposer(svc, lot)).propositions || [];
                for (const p of r) { p.coche = !!p.candidat && p.confiance >= 0.9; propositions.push(p); ajouterProposition(p); }
                majValider();
            }
            const sures = propositions.filter((p) => p.coche).length;
            $('svAssocierResume').textContent = `${propositions.length} série${propositions.length > 1 ? 's' : ''} examinée${propositions.length > 1 ? 's' : ''} : ${sures} correspondance${sures > 1 ? 's' : ''} sûre${sures > 1 ? 's' : ''}, cochée${sures > 1 ? 's' : ''} d’office. Vérifie les autres.`;
        } catch (e) { erreur(e); $('svAssocierResume').textContent = ''; }
        finally { bouton.disabled = false; }
    }

    function ajouterProposition(p) {
        const li = el('li', { className: 'sv-ligne sv-proposition' });
        const titre = el('a', { href: lienSerie(p.mangaId, p.source), className: 'sv-titre' }, p.titre);
        if (!p.candidat) {
            li.append(titre, el('p', { className: 'sv-detail' }, 'Aucune fiche trouvée. Associe-la depuis sa fiche, avec un autre titre.'));
        } else {
            const id = `svp-${p.mangaId}-${p.source}`.replace(/[^\w-]/g, '_');
            const case_ = el('input', { type: 'checkbox', id, checked: p.coche });
            case_.addEventListener('change', () => { p.coche = case_.checked; majValider(); });
            const origine = p.sur === 'liste' ? 'déjà dans ta liste' : 'trouvée par recherche';
            const lab = el('label', { htmlFor: id, className: 'sv-choix' }, case_,
                el('span', {}, '→ ', el('strong', {}, p.candidat.titre + (p.candidat.annee ? ` (${p.candidat.annee})` : '')),
                    el('span', { className: 'sv-badge' + (p.confiance >= 0.9 ? ' sv-badge--sur' : '') }, `${origine} · ${Math.round(p.confiance * 100)} %`)));
            li.append(titre, lab);
        }
        $('svPropositions').append(li);
    }

    async function valider() {
        const choisies = propositions.filter((p) => p.coche && p.candidat);
        if (!choisies.length) return;
        $('svValider').disabled = true;
        try {
            const r = await API.suivi.lierEnLot(svc, choisies.map((p) => ({ mangaId: p.mangaId, source: p.source, distantId: p.candidat.id, distantTitre: p.candidat.titre })));
            MH.toast(`${r.associees} série${r.associees > 1 ? 's' : ''} associée${r.associees > 1 ? 's' : ''} à ${service().nom}`);
            await charger();
        } catch (e) { erreur(e); majValider(); }
    }

    async function init() {
        await (window.API?.ready || Promise.resolve());
        if (!API.isLoggedIn()) { erreur({ message: 'Connecte-toi pour relier ta bibliothèque à un service.' }); return; }
        try { services = await MH.suivi.connectes(); } catch (e) { erreur(e); return; }
        if (!services.length) {
            $('svAucun').hidden = false;
            MH.poserEtatVide('svAucun', {
                icone: 'lien', titre: 'Aucun service connecté',
                texte: 'Relie un compte de suivi, et ta progression s’y met à jour toute seule pendant que tu lis.',
                actions: [{ libelle: 'Connecter un service', href: 'parametres.html#cardComptes' }],
            });
            return;
        }
        const choix = $('svService');
        for (const s of services) choix.append(el('option', { value: s.id }, s.nom));
        const demande = new URLSearchParams(location.search).get('service');
        svc = services.some((s) => s.id === demande) ? demande : services[0].id;
        choix.value = svc;
        choix.addEventListener('change', () => { svc = choix.value; peindreAssocier(); comparer(); });
        $('svOngletEcarts').addEventListener('click', () => onglet('ecarts'));
        $('svOngletAssocier').addEventListener('click', () => onglet('associer'));
        $('svProposer').addEventListener('click', proposerTout);
        $('svValider').addEventListener('click', valider);
        $('svToutEnvoyer').addEventListener('click', () => toutFaire('envoyer'));
        $('svToutReprendre').addEventListener('click', () => toutFaire('reprendre'));
        $('svContenu').hidden = false;
        onglet(location.hash === '#associer' ? 'associer' : 'ecarts');
        charger();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
