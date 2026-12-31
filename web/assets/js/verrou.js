// ============================================================
// verrou.js — le verrou de l'application (CPT-09)
// ------------------------------------------------------------
// Un code PIN à l'ouverture, et l'empreinte (ou Windows Hello) quand le
// système la propose. C'est un verrou d'APPAREIL : il garde la bibliothèque
// d'un regard ou d'un enfant qui prend la tablette, il ne chiffre rien. Il
// vit donc sur l'appareil (localStorage), pas sur le compte.
//
// Quand verrouiller : à chaque nouvelle ouverture de l'application, et
// quand elle revient au premier plan après plus longtemps que le délai
// choisi. La décision est prise TÔT par theme.js (`data-verrou` sur <html>,
// qui masque la page avant qu'elle ne s'affiche) ; ce fichier dessine
// l'écran de déverrouillage et le réglage.
//
// Le code n'est jamais gardé en clair : PBKDF2-SHA-256, sel aléatoire. Sans
// `crypto.subtle` (une adresse http d'un autre appareil du réseau), le
// réglage n'est pas proposé : mieux vaut pas de verrou qu'un verrou qui
// garderait le code lisible.
// ============================================================
(function () {
    'use strict';
    if (window.MH && window.MH.verrou) return;   // chargé par theme.js ET par la page
    const CLE = 'inko_verrou';
    const OUVERT = 'inko_verrou_ok';       // sessionStorage : déverrouillé dans cette session
    const VU = 'inko_verrou_vu';           // localStorage : dernière mise en arrière-plan
    const CACHEES_OK = 'inko_cachees_ok';  // sessionStorage : catégories cachées montrées (CPT-10)
    const ITERATIONS = 150000;
    const DELAIS = [0, 1, 5, 15];          // minutes ; 0 = à chaque retour
    const SEUIL_MIN = 10000;               // une navigation entre deux pages n'est pas un départ

    const CHOIX_MS = 2000;                 // choisir un fichier sort de l'app, mais ce n'est pas la quitter
    let quittee = false;                   // app Android : vraiment quittée, pas une page qui en remplace une autre

    const lire = () => { try { return JSON.parse(localStorage.getItem(CLE) || 'null'); } catch (e) { return null; } };
    const ecrire = (c) => { try { if (c) localStorage.setItem(CLE, JSON.stringify(c)); else localStorage.removeItem(CLE); } catch (e) { /* stockage plein ou refusé */ } masquerApercu(); };
    const subtle = () => (window.isSecureContext && window.crypto && window.crypto.subtle) || null;
    const b64 = (u8) => btoa(String.fromCharCode(...new Uint8Array(u8)));
    const deB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

    async function empreinte(pin, sel, iterations) {
        const brute = await subtle().importKey('raw', new TextEncoder().encode(String(pin)), 'PBKDF2', false, ['deriveBits']);
        return b64(await subtle().deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: deB64(sel), iterations }, brute, 256));
    }

    /** Un code : 4 à 8 chiffres. */
    const pinValide = (pin) => /^\d{4,8}$/.test(String(pin || ''));

    async function definir(pin, { delai = 0 } = {}) {
        if (!subtle()) throw new Error('Verrou indisponible ici : ouvre Inko dans l’application, ou sur une adresse https.');
        if (!pinValide(pin)) throw new Error('Le code doit compter de 4 à 8 chiffres.');
        const sel = b64(crypto.getRandomValues(new Uint8Array(16)));
        const avant = lire() || {};
        ecrire({ sel, iterations: ITERATIONS, hash: await empreinte(pin, sel, ITERATIONS), delai: DELAIS.includes(+delai) ? +delai : 0, cle: avant.cle || null, essais: 0, attenteJusqua: 0 });
        marquerOuvert();
    }

    async function verifier(pin) {
        const c = lire();
        if (!c || !subtle()) return false;
        const ok = (await empreinte(pin, c.sel, c.iterations || ITERATIONS)) === c.hash;
        // Après cinq erreurs, une attente qui double : 30 s, 1 min, 2 min…
        const n = ok ? 0 : (c.essais || 0) + 1;
        const attente = !ok && n >= 5 ? 30000 * Math.pow(2, Math.min(n - 5, 6)) : 0;
        ecrire({ ...c, essais: n, attenteJusqua: attente ? Date.now() + attente : 0 });
        return ok;
    }

    function marquerOuvert() {
        try { sessionStorage.setItem(OUVERT, '1'); localStorage.removeItem(VU); } catch (e) { /* noop */ }
        quittee = false;
        document.documentElement.removeAttribute('data-verrou');
    }

    /** Faut-il verrouiller maintenant ? (même règle que theme.js) */
    function doitVerrouiller() {
        const c = lire();
        if (!c || !c.hash) return false;
        let ok = null, vu = 0;
        try { ok = sessionStorage.getItem(OUVERT); vu = +localStorage.getItem(VU) || 0; } catch (e) { return false; }
        if (!ok) return true;
        return !!vu && Date.now() - vu >= Math.max((c.delai || 0) * 60000, quittee ? 0 : SEUIL_MIN);
    }

    // ── L'empreinte : WebAuthn, vérifié ICI ───────────────────
    // Un authentificateur de la plateforme (empreinte, visage, Windows Hello)
    // qui exige la vérification de l'utilisateur. Rien ne part au serveur : le
    // verrou est local, la preuve aussi.
    // Dans l'application Android, WebAuthn n'existe pas : EmpreintePlugin.java ouvre
    // la fenêtre du système (MOB-25). La clé retenue est alors ce simple mot.
    const NATIF = 'natif';
    const greffon = () => window.Capacitor?.Plugins?.InkoEmpreinte || null;
    const traduit = (s) => window.MH?.trText?.(s) || s;   // cette fenêtre-là n'est pas dans la page
    const demanderAuTelephone = () => greffon().demander({ titre: traduit('Ouvrir Inko'), code: traduit('Utiliser le code') });

    async function empreinteDisponible() {
        try {
            if (greffon()) return !!(await greffon().disponible()).empreinte;
            return !!(window.isSecureContext && window.PublicKeyCredential
                && await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
        } catch (e) { return false; }
    }
    async function activerEmpreinte() {
        const c = lire();
        if (!c) throw new Error('Choisis d’abord un code.');
        if (greffon()) {
            if (!(await demanderAuTelephone()).ok) throw new Error('Empreinte non reconnue');
            ecrire({ ...lire(), cle: NATIF });
            return;
        }
        const cred = await navigator.credentials.create({ publicKey: {
            challenge: crypto.getRandomValues(new Uint8Array(32)),
            rp: { name: 'Inko' },
            user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'inko-verrou', displayName: 'Verrou d’Inko' },
            pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
            authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
            timeout: 60000,
        } });
        ecrire({ ...lire(), cle: b64(cred.rawId) });
    }
    function retirerEmpreinte() { const c = lire(); if (c) ecrire({ ...c, cle: null }); }
    /** true, false, ou null si la personne a préféré taper son code. */
    async function parEmpreinte() {
        const c = lire();
        if (!c || !c.cle) return false;
        try {
            if (greffon()) { const r = await demanderAuTelephone(); return r.ok || (r.annule ? null : false); }
            await navigator.credentials.get({ publicKey: {
                challenge: crypto.getRandomValues(new Uint8Array(32)),
                allowCredentials: [{ type: 'public-key', id: deB64(c.cle) }],
                userVerification: 'required', timeout: 60000,
            } });
            return true;
        } catch (e) { return false; }
    }

    // ── L'écran du code ───────────────────────────────────────
    // Deux usages : le verrou à l'ouverture, qui masque toute la page et ne
    // se ferme qu'avec le code ; et une demande ponctuelle (montrer les
    // catégories cachées, CPT-10), qu'on peut annuler.
    function boite({ titre, annulable, surOk, surAnnule = () => {} }) {
        const el = document.createElement('div');
        el.className = 'mh-verrou' + (annulable ? ' mh-verrou--demande' : '');
        el.setAttribute('role', 'dialog');
        el.setAttribute('aria-modal', 'true');
        el.setAttribute('aria-labelledby', 'mhVerrouTitre');
        const c = lire();
        el.innerHTML = `
            <form class="mh-verrou-boite" novalidate>
                <h1 id="mhVerrouTitre"></h1>
                <label for="mhVerrouCode">Code</label>
                <input id="mhVerrouCode" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="8" autocomplete="off" required>
                <p class="mh-verrou-erreur" role="alert"></p>
                <button type="submit" class="btn btn-primary">Déverrouiller</button>
                ${c && c.cle ? '<button type="button" class="btn btn-secondary" data-empreinte>Empreinte ou visage</button>' : ''}
                ${annulable ? '<button type="button" class="btn btn-ghost btn-sm" data-annuler>Annuler</button>'
                            : '<button type="button" class="btn btn-ghost btn-sm" data-oubli>Code oublié ?</button>'}
            </form>`;
        el.querySelector('h1').textContent = titre;
        document.body.appendChild(el);
        // Le clavier reste dans l'écran : Tab ne doit pas atteindre la page masquée.
        const lacherFocus = window.MH && window.MH.piegerFocus ? window.MH.piegerFocus(el) : () => {};
        const champ = /** @type {HTMLInputElement} */ (el.querySelector('#mhVerrouCode'));
        const err = el.querySelector('.mh-verrou-erreur');
        let fini = false;
        const fermer = (ok) => {
            if (fini) return;
            fini = true;
            lacherFocus(); el.remove();
            if (ok) surOk(); else surAnnule();
        };
        el.querySelector('form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const cfg = lire();
            if (cfg && cfg.attenteJusqua > Date.now()) {
                err.textContent = `Trop d’essais. Réessaie dans ${Math.ceil((cfg.attenteJusqua - Date.now()) / 1000)} s.`;
                return;
            }
            if (await verifier(champ.value)) { fermer(true); return; }
            champ.value = '';
            err.textContent = 'Code incorrect.';
            champ.focus();
        });
        el.querySelector('[data-empreinte]')?.addEventListener('click', async () => {
            const r = await parEmpreinte();
            if (r) { fermer(true); return; }
            err.textContent = r === null ? '' : 'Empreinte non reconnue. Saisis le code.';
            champ.focus();
        });
        if (annulable) {
            el.querySelector('[data-annuler]').addEventListener('click', () => fermer(false));
            // Échap ferme la demande seule : la feuille dessous (piegerFocus écoute
            // le document) ne doit pas se fermer avec.
            el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fermer(false); } });
        }
        el.querySelector('[data-oubli]')?.addEventListener('click', async () => {
            err.textContent = '';
            const p = document.createElement('p');
            p.className = 'mh-verrou-oubli';
            // Sur le téléphone il n'y a pas de compte à redemander : se déconnecter
            // ouvrait la bibliothèque à n'importe qui. Le verrouillage du téléphone, lui,
            // prouve que c'est son propriétaire.
            if (greffon()) {
                const { ecran: protege } = await greffon().disponible().catch(() => ({ ecran: false }));
                p.textContent = protege ? 'Confirme avec le verrouillage de ton téléphone. Le code d’Inko sera retiré, et tu pourras en choisir un autre.'
                    : 'Ce téléphone n’a pas de verrouillage d’écran : Inko ne peut pas savoir que c’est toi. Réinstaller l’application retire le code, mais efface aussi ta bibliothèque.';
                const t = document.createElement('button');
                t.type = 'button'; t.className = 'btn btn-secondary'; t.textContent = 'Confirmer avec le téléphone';
                t.addEventListener('click', async () => {
                    if (!(await greffon().ecranDuTelephone({ titre: traduit('Retirer le code d’Inko') })).ok) { err.textContent = 'Le téléphone n’a pas confirmé.'; return; }
                    ecrire(null); fermer(true);
                });
                el.querySelector('[data-oubli]').replaceWith(p, ...(protege ? [t] : []));
                return;
            }
            p.textContent = 'Se déconnecter retire le verrou de cet appareil. Il faudra ensuite se reconnecter avec son compte.';
            const b = document.createElement('button');
            b.type = 'button'; b.className = 'btn btn-secondary'; b.textContent = 'Se déconnecter et retirer le verrou';
            b.addEventListener('click', () => {
                // La déconnexion appartient à api.js : il écoute cet événement,
                // déconnecte, puis retire le verrou. Une page sans api.js
                // (404) renvoie vers l'accueil, qui l'a.
                const ev = new CustomEvent('inko:verrou-oubli', { cancelable: true });
                document.dispatchEvent(ev);
                if (!ev.defaultPrevented) location.replace('accueil.html');
            });
            el.querySelector('[data-oubli]').replaceWith(p, b);
        });
        setTimeout(() => { const a = document.activeElement; if (!fini && (a === el || !el.contains(a))) champ.focus(); }, 30);
        const proposer = () => { if (c && c.cle) setTimeout(() => { if (!fini) el.querySelector('[data-empreinte]')?.click(); }, 300); };
        proposer();
        return { proposer };
    }

    let ecran = null;
    function afficher() {
        // Déjà verrouillé : partir avait fermé la fenêtre de l'empreinte, on la propose de nouveau.
        if (ecran) { ecran.proposer(); return; }
        if (!lire()) return;
        // Ce qu'on avait montré derrière le code se referme avec l'application.
        try { sessionStorage.removeItem(CACHEES_OK); } catch (e) { /* noop */ }
        document.documentElement.setAttribute('data-verrou', '');
        ecran = boite({ titre: 'Inko est verrouillé', annulable: false, surOk: () => { ecran = null; marquerOuvert(); } });
    }

    /** Redemande le code, même déverrouillé. Rend true s'il est donné. */
    function demander(titre = 'Code d’Inko') {
        if (!lire()) return Promise.resolve(false);
        return new Promise((resoudre) => {
            boite({ titre, annulable: true, surOk: () => resoudre(true), surAnnule: () => resoudre(false) });
        });
    }

    /**
     * Dans l'application, le système dit quand on la quitte : pas besoin des dix
     * secondes, qui laissaient Inko ouvert à qui y revenait aussitôt.
     */
    function surveillerApplication() {
        const natif = window.Capacitor?.Plugins;
        if (!natif?.InkoEmpreinte) return;
        masquerApercu();
        let choix = 0;
        document.addEventListener('click', (e) => { if (e.target.closest?.('input[type="file"]')) choix = Date.now(); }, true);
        natif.App?.addListener?.('appStateChange', ({ isActive }) => {
            const c = lire();
            if (isActive || !c || Date.now() - choix < CHOIX_MS) return;
            quittee = true;
            try { if (!localStorage.getItem(VU)) localStorage.setItem(VU, String(Date.now())); } catch (e) { /* noop */ }
            if (!c.delai) document.documentElement.setAttribute('data-verrou', '');   // rien à voir au retour, même un instant
        });
    }
    /** Avec un code, la vue des applications récentes ne montre pas la page. */
    const masquerApercu = () => { greffon()?.masquerApercu?.({ masque: !!lire() })?.catch?.(() => {}); };

    function surveiller() {
        surveillerApplication();
        document.addEventListener('visibilitychange', () => {
            if (!lire()) return;
            if (document.visibilityState === 'hidden') {
                try { if (!localStorage.getItem(VU)) localStorage.setItem(VU, String(Date.now())); } catch (e) { /* noop */ }
            } else if (doitVerrouiller()) {
                try { sessionStorage.removeItem(OUVERT); } catch (e) { /* noop */ }
                afficher();
            } else {
                quittee = false;
                document.documentElement.removeAttribute('data-verrou');
                try { localStorage.removeItem(VU); } catch (e) { /* noop */ }
            }
        });
    }

    window.MH = window.MH || {};
    window.MH.verrou = {
        definir, verifier, doitVerrouiller, afficher, demander, pinValide, lire, ecrire, subtle,
        empreinteDisponible, activerEmpreinte, retirerEmpreinte, actif: () => !!lire(), _cles: { CLE, OUVERT, VU, CACHEES_OK },
    };

    surveiller();
    const demarrer = () => {
        if (doitVerrouiller()) afficher(); else marquerOuvert();
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', demarrer); else demarrer();
})();
