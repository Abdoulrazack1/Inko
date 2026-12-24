// ============================================================
// veille-fond.js — chercher les nouveaux chapitres, application fermée (MOB-29)
// ------------------------------------------------------------
// Sans PC, personne ne peut réveiller le téléphone : c'est Android qui le fait,
// quelques fois par jour (VeilleSeuleWorker.java). Il ouvre une page invisible,
// qui charge les sources du paquet et les règles du hub, et rien d'autre : ni
// menu, ni image, ni lecteur. Elle vérifie ce qui est dû, dépose les résultats
// (veille-retour.js les rangera) et rend à Android les annonces à montrer.
//
// `InkoPont` est le côté Java : `http` fait la requête, comme CapacitorHttp dans
// l'application, et `fini` referme la page.
// ============================================================
(function () {
    'use strict';
    const Pont = /** @type {any} */ (window).InkoPont, R = window.InkoVeilleRetour;
    const LIMITE = 8 * 60e3;   // Android arrête un travail de fond au bout de dix minutes

    // ── Le réseau ──────────────────────────────────────────────
    const enCours = new Map();
    let numero = 0;
    const formulaire = (h) => Object.entries(h).some(([k, v]) => /^content-type$/i.test(k) && /x-www-form-urlencoded/i.test(String(v)));
    /** @type {any} */ (window).InkoPontRendre = (id, statut, entetes, corps) => {
        const p = enCours.get(id);
        enCours.delete(id);
        if (statut) p?.ok({ status: statut, headers: entetes, data: corps }); else p?.non(new Error(corps || 'Unable to resolve host'));
    };
    /** @type {any} */ (window).Capacitor = { isNativePlatform: () => true, Plugins: { CapacitorHttp: {
        request: (o) => new Promise((ok, non) => {
            const id = String(++numero), h = o.headers || {};
            const corps = o.data == null ? null : typeof o.data === 'string' ? o.data : formulaire(h) ? String(new URLSearchParams(o.data)) : JSON.stringify(o.data);
            enCours.set(id, { ok, non });
            Pont.http(id, JSON.stringify({ url: o.url, methode: o.method || 'GET', entetes: h, corps, delai: o.readTimeout || 20000, suivre: !o.disableRedirects }));
        }),
    } } };
    window.MH = window.MH || /** @type {any} */ ({});
    window.MH.modeStrict = () => localStorage.getItem('inko_mode_strict') === '1';

    // ── La bibliothèque, lue mais jamais réécrite ──────────────
    const s = { favorites: [], library: {}, readChapters: {}, progress: {}, notifWatch: {}, notifications: [], notifPrefs: { everyHours: 4 }, ...(R.lire(R.BIBLIOTHEQUE) || {}) };
    const deposee = R.lire(R.ATTENTE) || { favoris: [], notifications: [] };
    R.fondre(s, deposee);   // un passage précédent que l'application n'a pas encore repris
    const depart = Date.now(), neuves = [];
    const CHAMPS = ['checkedAt', 'lastChapter', 'unreadCount', 'latestAt', 'rythme', 'rythmeJours'];
    function deposer() {
        const vues = s.favorites.filter((f) => new Date(f.checkedAt || 0).getTime() >= depart)
            .map((f) => Object.fromEntries([['mangaId', f.mangaId], ...CHAMPS.filter((c) => f[c] !== undefined).map((c) => [c, f[c]])]));
        if (!vues.length) return;
        const ids = new Set(vues.map((f) => String(f.mangaId)));
        localStorage.setItem(R.ATTENTE, JSON.stringify({
            favoris: [...deposee.favoris.filter((f) => !ids.has(String(f.mangaId))), ...vues],
            notifications: [...neuves, ...deposee.notifications],
        }));
    }
    const tirage = () => Array.from(crypto.getRandomValues(new Uint8Array(4)), (n) => n.toString(36)).join('');
    window.INKO_MOI_LOCAL = {
        _etat: () => s, _ecrire: deposer,
        deposerNotification(n) {
            const note = { id: 'l' + Date.now().toString(36) + tirage(), at: new Date().toISOString(), lu: false, _cle: n.cle, ...n };
            // L'annonce qui résume le reste se remplace à chaque série de plus.
            if (n.groupe) for (let i = neuves.length - 1; i >= 0; i--) if (neuves[i].groupe === n.groupe) neuves.splice(i, 1);
            neuves.unshift(note); s.notifications.unshift(note);
            return true;
        },
    };

    let rendu = false;
    const finir = (o) => { if (rendu) return; rendu = true; console.info('[inko-veille] terminé'); Pont.fini(JSON.stringify(o)); };
    async function travailler() {
        // Relié entre-temps à un PC : c'est lui qui cherche, et l'autre veille qui annonce.
        if (localStorage.getItem('inko_hub_url')) { finir({ pc: true, annonces: [] }); return; }
        await window.INKO_SOURCES_EMBARQUEES?.pret;
        const V = window.InkoVeilleSeule, passage = V.passer();
        console.info(`[inko-veille] ${passage ? 'recherche en cours' : 'rien à vérifier'}`);
        const arret = setTimeout(() => V.repondre('DELETE', 'scan'), LIMITE);
        const j = await passage;
        clearTimeout(arret);
        if (j) deposer();
        finir({ vues: j ? j.faits : 0, echecs: j ? j.failures.length : 0, annonces: neuves.map((n) => ({ titre: n.title, corps: n.body, lien: n.link, type: n.type })) });
    }
    const lancer = () => { travailler().catch((e) => finir({ erreur: String(e?.message || e), annonces: [] })); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', lancer); else lancer();
})();
