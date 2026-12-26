// liste.js — Page publique d'une liste partagée (audit AMEL-36)
// ------------------------------------------------------------
// L'adresse de la liste elle-même, ouverte sans compte : c'est tout l'intérêt
// d'un partage. Le serveur applique déjà les règles (liste non publique ou
// profil privé → 404, sans distinguer les deux, pour ne pas révéler qu'une
// liste privée existe). Même présentation que sa propre liste (UXD-75).
(function () {
    'use strict';
    const q = (id) => /** @type {HTMLButtonElement} */ (document.getElementById(id));
    let liste = null;

    document.addEventListener('DOMContentLoaded', async () => {
        MH.initPage('collections');
        const wrap = q('plWrap');
        const id = new URLSearchParams(location.search).get('id');
        if (!id) return etat(wrap, 'Lien incomplet — il manque l’identifiant de la liste.');
        // Arrivée par un lien : la session s'ouvre à peine. Sans l'attendre, le
        // serveur répond comme à un inconnu, sans « Suivre » ni « Copier chez moi ».
        await (API.ready || Promise.resolve());
        try {
            // PAGE-18 : par l'API, pour que la session dise si on la suit déjà.
            liste = await API.listes.lire(id);
        } catch (e) {
            if (e.status !== 404) {
                if (!e.status && !e.data) { e.network = true; e.message = ''; }   // `fetch` n'a pas abouti
                MH.poserEtatErreur(wrap, e, { niveau: 1, onRetry: () => location.reload() });
                return;
            }
            return etat(wrap,
                // Message volontairement identique pour « inexistante » et
                // « privée » : dire « cette liste est privée » confirmerait son
                // existence à quelqu'un qui n'a pas à le savoir.
                'Cette liste n’existe pas ou n’est pas partagée publiquement.');
        }
        document.title = `Inko — ${liste.name}`;
        peindre(wrap);
    });

    const abonnes = (n) => (n > 0 ? ` · ${n} abonné${n > 1 ? 's' : ''}` : '');

    function peindre(wrap) {
        const items = liste.items || [], connecte = API.isLoggedIn(), autre = connecte && !liste.aMoi;
        wrap.innerHTML = MH.html`<div class="affiche cd-affiche"><div class="cd-texte">
            <h1 class="cd-title">${liste.name}</h1>
            ${liste.description ? MH.html`<p class="cd-desc">${liste.description}</p>` : ''}
            <p class="cd-faits"><span>${window.MHListe.compte(items.length)}</span>${!liste.owner ? '' : liste.distante ? MH.html` · par ${liste.owner}` : MH.html` · par <a href="u.html?u=${encodeURIComponent(liste.owner)}">${liste.owner}</a>`}<span id="plAbonnes">${abonnes(liste.abonnes)}</span></p>
            ${liste.copieDu ? MH.html`<p class="cd-faits" role="status">Le PC qui la partage ne répond pas. Voici ta copie du ${MH.date(liste.copieDu)}.</p>` : ''}
            <div class="cd-actions">
                ${autre ? MH.html`<button type="button" class="btn ${liste.suivie ? 'btn-ghost' : 'btn-primary'}" id="plSuivre" aria-pressed="${liste.suivie ? 'true' : 'false'}">${liste.suivie ? 'Ne plus suivre' : 'Suivre'}</button>` : ''}
                ${liste.aMoi ? MH.html`<a class="btn btn-primary" href="collection-detail.html?id=${encodeURIComponent(liste.id)}">Ouvrir dans mes listes</a>` : ''}
                ${items.length && autre ? MH.html`<button type="button" class="btn btn-ghost" id="plCopier">Copier chez moi</button>` : ''}
                ${autre && !liste.distante ? MH.html`<button type="button" class="df-plus" id="plPlus" aria-haspopup="menu" aria-label="Autres actions sur la liste">${MH.brut(MH.icon('points', 20))}</button>` : MH.html`<button type="button" class="btn btn-ghost" id="plQr">Partager</button>`}
            </div></div><div class="eventail" aria-hidden="true"></div></div>
            ${items.length ? MH.html`<ul class="cd-series-grid">${items.map((m) => window.MHListe.carte(m))}</ul>` : MH.html`<div id="plVide"></div>`}`.toString();
        MH.eventail(wrap.querySelector('.cd-affiche'), items, 1);
        if (!items.length) MH.poserEtatVide('plVide', { signe: ['束', 170], titre: 'Cette liste est encore vide' });
        q('plQr')?.addEventListener('click', partager);
        q('plSuivre')?.addEventListener('click', suivre);
        q('plCopier')?.addEventListener('click', copier);
        q('plPlus')?.addEventListener('click', async (e) => {
            const b = /** @type {HTMLElement} */ (e.currentTarget), r = b.getBoundingClientRect();
            try { if (!MH.menuContexte) await MH.charger('assets/js/menu-contexte.js'); } catch (err) { MH.toastErreur(err); return; }
            MH.menuContexte({ x: r.right, y: r.bottom, declencheur: b, titre: liste.name, entrees: [{ ico: 'envoi', libelle: 'Partager', act: partager }, null, { ico: 'alerte', libelle: 'Signaler', act: signaler }] });
        });
    }

    // SOC-03 : depuis la page publique aussi, pour passer la liste à quelqu'un
    // à côté sans rien lui envoyer.
    async function partager() {
        try {
            if (!MH.partagerLien) await MH.charger('assets/js/partage-qr.js');
            await MH.partagerLien({ titre: 'Partager la liste', url: liste.distante ? liste.id : API.lien(), texte: liste.name });
        } catch (err) { MH.toastErreur(err); }
    }

    // PAGE-18 : suivre range la liste dans « Listes suivies » de ses listes.
    async function suivre() {
        const b = q('plSuivre'), oui = b.getAttribute('aria-pressed') !== 'true';
        b.disabled = true;
        try {
            await (oui ? API.listes.suivre(liste.id) : API.listes.nePlusSuivre(liste.id));
            liste.abonnes = Math.max(0, (liste.abonnes || 0) + (oui ? 1 : -1));
            b.setAttribute('aria-pressed', String(oui));
            b.textContent = oui ? 'Ne plus suivre' : 'Suivre';
            b.classList.toggle('btn-primary', !oui);
            b.classList.toggle('btn-ghost', oui);
            q('plAbonnes').textContent = abonnes(liste.abonnes);
            MH.toast?.(oui ? 'Liste suivie : retrouve-la dans « Mes listes »' : 'Tu ne suis plus cette liste');
        } catch (err) { MH.toastErreur(err); }
        b.disabled = false;
    }

    async function signaler() {
        const raison = await MH.prompt('Pourquoi signaler cette liste ? Un administrateur du hub la regardera.', {
            title: 'Signaler la liste', placeholder: 'Contenu choquant, spam…', okText: 'Signaler',
        });
        if (raison === null || raison === undefined) return;
        try {
            const r = await API.listes.signaler(liste.id, String(raison).trim().slice(0, 255));
            MH.toast?.(r && r.deja ? 'Tu l’avais déjà signalée : c’est noté' : 'Merci, la liste est signalée');
        } catch (err) { MH.toastErreur(err); }
    }

    async function copier() {
        const b = q('plCopier');
        b.disabled = true;
        try {
            await API.me.copierListes([liste.id], liste.name);
            b.textContent = 'Copiée dans tes listes';
        } catch (err) { b.disabled = false; MH.toastErreur(err); }
    }

    // Un état de cette page porte son titre : elle s'ouvre par un lien
    // partagé, souvent chez quelqu'un qui ne connaît pas Inko.
    function etat(wrap, message) {
        MH.poserEtatVide(wrap, { signe: ['迷', 285], titre: message, niveau: 1, actions: [{ libelle: 'Aller à l’accueil', href: 'accueil.html' }] });
    }
})();
