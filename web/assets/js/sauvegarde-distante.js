// ============================================================
// sauvegarde-distante.js — la carte « Copie sur un autre serveur » (FEA-05, SAU-04)
// ------------------------------------------------------------
// Paramètres, administrateur seulement : le serveur refuse les autres comptes
// et la carte reste alors masquée.
// ============================================================
(function () {
    'use strict';
    const $ = (id) => document.getElementById(id);

    function phraseEtat(e) {
        if (!e.active) return 'Aucun serveur réglé.';
        if (!e.dernier) return 'Réglé. Aucune copie depuis le démarrage d’Inko.';
        return e.dernier.ok ? 'Dernière copie : ' + new Date(e.dernier.le).toLocaleString(MH.locale ? MH.locale() : 'fr-FR')
            : 'La dernière copie a échoué : ' + e.dernier.erreur;
    }

    let type = 'webdav';
    /** Un seul formulaire : les champs et les mots suivent l'endroit choisi. */
    function choisir(voulu) {
        type = voulu === 's3' ? 's3' : 'webdav';
        document.querySelectorAll('#distForm [data-dist]').forEach((x) => { x.hidden = x.dataset.dist !== type; });
        document.querySelectorAll('#distType button').forEach((b) => {
            b.classList.toggle('active', b.dataset.val === type);
            b.setAttribute('aria-pressed', String(b.dataset.val === type));
        });
        $('distUrl').placeholder = $('distUrl').getAttribute('data-exemple-' + type) || '';
        $('distCompartiment').required = $('distCompte').required = type === 's3';
    }

    function montrer(e) {
        choisir(e.type);
        $('distEtat').textContent = phraseEtat(e);
        $('distUrl').value = e.url || '';
        $('distCompte').value = e.utilisateur || '';
        $('distCompartiment').value = e.compartiment || '';
        $('distDossier').value = e.dossier || '';
        $('distRegion').value = e.region || '';
        $('distPasse').value = $('distPhrase').value = '';
        $('distPasse').placeholder = $('distPhrase').placeholder = e.active ? 'Inchangé si vide' : '';
        document.querySelectorAll('#distForm input, #distForm button').forEach((x) => { x.disabled = !!e.parEnv; });
        $('distActions').hidden = !e.active;
        $('distOublier').hidden = !!e.parEnv;
    }

    async function pendant(bouton, f) {
        bouton.disabled = true;
        try { await f(); } catch (err) { MH.toast(err.message || 'Action impossible.', 6000); }
        finally { bouton.disabled = false; }
    }

    async function monter() {
        const carte = $('distanteCard');
        if (!carte || !API.me.distante) return;
        try { montrer(await API.me.distante()); } catch (e) { return; }
        carte.style.display = '';

        $('distType').addEventListener('click', (ev) => {
            const b = ev.target.closest('button');
            if (!b || b.dataset.val === type) return;
            choisir(b.dataset.val);
            // L'adresse et le compte d'un service ne valent rien chez l'autre.
            for (const id of ['distUrl', 'distCompte', 'distPasse']) $(id).value = '';
        });
        $('distForm').addEventListener('submit', (ev) => {
            ev.preventDefault();
            pendant($('distEnregistrer'), async () => {
                const s3 = type === 's3' ? { compartiment: $('distCompartiment').value, dossier: $('distDossier').value, region: $('distRegion').value } : {};
                montrer(await API.me.distanteRegler({ type, url: $('distUrl').value, utilisateur: $('distCompte').value,
                    motDePasse: $('distPasse').value, phrase: $('distPhrase').value, ...s3 }));
                MH.toast('Réglage enregistré. Essaie une copie pour le vérifier.');
            });
        });
        $('distCopier').addEventListener('click', (ev) => pendant(ev.currentTarget, async () => {
            $('distEtat').textContent = 'Copie en cours…';
            montrer(await API.me.distanteCopier());
        }));
        $('distRecuperer').addEventListener('click', (ev) => pendant(ev.currentTarget, async () => {
            await API.me.distanteRecuperer();
            MH.toast('Sauvegarde récupérée : elle est dans « Sauvegardes automatiques ».', 6000);
            window.MH._renderBackups?.();
        }));
        $('distOublier').addEventListener('click', (ev) => pendant(ev.currentTarget, async () => {
            const ok = await MH.confirm('Arrêter les copies distantes ?', { okText: 'Arrêter',
                message: 'L’adresse et les identifiants sont effacés d’Inko. Les copies déjà envoyées restent sur l’autre serveur.' });
            if (ok) montrer(await API.me.distanteOublier());
        }));
    }

    window.MH = window.MH || {};
    window.MH.sauvegardeDistante = { monter, phraseEtat };
})();
