// koreader-reglage.js — la carte « KOReader » des Paramètres, sur téléphone (MOB-35)
// Chargée par parametres-telephone.js. Le travail est dans koreader-seul.js.
(function () {
    'use strict';
    const MH = window.MH, S = window.InkoKoreaderSeul;
    const carte = document.getElementById('cardKoreader');
    if (!carte || !S) return;

    function peindre() {
        const e = S.etat();
        carte.innerHTML = MH.html`<h2>KOReader</h2>
            <div class="sub">Un livre à la fois sur ta liseuse et dans « Mes fichiers » : chacun reprend là où l’autre s’est arrêté.</div>
            <div class="set-row"><div>
                <div class="set-row-label">${e ? e.nom : 'Aucun compte'}</div>
                <div class="set-row-desc">${!e ? 'Avec le même compte de synchronisation que ta liseuse.' : e.refuse ? 'Le serveur refuse ce mot de passe. Reconnecte-toi.' : `Synchronisé avec ${e.hote}`}</div>
            </div><button type="button" class="btn btn-secondary btn-sm">${!e ? 'Se connecter' : e.refuse ? 'Se reconnecter' : 'Se déconnecter'}</button></div>`;
        carte.querySelector('button').addEventListener('click', e && !e.refuse ? quitter : ouvrir);
        carte.hidden = false;
    }
    function quitter() {
        S.retirer();
        peindre();
        MH.toast('Ce téléphone ne se synchronise plus avec KOReader');
    }

    async function ouvrir() {
        try { await MH.charger('assets/js/feuille.js'); } catch (e) { MH.toastErreur(e); return; }
        const avant = S.etat(), form = document.createElement('form');
        form.className = 'dist-form';
        form.noValidate = true;
        form.innerHTML = MH.html`
            <label for="koNom">Nom</label>
            <input class="set-input" id="koNom" name="nom" autocomplete="username" autocapitalize="off" spellcheck="false" value="${avant?.nom || ''}">
            <label for="koPasse">Mot de passe</label>
            <input class="set-input" id="koPasse" name="motDePasse" type="password" autocomplete="current-password">
            <label for="koServeur">Serveur</label>
            <input class="set-input" id="koServeur" name="serveur" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" value="${avant?.serveur || S.SERVEUR}">
            <p class="set-row-desc">Dans KOReader : Outils, Synchronisation de la progression. Avec Inko sur un PC, mets son adresse suivie de /api/koreader et le jeton de ta liseuse.</p>
            <p class="champ-erreur" role="alert"></p>
            <button type="submit" hidden tabindex="-1" aria-hidden="true"></button>`;
        const err = form.querySelector('.champ-erreur');
        let f = null, enCours = false;
        async function valider(creer) {
            if (enCours) return;
            enCours = true;
            err.textContent = '';
            const pied = [...document.querySelectorAll('.mh-feuille-pied button')];
            pied.forEach((b) => { /** @type {HTMLButtonElement} */ (b).disabled = true; });
            try {
                const e = await S.connecter({ nom: form.nom.value, motDePasse: form.motDePasse.value, serveur: form.serveur.value, creer });
                f.fermer();
                peindre();
                MH.toast(`Connecté à ${e.hote}. Ouvre un livre de « Mes fichiers » pour reprendre ta page.`, 5000);
            } catch (e) { err.textContent = e.expose ? e.message : 'La connexion a échoué.'; }
            finally { enCours = false; pied.forEach((b) => { /** @type {HTMLButtonElement} */ (b).disabled = false; }); }
        }
        form.addEventListener('submit', (e) => { e.preventDefault(); valider(false); });
        f = MH.feuille({ titre: 'Compte KOReader', hauteur: 'filtres', contenu: form, actions: [
            { libelle: 'Créer un compte', onClick: () => valider(true) },
            { libelle: 'Se connecter', principal: true, onClick: () => valider(false) },
        ] });
    }
    peindre();
})();
