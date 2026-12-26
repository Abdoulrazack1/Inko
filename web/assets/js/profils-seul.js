// ============================================================
// profils-seul.js — plusieurs profils sur le téléphone, sans PC (MOB-32)
// ------------------------------------------------------------
// Répond comme le hub aux routes de « Qui lit ? » (/auth/profils…) et des
// profils enfants (/admin/users/:id/parental, /me/parental), pour que les mêmes
// écrans servent aux deux. Chargé à la demande.
//
// Le stockage du téléphone est celui du profil OUVERT : aucune autre page n'a à
// savoir qu'il y en a plusieurs. En changer, c'est ranger ce qui s'y trouve
// dans IndexedDB et poser à la place ce que l'autre avait laissé. Seul ce qui
// appartient à l'appareil (le verrou, les conditions acceptées…) ne bouge pas.
// ============================================================
(function () {
    'use strict';
    const L = window.InkoLecteurSeul, R = window.InkoParental;
    const { REGISTRE } = L;
    const MAX = 8, ITERATIONS = 150000;
    const APPAREIL = /^(?:inko_(?:lecteurs|profils|tele|tele_vu|verrou|verrou_vu|appareil|autonome_vu|consent|tour_done.*|version_vue|mode_strict|hub_.*|device_token|schema_version|plantages|notifs_telephone|pc_absent_vu|maj_cache|upd_.*|dicos_n)|mh_eula_.*|mh_install_dismissed)$/;
    // Un nouveau profil commence avec la langue et l'apparence de celui qui le crée.
    const HERITE = ['inko_lang', 'mh_prefs', 'inko_bienvenue', 'inko_rail'];

    const refus = (status, code, error) => Object.assign(new Error(error), { status, data: { error, code } });
    const mienne = () => window.INKO_MOI_LOCAL.personne();

    /** Le registre ; au premier usage, le profil ouvert est seul et porte le numéro 1. */
    const registre = () => L.lire() || { actuel: 1, suivant: 2, liste: [{ id: 1, parental: null }] };
    function ecrire(r) {
        localStorage.setItem(REGISTRE, JSON.stringify(r));
        let p = {};
        try { p = JSON.parse(localStorage.getItem('inko_profils') || '{}') || {}; } catch (e) { p = {}; }
        localStorage.setItem('inko_profils', JSON.stringify({ ...p, n: r.liste.length, local: false }));
    }
    const trouver = (r, id) => {
        const p = r.liste.find((x) => x.id === Number(id));
        if (!p) throw refus(404, 'PROFIL_ABSENT', 'Ce profil n’est plus sur cet appareil.');
        return p;
    };
    const actuelDe = (r) => trouver(r, r.actuel);
    const nomDe = (n) => {
        const nom = String(n || '').trim().slice(0, 50);
        if (nom.length < 2) throw refus(400, 'NOM', 'Nom trop court (2 caractères min)');
        return nom;
    };
    function adulteSeulement(r) {
        if (actuelDe(r).parental) throw refus(403, 'PROFIL_ENFANT', 'Ouvre d’abord un profil sans limite.');
    }

    // ── Le code parental, jamais gardé en clair ─────────────
    const b64 = (o) => btoa(String.fromCharCode(...new Uint8Array(o)));
    async function hacher(code, sel, iterations) {
        const cle = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveBits']);
        const salt = Uint8Array.from(atob(sel), (c) => c.charCodeAt(0));
        return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, cle, 256));
    }
    async function serrure(code) {
        const sel = b64(crypto.getRandomValues(new Uint8Array(16)));
        return { sel, iterations: ITERATIONS, hash: await hacher(code, sel, ITERATIONS) };
    }
    /** Lève le refus que « Qui lit ? » attend. Après cinq erreurs, l'attente double. */
    async function exigerCode(r, p, code) {
        const c = p.parental, dire = (m) => refus(403, 'CODE_PARENTAL', m);
        if (!code) throw dire('Le code parental est demandé pour quitter ce profil.');
        const reste = Math.ceil(((c.attente || 0) - Date.now()) / 1000);
        if (reste > 0) throw dire(`Trop d’essais. Réessaie dans ${reste} s.`);
        const bon = (await hacher(String(code), c.sel, c.iterations)) === c.hash;
        c.essais = bon ? 0 : (c.essais || 0) + 1;
        c.attente = c.essais >= 5 ? Date.now() + 30000 * Math.pow(2, Math.min(c.essais - 5, 6)) : 0;
        ecrire(r);
        if (!bon) throw dire('Code incorrect.');
    }

    // ── Ranger un profil, poser l'autre ─────────────────────
    const siennes = () => Object.keys(localStorage).filter((k) => !APPAREIL.test(k));
    const photographier = () => siennes().sort().map((k) => [k, localStorage.getItem(k)]);
    function poser(paires) {
        siennes().forEach((k) => localStorage.removeItem(k));
        paires.forEach(([k, v]) => localStorage.setItem(k, v));
    }

    /** Les identifiants d'une base du téléphone, sans la créer si elle n'existe pas. */
    function cles(nom, magasin) {
        return new Promise((ok) => {
            const q = indexedDB.open(nom, 1);
            q.onupgradeneeded = () => q.transaction.abort();
            q.onerror = () => ok([]);
            q.onsuccess = () => {
                const bd = q.result;
                if (!bd.objectStoreNames.contains(magasin)) { bd.close(); ok([]); return; }
                const c = bd.transaction(magasin, 'readonly').objectStore(magasin).getAllKeys();
                c.onsuccess = () => { bd.close(); ok(c.result.map(String)); };
                c.onerror = () => { bd.close(); ok([]); };
            };
        });
    }
    /**
     * Les chapitres et fichiers gardés sont communs à l'appareil. Un profil
     * enfant ne voit que les siens : on note ce qu'il voyait en partant, et
     * tout le reste lui est caché à son retour.
     */
    async function cacher(p, { entree }) {
        if (!p.parental) return;
        const id = 'caches-' + p.id;
        const avant = await L.ranger('readonly', (m) => m.get(id)) || { siens: { chapitres: [], fichiers: [] } };
        // Ce qui se télécharge encore appartient aussi à celui qui l'a demandé.
        let file = [];
        try { file = (JSON.parse(localStorage.getItem('inko_dl_file_v1') || 'null') || {}).items || []; } catch (e) { file = []; }
        const la = { chapitres: [...new Set([...await cles('inko-dl', 'chapters'), ...(entree ? file.map((x) => String(x.chapterId)) : [])])], fichiers: await cles('inko_fichiers', 'fichiers') };
        const hors = (genre, liste) => { const s = new Set(liste || []); return la[genre].filter((k) => !s.has(k)); };
        await L.ranger('readwrite', (m) => m.put(entree
            ? { ...avant, id, chapitres: hors('chapitres', avant.siens.chapitres), fichiers: hors('fichiers', avant.siens.fichiers) }
            : { ...avant, id, siens: { chapitres: hors('chapitres', avant.chapitres), fichiers: hors('fichiers', avant.fichiers) } }));
    }

    /**
     * D'ici au chargement de la page suivante, plus rien ne s'écrit : un module
     * de cette page tient encore les données de l'autre profil en mémoire.
     */
    function geler() {
        const magasin = Object.getPrototypeOf(localStorage);   // « Storage » désigne ici le module storage.js
        const rien = function () { /* le profil a changé : la page va être remplacée */ };
        for (const n of ['setItem', 'removeItem', 'clear']) Object.defineProperty(magasin, n, { value: rien, configurable: true });
    }

    async function choisir(id, code) {
        const r = registre(), cible = trouver(r, id), avant = actuelDe(r);
        if (cible === avant) return { ok: true, user: mienne(), local: true };
        if (avant.parental) await exigerCode(r, avant, code);
        const { username, avatar, photo } = mienne();
        const arrivee = await L.ranger('readonly', (m) => m.get('profil-' + cible.id));
        await cacher(avant, { entree: false });
        await cacher(cible, { entree: true });
        // Ce qui s'écrit pendant le rangement ne doit pas se perdre : on
        // recommence tant que la photographie n'est pas celle du stockage.
        let depart, essais = 0;
        do {
            depart = photographier();
            await L.ranger('readwrite', (m) => m.put({ id: 'profil-' + avant.id, cles: depart, photo: photo || null }));
        } while (JSON.stringify(depart) !== JSON.stringify(photographier()) && ++essais < 5);

        Object.assign(avant, { username, avatar });
        try {
            poser((arrivee && arrivee.cles) || []);
            r.actuel = cible.id;
            ecrire(r);
        } catch (e) {
            poser(depart);
            throw refus(507, 'PLACE', 'Plus assez de place sur cet appareil pour changer de profil. Rien n’a été changé.');
        }
        try {
            const verrou = sessionStorage.getItem('inko_verrou_ok');
            sessionStorage.clear();
            if (verrou) sessionStorage.setItem('inko_verrou_ok', verrou);
            sessionStorage.setItem('inko_profil_ok', '1');
        } catch (e) { /* session refusée : « Qui lit ? » reviendra */ }
        geler();
        try { indexedDB.deleteDatabase('inko-derniers'); } catch (e) { /* rien n'y était */ }
        window.INKO_NATIF?.widgets?.oublier();
        return { ok: true, user: { ...mienne(), username: cible.username, avatar: cible.avatar }, local: true };
    }

    async function liste() {
        const r = registre(), ici = mienne();
        const profils = await Promise.all(r.liste.map(async (p) => {
            const actuel = p.id === r.actuel;
            const garde = actuel ? null : await L.ranger('readonly', (m) => m.get('profil-' + p.id)).catch(() => null);
            return {
                id: p.id, actuel, enfant: !!p.parental,
                username: actuel ? ici.username : p.username,
                avatar: (actuel ? ici.avatar : p.avatar) || '',
                photo: (actuel ? ici.photo : garde && garde.photo) || null,
            };
        }));
        return { profils: profils.sort((a, b) => Number(b.actuel) - Number(a.actuel)), localMode: false, seul: true };
    }

    async function creer(nom) {
        const r = registre();
        adulteSeulement(r);
        if (r.liste.length >= MAX) throw refus(409, 'TROP_DE_PROFILS', `${MAX} profils au plus sur un appareil.`);
        const username = nomDe(nom), id = r.suivant, avatar = username[0].toUpperCase();
        const cles0 = HERITE.map((k) => [k, localStorage.getItem(k)]).filter(([, v]) => v != null);
        cles0.push(['inko_moi_local', JSON.stringify({ version: 1, profil: { username, avatar } })]);
        await L.ranger('readwrite', (m) => m.put({ id: 'profil-' + id, cles: cles0, photo: null }));
        r.liste.push({ id, username, avatar, parental: null });
        r.suivant = id + 1;
        ecrire(r);
        return { id, username };
    }

    async function oublier(id) {
        const r = registre(), p = trouver(r, id);
        adulteSeulement(r);
        if (p.id === r.actuel) throw refus(400, 'PROFIL_OUVERT', 'Ouvre un autre profil pour retirer celui-ci.');
        r.liste = r.liste.filter((x) => x !== p);
        ecrire(r);
        await L.ranger('readwrite', (m) => { m.delete('caches-' + p.id); return m.delete('profil-' + p.id); });
        await window.MH.charger('assets/js/copie-locale.js').then(() => window.MH.charger('assets/js/sauvegardes-seules.js')).then(() => window.InkoSauvegardesSeules.oublier(p.id)).catch((e) => window.MH.err?.('profils-seul.js', e));
        return liste();
    }

    // ── Les limites d'un profil enfant ──────────────────────
    const vue = (c) => (c ? { actif: true, classification: c.classification, sources: c.sources, plage: c.plage } : { actif: false });
    async function parental(method, id, corps) {
        const r = registre(), p = trouver(r, id);
        adulteSeulement(r);
        if (p.id === r.actuel) throw refus(400, 'ADMIN', 'Le profil ouvert ne peut pas devenir un profil enfant. Ouvre-en un autre d’abord.');
        if (method === 'DELETE') { p.parental = null; ecrire(r); return { actif: false }; }
        if (method === 'PUT') {
            const { faute, reglage, code } = R.lireReglage(corps, !!p.parental);
            if (faute) throw Object.assign(refus(400, 'REGLAGE', faute.error), { data: faute });
            const { sel, iterations, hash } = code ? await serrure(code) : p.parental;
            p.parental = { ...reglage, sel, iterations, hash };
            ecrire(r);
        }
        return vue(p.parental);
    }
    function mesLimites() {
        const o = L.ouvert(), c = o && o.parental;
        return c ? { ...vue(c), ouvert: R.ouvertA(c, new Date().getHours()), message: c.plage ? R.messageFerme(c) : null } : { actif: false };
    }

    async function repondre(method, p, corps) {
        const m = /^\/admin\/users\/(\d+)\/parental$/.exec(p);
        if (m) return parental(method, m[1], corps);
        if (p === '/me/parental') return mesLimites();
        if (p === '/auth/profils') return liste();
        if (p === '/auth/profils/choisir') return choisir(corps.id, corps.code);
        if (p === '/auth/profils/oublier') return oublier(corps.id);
        return window.INKO_MOI_LOCAL.ABSENT;
    }

    /** Sans PC : un nom suffit, et « Profil enfant » ouvre ses limites dans la foulée. */
    function ouvrirCreation(apres) {
        const { MH } = window;
        const form = document.createElement('form');
        form.className = 'pc';
        form.noValidate = true;
        form.innerHTML = MH.html`
            <label class="pc-groupe pc-code"><span>Son nom</span>
                <input name="nom" class="set-input" type="text" maxlength="50" autocomplete="off" autocapitalize="words"></label>
            <label class="pc-choix"><input type="checkbox" name="enfant">
                <span><strong>Profil enfant</strong><small>Sources, âge et heures de lecture limités. Un code est demandé pour en sortir.</small></span></label>
            <p class="pc-erreur" role="alert" hidden></p>`;
        let envoi = false;
        const envoyer = async (f) => {
            if (envoi) return;
            envoi = true;
            const d = new FormData(form), p = form.querySelector('.pc-erreur');
            try {
                const cree = await creer(d.get('nom'));
                f.fermer();
                await apres(cree.id, !!d.get('enfant'));
            } catch (e) { p.textContent = e.message; p.hidden = false; } finally { envoi = false; }
        };
        const f = MH.feuille({ titre: 'Ajouter un profil', hauteur: 'edition', contenu: form,
            actions: [{ libelle: 'Annuler', onClick: (x) => x.fermer() }, { libelle: 'Ajouter', principal: true, onClick: envoyer }] });
        form.addEventListener('submit', (e) => { e.preventDefault(); envoyer(f); });
        form.querySelector('input').focus();
    }

    window.InkoProfilsSeul = { repondre, creer, ouvrirCreation };
})();
