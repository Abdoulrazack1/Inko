// sources-mihon.js — les extensions Mihon, sur la page Sources (SRC-13)
//
// Mihon et Komikku tirent leurs sources de dépôts que la personne ajoute. Ici
// aussi : le hub installe une fois le moteur qui sait lire ces extensions, puis
// on colle l'adresse d'un dépôt et on choisit (extensions-mihon.js).
(function () {
    'use strict';
    const $ = (id) => document.getElementById(id);
    const texteErreur = (e) => (e && e.data && e.data.error) || MH.messageErreur(e, { onRetry: null }).titre;
    const mo = (n) => Math.round(n / 1048576);
    const EN_COURS = ['telechargement', 'extraction', 'demarrage'];
    let suivi = null;

    // ── La carte du moteur ──────────────────────────────────
    async function peindre() {
        clearTimeout(suivi);
        let m;
        try { m = await API.sources.moteurMihon(); }
        catch (e) { $('mihonDetail').textContent = texteErreur(e); $('mihonActions').innerHTML = ''; bouton('Réessayer', peindre); return; }
        const barre = $('mihonAvance'), telecharge = m.phase === 'telechargement';
        barre.hidden = !EN_COURS.includes(m.phase);
        if (telecharge) barre.value = m.taille ? m.recu / m.taille : 0; else barre.removeAttribute('value');
        $('mihonActions').innerHTML = '';
        const dire = (t) => { if ($('mihonDetail').textContent !== t) $('mihonDetail').textContent = t; };
        if (EN_COURS.includes(m.phase)) {
            dire(telecharge ? `Téléchargement : ${mo(m.recu)} Mo sur ${mo(m.taille)}` : m.phase === 'extraction' ? 'Installation…' : 'Démarrage. La première fois, compte une minute.');
            bouton('Annuler', () => agir('arreter'), 'btn-ghost');
            suivi = setTimeout(async () => { await peindre(); }, 1200);
            etat.attendait = true;
            return;
        }
        if (m.phase === 'pret') {
            const s = (await API.sources.serveurs().catch(() => [])).find((x) => x.interne);
            dire(s && s.sources ? `${s.sources} source${s.sources > 1 ? 's' : ''} dans ton catalogue.` : 'Prêt. Ajoute un dépôt, puis choisis tes extensions.');
            bouton('Parcourir les extensions', () => ouvrir(m.serveur));
            bouton('Gérer', () => gerer(m), 'btn-ghost');
            // Le moteur vient de finir de s'installer sous les yeux : la suite s'ouvre.
            if (etat.attendait) { etat.attendait = false; window.MHSources?.rendre(); if (etat.demande) { etat.demande = false; ouvrir(m.serveur); } }
            return;
        }
        etat.attendait = false;
        if (!m.possible) { dire('Ce hub ne peut pas faire tourner les extensions lui-même. Connecte un serveur Suwayomi dans « Mes serveurs », plus bas : ses extensions se gèrent ensuite d’ici.'); return; }
        if (m.phase === 'erreur') { dire(m.erreur); bouton('Réessayer', installer); return; }
        if (m.phase === 'arrete') { dire('À l’arrêt. Ses sources ne sont pas dans le catalogue.'); bouton('Relancer', () => agir('installer')); return; }
        dire(`Les mêmes sources que Mihon et Komikku, à partir des dépôts que tu ajoutes. Un moteur libre, Suwayomi, s’installe d’abord sur ton PC : ${mo(m.taille)} Mo à télécharger.`);
        bouton('Installer', installer);
    }
    const etat = { attendait: false, demande: false };
    function bouton(libelle, clic, classe = 'btn-primary') {
        const b = document.createElement('button');
        b.type = 'button'; b.className = `btn ${classe} btn-sm`; b.textContent = libelle;
        b.addEventListener('click', clic);
        $('mihonActions').appendChild(b);
    }
    async function agir(action) {
        $('mihonActions').querySelectorAll('button').forEach((b) => { b.disabled = true; });
        try { await API.sources.moteurMihonAction(action); } catch (e) { MH.toastErreur(e); }
        await peindre();
        if (action !== 'installer') window.MHSources?.rendre();
    }
    const installer = () => { etat.demande = true; return agir('installer'); };

    function gerer(m) {
        const corps = document.createElement('div');
        corps.className = 'mihon-gerer';
        corps.innerHTML = MH.html`
            <button type="button" class="btn btn-secondary" data-g="sources">Choisir les sources visibles</button>
            <button type="button" class="btn btn-secondary" data-g="arreter">Arrêter le moteur</button>
            <button type="button" class="btn btn-secondary" data-g="retirer">Retirer le moteur</button>
            <p class="serveur-aide">Suwayomi ${m.version}. Le moteur s’arrête tout seul quand tu quittes Inko.</p>`;
        const f = MH.feuille({ titre: 'Extensions Mihon', hauteur: 'rapide', contenu: corps });
        const puis = (g, faire) => corps.querySelector(`[data-g="${g}"]`).addEventListener('click', () => { f.fermer(); setTimeout(faire, 240); });
        puis('sources', () => window.MHServeurs.choisirSources(m.serveur).catch((e) => MH.toastErreur(e)));
        puis('arreter', () => agir('arreter'));
        puis('retirer', async () => {
            const ok = await MH.confirm('Retirer le moteur ?', { message: 'Ses sources quittent le catalogue et la place est rendue. Tes séries restent dans ta bibliothèque, et se rouvriront si tu le réinstalles.', danger: true, okText: 'Retirer' });
            if (ok) agir('retirer');
        });
    }

    // La feuille des extensions ne se télécharge qu'au premier clic.
    async function ouvrir(id) {
        try { await MH.charger('assets/js/extensions-mihon.js'); } catch (e) { MH.toastErreur(e); return; }
        await window.MHExtensionsMihon.ouvrir(id, () => { if (!$('mihon').hidden) peindre(); });
    }

    window.MHMihon = { ouvrir };
    document.addEventListener('DOMContentLoaded', async () => {
        await (window.API?.ready || Promise.resolve());
        // Le téléphone sans PC ne peut pas faire tourner ce moteur.
        if (API.user?.role !== 'admin' || !$('mihon') || (window.INKO_AUTONOME && !window.INKO_HUB)) return;
        $('mihon').hidden = $('btnPlusSources').hidden = false;
        $('btnPlusSources').addEventListener('click', () => { $('mihon').scrollIntoView({ block: 'center' }); $('mihon').focus({ preventScroll: true }); });
        peindre();
    });
})();
