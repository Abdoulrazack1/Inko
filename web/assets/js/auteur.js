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

    const suivie = (w, fav) => w.sources.some((s) => fav.has(String(s.id)));
    function carte(w, fav) {
        const p = w.sources[0];
        const dans = suivie(w, fav);
        const meta = [w.year, w.status && STATUT[w.status]].filter(Boolean).join(' · ');
        return MH.html`<div class="se-card au-carte">
            <a class="se-cover" href="${href(p)}" tabindex="-1" aria-hidden="true">
                <img src="${MH.brut(MH.cover(w.cover, MH.placeholderCover(p.id)))}" alt="" loading="lazy">
                ${dans && MH.html`<span class="se-lib-badge">Dans ta bibliothèque</span>`}
            </a>
            <div class="se-title"><a class="se-card-lien" href="${href(p)}">${w.title}</a></div>
            ${meta && MH.html`<div class="se-meta">${meta}</div>`}
            <div class="se-sources">${w.sources.map((s) => MH.html`<a class="se-src-chip" href="${href(s)}">${s.sourceName}</a>`)}</div>
        </div>`;
    }

    // ── DEC-14 : être prévenu de ses nouvelles œuvres ──
    // Les titres affichés servent de point de départ : seules celles d'après
    // feront une notification. D'où l'attente que toutes les sources aient répondu.
    function suivre(titres) {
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
                const r = R.suivreAuteur(nom, titres);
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
            zone.replaceChildren(MH.etatVide({ signe: ['筆', 326], titre: 'Aucun auteur choisi', texte: 'Ouvre une série, puis « Du même auteur ».', actions: [{ libelle: 'Chercher une œuvre', href: 'recherche.html' }] }));
            zone.removeAttribute('aria-busy');
            etat.remove();
            document.getElementById('auUne').remove();
            document.getElementById('auPage').prepend(titre);
            return;
        }
        titre.textContent = nom;
        document.title = `Inko — ${nom}`;
        document.getElementById('auRecherche').href = 'recherche.html?q=' + encodeURIComponent(nom);
        MH.squelette(zone, { n: 12, type: 'carte' });

        let sources = [];
        try { sources = ((await API.sources.list()) || []).filter((s) => (s.capabilities || []).includes('search') && (!MH.isSourceEnabled || MH.isSourceEnabled(s.id))); } catch (e) { sources = []; }
        const groupes = [], echecs = [];
        let fav = new Set();
        try { await window.UserData?.ready?.(); fav = await MH.getFavSet(); } catch (e) { fav = new Set(); }
        const faits = document.getElementById('auFaits'), une = document.getElementById('auUne');
        let eventail = false;
        const peindre = (fini) => {
            // Dans l’ordre des sources, pas dans l’ordre d’arrivée : le titre
            // retenu pour une œuvre ne dépend pas de la source la plus rapide.
            const oeuvres = regrouper(groupes.filter(Boolean), nom);
            etat.textContent = fini
                ? `${oeuvres.length} œuvre(s) sur ${sources.length - echecs.length} source(s)${echecs.length ? ` ; sans réponse : ${echecs.join(', ')}` : ''}.`
                : `${oeuvres.length} œuvre(s) pour l’instant, d’autres sources répondent encore…`;
            const miennes = oeuvres.filter((w) => suivie(w, fav)).length;
            faits.textContent = [annees(oeuvres), miennes && `${miennes} dans ta bibliothèque`].filter(Boolean).join(' · ');
            // Une seule fois : l'éventail ne se redistribue pas à chaque source qui répond.
            const avec = oeuvres.filter((w) => w.cover);
            if (!eventail && (fini || avec.length > 4)) eventail = MH.eventail(une, avec.map((w) => ({ cover: w.cover, id: w.sources[0].id })), 1);
            if (oeuvres.length) zone.innerHTML = MH.html`<div class="se-grid">${oeuvres.map((w) => carte(w, fav))}</div>`;
            else if (fini) zone.replaceChildren(MH.etatVide({ titre: 'Aucune œuvre trouvée', texte: 'Tes sources ne connaissent pas d’œuvre signée de ce nom. Certaines ne cherchent que dans les titres.' }));
            if (fini) zone.removeAttribute('aria-busy');
        };
        await Promise.all(sources.map(async (s, i) => {
            try {
                const r = await API.mangas.searchFor(s.id, { q: nom, limit: 36 });
                // DEC-05 : les œuvres écartées et les genres masqués n'y reviennent pas.
                groupes[i] = { source: s.id, sourceName: s.name, items: MH.masquage ? MH.masquage.filtrer(r.results || [], s.id) : (r.results || []) };
            } catch (e) { echecs.push(s.name || s.id); }
            peindre(false);
        }));
        peindre(true);
        suivre(regrouper(groupes.filter(Boolean), nom).map((w) => w.title));
        MH.contenuPret?.('auteur');
    });
})();
