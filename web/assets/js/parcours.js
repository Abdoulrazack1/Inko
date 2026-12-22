// ============================================================
// parcours.js — des classiques à lire dans l'ordre (DEC-13)
// ------------------------------------------------------------
// Sans `?p=`, tous les parcours ; avec, un seul, comme un chemin : ce qui est
// lu, l'étape en cours en grand, ce qui attend. Une œuvre ouvre sa fiche si on
// la suit, sinon une recherche dans ses sources.
// ============================================================
(function () {
    'use strict';
    const MH = window.MH;
    const zone = /** @type {HTMLElement} */ (document.getElementById('pcPage'));
    const id = new URLSearchParams(location.search).get('p') || '';
    let P, favoris = [], couvs = {};

    const compte = (a) => (a.faites === a.total ? 'Terminé' : a.faites ? `${a.faites} sur ${a.total}` : `${a.total} œuvres`);
    const suivi = () => window.UserData.getParcours().suivi;

    // ── Tous les parcours ──
    function tuile(p) {
        const a = P.avancement(p, favoris);
        return MH.html`<li><a class="signe-genre pc-tuile" href="?p=${p.id}" data-signe="${p.signe[0]}" style="--genre-h:${p.signe[1]}">
            ${p.id === suivi() ? MH.html`<small class="pc-sur">Sur ton accueil</small>` : ''}
            <strong data-no-i18n>${P.dans(p, 'titre')}</strong>
            <span class="pc-noms" data-no-i18n>${a.oeuvres.slice(0, 3).map((o) => o.titre).join(', ')}…</span>
            <span class="pc-ou">${P.segments(a)}<small>${compte(a)}</small></span></a></li>`;
    }
    function peindreTous(tous) {
        // Celui qu'on suit d'abord, puis ceux qu'on a entamés sans le savoir.
        const rang = (p) => (p.id === suivi() ? 0 : P.avancement(p, favoris).faites ? 1 : 2);
        zone.innerHTML = MH.html`<h1 class="titre-page">Parcours de lecture</h1>
            <p class="pc-chapo">Des classiques à lire dans l’ordre, un genre à la fois. Ce que tu as déjà terminé compte.</p>
            <ul class="pc-tuiles">${tous.map((p, i) => ({ p, i })).sort((a, b) => rang(a.p) - rang(b.p) || a.i - b.i).map(({ p }) => tuile(p))}</ul>`.toString();
    }

    // ── Un parcours ──
    const image = (o) => {
        const u = o.favori?.perso?.cover || o.favori?.cover || couvs[o.cle];
        const repli = MH.placeholderCover(o.titre);
        return MH.html`<img src="${MH.brut(u ? MH.cover(u, repli) : repli)}" alt="" loading="lazy" decoding="async">`;
    };
    const lue = (o) => MH.html`<button type="button" class="btn btn-ghost btn-sm pc-lue" data-lue="${o.cle}" aria-pressed="${String(o.lue)}" aria-label="Déjà lu : ${o.titre}"${o.finie ? MH.brut(' disabled') : ''}>
        ${MH.brut(MH.icon('check', 16))}<span>${o.lue ? 'Lu' : 'Déjà lu'}</span></button>`;
    function etape(o, i, courante) {
        const autre = (o.aussi || [])[0];
        const gestes = courante
            ? MH.html`<a class="btn btn-primary" href="${P.lien(o)}">${o.favori ? 'Ouvrir la fiche' : 'Chercher dans mes sources'}</a>${lue(o)}`
            : lue(o);
        return MH.html`<li class="pc-etape${o.lue ? ' est-lue' : ''}${courante ? ' est-la' : ''}"${courante ? MH.brut(' aria-current="step"') : ''}>
            <span class="pc-numero" aria-hidden="true">${o.lue ? MH.brut(MH.icon('check', 18)) : String(i + 1)}</span>
            <article class="${courante ? 'affiche' : ''}">
                ${courante ? MH.html`<span class="decor" aria-hidden="true">${image(o)}</span>` : ''}
                <a class="pc-couv" href="${P.lien(o)}" tabindex="-1" aria-hidden="true">${image(o)}</a>
                <div class="pc-dit">
                    <h2 data-no-i18n><a href="${P.lien(o)}">${o.titre}</a></h2>
                    <p class="pc-de" data-no-i18n>${o.de} · ${String(o.an)}</p>
                    <p class="pc-raison" data-no-i18n>${P.dans(o, 'dit')}</p>
                    ${o.favori ? MH.html`<p class="pc-chez">Dans ta bibliothèque</p>` : autre ? MH.html`<p class="pc-chez">Aussi connu comme <a class="link-orange" data-no-i18n href="recherche.html?q=${encodeURIComponent(autre)}">${autre}</a></p>` : ''}
                </div>
                <div class="pc-gestes">${gestes}</div>
            </article></li>`;
    }
    function peindreUn(p) {
        const a = P.avancement(p, favoris), oui = suivi() === p.id;
        document.title = `Inko — ${P.dans(p, 'titre')}`;
        zone.innerHTML = MH.html`<header class="signe-genre pc-affiche" data-signe="${p.signe[0]}" style="--genre-h:${p.signe[1]}">
                <a class="pc-retour" href="parcours.html">Tous les parcours</a>
                <h1 data-no-i18n>${P.dans(p, 'titre')}</h1>
                <p class="pc-sous" data-no-i18n>${P.dans(p, 'sous')}</p>
                <p class="pc-ou" role="status">${P.segments(a)}<small>${compte(a)}</small></p>
                <button type="button" class="btn ${oui ? 'btn-secondary' : 'btn-primary'}" id="pcSuivre" aria-pressed="${String(oui)}">${oui ? 'Sur ton accueil' : 'Suivre ce parcours'}</button>
            </header>
            <ol class="pc-etapes">${a.oeuvres.map((o, i) => etape(o, i, o === a.prochaine))}</ol>`.toString();
        const la = zone.querySelector('.pc-etape .affiche');
        if (la) window.MHCouleur?.teinter(la, la.querySelector('.decor img'));
    }

    async function ouvrirUn(p) {
        peindreUn(p);
        zone.addEventListener('click', (e) => {
            const cible = /** @type {HTMLElement} */ (e.target);
            const b = /** @type {HTMLElement|null} */ (cible.closest('[data-lue]'));
            if (b) {
                window.UserData.marquerLue(b.dataset.lue, b.getAttribute('aria-pressed') !== 'true');
                peindreUn(p);
                /** @type {HTMLElement} */ (zone.querySelector(`[data-lue="${b.dataset.lue}"]`)).focus();
            } else if (cible.closest('#pcSuivre')) {
                const oui = suivi() !== p.id;
                window.UserData.suivreParcours(oui ? p.id : '');
                peindreUn(p);
                /** @type {HTMLElement} */ (document.getElementById('pcSuivre')).focus();
                MH.toast(oui ? 'La prochaine étape est sur ton accueil' : 'Retiré de ton accueil');
            }
        });
        couvs = await P.couvertures(p.id);
        if (Object.keys(couvs).length) peindreUn(p);
    }

    async function demarrer() {
        zone.innerHTML = '<div class="pc-attente skeleton" aria-hidden="true"></div>';
        try {
            const [tous, favs] = await Promise.all([P.lire(), window.API.me.favorites().catch(() => []), window.UserData.ready()]);
            favoris = favs.filter((f) => MH.cachees?.visible(f) ?? true);
            const p = tous.find((x) => x.id === id);
            if (p) ouvrirUn(p); else peindreTous(tous);
        } catch (e) { MH.poserEtatErreur(zone, e, { onRetry: demarrer }); }
    }

    document.addEventListener('DOMContentLoaded', async () => {
        MH.initPage('catalogue');
        P = window.MHParcours;
        await (window.API?.ready || Promise.resolve());
        if (!window.API.isLoggedIn()) { zone.innerHTML = MH.guestNotice(); return; }
        demarrer();
    });
})();
