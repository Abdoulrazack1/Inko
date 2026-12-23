// vitrine.js — mon profil public, vu de l'intérieur (UXD-115)
//
// Chargé par u.js pour la personne à qui le profil appartient : choisir les
// séries qu'elle met en vitrine, et décider ce que les autres voient, sur la
// page même où cela se voit.
(function () {
    'use strict';
    const EN_VITRINE = 12;   // le serveur ne montre que les douze premières
    const PAR_LOT = 60;

    /** Les réglages, dans l'ordre de la page. `non` : fermé tant qu'on ne l'a pas ouvert. */
    const REGLAGES = [
        { cle: 'showPins', section: 'pins', nom: 'Séries en vitrine' },
        { cle: 'showLists', section: 'lists', nom: 'Listes publiques' },
        { cle: 'showStats', section: 'stats', nom: 'Chiffres et succès' },
        { cle: 'showLibrary', section: 'library', nom: 'Toute ma bibliothèque' },
        { cle: 'privateProfile', nom: 'Profil privé', aide: 'Les autres ne voient que ton pseudo.' },
    ];

    function panneau(p) {
        const prive = !!p.private;
        const ligne = (r) => {
            const oui = r.section ? !!p.sections?.[r.section] : prive;
            return MH.html`<label class="vt-ligne${r.section && prive ? ' est-eteinte' : ''}"><span>${r.nom}${r.aide ? MH.html`<small>${r.aide}</small>` : ''}</span><input type="checkbox" class="bascule" role="switch" data-cle="${r.cle}"${MH.brut((oui ? ' checked' : '') + (r.section && prive ? ' disabled' : ''))}></label>`;
        };
        return MH.html`<aside class="vt-regles" aria-labelledby="vtRegles"><h2 id="vtRegles">Ce que les autres voient</h2>${REGLAGES.map(ligne)}
            <a class="vt-lien" href="profil.html">Mon profil</a></aside>`;
    }

    /** Une vitrine vide invite à la remplir, avec les couvertures qu'on a déjà. */
    const vide = () => MH.html`<section class="vt-vide affiche" aria-labelledby="vtTitre">
        <div class="vt-texte"><h2 id="vtTitre">Montre ce que tu aimes</h2>
            <p>Choisis tes séries préférées : elles ouvrent ton profil, et restent en tête de ta bibliothèque.</p>
            <button type="button" class="btn btn-primary" data-vitrine>Choisir mes séries</button></div>
        <div class="eventail" aria-hidden="true"></div></section>`;

    const porteListes = () => MH.html`<section class="up-part"><h2>Listes publiques</h2>
        <a class="chemin vt-porte" href="collections.html"><span class="chemin-ico" aria-hidden="true">${MH.brut(MH.icon('folder', 22))}</span>
            <span class="chemin-texte"><b>Partager une liste</b><small>Rends une de tes listes publique : elle apparaîtra ici.</small></span></a></section>`;

    const plier = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const cleDe = (m) => window.UserData.pinKey(m.mangaId, m.source);

    /**
     * Choisir les séries de la vitrine. L'ordre des touches est celui du profil.
     * @returns {Promise<any[]|null>} les séries choisies, ou null si on a renoncé
     */
    async function choisir() {
        const [series] = await Promise.all([window.API.me.favorites(), window.UserData.ready()]);
        const connues = new Map((series || []).map((m) => [cleDe(m), m]));
        const avant = window.UserData.all().pins || [];
        // Une épingle dont la série n'est plus en bibliothèque ne se voit nulle part.
        const choix = avant.filter((k) => connues.has(k));
        const rangees = [...connues.values()].sort((a, b) => (choix.includes(cleDe(b)) ? 1 : 0) - (choix.includes(cleDe(a)) ? 1 : 0));

        return new Promise((rendre) => {
            let rendu = null;
            const { boite, fermer } = MH.fenetre(MH.html`<div class="mh-modal vt-choix" role="dialog" aria-modal="true" aria-labelledby="vtChoixTitre">
                <header><h2 id="vtChoixTitre" class="mh-modal-title">Choisir mes séries</h2><p id="vtCompte" role="status"></p></header>
                ${rangees.length > 12 ? MH.html`<input type="search" class="champ" id="vtChercher" placeholder="Chercher dans ma bibliothèque" aria-label="Chercher dans ma bibliothèque">` : ''}
                <ul class="vt-grille"></ul>
                <footer class="mh-modal-actions"><button type="button" class="btn btn-ghost" data-non>Annuler</button><button type="button" class="btn btn-primary" data-oui>Enregistrer</button></footer>
            </div>`, { surFermeture: () => rendre(rendu) });
            const grille = boite.querySelector('.vt-grille'), compte = boite.querySelector('#vtCompte');
            let mot = '';

            const compter = () => {
                compte.textContent = !choix.length ? 'Touche les couvertures dans l’ordre où tu veux les montrer.'
                    : choix.length <= EN_VITRINE ? `${choix.length} série${choix.length > 1 ? 's' : ''} en vitrine`
                        : `${choix.length} choisies : les ${EN_VITRINE} premières ouvrent ton profil.`;
                grille.querySelectorAll('button').forEach((b) => {
                    const rang = choix.indexOf(b.dataset.serie) + 1;
                    b.setAttribute('aria-pressed', String(rang > 0));
                    b.querySelector('.vt-rang').textContent = rang ? String(rang) : '';
                });
            };
            const peindre = () => {
                const vues = rangees.filter((m) => !mot || plier(m.title).includes(mot));
                grille.innerHTML = MH.html`${vues.slice(0, PAR_LOT).map((m) => MH.html`<li><button type="button" class="vt-serie" data-serie="${cleDe(m)}">
                    <span class="vt-couv">${MH.brut(MH.isAdultManga?.(m) ? '' : MH.html`<img src="${MH.brut(MH.cover(m.cover, m.coverThumb, MH.placeholderCover(m.mangaId)))}" alt="" loading="lazy" decoding="async" data-repli="${MH.placeholderCover(m.mangaId)}">`.toString())}<span class="vt-rang" aria-hidden="true"></span></span>
                    <span class="vt-nom">${m.title}</span></button></li>`)}${vues.length > PAR_LOT ? MH.html`<li class="vt-reste">Cherche un titre pour voir les autres.</li>` : ''}${vues.length ? '' : MH.html`<li class="vt-reste">Aucune série à ce nom.</li>`}`.toString();
                compter();
            };
            grille.addEventListener('click', (e) => {
                const b = e.target.closest('[data-serie]');
                if (!b) return;
                const i = choix.indexOf(b.dataset.serie);
                if (i >= 0) choix.splice(i, 1); else choix.push(b.dataset.serie);
                compter();
            });
            boite.querySelector('#vtChercher')?.addEventListener('input', (e) => { mot = plier(e.target.value.trim()); peindre(); });
            boite.querySelector('[data-non]').addEventListener('click', () => fermer());
            boite.querySelector('[data-oui]').addEventListener('click', () => {
                window.UserData.setPins(choix);
                rendu = choix.map((k) => connues.get(k));
                fermer();
            });
            peindre();
        });
    }

    /**
     * @param {HTMLElement} zone  le profil peint par u.js
     * @param {any} p             le profil reçu du serveur
     * @param {(p: any, focus: string) => void} repeindre
     */
    function brancher(zone, p, repeindre) {
        const videici = zone.querySelector('.vt-vide');
        if (videici) {
            window.API.me.favorites().then((series) => {
                if (!(series || []).length) {
                    videici.querySelector('p').textContent = 'Ajoute d’abord des séries à ta bibliothèque : tu choisiras ici celles que tu montres.';
                    const b = videici.querySelector('[data-vitrine]');
                    b.outerHTML = MH.html`<a class="btn btn-primary" href="catalogue.html">Parcourir le catalogue</a>`.toString();
                }
                MH.eventail?.(videici, series, 1);
            }).catch((e) => MH.err?.('vitrine.js', e));
        }
        zone.querySelectorAll('[data-vitrine]').forEach((b) => b.addEventListener('click', async () => {
            let series;
            try { series = await choisir(); } catch (e) { MH.toastErreur(e); return; }
            if (!series) return;
            repeindre({ ...p, pins: series.slice(0, EN_VITRINE).map((m) => ({ mangaId: m.mangaId, source: m.source, title: m.title, cover: m.cover })) }, '[data-vitrine]');
            MH.toast(series.length ? 'Ta vitrine est à jour' : 'Ta vitrine est vide');
        }));
        zone.querySelectorAll('.vt-regles [data-cle]').forEach((c) => c.addEventListener('change', async () => {
            const oui = c.checked;
            zone.querySelectorAll('.vt-regles [data-cle]').forEach((x) => { x.disabled = true; });
            try {
                const actuels = (await window.API.me.settings())?.privacy || {};
                await window.API.me.saveSettings({ privacy: { ...actuels, [c.dataset.cle]: oui } });
                // La page montre aussitôt l'effet : elle se relit au serveur.
                repeindre(await window.API.users.profile(p.username), `[data-cle="${c.dataset.cle}"]`);
            } catch (e) {
                MH.toastErreur(e);
                repeindre(p, `[data-cle="${c.dataset.cle}"]`);
            }
        }));
    }

    window.MHVitrine = { panneau, vide, porteListes, brancher, choisir };
})();
