// sources-romans.js — les romans et les livres, sur la page Sources (SRC-14)
//
// Deux cartes : les extensions de romans de LNReader, que le hub fait tourner
// lui-même, et des bibliothèques en ligne gratuites (OPDS) à ajouter d'un clic.
// Dans l'app, les extensions tournent sur le téléphone, PC ou non (romans-telephone.js).
(function () {
    'use strict';
    const $ = (id) => document.getElementById(id);
    const T = window.INKO_ROMANS;   // dans l'app : les extensions du téléphone
    const texteErreur = (e) => (e && e.data && e.data.error) || MH.messageErreur(e, { onRetry: null }).titre;

    function bouton(libelle, clic) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'btn btn-primary btn-sm'; b.textContent = libelle;
        b.addEventListener('click', clic);
        $('romansActions').replaceChildren(b);
    }
    async function peindre() {
        try {
            const { installees: n } = await API.sources.romans();
            $('romansDetail').textContent = n ? `${n} extension${n > 1 ? 's' : ''} dans ton catalogue.`
                : T ? 'Des romans et light novels en 17 langues, dont le français. Sur ce téléphone, sans PC.'
                    : 'Des romans et light novels en 17 langues, dont le français. Rien d’autre à installer sur ton PC.';
            bouton('Parcourir les extensions de romans', ouvrir);
        } catch (e) { $('romansDetail').textContent = texteErreur(e); bouton('Réessayer', peindre); }
    }
    // La feuille ne se télécharge qu'au premier clic.
    async function ouvrir() {
        try { await MH.charger('assets/js/extensions-romans.js'); } catch (e) { MH.toastErreur(e); return; }
        window.MHExtensionsRomans.ouvrir(peindre);
    }

    // ── Les bibliothèques en ligne ──────────────────────────
    // Du domaine public ou libres, sans compte. Chacune devient un serveur OPDS
    // comme les autres : elle se renomme et se retire dans « Mes serveurs ».
    const BIBLIOTHEQUES = [
        { nom: 'Ebooks libres et gratuits', url: 'https://www.ebooksgratuits.com/opds/', detail: 'Environ 3 000 livres en français, relus par des bénévoles.' },
        { nom: 'Gallica (EPUB)', url: 'https://gallica.bnf.fr/opds', detail: 'Les livres numériques de la Bibliothèque nationale de France.' },
    ];
    const adresse = (u) => String(u).replace(/\/+$/, '').toLowerCase();
    async function peindreBibliotheques() {
        let la;
        try { la = new Set((await API.sources.serveurs()).map((s) => adresse(s.url))); }
        catch (e) { MH.poserEtatErreur($('bibliothequesEtat'), e, { onRetry: peindreBibliotheques }); return; }
        $('bibliothequesEtat').innerHTML = '';
        $('bibliothequesListe').innerHTML = MH.html`${BIBLIOTHEQUES.map((b, i) => MH.html`<li>
            <div class="mihon-meta"><strong>${b.nom}</strong><small>${b.detail}</small></div>
            ${la.has(adresse(b.url)) ? MH.html`<span class="mihon-etat">Ajoutée</span>` : MH.html`<button type="button" class="btn btn-secondary btn-sm" data-biblio="${i}" aria-label="Ajouter ${b.nom}">Ajouter</button>`}
        </li>`)}`;
    }
    async function ajouterBibliotheque(e) {
        const b = e.target.closest('[data-biblio]');
        if (!b || b.disabled) return;
        const { nom, url } = BIBLIOTHEQUES[Number(b.dataset.biblio)];
        b.disabled = true; b.textContent = 'Connexion…';
        try {
            await API.sources.serveurAjouter({ type: 'opds', nom, url });
            MH.toast(`« ${nom} » est dans ton catalogue`);
            window.MHSources?.rendre();
            window.MHServeurs?.recharger();
            await peindreBibliotheques();
        } catch (er) { MH.toastErreur(er); b.disabled = false; b.textContent = 'Ajouter'; }
    }

    document.addEventListener('DOMContentLoaded', async () => {
        await (window.API?.ready || Promise.resolve());
        if (!$('romans')) return;
        if (T) { $('romans').hidden = false; peindre(); return; }
        if (API.user?.role !== 'admin' || window.INKO_AUTONOME) return;
        $('bibliotheques').hidden = false;
        $('bibliothequesListe').addEventListener('click', ajouterBibliotheque);
        peindreBibliotheques();
        $('romans').hidden = false;
        peindre();
    });
})();
