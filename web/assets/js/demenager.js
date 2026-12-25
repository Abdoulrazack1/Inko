// ============================================================
// demenager.js — changer d'appareil ou de hub, pas à pas (SAU-07)
// ------------------------------------------------------------
// Départ : inventaire du compte, fichier à emporter (chiffré si on veut),
// consignes pour l'autre appareil. Arrivée : on choisit le fichier, on voit
// ce qu'il contient, on importe (fusion, rien n'est effacé), puis on compare,
// catégorie par catégorie, ce que le fichier portait et ce que le compte
// contient désormais. Les sources absentes d'ici sont signalées.
// ============================================================
(function () {
    'use strict';
    const $ = (id) => document.getElementById(id);

    // Ce qu'une personne reconnaît ; le reste se range dans « Autres données ».
    const LIBELLES = [
        ['favorites', 'Séries suivies'],
        ['read_chapters', 'Chapitres lus'],
        ['progress', 'Séries en cours de lecture'],
        ['bookmarks', 'Signets'],
        ['ratings', 'Notes et avis'],
        ['reading_notes', 'Notes de lecture'],
        ['lists', 'Listes'],
        ['list_items', 'Séries dans les listes'],
        ['progress_history', 'Historique de lecture'],
        ['user_settings', 'Réglages'],
    ];
    const CONNUES = new Set(LIBELLES.map(l => l[0]));
    // Données propres à un appareil ou à une session : elles ne voyagent pas.
    const LOCALES = new Set(['sessions', 'devices', 'device_push_tokens', 'push_subscriptions', 'api_tokens', 'pair_codes', 'password_resets', 'progress_devices', 'notifications', 'events']);

    function regrouper(compte) {
        const lignes = [];
        let autres = 0;
        for (const [t, lib] of LIBELLES) if (compte[t] != null) lignes.push({ cle: t, lib, n: Number(compte[t]) || 0 });
        for (const [t, n] of Object.entries(compte)) if (!CONNUES.has(t) && !LOCALES.has(t)) autres += Number(n) || 0;
        if (autres) lignes.push({ cle: '_autres', lib: 'Autres données', n: autres });
        return lignes;
    }

    /** Le bilan d'un fichier : celui qu'il porte, sinon recompté depuis ses tables. */
    function bilanDuFichier(d) {
        if (d && d.bilan && typeof d.bilan === 'object') return d.bilan;
        if (d && d.tables && typeof d.tables === 'object') {
            return Object.fromEntries(Object.entries(d.tables).map(([t, l]) => [t, Array.isArray(l) ? l.length : 0]));
        }
        // Fichier d'une version antérieure, sans `tables`.
        const b = {};
        if (Array.isArray(d?.favorites)) b.favorites = d.favorites.length;
        if (Array.isArray(d?.readChapters)) b.read_chapters = d.readChapters.length;
        if (Array.isArray(d?.progress)) b.progress = d.progress.length;
        if (Array.isArray(d?.ratings)) b.ratings = d.ratings.length;
        if (Array.isArray(d?.lists)) b.lists = d.lists.length;
        if (Array.isArray(d?.listItems)) b.list_items = d.listItems.length;
        return b;
    }
    const sourcesDuFichier = (d) => Array.isArray(d?.sources) ? d.sources
        : [...new Set((d?.tables?.favorites || d?.favorites || []).map(f => f && f.source).filter(Boolean))].sort();

    const nombre = (n) => Number(n).toLocaleString(window.MH?.locale ? MH.locale() : 'fr-FR');

    function peindreBilan(ul, compte) {
        ul.replaceChildren();
        const lignes = regrouper(compte);
        if (!lignes.some(l => l.n)) {
            const li = document.createElement('li');
            li.className = 'dm-attente';
            li.textContent = 'Ce compte est vide pour l’instant.';
            ul.append(li); return lignes;
        }
        for (const l of lignes) {
            if (!l.n) continue;
            const li = document.createElement('li');
            const n = document.createElement('strong'); n.textContent = nombre(l.n);
            li.append(n, ' ', l.lib);
            ul.append(li);
        }
        return lignes;
    }

    function erreur(e) {
        const p = $('dmErreur');
        const msg = !e ? '' : typeof e === 'string' ? e
            : e.network ? 'Le hub ne répond pas. Vérifie qu’il est allumé.'
            : (e.data && e.data.error) || e.message || 'Une erreur est survenue.';
        p.textContent = msg;
        p.hidden = !msg;
    }

    function montrer(id) {
        for (const s of document.querySelectorAll('.dm-etape')) s.hidden = s.id !== id;
        scrollTo({ top: 0, behavior: 'instant' });
        $(id).querySelector('h2[tabindex]')?.focus({ preventScroll: true });
    }

    // ── Départ ──
    let fichiersImportes = 0;
    async function partir() {
        erreur(null);
        montrer('dmDepart');
        $('dmTelecharger').disabled = true;
        try {
            const b = await API.me.bilanDemenagement();
            fichiersImportes = Number(b.fichiersImportes) || 0;
            peindreBilan($('dmBilanDepart'), b.tables || {});
            $('dmTelecharger').disabled = false;
        } catch (e) {
            $('dmBilanDepart').replaceChildren();
            erreur(e);
        }
    }

    function telecharger(nom, contenu) {
        const url = URL.createObjectURL(new Blob([contenu], { type: 'application/json' }));
        const a = document.createElement('a');
        a.href = url; a.download = nom;
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
    }

    async function creerFichier() {
        erreur(null);
        const bouton = $('dmTelecharger');
        bouton.disabled = true;
        try {
            const chiffrer = $('dmChiffrer').checked;
            let phrase = null;
            if (chiffrer) {
                phrase = await MH.sauvegardeChiffree.demanderPhrase({ titre: 'Protéger le fichier', confirmer: true });
                if (!phrase) return;
            }
            const data = await API.me.exportData();
            const jour = new Date().toISOString().slice(0, 10);
            const nom = `inko-demenagement-${jour}${chiffrer ? '-chiffre' : ''}.json`;
            telecharger(nom, JSON.stringify(chiffrer ? await MH.sauvegardeChiffree.chiffrer(data, phrase) : data));
            $('dmNomFichier').textContent = `Fichier téléchargé : ${nom}` + (chiffrer ? ' (il faudra ta phrase de passe là-bas)' : '');
            const note = $('dmNoteFichiers');
            note.hidden = !fichiersImportes;
            note.textContent = fichiersImportes
                ? `Les ${nombre(fichiersImportes)} fichiers que tu as importés toi-même (EPUB, CBZ, PDF) ne sont pas dans ce fichier : copie leur dossier à part. Paramètres › Où sont mes données indique où il est.`
                : '';
            montrer('dmLaBas');
        } catch (e) { erreur(e); }
        finally { bouton.disabled = false; }
    }

    // ── Arrivée ──
    let donnees = null;
    function arriver() { erreur(null); donnees = null; apercu(false); montrer('dmArrivee'); }
    /** Le contenu du fichier prend la place du dépôt, et « Importer » arrive avec lui. */
    function apercu(oui) { $('dmApercu').hidden = $('dmImporter').hidden = !oui; $('dmChoisir').classList.toggle('dm-depot--autre', oui); }

    async function lireFichier(depose) {
        const f = depose || ($('dmFichier').files && $('dmFichier').files[0]);
        if (!f) return;
        erreur(null);
        apercu(false);
        try {
            let d;
            try { d = JSON.parse(await f.text()); } catch (e) { erreur('Ce fichier n’est pas un fichier Inko.'); return; }
            if (MH.sauvegardeChiffree.estChiffree(d)) {
                const phrase = await MH.sauvegardeChiffree.demanderPhrase({ titre: 'Ouvrir le fichier protégé', confirmer: false });
                if (phrase === null) return;
                d = await MH.sauvegardeChiffree.dechiffrer(d, phrase);
            }
            if (d?.donnees) { erreur('Cette copie vient d’un téléphone. Relie ce téléphone à ton PC : tout y passera.'); return; }
            if (!d || (!d.tables && !d.favorites && !d.library && !d.progress)) { erreur('Ce fichier n’est pas un fichier Inko.'); return; }
            donnees = d;
            const quand = MH.date(d.exportedAt, 'longue');
            $('dmApercuTitre').textContent = (d.user && d.user.username ? `Compte « ${d.user.username} »` : 'Fichier Inko')
                + (quand ? `, créé le ${quand}` : '') + '. Il contient :';
            peindreBilan($('dmBilanFichier'), bilanDuFichier(d));
            apercu(true);
            $('dmImporter').focus();
        } catch (e) { erreur(e); }
        finally { $('dmFichier').value = ''; }
    }

    async function importer() {
        if (!donnees) return;
        erreur(null);
        const bouton = $('dmImporter');
        bouton.disabled = true;
        try {
            const r = await API.me.importData(donnees);
            const [b, sources] = await Promise.all([
                API.me.bilanDemenagement(),
                API.sources.list().catch(() => null),
            ]);
            verifier(bilanDuFichier(donnees), b, sources, r);
        } catch (e) { erreur(e); }
        finally { bouton.disabled = false; }
    }

    function verifier(attendu, b, sources, rendu) {
        const ici = Object.fromEntries(regrouper(b.tables || {}).map(l => [l.cle, l.n]));
        const tbody = $('dmVerifLignes');
        tbody.replaceChildren();
        let manques = 0;
        for (const l of regrouper(attendu)) {
            if (!l.n) continue;
            const n = ici[l.cle] || 0;
            const ok = n >= l.n;
            if (!ok) manques++;
            const tr = document.createElement('tr');
            if (!ok) tr.className = 'dm-manque';
            const th = document.createElement('th'); th.scope = 'row'; th.textContent = l.lib;
            const a = document.createElement('td'); a.textContent = nombre(l.n);
            const c = document.createElement('td'); c.textContent = nombre(n);
            const e = document.createElement('td'); e.textContent = ok ? 'Arrivé' : `${nombre(l.n - n)} manquant${l.n - n > 1 ? 's' : ''}`;
            tr.append(th, a, c, e);
            tbody.append(tr);
        }
        const ecartees = window.MH?.resumeIgnores ? MH.resumeIgnores((rendu && rendu.imported) || {}) : '';
        $('dmVerdict').textContent = manques
            ? `Presque tout est arrivé, mais ${manques} catégorie${manques > 1 ? 's sont' : ' est'} incomplète${manques > 1 ? 's' : ''}.` + (ecartees ? ` Écartés : ${ecartees}.` : '') + ' Tu peux relancer l’import : rien ne sera compté deux fois.'
            : 'Tout est arrivé.' + (rendu && rendu.sauvegarde ? ' L’état d’avant l’import est sauvegardé.' : '');
        $('dmVerifAffiche').classList.toggle('dm-manques', manques > 0);

        const installees = new Set((sources || []).map(s => s && s.id).filter(Boolean));
        const absentes = sources ? sourcesDuFichier(donnees).filter(id => !installees.has(id) && id !== 'local') : [];
        const ul = $('dmSourcesListe');
        ul.replaceChildren();
        for (const id of absentes) { const li = document.createElement('li'); li.textContent = id; ul.append(li); }
        $('dmSources').hidden = !absentes.length;

        const nf = Number(donnees?.fichiersImportes?.length ?? donnees?.fichiersImportes) || 0;
        $('dmNoteFichiersArrivee').hidden = !nf;
        $('dmNoteFichiersArrivee').textContent = nf ? `Le fichier mentionne ${nombre(nf)} fichiers importés à la main (EPUB, CBZ, PDF) : ils ne voyagent pas avec lui. Recopie-les ou importe-les de nouveau.` : '';
        montrer('dmVerif');
    }

    async function init() {
        document.querySelectorAll('[data-icone]').forEach((s) => { s.innerHTML = window.MH.icon(/** @type {HTMLElement} */ (s).dataset.icone, 22); });
        await (window.API?.ready || Promise.resolve());   // arrivée directe : la session s'ouvre à peine
        if (typeof API === 'undefined' || !API.isLoggedIn()) {
            erreur('Connecte-toi d’abord : le déménagement emporte les données de ton compte.');
            $('dmChoix').hidden = true;
            return;
        }
        $('dmPartir').addEventListener('click', partir);
        $('dmArriver').addEventListener('click', arriver);
        $('dmTelecharger').addEventListener('click', creerFichier);
        $('dmChoisir').addEventListener('click', () => $('dmFichier').click());
        $('dmFichier').addEventListener('change', () => lireFichier());
        const depot = $('dmChoisir');
        const survol = (oui) => depot.classList.toggle('dm-depot--survol', oui);
        depot.addEventListener('dragover', (e) => { e.preventDefault(); survol(true); });
        depot.addEventListener('dragleave', () => survol(false));
        depot.addEventListener('drop', (e) => { e.preventDefault(); survol(false); lireFichier(e.dataTransfer?.files?.[0]); });
        $('dmImporter').addEventListener('click', importer);
        for (const b of document.querySelectorAll('[data-retour]')) {
            b.addEventListener('click', () => { erreur(null); montrer('dmChoix'); $('dmPartir').focus(); });
        }
        const sens = new URLSearchParams(location.search).get('sens');
        if (sens === 'arrivee') arriver();
        else if (sens === 'depart') partir();
    }

    // Pour les tests : les fonctions pures.
    window.MHDemenager = { regrouper, bilanDuFichier, sourcesDuFichier };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
