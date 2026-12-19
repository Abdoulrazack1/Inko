// liste.js — Page publique d'une liste partagée (audit AMEL-36)
// ------------------------------------------------------------
// `lists.is_public` existait, la route `/api/lists/:id` aussi, mais aucune page
// ne la consommait : « Partager » copiait un lien vers le PROFIL du
// propriétaire, où la liste n'est qu'une entrée parmi d'autres — et le lien
// n'ouvrait rien du tout si le profil était privé.
//
// Cette page est l'adresse de la liste elle-même. Elle n'exige aucun compte :
// c'est tout l'intérêt d'un partage, et le serveur applique déjà les règles
// (liste non publique ou profil privé → 404, sans distinguer les deux, pour ne
// pas révéler qu'une liste privée existe).
(function () {
    'use strict';

    document.addEventListener('DOMContentLoaded', async () => {
        MH.initPage('collections');
        const wrap = document.getElementById('plWrap');
        const id = new URLSearchParams(location.search).get('id');
        if (!id) return etat(wrap, 'Lien incomplet — il manque l’identifiant de la liste.');

        let liste;
        try {
            // PAGE-18 : par l'API, pour que la session dise si on la suit déjà.
            liste = await API.listes.lire(id);
        } catch (e) {
            if (e.status !== 404) {
                if (!e.status) { e.network = true; e.message = ''; }   // `fetch` n'a pas abouti
                MH.poserEtatErreur(wrap, e, { niveau: 1, onRetry: () => location.reload() });
                return;
            }
            return etat(wrap,
                // Message volontairement identique pour « inexistante » et
                // « privée » : dire « cette liste est privée » confirmerait son
                // existence à quelqu'un qui n'a pas à le savoir.
                'Cette liste n’existe pas ou n’est pas partagée publiquement.');
        }

        document.getElementById('pageTitle')
            ? (document.getElementById('pageTitle').textContent = `Inko — ${liste.name}`)
            : (document.title = `Inko — ${liste.name}`);

        const items = liste.items || [];
        wrap.innerHTML = `
            <div class="pl-head">
                <div class="pl-kind">Liste partagée</div>
                <h1 class="pl-name">${MH.esc(liste.name)}</h1>
                ${liste.description ? `<p class="pl-desc">${MH.esc(liste.description)}</p>` : ''}
                <div class="pl-meta">
                    ${items.length} titre${items.length > 1 ? 's' : ''}
                    ${liste.owner ? ` · par <a href="u.html?u=${encodeURIComponent(liste.owner)}">${MH.esc(liste.owner)}</a>` : ''}
                    <span id="plAbonnes">${abonnes(liste.abonnes)}</span>
                </div>
                <div class="pl-actions">
                    ${items.length && API.isLoggedIn() ? '<button type="button" class="btn btn-secondary btn-sm" id="plCopier">Copier chez moi</button>' : ''}
                    <button type="button" class="btn btn-secondary btn-sm" id="plQr">Montrer le QR</button>
                    ${API.isLoggedIn() && !liste.aMoi ? `<button type="button" class="btn ${liste.suivie ? 'btn-secondary' : 'btn-primary'} btn-sm" id="plSuivre" aria-pressed="${liste.suivie ? 'true' : 'false'}">${liste.suivie ? 'Ne plus suivre' : 'Suivre'}</button>
                    <button type="button" class="btn btn-ghost btn-sm" id="plSignaler">Signaler</button>` : ''}
                </div>
            </div>
            ${items.length
        ? `<div class="pl-grid">${items.map(carte).join('')}</div>`
        : `<div class="pl-state">Cette liste est encore vide.</div>`}`;
        // SOC-03 : depuis la page publique aussi, pour passer la liste à
        // quelqu'un à côté sans rien lui envoyer.
        document.getElementById('plQr')?.addEventListener('click', async () => {
            try {
                if (!MH.partagerLien) await MH.charger('assets/js/partage-qr.js');
                await MH.partagerLien({ titre: 'Partager la liste', url: location.href, texte: liste.name });
            } catch (err) { MH.toastErreur(err); }
        });
        // PAGE-18 : suivre range la liste dans « Listes suivies » de ses collections.
        document.getElementById('plSuivre')?.addEventListener('click', async (e) => {
            const b = e.currentTarget;
            const suivre = b.getAttribute('aria-pressed') !== 'true';
            b.disabled = true;
            try {
                await (suivre ? API.listes.suivre(liste.id) : API.listes.nePlusSuivre(liste.id));
                liste.abonnes = Math.max(0, (liste.abonnes || 0) + (suivre ? 1 : -1));
                b.setAttribute('aria-pressed', String(suivre));
                b.textContent = suivre ? 'Ne plus suivre' : 'Suivre';
                b.classList.toggle('btn-primary', !suivre);
                b.classList.toggle('btn-secondary', suivre);
                document.getElementById('plAbonnes').textContent = abonnes(liste.abonnes);
                MH.toast?.(suivre ? 'Liste suivie : retrouve-la dans tes collections' : 'Tu ne suis plus cette liste');
            } catch (err) { MH.toastErreur(err); }
            b.disabled = false;
        });
        document.getElementById('plSignaler')?.addEventListener('click', async (e) => {
            const b = e.currentTarget;
            const raison = await MH.prompt('Pourquoi signaler cette liste ? Un administrateur du hub la regardera.', {
                title: 'Signaler la liste', placeholder: 'Contenu choquant, spam…', okText: 'Signaler',
            });
            if (raison === null || raison === undefined) return;
            b.disabled = true;
            try {
                const r = await API.listes.signaler(liste.id, String(raison).trim().slice(0, 255));
                b.textContent = 'Signalée';
                MH.toast?.(r && r.deja ? 'Tu l’avais déjà signalée : c’est noté' : 'Merci, la liste est signalée');
            } catch (err) { b.disabled = false; MH.toastErreur(err); }
        });
        document.getElementById('plCopier')?.addEventListener('click', async (e) => {
            const b = e.currentTarget;
            b.disabled = true;
            try {
                await API.me.copierListes([liste.id], liste.name);
                b.textContent = 'Copiée dans tes listes';
            } catch (err) { b.disabled = false; MH.toastErreur(err); }
        });
    });

    const abonnes = (n) => (n > 0 ? ` · ${n} abonné${n > 1 ? 's' : ''}` : '');

    function carte(m) {
        // La couverture a son propre conteneur, comme toutes les autres
        // cartes de l'application. Ce n'est pas une habitude : le repli
        // `aspect-ratio` pour Android 8 pose `height: 0; padding-top: …`
        // sur l'élément qui porte le ratio, et positionne son enfant
        // `> img` par-dessus. Posé sur l'IMAGE elle-même, il lui donne
        // une boîte de contenu haute de zéro — la couverture disparaît.
        return `<a class="pl-card" href="serie.html?id=${encodeURIComponent(m.id)}&source=${encodeURIComponent(m.source || '')}">
            <span class="pl-card-cover">
                <img src="${MH.cover(m.cover, MH.placeholderCover(m.id))}" alt="" loading="lazy">
            </span>
            <span class="pl-card-titre">${MH.esc(m.title || m.id)}</span>
        </a>`;
    }

    /**
     * Un état de cette page porte quand même son titre.
     *
     * Mesuré dans le navigateur : sur les trois chemins qui n'aboutissent
     * pas — lien incomplet, liste introuvable, serveur muet — la page
     * n'avait AUCUN `h1`. Ses seuls titres étaient les trois colonnes du
     * pied de page. Pour qui navigue par titre, la page n'existait pas ;
     * pour un moteur ou un aperçu de lien partagé, elle était anonyme.
     *
     * C'est la page la plus susceptible d'être ouverte par quelqu'un qui
     * ne connaît pas Inko : elle arrive par un lien partagé, sans compte.
     * Le titre lui dit au moins ce qu'elle était censée être.
     */
    function etat(wrap, message) {
        wrap.innerHTML = `<h1 class="pl-name pl-name--etat">Liste partagée</h1>
        <div class="pl-state">${MH.esc(message)}
            <div style="margin-top:16px"><a class="btn btn-secondary btn-sm" href="accueil.html">Aller à l’accueil</a></div>
        </div>`;
    }
})();
