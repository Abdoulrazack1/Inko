// mise-a-jour.js — nouvelle version de l’application installée : vérifier, annoncer, installer
//
// Sorti de global.js (ARC-01) : chargé par `MH.charger` quand on s'en sert,
// pas par les 24 pages. Remplace la porte d'entrée du même nom.
(function () {
    'use strict';
    const MH = window.MH, esc = MH.esc;

    /* ── Mises à jour de l'app (releases GitHub publiées par l'admin) ── */
    const UPDATE_EXE = 'https://github.com/Abdoulrazack1/Inko/releases/latest/download/Inko-Setup.exe';
    const UPDATE_PORTABLE = 'https://github.com/Abdoulrazack1/Inko/releases/latest/download/Inko-Portable.zip';
    function cmpVer(a, b) {
        // « 2.10.0-essai.2 » : l'essai n° 2 passe après le n° 1, et avant la 2.10.0.
        const [na, ea] = String(a || '0').replace(/^v/, '').split('-'), [nb, eb] = String(b || '0').replace(/^v/, '').split('-');
        const pa = na.split('.'), pb = nb.split('.');
        for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
            const d = (parseInt(pa[i], 10) || 0) - (parseInt(pb[i], 10) || 0);
            if (d) return d;
        }
        if (!ea || !eb) return (ea ? 0 : 1) - (eb ? 0 : 1);
        return (parseInt(ea.replace(/\D/g, ''), 10) || 0) - (parseInt(eb.replace(/\D/g, ''), 10) || 0);
    }

    /* PLT-08 : les versions d'essai, pour qui les demande. Le choix reste sur
     * cet appareil : c'est l'application installée ici qui change, pas le compte. */
    const CLE_ESSAIS = 'inko_maj_essais', TAG_ESSAI = /^v\d+\.\d+\.\d+(-essai\.\d+)?$/;
    function essais(v) {
        try {
            if (v !== undefined) { localStorage.setItem(CLE_ESSAIS, v ? '1' : '0'); localStorage.removeItem(CLE_MAJ); }
            return localStorage.getItem(CLE_ESSAIS) === '1';
        } catch (e) { return false; }
    }
    /* ── Le résultat de la dernière interrogation de GitHub ──────
     *
     * Sans mémoire, chaque CHARGEMENT DE PAGE consommait un appel à l'API
     * GitHub. Le quota anonyme est de soixante par heure et par ADRESSE IP —
     * partagé, donc, avec tout ce qui interroge GitHub depuis le même réseau.
     * Une session de lecture soutenue l'épuisait, et l'app cessait alors de
     * voir les nouvelles versions.
     *
     * Six heures : assez pour qu'une journée de navigation coûte quatre
     * appels au lieu de deux cents, assez peu pour qu'une version publiée le
     * matin soit vue le jour même.
     */
    const CLE_MAJ = 'inko_maj_cache';
    const MAJ_TTL = 6 * 3600 * 1000;
    function lireCacheMaj() {
        try {
            const c = JSON.parse(localStorage.getItem(CLE_MAJ) || 'null');
            if (c && typeof c.latest === 'string' && typeof c.at === 'number') return c;
        } catch (e) { /* stockage refusé ou illisible */ }
        return null;
    }

    /**
     * DSK-02 : les notes d'une release GitHub (Markdown) en quelques lignes
     * lisibles dans une fenêtre de confirmation : titres, puces et emphase
     * retirés, liens réduits à leur texte, au plus huit lignes.
     */
    function resumerNotes(corps) {
        return String(corps || '').split(/\r?\n/)
            .filter(l => !/^\s{0,3}#{1,6}\s/.test(l))   // les titres de section ne sont pas des changements
            .map(l => l.replace(/^\s{0,3}([-*+]\s+|\d+[.)]\s+|>\s?)/, '')
                .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
                .replace(/[*_`]{1,3}([^*_`]+)[*_`]{1,3}/g, '$1')
                // Les balises, sans regex : « <scr<b>ipt> » en laisserait une derrière
                // elle. Un « < » seul (« Android < 8 ») garde son texte.
                .split('<').map((m, i) => (i ? m.slice(m.indexOf('>') + 1) : m)).join('').replace(/>/g, '')
                .trim())
            .filter(l => l && !/^[-=*_]{3,}$/.test(l) && !/^full changelog/i.test(l))
            .slice(0, 8)
            .map(l => (l.length > 140 ? l.slice(0, 139) + '…' : l));
    }
    window.MH._resumerNotes = resumerNotes;

    window.MH.appUpdates = {
        exeUrl: UPDATE_EXE,
        essais, comparer: cmpVer,
        /* → { current, latest, hasUpdate, echec, deCache }
         *
         * `echec` porte la RAISON quand la vérification n'a pas abouti, et
         * c'est le point de tout ceci.
         *
         * Avant, un échec rendait `hasUpdate: false` — indiscernable d'un
         * « tu es à jour ». La page Paramètres affichait donc « Tu as la
         * dernière version ✓ » alors que GitHub n'avait pas répondu du tout.
         * Une vérification qui n'a pas eu lieu ne doit pas s'annoncer comme
         * rassurante ; c'est une affirmation qu'on n'a pas les moyens de
         * faire.
         *
         * `current` reste nul en développement (pas d'`APP_VERSION`, posé par
         * le lanceur Tauri) : là il n'y a rien à vérifier, et ce n'est pas un
         * échec.
         */
        async check({ forcer = false } = {}) {
            const h = await window.API.health();
            if (!h.version) return { current: null, latest: null, hasUpdate: false, echec: null };

            const verdict = (latest, echec, deCache, notes) => ({
                current: h.version, latest: latest || null,
                hasUpdate: !!latest && cmpVer(latest, h.version) > 0, essai: /-essai/.test(latest || ''),
                echec: echec || null, deCache: !!deCache, portable: h.portable === true, paquet: h.majParPaquet === true,
                notes: Array.isArray(notes) ? notes : [],
            });

            const cache = lireCacheMaj();
            if (!forcer && cache && Date.now() - cache.at < MAJ_TTL) return verdict(cache.latest, null, true, cache.notes);

            // CNF-08 : GitHub verrait l'adresse de l'appareil.
            if (window.MH?.modeStrict?.()) return verdict(cache ? cache.latest : '', 'Mode strict : vérification directe auprès de GitHub désactivée', !!cache);
            let reponse;
            const avecEssais = essais();
            try {
                const ctrl = new AbortController();
                const t = setTimeout(() => ctrl.abort(), 12000);
                // « latest » ne désigne jamais une version d'essai : il faut lire la liste.
                reponse = await fetch('https://api.github.com/repos/Abdoulrazack1/Inko/releases' + (avecEssais ? '?per_page=30' : '/latest'),
                    { headers: { Accept: 'application/vnd.github+json' }, signal: ctrl.signal });
                clearTimeout(t);
            } catch (e) {
                window.MH?.err?.('appUpdates.check', e);
                // Un relevé périmé vaut mieux que rien : il dit au moins ce
                // qui existait il y a quelques heures. Mais il est marqué.
                if (cache) return verdict(cache.latest, 'GitHub injoignable — relevé daté', true);
                return verdict('', 'GitHub injoignable');
            }

            // Le quota épuisé répond 403 avec un corps explicite. Le lire comme
            // « pas de nouvelle version » était l'erreur : c'est « je n'ai pas
            // pu regarder ».
            if (reponse.status === 403 || reponse.status === 429) {
                const reste = reponse.headers.get('x-ratelimit-remaining');
                const quota = reste === '0';
                const raison = quota
                    ? 'Quota GitHub épuisé — nouvelle tentative dans une heure'
                    : 'GitHub a refusé la requête (' + reponse.status + ')';
                if (cache) return verdict(cache.latest, raison + ' — relevé daté', true);
                return verdict('', raison);
            }
            if (!reponse.ok) {
                if (cache) return verdict(cache.latest, 'GitHub a répondu ' + reponse.status + ' — relevé daté', true);
                return verdict('', 'GitHub a répondu ' + reponse.status);
            }

            let latest = '', notes = [];
            try {
                let j = await reponse.json();
                if (avecEssais) j = (Array.isArray(j) ? j : []).filter((x) => !x.draft && TAG_ESSAI.test(x.tag_name || '')).sort((a, b) => cmpVer(b.tag_name, a.tag_name))[0] || {};
                latest = (j.tag_name || '').replace(/^v/, '');
                notes = resumerNotes(j.body);
            } catch (e) { window.MH?.err?.('appUpdates.check', e); }
            if (!latest) {
                if (cache) return verdict(cache.latest, 'Réponse GitHub inattendue — relevé daté', true);
                return verdict('', 'Réponse GitHub inattendue');
            }

            try { localStorage.setItem(CLE_MAJ, JSON.stringify({ latest, notes, at: Date.now() })); }
            catch (e) { /* stockage refusé : on vérifiera à nouveau, sans plus */ }
            return verdict(latest, null, false, notes);
        },
        download() { window.open(UPDATE_EXE, '_blank'); },
        // Télécharge ET installe directement (app desktop) : le backend récupère
        // l'installeur et le lance ; NSIS ferme Inko, met à jour, relance.
        // Repli navigateur si l'endpoint n'est pas dispo (hors app installée).
        /** DSK-02 : la version d'avant, réinstallée après confirmation. */
        async revenir() {
            const base = (window.API?.base || '/api') + '/app/';
            const lire = async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Réponse inattendue du serveur.'); return j; };
            try {
                const p = await fetch(base + 'version-precedente', { credentials: 'include' }).then(lire);
                if (!p.version) { MH.toast('Aucune version antérieure n’est publiée.'); return false; }
                const ok = await MH.confirm('Revenir à la version précédente ?', {
                    title: 'Inko v' + p.version,
                    message: 'Ta base est sauvegardée d’abord, puis Inko se ferme et rouvre en v' + p.version
                        + '. Ta bibliothèque et ta progression restent en place ; les réglages propres à la version actuelle peuvent disparaître de l’écran.',
                    okText: 'Réinstaller la v' + p.version,
                });
                if (!ok) return false;
                await fetch(base + 'update', { method: 'POST', credentials: 'include',
                    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ precedente: true }) }).then(lire);
                // Ne pas proposer aussitôt la version qu'on vient de quitter.
                const derniere = lireCacheMaj();
                try { if (derniere) localStorage.setItem('inko_upd_dismissed', derniere.latest); } catch (e) { /* stockage refusé */ }
                MH.toast('Téléchargement de la v' + p.version + '… Inko va redémarrer.', 6000);
                return true;
            } catch (e) { MH.toast(e.message || 'Retour à la version précédente impossible.', 6000); return false; }
        },
        async install(info) {
            // DSK-02 : on installait sans dire CE QUI change. Les notes de la
            // release (déjà reçues avec le numéro de version) passent avant
            // la question — c'est là qu'elles servent à décider.
            let r = info;
            if (!r) { try { r = await this.check(); } catch (e) { r = null; } }
            const notes = (r && r.notes) || [];
            // PLT-09 : rien ne s'installe sur l'ordinateur prêté.
            if (r && r.portable) {
                if (await MH.confirm('Télécharger la nouvelle version portable ?', {
                    title: 'Inko v' + r.latest,
                    message: (notes.length ? 'Ce qui change :\n' + notes.map(n => '• ' + n).join('\n') + '\n\n' : '')
                        + 'Ferme Inko, puis remplace tout son dossier par le nouveau, sauf « Donnees » : ta bibliothèque y est.',
                    okText: 'Télécharger',
                })) window.open(r.essai ? 'https://github.com/Abdoulrazack1/Inko/releases/download/v' + r.latest + '/Inko-Portable.zip' : UPDATE_PORTABLE, '_blank');
                return;
            }
            // PLT-04 : sous Linux et macOS, c'est le paquet du système qui s'installe.
            if (r && r.paquet) { window.open('https://github.com/Abdoulrazack1/Inko/releases/tag/v' + r.latest, '_blank'); return; }
            const ok = await MH.confirm('Installer la mise à jour maintenant ?', {
                title: r && r.latest ? 'Inko v' + r.latest : undefined,
                message: (r && r.essai ? 'C’est une version d’essai : elle peut avoir des défauts. Ta base est sauvegardée d’abord, et tu peux revenir à la version précédente ici même.\n\n' : '')
                    + (notes.length ? 'Ce qui change :\n' + notes.map(n => '• ' + n).join('\n') + '\n\n' : '')
                    + 'Inko va se fermer quelques secondes pour installer la nouvelle version, puis rouvrir automatiquement.',
                okText: 'Installer maintenant',
            });
            if (!ok) return;
            try {
                const rep = await fetch((window.API?.base || '/api') + '/app/update', { method: 'POST', credentials: 'include',
                    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ essais: essais() }) }).then(x => x.json());
                if (rep.ok) { MH.toast('Téléchargement de la mise à jour… Inko va redémarrer.', 6000); return; }
                throw new Error(rep.error || 'échec');
            } catch (e) {
                // Le lien de secours ne mène qu'à la version normale : mieux vaut le dire que de changer de version en silence.
                if (r && r.essai) { MH.toast('La version d’essai n’a pas pu être installée. Réessaie plus tard.', 6000); return; }
                // Pas d'app desktop (ou erreur) → téléchargement navigateur
                MH.toast('Téléchargement de l’installeur dans ton navigateur…');
                window.open(UPDATE_EXE, '_blank');
            }
        },
    };
    // Vérification À CHAQUE lancement (l'app desktop redémarre à chaque
    // ouverture ; l'appel GitHub est léger). Le bandeau reste tant que la
    // nouvelle version n'est pas installée ; « Plus tard » ne masque que
    // CETTE version — une version encore plus récente ré-affiche le bandeau.
    window.MH._maybeShowUpdateBar = async function () {
        try {
            if (document.getElementById('appUpdateBar')) return;
            const r = await MH.appUpdates.check();
            // L'échec reste MUET ici, délibérément : ce bandeau n'a pas été
            // demandé. Annoncer « impossible de vérifier » à chaque page
            // serait du bruit sur un problème que l'utilisateur ne peut pas
            // régler. La page Paramètres, elle, répond à un geste — et là
            // taire l'échec serait mentir, puisqu'on affichait « tu as la
            // dernière version » sans avoir rien pu vérifier.
            if (!r.hasUpdate) return;
            let dismissed = '';
            try { dismissed = localStorage.getItem('inko_upd_dismissed') || ''; } catch (e) { window.MH?.err?.('mise-a-jour.js', e); }
            if (dismissed && cmpVer(dismissed, r.latest) >= 0) return;   // déjà refusé cette version
            MH.annonce({
                id: 'appUpdateBar',
                texte: MH.html`Une nouvelle version d’Inko est disponible : <strong>v${r.latest}</strong> (tu as la v${r.current}).`,
                actions: [
                    { id: 'updDl', texte: 'Télécharger', principal: true, faire: () => MH.appUpdates.install(r) },
                    { id: 'updLater', texte: 'Plus tard', faire: () => { try { localStorage.setItem('inko_upd_dismissed', r.latest); } catch (e) { window.MH?.err?.('mise-a-jour.js', e); } } },
                ],
            });
        } catch (e) { /* hors-ligne : au prochain lancement */ }
    };
})();
