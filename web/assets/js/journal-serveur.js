// journal-serveur.js — la carte « Journal du serveur » (HUB-05)
//
// Le hub écrit son journal depuis longtemps ; personne ne pouvait le lire sans
// ouvrir le fichier. L'export est fait pour être joint à un signalement : il
// ne garde rien qui désigne quelqu'un.
(function () {
    'use strict';
    const NIVEAUX = { erreur: 'Erreur', avert: 'Avertissement', info: 'Information', debug: 'Détail' };
    const MAX = 500;
    let lignes = [];

    /** Retire d'un texte compte Windows ou Linux, e-mail, adresse IP, paramètres d'URL. */
    function nettoyer(texte) {
        return String(texte)
            // Avant les e-mails : « compte:passe@hote » en aurait l'air.
            .replace(/(https?:\/\/)[^\s/"'<>]+@/gi, '$1')
            .replace(/([\\/](?:Users|home|Utilisateurs)[\\/]+)[^\\/\r\n:"'<>|]+/gi, '$1…')
            .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '(e-mail)')
            .replace(/(https?:\/\/[^\s?"'<>]+)\?[^\s"'<>]*/gi, '$1?…')
            .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, '(adresse IP)');
    }
    /** Liste BLANCHE : un champ ajouté demain au journal ne partira pas tout seul. */
    function anonymiser(l) {
        const out = {};
        for (const k of ['t', 'niveau', 'rid', 'methode', 'route', 'statut', 'ms', 'code']) if (l[k] !== undefined) out[k] = l[k];
        for (const k of ['message', 'pile']) if (l[k]) out[k] = nettoyer(l[k]);
        return out;
    }
    function filtrer(liste, recherche) {
        const q = String(recherche || '').trim().toLowerCase();
        if (!q) return liste;
        return liste.filter((l) => [l.message, l.route, l.rid, l.code, l.statut].some((v) => String(v ?? '').toLowerCase().includes(q)));
    }

    const $ = (id) => document.getElementById(id);
    function ligneHtml(l) {
        const quand = new Date(l.t), quoi = [l.methode, l.route, l.statut].filter(Boolean).join(' ');
        const heure = isNaN(+quand) ? '' : quand.toLocaleString(MH.locale ? MH.locale() : 'fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
        return MH.html`<li class="js-ligne js-${l.niveau in NIVEAUX ? l.niveau : 'info'}">
            <span class="js-tete"><strong>${MH.t(NIVEAUX[l.niveau] || 'Information')}</strong> <time datetime="${l.t || ''}">${heure}</time></span>
            ${MH.brut(l.message ? MH.html`<span class="js-message">${l.message}</span>` : '')}
            <span class="js-quoi">${quoi}${l.ms !== undefined ? ` · ${l.ms} ms` : ''}${l.rid ? ` · ${l.rid}` : ''}</span></li>`;
    }
    function peindre() {
        const vues = filtrer(lignes, $('jsRecherche').value);
        $('jsListe').innerHTML = vues.map(ligneHtml).join('');
        $('jsVide').hidden = !!vues.length;
        $('jsExporter').disabled = !vues.length;
    }
    async function charger() {
        $('jsListe').setAttribute('aria-busy', 'true');
        try {
            lignes = (await API.journalHub({ n: MAX, niveau: $('jsNiveau').value })).lignes || [];
            $('jsErreur').innerHTML = '';
            peindre();
        } catch (e) {
            lignes = []; peindre();
            $('jsVide').hidden = true;
            MH.poserEtatErreur('jsErreur', e, { densite: 'compact', onRetry: () => charger() });
        }
        $('jsListe').removeAttribute('aria-busy');
    }
    function exporter() {
        const contenu = filtrer(lignes, $('jsRecherche').value).map((l) => JSON.stringify(anonymiser(l))).join('\n') + '\n';
        window.MHExports.enregistrerFichier(`inko-journal-${new Date().toISOString().slice(0, 10)}.jsonl`, contenu, 'application/x-ndjson');
    }

    function monter() {
        const carte = $('journalServeurCard');
        if (!carte || API.user?.role !== 'admin') return;
        carte.hidden = false;
        if (carte.dataset.pret) return;
        carte.dataset.pret = '1';
        // Rien n'est demandé au serveur tant qu'on n'ouvre pas le journal.
        $('jsDetails').addEventListener('toggle', () => { if ($('jsDetails').open) charger(); });
        $('jsNiveau').addEventListener('change', charger);
        $('jsActualiser').addEventListener('click', charger);
        $('jsRecherche').addEventListener('input', peindre);
        $('jsExporter').addEventListener('click', exporter);
    }

    window.MH = window.MH || {};
    window.MH.journalServeur = { monter, anonymiser, filtrer };
})();
