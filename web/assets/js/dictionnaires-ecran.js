// dictionnaires-ecran.js — la feuille « Dictionnaires hors ligne » (ROM-03, LEC-17)
// ------------------------------------------------------------
// Ajouter, retirer, et décider si un simple toucher définit un mot. Chargée
// quand on l'ouvre : lire un mot n'en a pas besoin, et la page des livres
// importés, sans global.js, ne saurait pas l'afficher.
(function () {
    'use strict';
    const MH = window.MH, D = MH.dictionnaires, { LANGUES, D_ASIE } = D;

    function taille(o) { return o > 1048576 ? (o / 1048576).toFixed(1).replace('.', ',') + ' Mo' : Math.max(1, Math.round(o / 1024)) + ' Ko'; }

    function ouvrir(/** @type {any} */ { langue } = {}) {
        const corps = document.createElement('div');
        corps.className = 'dico-gestion';
        const options = Object.entries(LANGUES).map(([k, v]) => MH.html`<option value="${k}"${k === (langue || '') ? MH.brut(' selected') : ''}>${v}</option>`);
        corps.innerHTML = MH.html`
            <p class="dico-note">Une archive .zip au format Yomitan (japonais, coréen, chinois) ou StarDict (KOReader, GoldenDict). Ils restent sur cet appareil et servent sans réseau.</p>
            <ul class="dico-liste" id="dicoListe"></ul>
            <label class="dico-toucher" id="dicoToucherLigne" hidden><span>Toucher un mot pour le définir<small>Sur un mot du texte, un toucher ou un clic ouvre son sens.</small></span><input type="checkbox" class="bascule" role="switch" id="dicoToucher"></label>
            <div class="dico-ajout">
                <label>Langue des mots <select id="dicoLangue" class="champ">${options}</select></label>
                <button type="button" class="btn btn-secondary btn-sm" id="dicoFichier">Ajouter depuis un fichier…</button>
                <input type="file" id="dicoInput" multiple hidden accept=".zip,.gz,.tgz,.ifo,.idx,.dict,.dz">
            </div>
            <form class="dico-adresse" id="dicoAdresse"${window.INKO_AUTONOME && !window.INKO_HUB ? MH.brut(' hidden') : ''}>
                <label for="dicoLien">Ou l’adresse d’une archive .zip</label>
                <div><input type="url" id="dicoLien" class="champ" placeholder="https://…/dictionnaire.zip" autocomplete="off" required>
                <button class="btn btn-secondary btn-sm">Télécharger</button></div>
            </form>
            <p class="dico-etat" id="dicoEtat" role="status"></p>`;
        const $ = (s) => corps.querySelector(s);
        const etat = (t) => { $('#dicoEtat').textContent = t; };
        const peindre = async () => {
            let dicos = [];
            try { dicos = await D.liste(); } catch (e) { etat('Les dictionnaires ne peuvent pas être gardés dans ce navigateur.'); return; }
            $('#dicoListe').innerHTML = dicos.length
                ? MH.html`${dicos.map(d => MH.html`<li><span><strong>${d.nom}</strong> · ${d.mots.toLocaleString('fr-FR')} mots · ${LANGUES[d.langue] || 'Autre'} · ${taille(d.octets || 0)}</span><button type="button" class="btn btn-ghost btn-sm" data-retirer="${d.id}">Retirer</button></li>`)}`
                : MH.html`<li class="dico-vide">Aucun dictionnaire sur cet appareil.</li>`;
            $('#dicoToucherLigne').hidden = !dicos.length;
            $('#dicoToucher').checked = window.Storage?.getPref?.('dico_toucher') === '1';
        };
        const recevoir = async (fichiers) => {
            if (!fichiers.length) return;
            etat('Lecture du dictionnaire…');
            try {
                const d = await D.ajouter(fichiers, $('#dicoLangue').value, (fait, total) => { if (total > 1) etat(`Lecture du dictionnaire… ${Math.round((fait / total) * 100)} %`); });
                etat(`« ${d.nom} » ajouté : ${d.mots.toLocaleString('fr-FR')} mots.`);
                // Sans espaces entre les mots, choisir le bon à la main est un travail : le toucher s'en charge.
                if (D_ASIE.includes(d.langue) && window.Storage?.getPref?.('dico_toucher') === undefined) window.Storage?.setPref?.('dico_toucher', '1');
            } catch (e) { etat(e.network ? 'Réseau indisponible.' : (e.data && e.data.error) || e.message || 'Ajout impossible.'); }
            peindre();
        };
        $('#dicoToucher').addEventListener('change', (e) => window.Storage?.setPref?.('dico_toucher', e.target.checked ? '1' : '0'));
        $('#dicoFichier').addEventListener('click', () => $('#dicoInput').click());
        $('#dicoInput').addEventListener('change', (e) => { const f = [...e.target.files]; e.target.value = ''; recevoir(f); });
        $('#dicoAdresse').addEventListener('submit', async (e) => {
            e.preventDefault();
            const adresse = $('#dicoLien').value.trim();
            etat('Téléchargement…');
            try { const f = await window.API.local.depuisAdresse(adresse); $('#dicoLien').value = ''; recevoir([f]); }
            catch (err) { etat(err.network ? 'Réseau indisponible.' : (err.data && err.data.error) || err.message || 'Téléchargement impossible.'); }
        });
        $('#dicoListe').addEventListener('click', async (e) => {
            const b = e.target.closest('[data-retirer]');
            if (!b) return;
            try { await D.retirer(b.dataset.retirer); etat('Dictionnaire retiré.'); } catch (err) { etat(err.message); }
            peindre();
        });
        peindre();
        return MH.feuille({ titre: 'Dictionnaires hors ligne', hauteur: 'edition', contenu: corps,
            actions: [{ libelle: 'Fermer', principal: true, onClick: (f) => f.fermer() }] });
    }

    window.MHDictionnairesEcran = { ouvrir };
})();
