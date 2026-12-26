// ============================================================
// suivi-seul.js — les services de suivi, sans PC (MOB-27, MOB-38)
// ------------------------------------------------------------
// Avec un PC, c'est lui qui garde les comptes et envoie les lectures
// (server/lib/suivi). Seul, le téléphone le fait lui-même, avec les mêmes
// règles (suivi-regles.js) et les mêmes réponses : les pages ne voient pas la
// différence. MyAnimeList et Shikimori demandent une application enregistrée :
// la personne crée la sienne, une fois. Leur page s'ouvre dans le navigateur du
// téléphone, qui rend la main par l'adresse inko://suivi-retour.
//
// Les jetons vivent dans une clé à part, jamais dans la bibliothèque : une
// copie exportée ne les emporte pas. Un mot de passe sert à ouvrir la session
// puis est oublié. La file part quand l'application est ouverte.
// ============================================================
(function () {
    'use strict';
    const R = window.InkoSuiviRegles;
    const CLE = 'inko_suivi_seul', DELAI = 15000, PAUSE = 3000, MOIS = 30 * 86400000;
    const AGENT = 'Inko (+https://github.com/Abdoulrazack1/Inko)';

    // ── Ce qu'on garde ─────────────────────────────────────
    const RETOUR = 'inko://suivi-retour', VIE_ETAT = 10 * 60000;
    const vide = () => ({ comptes: {}, liens: [], envois: [], n: 0, clients: {}, attente: null });
    function lire() { try { return { ...vide(), ...JSON.parse(localStorage.getItem(CLE) || '{}') }; } catch (e) { return vide(); } }
    function ecrire(m) {
        if (!Object.keys(m.comptes).length && !m.liens.length && !Object.keys(m.clients).length) { localStorage.removeItem(CLE); return; }
        localStorage.setItem(CLE, JSON.stringify(m));
    }
    /** Relit, change, écrit : une réponse arrivée tard ne remplace pas ce qui a changé entre-temps. */
    function changer(f) { const m = lire(), r = f(m); ecrire(m); return r; }

    // ── Joindre un service ─────────────────────────────────
    async function requete(o, nom) {
        // CNF-08 : en mode strict, le téléphone ne contacte personne lui-même.
        if (window.MH?.modeStrict?.()) throw new R.ErreurSuivi('CONFIG', 'Mode strict : sans PC, ce téléphone ne contacte pas ce service.', 409);
        const Http = window.Capacitor?.Plugins?.CapacitorHttp;
        const params = new URLSearchParams(Object.entries(o.params || {}).map(([k, v]) => [k, String(v)])).toString();
        const url = o.url + (params ? '?' + params : ''), method = o.methode || 'GET';
        const texte = o.corps instanceof URLSearchParams ? String(o.corps) : null;   // un formulaire part tel quel
        const headers = { Accept: 'application/json', ...(o.corps ? { 'Content-Type': 'application/json' } : {}), ...(o.entetes || {}) };
        let r;
        try {
            if (Http) {
                // Le pont n'écrit un objet que pour application/json ; ailleurs, on lui donne le texte.
                const data = texte ?? (o.corps && (headers['Content-Type'] === 'application/json' ? o.corps : JSON.stringify(o.corps)));
                r = await Http.request({ url, method, headers: { ...headers, 'User-Agent': AGENT }, data, connectTimeout: DELAI, readTimeout: DELAI });
            } else {
                const brut = await fetch(url, { method, headers, body: texte ?? (o.corps && JSON.stringify(o.corps)) });
                r = { status: brut.status, headers: Object.fromEntries(brut.headers), data: await brut.text() };
            }
        } catch (e) { throw new R.ErreurSuivi('DISTANT', `${nom} est injoignable. Vérifie ta connexion internet.`); }
        let data = r.data;
        if (typeof data === 'string') { try { data = JSON.parse(data); } catch (e) { data = r.status < 300 ? {} : null; } }
        const entetes = Object.fromEntries(Object.entries(r.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
        return R.analyser({ status: r.status, headers: entetes, data }, o, nom);
    }
    const SERVICES = R.services(requete);
    function service(id) {
        if (!Object.prototype.hasOwnProperty.call(SERVICES, id)) throw new R.ErreurSuivi('INTROUVABLE', 'Service de suivi inconnu.', 404);
        return SERVICES[id];
    }

    // ── Comptes ────────────────────────────────────────────
    function poserCompte(id, s) {
        changer((m) => { m.comptes[id] = { auto: true, ...(m.comptes[id] || {}), jeton: s.jeton, rafraichir: s.rafraichir || null, expire: s.expire || null, compte: s.compte, etat: 'ok' }; });
    }
    /** Exécute fn(session) avec un jeton valide : rafraîchi s'il expire, une fois de plus après un refus. */
    async function avecSession(id, fn) {
        const a = service(id), garde = lire().comptes[id];
        if (!garde) throw new R.ErreurSuivi('RECONNECTER', `Aucun compte ${a.nom} n’est connecté.`, 409);
        const s = { ...garde };
        const rafraichir = async () => { Object.assign(s, await a.rafraichir(s, { client: lire().clients[id] })); poserCompte(id, s); };
        try {
            if (a.rafraichir && s.expire && s.expire - Date.now() < 3600000) await rafraichir();
            return await fn(s, a);
        } catch (e) {
            let fin = e;
            if (e.code === 'RECONNECTER' && a.rafraichir && s.rafraichir) {
                try { await rafraichir(); return await fn(s, a); } catch (e2) { fin = e2; }
            }
            if (fin.code === 'RECONNECTER') changer((m) => { if (m.comptes[id]) m.comptes[id].etat = 'reconnecter'; });
            throw fin;
        }
    }
    function services() {
        const m = lire();
        return Object.values(SERVICES).map((a) => {
            const c = m.comptes[a.id];
            return {
                id: a.id, nom: a.nom, site: a.site, connexion: a.connexion, capacites: a.capacites, aideJeton: a.aideJeton || null, pret: a.connexion !== 'oauth' || !!m.clients[a.id],
                compte: c ? { nom: c.compte.nom, etat: c.etat, auto: c.auto !== false } : null,
                liens: m.liens.filter((l) => l.service === a.id).length, echecs: m.envois.filter((e) => e.service === a.id && e.etat === 'echec').length,
            };
        });
    }

    // ── MyAnimeList et Shikimori : l'application de la personne (MOB-38) ──
    const config = () => { const c = lire().clients; return { clients: Object.values(SERVICES).filter((a) => a.connexion === 'oauth').map((a) => ({ id: a.id, nom: a.nom, clientId: c[a.id]?.id || '', secret: !!c[a.id]?.secret, secretFacultatif: !!a.secretFacultatif })) }; };
    function poserConfig(id, d) {
        const a = service(id), cid = String(d.clientId || '').trim();
        if (a.connexion !== 'oauth') throw new R.ErreurSuivi('ENTREE', `${a.nom} n’a pas besoin d’application.`);
        if (cid && !/^[\w.-]{6,200}$/.test(cid)) throw new R.ErreurSuivi('ENTREE', 'Cet identifiant client n’a pas la bonne forme.');
        changer((m) => {
            const secret = d.secret === undefined ? m.clients[id]?.secret || null : String(d.secret || '').trim() || null;
            if (cid && !secret && !a.secretFacultatif) throw new R.ErreurSuivi('ENTREE', `${a.nom} demande aussi le secret de l’application.`);
            if (cid) m.clients[id] = { id: cid, secret }; else delete m.clients[id];
        });
        return config();
    }
    const alea = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (x) => x.toString(16).padStart(2, '0')).join('');
    /** L'adresse à ouvrir. Android peut fermer Inko pendant ce temps : ce qu'on attend est gardé. */
    function autoriser(id) {
        const a = service(id), client = lire().clients[id];
        if (a.connexion !== 'oauth') throw new R.ErreurSuivi('ENTREE', `${a.nom} ne passe pas par une page d’autorisation.`);
        if (!client) throw new R.ErreurSuivi('CONFIG', `${a.nom} n’est pas encore configuré : saisis d’abord l’identifiant de ton application.`, 409);
        const etat = alea(18), verificateur = alea(32);
        changer((m) => { m.attente = { id, etat, verificateur, expire: Date.now() + VIE_ETAT }; });
        return { url: a.autoriser({ client, etat, defi: verificateur, redirection: RETOUR }), etat };
    }
    async function retour(etat, code) {
        // Ne sert qu'une fois. Une autre application peut fabriquer cette adresse : sans le bon état, rien.
        const { attente: e, clients } = lire();
        if (!e || !etat || e.etat !== etat || e.expire < Date.now()) throw new R.ErreurSuivi('ENTREE', 'Cette autorisation a expiré : recommence depuis Paramètres.');
        changer((m) => { m.attente = null; });
        if (!code) throw new R.ErreurSuivi('IDENTIFIANTS', 'L’autorisation a été refusée.');
        const s = await service(e.id).connecter({ code: String(code), verificateur: e.verificateur, redirection: RETOUR, client: clients[e.id] });
        poserCompte(e.id, s);
        reveiller(1000);
        return { service: e.id, nom: s.compte.nom };
    }

    // ── Séries associées ───────────────────────────────────
    const meme = (l, id, mangaId, source) => l.service === id && l.manga_id === String(mangaId) && l.source === (source || '');
    function lier(id, { mangaId, source, distantId, distantTitre }) {
        service(id);
        if (!mangaId) throw new R.ErreurSuivi('ENTREE', 'Série manquante.');
        if (distantId && !/^[\w-]{1,64}$/.test(String(distantId))) throw new R.ErreurSuivi('ENTREE', 'Identifiant de fiche invalide.');
        changer((m) => {
            // Autre fiche, ou plus de fiche : ce qui attendait de partir ne vaut plus.
            m.envois = m.envois.filter((e) => !(e.service === id && e.mangaId === String(mangaId) && e.source === (source || '') && e.distantId !== String(distantId || '')));
            m.liens = m.liens.filter((l) => !meme(l, id, mangaId, source));
            if (distantId) m.liens.push({ service: id, manga_id: String(mangaId), source: source || '', distant_id: String(distantId), distant_titre: String(distantTitre || '').slice(0, 255) });
        });
    }

    // ── Ce que dit Inko ────────────────────────────────────
    const bibliotheque = () => window.INKO_MOI_LOCAL._etat();
    function entreeInko(mangaId) {
        const s = bibliotheque(), f = s.favorites.find((x) => String(x.mangaId) === String(mangaId));
        const lus = (s.readChapters[mangaId] || []).filter((x) => x.chapter != null && x.chapter !== '').map((x) => Number(x.chapter)).filter(Number.isFinite);
        return { statut: s.library[mangaId]?.status || f?.status || null, chapitre: lus.length ? Math.floor(Math.max(...lus)) : null, note: s.ratings[mangaId]?.rating ?? null };
    }
    const coteInko = () => bibliotheque().favorites.map((f) => {
        const entree = entreeInko(f.mangaId);
        return { mangaId: String(f.mangaId), source: f.source || '', titre: f.title || String(f.mangaId), entree: { ...entree, statut: entree.statut || 'reading' } };
    });

    // ── La file d'envoi (SUI-06) ───────────────────────────
    function ajouter(m, l, champs, force, dans) {
        let e = m.envois.find((x) => x.service === l.service && x.mangaId === l.manga_id && x.source === l.source);
        if (!e) { e = { id: ++m.n, service: l.service, mangaId: l.manga_id, source: l.source, champs: [], etat: 'fait', marque: 0 }; m.envois.push(e); }
        const neuf = e.etat === 'fait';
        Object.assign(e, { distantId: l.distant_id, champs: [...new Set([...(neuf ? [] : e.champs), ...champs])], force: neuf ? force : e.force || force,
            etat: 'attente', essais: 0, erreur: null, prochain: Date.now() + dans, le: Date.now(), marque: e.marque + 1 });
    }
    /** Quelque chose a changé pour cette série. La lecture n'attend pas un service de suivi. */
    function signaler(mangaId, champ) {
        const n = changer((m) => {
            const l = m.liens.filter((x) => x.manga_id === String(mangaId) && m.comptes[x.service] && m.comptes[x.service].auto !== false);
            l.forEach((x) => ajouter(m, x, [champ], false, 5000));
            return l.length;
        });
        if (n) reveiller(6000);
    }

    const enPause = new Map();   // service → instant avant lequel on ne l'appelle plus
    async function traiter(e) {
        const finir = (quoi) => changer((m) => { const x = m.envois.find((y) => y.id === e.id && y.marque === e.marque); if (x) Object.assign(x, quoi, { le: Date.now() }); });
        try {
            const a = service(e.service), champs = e.champs.filter((c) => a.capacites.includes(c));
            const v = await avecSession(e.service, async (s) => {
                const v = R.aEnvoyer(entreeInko(e.mangaId), await a.lire(s, e.distantId), champs, !!e.force);
                if (Object.keys(v).length) await a.ecrire(s, e.distantId, v);
                return v;
            });
            finir({ etat: 'fait', essais: 0, erreur: null, force: false, envoye: v });
        } catch (x) {
            const erreur = String((x.code && x.message) || 'L’envoi a échoué.').slice(0, 255);
            if (x.attendre) { enPause.set(e.service, Date.now() + x.attendre * 1000); finir({ erreur, prochain: Date.now() + x.attendre * 1000 }); return 'pause'; }
            // Le compte passe « à reconnecter » : la ligne attend, et repartira toute seule.
            if (x.code === 'RECONNECTER') { finir({ erreur }); return 'compte'; }
            const essais = e.essais + 1, definitif = (x.code && x.code !== 'DISTANT') || essais > R.DELAIS.length;
            finir({ etat: definitif ? 'echec' : 'attente', essais, erreur, prochain: Date.now() + R.DELAIS[Math.min(essais, R.DELAIS.length) - 1] * 1000 });
        }
        return 'fait';
    }

    let enCours = null, reveil = 0;
    /** Un passage : ce qui est dû, service par service, en parallèle entre eux. */
    function tourner() { return enCours || (enCours = passage().finally(() => { enCours = null; })); }
    async function passage() {
        const m = changer((x) => { x.envois = x.envois.filter((e) => e.etat !== 'fait' || e.le > Date.now() - MOIS); return x; });
        const dus = m.envois.filter((e) => e.etat === 'attente' && e.prochain <= Date.now() && m.comptes[e.service]?.etat === 'ok');
        await Promise.all([...new Set(dus.map((e) => e.service))].map(async (id) => {
            if ((enPause.get(id) || 0) > Date.now()) return;
            for (const [i, e] of dus.filter((x) => x.service === id).entries()) {
                if (i) await new Promise((r) => { setTimeout(r, PAUSE); });
                if (await traiter(e) !== 'fait') return;
            }
        }));
        const reste = lire().envois.filter((e) => e.etat === 'attente').map((e) => e.prochain);
        if (reste.length) reveiller(Math.max(PAUSE, Math.min(...reste) - Date.now()));
    }
    function reveiller(ms) {
        clearTimeout(reveil);
        reveil = window.setTimeout(() => tourner().catch((e) => window.MH?.err?.('suivi-seul.js', e)), Math.min(ms, 30 * 60000));
    }

    function envois() {
        const m = lire(), s = bibliotheque(), rang = { echec: 0, attente: 1, fait: 2 };
        return m.envois.slice().sort((a, b) => rang[a.etat] - rang[b.etat] || b.le - a.le).slice(0, 300).map((e) => {
            const f = s.favorites.find((x) => String(x.mangaId) === e.mangaId), l = m.liens.find((x) => meme(x, e.service, e.mangaId, e.source));
            return { id: e.id, service: e.service, mangaId: e.mangaId, source: e.source, titre: f?.title || l?.distant_titre || e.mangaId, cover: f?.cover || null,
                etat: e.etat, essais: e.essais, erreur: e.erreur, dans: Math.max(0, Math.round((e.prochain - Date.now()) / 1000)), envoye: e.envoye || null, le: new Date(e.le).toISOString() };
        });
    }

    // ── Les routes de /me/suivi, comme le PC (server/controllers/suivi.controller.js) ──
    async function repondre(method, seg, q, c) {
        const [un, deux, trois] = seg, d = c || {};
        const route = `${method.toLowerCase()}:${un === undefined ? '' : un === 'retour' || un === 'config' ? un : un === 'liens' || un === 'envois' ? un + (deux ? '/' + (deux === 'rejouer' ? deux : ':id') : '') : '*' + (deux ? '/' + deux : '')}`;
        const ok = { ok: true };
        switch (route) {
        case 'get:': return { services: services() };
        case 'get:config': return config();
        case 'put:config': return poserConfig(deux, d);
        case 'post:retour': return retour(d.etat, d.code);
        case 'post:*/autoriser': return autoriser(un);
        case 'get:liens': return { liens: lire().liens.filter((l) => !q.get('mangaId') || (l.manga_id === q.get('mangaId') && l.source === (q.get('source') || ''))) };
        case 'get:envois': return { envois: envois() };
        case 'post:envois/rejouer': {
            const n = changer((m) => {
                const l = m.envois.filter((e) => (d.id ? e.id === Number(d.id) : (e.etat === 'echec' || (e.etat === 'attente' && e.essais > 0)) && (!d.service || e.service === d.service)));
                l.forEach((e) => Object.assign(e, { etat: 'attente', essais: 0, erreur: null, prochain: Date.now(), marque: e.marque + 1, le: Date.now() }));
                return l.length;
            });
            if (n) reveiller(200);
            return { relances: n };
        }
        case 'delete:envois/:id': changer((m) => { m.envois = m.envois.filter((e) => e.id !== Number(deux)); }); return ok;
        case 'post:*/connecter': {
            if (service(un).connexion === 'oauth') throw new R.ErreurSuivi('ENTREE', `${service(un).nom} se connecte par sa propre page.`);
            const s = await service(un).connecter({ identifiant: String(d.identifiant || '').trim(), motDePasse: String(d.motDePasse || ''), jeton: String(d.jeton || '').trim() });
            poserCompte(un, s);
            reveiller(1000);
            return { nom: s.compte.nom };
        }
        // Les associations restent : se reconnecter ne demande pas de tout refaire.
        case 'delete:*': service(un); changer((m) => { delete m.comptes[un]; m.envois = m.envois.filter((e) => e.service !== un); }); return ok;
        case 'get:*/chercher': {
            const titre = String(q.get('titre') || '').trim().slice(0, 200);
            if (!titre) throw new R.ErreurSuivi('ENTREE', 'Un titre est nécessaire.');
            return { resultats: await avecSession(un, (s, a) => a.chercher(titre, s)) };
        }
        case 'put:*/lien': lier(un, d); return ok;
        case 'post:*/liens': { const l = (Array.isArray(d.liens) ? d.liens : []).slice(0, 500); l.forEach((x) => lier(un, x)); return { associees: l.length }; }
        case 'post:*/proposer': return { propositions: await avecSession(un, (s, a) => R.proposer(a, s, d.series)) };
        case 'get:*/liste': return { entrees: await avecSession(un, (s, a) => a.liste(s)) };
        case 'get:*/ecarts': return R.ecarts(service(un), coteInko(), lire().liens.filter((l) => l.service === un), await avecSession(un, (s, a) => a.liste(s)));
        case 'get:*/entree': return { entree: await avecSession(un, (s, a) => a.lire(s, trois)) };
        case 'put:*/entree': {
            const v = R.entreeValide(d.entree);
            for (const k of Object.keys(v)) if (!service(un).capacites.includes(k)) delete v[k];
            return { entree: await avecSession(un, async (s, a) => { if (Object.keys(v).length) await a.ecrire(s, trois, v); return a.lire(s, trois); }) };
        }
        case 'post:*/envoyer': {
            service(un);
            const n = changer((m) => {
                const l = (Array.isArray(d.series) ? d.series : []).map((x) => m.liens.find((y) => meme(y, un, x.mangaId, x.source))).filter(Boolean);
                l.forEach((x) => ajouter(m, x, ['statut', 'chapitre', 'note'], true, 0));
                return l.length;
            });
            if (n) reveiller(200);
            return { ajoutees: n };
        }
        case 'put:*/auto': changer((m) => { if (m.comptes[un]) m.comptes[un].auto = d.auto === true; }); return ok;
        default: throw new R.ErreurSuivi('CONFIG', 'Ce service de suivi demande un PC connecté.', 409);
        }
    }

    window.InkoSuiviSeul = { repondre, signaler, tourner };
})();
