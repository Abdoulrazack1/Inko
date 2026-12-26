// ============================================================
// canaux-seul.js — recevoir aussi par Discord, Telegram, ntfy… sans PC (MOB-30)
// ------------------------------------------------------------
// Avec un PC, c'est lui qui relaie la cloche (server/lib/canaux-notif.js).
// Seul, le téléphone envoie lui-même ce que sa recherche de nouveaux chapitres
// vient de trouver, application ouverte ou fermée, avec les mêmes messages
// (canaux-regles.js). Le courriel demande un serveur : il reste au PC.
//
// Les adresses et les clés vivent dans une clé à part, jamais dans la
// bibliothèque : une copie exportée ne les emporte pas. Relu à chaque fois :
// la page de fond et une page ouverte peuvent s'en servir tour à tour.
// ============================================================
(function () {
    'use strict';
    const R = window.InkoCanaux;
    const CLE = 'inko_canaux', DELAI = 10000;

    const vide = () => ({ canaux: [], file: [], n: 0 });
    function lire() { try { return { ...vide(), ...JSON.parse(localStorage.getItem(CLE) || '{}') }; } catch (e) { return vide(); } }
    function changer(f) {
        const m = lire(), r = f(m);
        if (m.canaux.length) localStorage.setItem(CLE, JSON.stringify(m)); else localStorage.removeItem(CLE);
        return r;
    }
    const enClair = (c) => ({ id: c.id, type: c.type, nom: R.NOMS[c.type], cible: R.cible(c.type, c.reglage), actif: c.actif, erreur: c.erreur || null, envoyeAt: c.envoyeAt || null });

    // ── L'envoi ────────────────────────────────────────────────
    async function appeler(type, { url, headers = {}, data = undefined }, method = 'POST') {
        // CNF-08 : en mode strict, le téléphone ne contacte personne lui-même.
        if (window.MH?.modeStrict?.()) throw R.erreur('Mode strict : sans PC, ce téléphone ne contacte pas ce service.', 409);
        const Http = window.Capacitor?.Plugins?.CapacitorHttp, objet = data !== undefined && typeof data !== 'string';
        const entetes = { ...(objet ? { 'Content-Type': 'application/json' } : {}), ...headers };
        let r;
        try {
            // Une redirection emporterait la clé ailleurs : on ne la suit pas.
            if (Http) r = await Http.request({ url, method, headers: { ...entetes, 'User-Agent': 'Inko' }, data, disableRedirects: true, connectTimeout: DELAI, readTimeout: DELAI });
            else {
                const brut = await fetch(url, { method, headers: entetes, body: objet ? JSON.stringify(data) : data, redirect: 'manual' });
                r = { status: brut.status, data: await brut.text() };
            }
        } catch (e) { throw R.erreur(`${R.NOMS[type]} est injoignable. Vérifie ta connexion internet.`, 502); }
        let recu = r.data;
        if (typeof recu === 'string') { try { recu = JSON.parse(recu); } catch (e) { recu = null; } }
        if (r.status >= 200 && r.status < 300) return recu;
        throw R.erreur(R.motif(type, { status: r.status, data: recu }), 502);
    }
    const envoyer = (type, reglage, message) => appeler(type, R.requete(type, reglage, message));
    async function envoyerEtNoter(c, message) {
        let echec = null;
        try { await envoyer(c.type, c.reglage, message); } catch (e) { echec = e; }
        changer((m) => {
            const x = m.canaux.find((y) => y.id === c.id);
            if (!x) return;
            x.erreur = echec ? (echec.expose ? echec.message : 'L’envoi a échoué.') : null;
            if (!echec) x.envoyeAt = new Date().toISOString();
        });
        if (echec) throw echec;
    }

    // ── Relayer ce que la recherche a trouvé ───────────────────
    // La file est gardée : une page quittée pendant la recherche n'emporte rien,
    // la suivante envoie. Une annonce qui résume les autres se remplace.
    function ajouter(n) {
        if (!lire().canaux.some((c) => c.actif)) return;
        changer((m) => {
            m.file = m.file.filter((x) => !n.groupe || x.groupe !== n.groupe);
            m.file.push({ title: n.title, body: n.body, type: n.type, ...(n.groupe ? { groupe: n.groupe } : {}) });
            m.file = m.file.slice(-100);
        });
    }
    /** Tout ce qui attend, en un seul message par canal. */
    async function vider() {
        if (window.MH?.modeStrict?.()) return;
        const { lot, canaux } = changer((m) => { const pris = m.file; m.file = []; return { lot: pris, canaux: m.canaux.filter((c) => c.actif) }; });
        if (!lot.length) return;
        // Un échec s'écrit sur la ligne du canal : la page Notifications le montre.
        await Promise.all(canaux.map((c) => envoyerEtNoter(c, R.composer(lot)).catch(() => {})));
    }

    // ── Les routes du hub ──────────────────────────────────────
    function canal(id) {
        const c = lire().canaux.find((x) => String(x.id) === String(id));
        if (!c) throw R.erreur('Canal introuvable.', 404);
        return c;
    }
    async function ajouterCanal(s) {
        if (!Object.prototype.hasOwnProperty.call(R.LECTURES, s.type)) throw R.erreur('Choisis un canal.');
        if (lire().canaux.length >= R.MAX_CANAUX) throw R.erreur(`${R.MAX_CANAUX} canaux au plus. Retires-en un d’abord.`, 409);
        const reglage = R.LECTURES[s.type](s);
        if (s.type === 'telegram' && !reglage.conversation) reglage.conversation = R.conversationDe(await appeler('telegram', { url: `https://api.telegram.org/bot${reglage.jeton}/getUpdates` }, 'GET'));
        // Rien n'est gardé tant qu'un message n'est pas arrivé.
        await envoyer(s.type, reglage, R.ESSAI);
        return changer((m) => {
            const c = { id: ++m.n, type: s.type, reglage, actif: true, erreur: null, envoyeAt: new Date().toISOString() };
            m.canaux.push(c);
            return { canal: enClair(c) };
        });
    }
    async function router(method, id, sous, corps) {
        if (method === 'GET' && !id) return { canaux: lire().canaux.map(enClair), max: R.MAX_CANAUX, courriel: { possible: false, adresse: '', libre: false } };
        if (method === 'POST' && !id) return ajouterCanal(corps || {});
        const c = canal(id);
        if (method === 'POST' && sous === 'essai') { await envoyerEtNoter(c, R.ESSAI); return { canal: enClair(canal(id)) }; }
        if (method === 'PUT') { changer((m) => { m.canaux.find((x) => x.id === c.id).actif = !!corps?.actif; }); return { canal: enClair(canal(id)) }; }
        if (method === 'DELETE') { changer((m) => { m.canaux = m.canaux.filter((x) => x.id !== c.id); }); return { ok: true }; }
        throw R.erreur('Canal introuvable.', 404);
    }
    /** Mêmes réponses que le hub, erreurs comprises : la page lit `data.error`. */
    async function repondre(method, id, sous, corps) {
        try { return await router(method, id, sous, corps); }
        catch (e) { throw e.expose ? Object.assign(e, { data: { error: e.message } }) : e; }
    }

    window.InkoCanauxSeul = { CLE, repondre, ajouter, vider };
})();
