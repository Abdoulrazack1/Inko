// ============================================================
// auteur.js — la page d'un auteur (DEC-03)
// ------------------------------------------------------------
// « Du même auteur » menait à une recherche par titre sur le nom : on y
// trouvait surtout des œuvres dont le TITRE contenait le nom. Ici, chaque
// source cherche le nom, et seules restent les œuvres dont un auteur est
// bien celui-là. Une œuvre présente sur plusieurs sources n'a qu'une carte.
//
// Reconnaître un nom et réunir les œuvres : noms-auteurs.js.
// ============================================================
(function () {
    'use strict';

    const { regrouper, annees } = window.MHAuteur;

    const STATUT = { ongoing: 'En cours', completed: 'Terminé', hiatus: 'En pause', cancelled: 'Annulé' };
    const nom = (new URLSearchParams(location.search).get('nom') || '').trim().slice(0, 120);
    const href = (s) => `serie.html?id=${encodeURIComponent(s.id)}&source=${encodeURIComponent(s.source)}`;

    // Avant les couvertures, et quand aucune n'arrive : une couleur tirée du nom.
    const teinte = [...nom].reduce((n, c) => (n * 31 + (c.codePointAt(0) || 0)) % 9973, 7) * 137.5 % 360;

    // UXD-111 : trier et choisir, dès qu'il y a de quoi s'y perdre.
    const TRIS = { recentes: 'Les plus récentes', anciennes: 'Les plus anciennes', titre: 'De A à Z' };
    const CHOIX = { toutes: 'Toutes', chez: 'Chez toi', autres: 'À découvrir' };
    const SEUIL = 6;
    let tri = 'recentes', choix = 'toutes';
    function ranger(oeuvres, fav) {
        const l = oeuvres.filter((w) => choix === 'toutes' || suivie(w, fav) === (choix === 'chez'));
        if (tri === 'titre') return l.sort((a, b) => a.title.localeCompare(b.title, 'fr', { numeric: true }));
        // Une œuvre sans année va au bout, dans les deux sens.
        return tri === 'anciennes' ? l.sort((a, b) => (a.year || 9999) - (b.year || 9999)) : l;
    }
    function barre(oeuvres, fav) {
        const chez = oeuvres.filter((w) => suivie(w, fav)).length;
        const n = { toutes: oeuvres.length, chez, autres: oeuvres.length - chez };
        return MH.html`${chez && chez < oeuvres.length ? MH.html`<div class="au-choix" role="group" aria-label="Quelles œuvres montrer">${Object.entries(CHOIX).map(([v, l]) => MH.html`<button type="button" class="puce" data-choix="${v}" aria-pressed="${String(choix === v)}">${l} <small>${n[v]}</small></button>`)}</div>` : ''}
            <select class="champ au-tri" aria-label="Trier les œuvres">${Object.entries(TRIS).map(([v, l]) => MH.html`<option value="${v}" ${tri === v ? 'selected' : ''}>${l}</option>`)}</select>`;
    }
    /** Rien trouvé : les autres façons d'écrire ce nom. */
    function autresFacons() {
        const mots = nom.split(/[\s,]+/).filter(Boolean);
        const essais = [];
        if (mots.length === 2) essais.push([`${mots[1]} ${mots[0]}`, 'auteur.html?nom=' + encodeURIComponent(`${mots[1]} ${mots[0]}`)]);
        if (mots.length > 1) for (const m of mots.filter((x) => x.length > 2).slice(0, 3)) essais.push([m, 'recherche.html?q=' + encodeURIComponent(m)]);
        const v = MH.etatVide({ signe: '探', titre: 'Aucune œuvre trouvée', texte: 'Tes sources ne connaissent pas d’œuvre signée de ce nom. Certaines ne cherchent que dans les titres.' });
        if (essais.length) v.insertAdjacentHTML('beforeend', MH.html`<p class="au-essais"><span>Essaie aussi</span>${essais.map(([mot, vers]) => MH.html`<a class="puce" href="${vers}" data-no-i18n>${mot}</a>`)}</p>`.toString());
        return v;
    }

    const suivie = (w, fav) => w.sources.some((s) => fav.has(String(s.id)));
    function carte(w, fav) {
        const p = w.sources[0];
        const dans = suivie(w, fav);
        const voile = MH.brut(w.adulte && !MH.nsfwAllowed() ? ' data-nsfw="1"' : '');
        const meta = [w.year, w.status && STATUT[w.status]].filter(Boolean).join(' · ');
        return MH.html`<div class="se-card au-carte"${voile}>
            <a class="se-cover" href="${href(p)}"${voile} tabindex="-1" aria-hidden="true">
                <img src="${MH.brut(MH.cover(w.cover, MH.placeholderCover(p.id)))}" alt="" loading="lazy">
                ${dans && MH.html`<span class="se-lib-badge">Dans ta bibliothèque</span>`}
            </a>
            <div class="se-title"><a class="se-card-lien" href="${href(p)}"${voile}>${w.title}</a></div>
            ${meta && MH.html`<div class="se-meta">${meta}</div>`}
            <div class="se-sources">${w.sources.map((s) => MH.html`<a class="se-src-chip" href="${href(s)}"${voile}>${s.sourceName}</a>`)}</div>
        </div>`;
    }

    // ── DEC-14 : être prévenu de ses nouvelles œuvres ──
    // Les titres affichés servent de point de départ : seules celles d'après
    // feront une notification. D'où l'attente que toutes les sources aient répondu.
    function suivre(titres, sources) {
        const R = window.MHRecherches, bouton = document.getElementById('auSuivre');
        if (!R || !API.isLoggedIn()) return;
        const peindre = () => {
            const oui = !!R.auteurSuivi(nom)?.alerte;
            bouton.setAttribute('aria-pressed', String(oui));
            bouton.className = oui ? 'btn btn-ghost' : 'btn btn-primary';
            bouton.innerHTML = MH.html`${MH.brut(MH.icon(oui ? 'check' : 'bell', 18))} ${oui ? 'Alerte active' : 'Me prévenir des nouveautés'}`;
            bouton.hidden = false;
        };
        bouton.addEventListener('click', () => {
            const suivi = R.auteurSuivi(nom);
            if (suivi?.alerte) { R.retirer(suivi.id); MH.toast('Alerte retirée'); } else {
                if (suivi) R.retirer(suivi.id);
                const r = R.suivreAuteur(nom, titres, sources);
                if (r.erreur) { MH.toast(r.erreur); return; }
                MH.toast('Tu recevras une notification quand une nouvelle œuvre arrivera dans tes sources');
            }
            peindre();
        });
        peindre();
    }

    document.addEventListener('DOMContentLoaded', async () => {
        MH.initPage?.('auteur');
        const titre = document.getElementById('auNom');
        const zone = document.getElementById('auListe');
        const etat = document.getElementById('auEtat');
        if (!nom) {
            titre.textContent = 'Auteur';
            titre.classList.add('titre-page');
            zone.replaceChildren(MH.etatVide({ signe: ['筆', 326], titre: 'Aucun auteur choisi', texte: 'Ouvre une série, puis « Du même auteur ».', actions: [{ libelle: 'Chercher une œuvre', href: 'recherche.html' }] }));
            zone.removeAttribute('aria-busy');
            etat.remove();
            document.getElementById('auUne').remove();
            document.getElementById('auPage').prepend(titre);
            return;
        }
        titre.textContent = nom;
        document.getElementById('auUne').style.setProperty('--nom-h', teinte.toFixed(0));
        document.title = `Inko — ${nom}`;
        document.getElementById('auRecherche').href = 'recherche.html?q=' + encodeURIComponent(nom);
        MH.squelette(zone, { n: 12, type: 'carte' });

        let sources = [];
        try { sources = ((await API.sources.list()) || []).filter((s) => (s.capabilities || []).includes('search') && (!MH.isSourceEnabled || MH.isSourceEnabled(s.id))); } catch (e) { sources = []; }
        const groupes = [], echecs = [];
        let fav = new Set();
        try { await window.UserData?.ready?.(); fav = await MH.getFavSet(); } catch (e) { fav = new Set(); }
        const faits = document.getElementById('auFaits'), une = document.getElementById('auUne'), outils = document.getElementById('auOutils');
        let eventail = false;
        const peindre = (fini) => {
            // Dans l’ordre des sources, pas dans l’ordre d’arrivée : le titre
            // retenu pour une œuvre ne dépend pas de la source la plus rapide.
            const oeuvres = regrouper(groupes.filter(Boolean), nom);
            etat.textContent = fini
                ? `${oeuvres.length} œuvre(s) sur ${sources.length - echecs.length} source(s)${echecs.length ? ` ; sans réponse : ${echecs.join(', ')}` : ''}.`
                : `${oeuvres.length} œuvre(s) pour l’instant, d’autres sources répondent encore…`;
            const miennes = oeuvres.filter((w) => suivie(w, fav)).length;
            const quand = annees(oeuvres);
            faits.innerHTML = MH.html`${oeuvres.length ? MH.html`<li><b>${oeuvres.length}</b> <span>${oeuvres.length > 1 ? 'œuvres' : 'œuvre'}</span></li>` : ''}
                ${quand ? MH.html`<li><b>${quand}</b> <span>${/–/.test(quand) ? 'années' : 'année'}</span></li>` : ''}
                ${miennes ? MH.html`<li><b>${miennes}</b> <span>dans ta bibliothèque</span></li>` : ''}`;
            outils.hidden = oeuvres.length < SEUIL;
            if (!outils.hidden && !outils.contains(document.activeElement)) outils.innerHTML = String(barre(oeuvres, fav));
            // Rien trouvé : le bloc du dessous le dit déjà, l'annonce suffit ici.
            etat.parentElement?.classList.toggle('au-barre--tue', fini && !oeuvres.length && !echecs.length);
            // Une seule fois : l'éventail ne se redistribue pas à chaque source qui répond.
            const avec = oeuvres.filter((w) => w.cover);
            if (!eventail && (fini || avec.length > 4)) eventail = MH.eventail(une, avec.map((w) => ({ cover: w.cover, id: w.sources[0].id })), 1);
            if (oeuvres.length) zone.innerHTML = MH.html`<div class="se-grid">${ranger(oeuvres, fav).map((w) => carte(w, fav))}</div>`;
            else if (fini) zone.replaceChildren(autresFacons());
            if (fini) zone.removeAttribute('aria-busy');
        };
        // Changer de tri ou de choix ne redemande rien aux sources.
        let termine = false;
        const refaire = (sel) => { outils.innerHTML = ''; peindre(termine); /** @type {HTMLElement|null} */ (outils.querySelector(sel))?.focus(); };
        outils.addEventListener('click', (e) => {
            const b = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('[data-choix]'));
            if (b) { choix = b.dataset.choix || 'toutes'; refaire(`[data-choix="${choix}"]`); }
        });
        outils.addEventListener('change', (e) => { tri = /** @type {HTMLSelectElement} */ (e.target).value; refaire('.au-tri'); });
        await Promise.all(sources.map(async (s, i) => {
            try {
                const r = await API.mangas.searchFor(s.id, { q: nom, limit: 36 });
                // DEC-05 : les œuvres écartées et les genres masqués n'y reviennent pas.
                groupes[i] = { source: s.id, sourceName: s.name, items: MH.masquage ? MH.masquage.filtrer(r.results || [], s.id) : (r.results || []) };
            } catch (e) { echecs.push(s.name || s.id); }
            peindre(false);
        }));
        termine = true;
        peindre(true);
        const repondu = groupes.filter(Boolean);
        suivre(regrouper(repondu, nom).map((w) => w.title), repondu.map((g) => String(g.source)));
        MH.contenuPret?.('auteur');
    });
})();
