// ============================================================
// hub.js — à quel serveur ce téléphone parle-t-il ?
// ------------------------------------------------------------
// Chargé UNIQUEMENT dans l'APK (injecté par `scripts/mobile/build-mobile-www.js`),
// et AVANT `api.js`, qui lit `window.INKO_HUB` pour décider où partent ses
// appels.
//
// ── Le modèle, rappelé ──────────────────────────────────────
// L'app ne scrape rien. Les 9 extensions d'Inko utilisent `cheerio`, un repli
// `curl` pour contourner l'empreinte TLS bloquée par Cloudflare, et des
// en-têtes `Referer`/`User-Agent` qu'un navigateur INTERDIT de définir : un
// WebView ne peut structurellement pas les exécuter (audit VIII.2). Le
// téléphone est donc un client du hub — le PC, le NAS ou le VPS où tourne
// déjà Inko.
//
// ── Pourquoi aucune adresse par défaut ──────────────────────
// Une adresse de hub ne se devine pas. Pointer au hasard sur
// `192.168.1.1:8088` produirait un échec réseau que l'utilisateur ne saurait
// pas interpréter — il conclurait que l'app est cassée. Tant que rien n'est
// configuré, on affiche un écran qui DEMANDE l'adresse, et aucune requête ne
// part.
(function () {
    'use strict';

    const CLE = 'inko_hub_url';

    // API-10 : la version du contrat que CETTE app parle, et la plus ancienne
    // qu'elle accepte d'un hub. Le hub annonce les siennes dans /api/health
    // (server/lib/contrat-api.js). Un hub d'avant ce contrat n'annonce rien :
    // il parle le contrat 1.
    const API_CLIENT = 1;
    const API_HUB_MIN = 1;
    /** 'app' : l'app est trop ancienne pour ce hub ; 'hub' : l'inverse ; null : compatibles. */
    function ecartDeContrat(j) {
        const api = Number(j && j.api) || 1, apiMin = Number(j && j.apiMin) || 1;
        if (apiMin > API_CLIENT) return 'app';
        if (api < API_HUB_MIN) return 'hub';
        return null;
    }

    function lire() {
        try { return localStorage.getItem(CLE) || null; } catch (e) { return null; }
    }
    function ecrire(url) {
        try { localStorage.setItem(CLE, url); } catch (e) { /* stockage refusé */ }
    }

    /**
     * Normalise ce que l'utilisateur tape. On accepte large — « 192.168.1.34 »,
     * « 192.168.1.34:8088 », « http://192.168.1.34:8088/ » — parce qu'une
     * adresse saisie au doigt sur un téléphone est l'endroit où l'on fait le
     * plus de fautes de frappe, et refuser sur un slash final serait hostile.
     */
    function normaliser(saisie) {
        let s = String(saisie || '').trim();
        if (!s) return null;
        if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
        let u;
        try { u = new URL(s); } catch (e) { return null; }
        if (!u.hostname) return null;
        // Port par défaut d'Inko quand l'utilisateur n'en donne pas : c'est
        // celui qu'affiche le serveur au démarrage.
        if (!u.port && u.protocol === 'http:') u.port = '8088';
        return u.origin;
    }

    const CLE_JETON = 'inko_device_token';
    // VIII.44 : l'identite du hub auquel CET appareil s'est appaire. Le PC
    // recoit son adresse en DHCP ; au redemarrage de la box, `192.168.1.34`
    // devient `192.168.1.52`. Retenir une adresse, c'est retenir une place de
    // parking, pas une personne.
    const CLE_ID = 'inko_hub_id';
    function lireId() {
        try { return localStorage.getItem(CLE_ID) || null; } catch (e) { return null; }
    }
    function ecrireId(id) {
        try { if (id) localStorage.setItem(CLE_ID, id); } catch (e) { /* stockage refuse */ }
    }

    // CNF-10 : la clé du hub, lue dans le QR. Une fois posée, ce téléphone ne lui
    // parle plus qu'en https, et ne reconnaît que lui.
    const CLE_CLE = 'inko_hub_cle';
    function lireCle() {
        try { return localStorage.getItem(CLE_CLE) || null; } catch (e) { return null; }
    }

    window.INKO_HUB = lire();
    // Le jeton d'appareil est posé sur `window` avant `api.js`, qui s'en sert
    // comme Bearer : l'app n'a pas de cookie, l'origine du WebView n'étant pas
    // celle du hub.
    try { window.INKO_TOKEN = localStorage.getItem(CLE_JETON) || null; } catch (e) { window.INKO_TOKEN = null; }

    /**
     * Vérifie qu'un hub répond VRAIMENT, avant de l'enregistrer. Sans ce
     * contrôle, une adresse mal tapée serait acceptée en silence et toutes les
     * pages échoueraient ensuite, sans que rien ne désigne la cause.
     */
    async function tester(origine, verifierIdentite) {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 6000);
        try {
            const r = await fetch(origine + '/api/health', { signal: ctrl.signal, cache: 'no-store' });
            if (!r.ok) return { ok: false, raison: `le serveur a répondu ${r.status}` };
            const j = await r.json().catch(() => ({}));

            // ── VIII.44 : est-ce bien LE hub de cet appareil ? ──
            // Une adresse locale n'appartient a personne. Le bail DHCP qui
            // designait le PC hier peut designer la console de quelqu'un
            // d'autre aujourd'hui, et un serveur qui repond `/api/health` a
            // l'adresse memorisee est, sans cette verification, indistinguable
            // du bon.
            //
            // Le refus est EXPLICITE : se rabattre en silence sur le mode hors
            // ligne cacherait un demenagement du hub derriere une panne
            // reseau, et l'utilisateur chercherait des heures du mauvais cote.
            const attendu = verifierIdentite === false ? null : lireId();
            if (attendu && j.hubId && j.hubId !== attendu) {
                return { ok: false, autreHub: true, raison:
                    'ce n’est pas l’ordinateur auquel ce téléphone est lié' };
            }
            // Un hub plus ancien ne renvoie pas d'identite : on ne bloque pas
            // pour autant. Refuser de fonctionner avec un serveur qui n'a pas
            // encore ete mis a jour transformerait une amelioration en panne.
            return { ok: true, version: j.version || null, hubId: j.hubId || null, cle: j.cle || null, ecart: ecartDeContrat(j) };
        } catch (e) {
            return { ok: false, raison: e.name === 'AbortError'
                ? 'pas de réponse en 6 secondes'
                : 'injoignable' };
        } finally { clearTimeout(t); }
    }

    /**
     * Passe cette adresse en https avec la clé donnée, si le hub la prouve.
     * Rend l'adresse chiffrée, ou null : rien n'a alors changé.
     */
    async function chiffrer(origine, cle) {
        const ancrer = window.INKO_NATIF && window.INKO_NATIF.ancrer;
        if (!ancrer || !cle || !/^http:/.test(origine)) return null;
        const chiffree = origine.replace(/^http:/, 'https:');
        const avant = lireCle();
        if (!await ancrer(cle, new URL(chiffree).hostname)) return null;
        const r = await tester(chiffree, false);
        if (!r.ok) {
            await (avant && window.INKO_HUB ? ancrer(avant, new URL(window.INKO_HUB).hostname) : ancrer(null));
            return null;
        }
        try { localStorage.setItem(CLE_CLE, cle); } catch (e) { /* stockage refusé : redemandé au prochain départ */ }
        return chiffree;
    }

    /**
     * Appaire ce téléphone avec un code affiché sur le PC (audit VIII.5.1).
     * Le code fait foi : aucune authentification préalable n'est nécessaire,
     * et c'est LUI qui désigne le compte — treize comptes ont une
     * bibliothèque dans cette base, en supposer un ferait lire la mauvaise.
     */
    async function appairer(origine, code, idAttendu) {
        // Le nom sert cote PC, dans « Appareils connectes », a decider lequel
        // revoquer quand on en perd un. `navigator.platform` rend « Linux
        // armv8l » : trois telephones de la maison porteraient le meme nom, et
        // revoquer reviendrait a tirer au sort. Le greffon Device rend le
        // constructeur et le modele.
        const nom = (window.INKO_NATIF && await window.INKO_NATIF.nomAppareil())
            || navigator.userAgentData?.platform || navigator.platform || 'Téléphone';
        const r = await fetch(origine + '/api/devices/pair', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                code,
                nom: 'Inko sur ' + nom,
                plateforme: 'android',
                appVersion: '1.0.0',
            }),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) return { ok: false, raison: j.error || `le serveur a répondu ${r.status}` };

        // Le QR a ete lu devant le PC ; cette reponse est arrivee par le
        // reseau. Si les deux identites different, quelque chose s'est
        // interpose entre le telephone et le hub. On n'enregistre RIEN : un
        // appairage est un lien durable, et le nouer sur un doute reviendrait a
        // remettre la bibliotheque a l'intermediaire.
        if (idAttendu && j.hubId && j.hubId !== idAttendu) {
            return { ok: false, raison: 'L’ordinateur qui a répondu n’est pas celui du QR code. Rien n’a été enregistré.' };
        }

        try {
            localStorage.setItem(CLE_JETON, j.token);
            // Lié en http, à un hub plus ancien : la clé du précédent n'a plus cours.
            if (/^http:/.test(origine) && lireCle()) { localStorage.removeItem(CLE_CLE); window.INKO_NATIF?.ancrer?.(null); }
            ecrire(origine);
            // C'est ICI, et seulement ici, que le lien se noue : le QR ne
            // s'obtient que devant le PC. Tout controle ulterieur se compare a
            // cette valeur.
            ecrireId(j.hubId || null);
        } catch (e) { return { ok: false, raison: 'Ce téléphone refuse d’enregistrer la connexion.' }; }
        return { ok: true, user: j.user };
    }

    /**
     * Y a-t-il des chapitres téléchargés sur cet appareil ?
     *
     * C'est la question qui décide si un hub injoignable est un CUL-DE-SAC ou
     * une simple gêne. `downloads.js` range ses métadonnées dans IndexedDB
     * ('inko-dl' > 'chapters') ; on les compte sans charger le module, qui
     * n'est pas présent sur toutes les pages.
     */
    function chapitresHorsLigne() {
        return new Promise((resolve) => {
            let fini = false;
            const repondre = (n) => { if (!fini) { fini = true; resolve(n); } };
            // Une base qui ne s'ouvre pas ne doit pas bloquer le démarrage :
            // au pire, on se comporte comme s'il n'y avait rien.
            setTimeout(() => repondre(0), 2500);
            try {
                // ⚠ `indexedDB.open(nom)` SANS version CRÉE la base si elle
                // n'existe pas — vide, en version 1. `downloads.js` l'ouvre
                // ensuite en version 1, ne déclenche donc aucune mise à
                // niveau, et son magasin `chapters` n'est JAMAIS créé : plus
                // aucun téléchargement possible, définitivement, sur une
                // installation neuve.
                //
                // Constaté ici même : `version=1 stores=` (aucun magasin).
                // On reprend donc la MÊME création que `downloads.js`, pour
                // que la base soit valide quel que soit celui qui l'ouvre en
                // premier. Une simple lecture ne doit jamais laisser la
                // structure dans un état que personne d'autre ne peut réparer.
                const req = indexedDB.open('inko-dl', 1);
                req.onupgradeneeded = () => {
                    const db = req.result;
                    if (!db.objectStoreNames.contains('chapters')) {
                        const os = db.createObjectStore('chapters', { keyPath: 'chapterId' });
                        os.createIndex('mangaId', 'mangaId', { unique: false });
                    }
                };
                req.onerror = () => repondre(0);
                req.onblocked = () => repondre(0);
                req.onsuccess = () => {
                    const db = req.result;
                    if (!db.objectStoreNames.contains('chapters')) { repondre(0); return; }
                    const c = db.transaction('chapters', 'readonly').objectStore('chapters').count();
                    c.onsuccess = () => repondre(c.result || 0);
                    c.onerror = () => repondre(0);
                };
            } catch (e) { repondre(0); }
        });
    }

    /** Le QR encode `{ v, hub, code }`. On accepte aussi un code seul. */
    // Identite annoncee par le QR qui vient d'etre scanne. Elle sert de
    // TEMOIN : elle a ete obtenue physiquement devant le PC, la reponse
    // d'appairage vient du reseau. Les deux doivent coincider.
    let _idDuQR = null, _cleDuQR = null;

    function lireCharge(texte) {
        const t = String(texte || '').trim();
        if (!t) return null;
        if (t.startsWith('{')) {
            try {
                const o = JSON.parse(t);
                if (o && o.code) return { hub: o.hub || null, code: String(o.code).toUpperCase(), hubId: o.hubId || null, cle: o.cle || null };
            } catch (e) { /* pas du JSON : on tente le code seul */ }
        }
        if (/^[A-Z0-9]{4}-?[A-Z0-9]{4}$/i.test(t)) return { hub: null, code: t.toUpperCase() };
        return null;
    }

    const ICONES = {
        fermer: '<path d="M18 6 6 18M6 6l12 12"/>',
        qr: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2v2h-2zM14 18h2v2h-2zM18 18h2v2h-2z"/>',
    };
    const icone = (n) => '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONES[n] + '</svg>';

    /**
     * Un écran plein, posé sur la page. Sa place vient de hub.css, en
     * `!important` : mesuré, un voile dont la feuille de la page contredisait
     * la géométrie sortait en 48×48 px, présent et invisible.
     */
    function plein(id, titre, html) {
        const v = document.createElement('div');
        v.id = id;
        v.className = 'hub-plein';
        v.setAttribute('role', 'dialog');
        v.setAttribute('aria-modal', 'true');
        v.setAttribute('aria-labelledby', titre);
        v.innerHTML = html;
        document.body.appendChild(v);
        return v;
    }

    function ecran(messageInitial) {
        if (document.getElementById('inko-hub-config')) return;   // déjà affiché
        console.log('[inko-hub] ecran-configuration-affiche');
        const veil = plein('inko-hub-config', 'hubTitre', `
        <div class="hub-corps">
          <header class="hub-tete">
            <h1 id="hubTitre">Connecter un ordinateur</h1>
            <button type="button" class="btn btn-ghost btn-icon" id="hubFermer" aria-label="Fermer">${icone('fermer')}</button>
          </header>
          <p>Sur l’ordinateur, ouvre Paramètres, puis Appareils, et choisis « Afficher le code ».</p>
          <button type="button" class="btn btn-primary" id="hubScan">${icone('qr')}<span>Scanner le QR code</span></button>
          <form class="hub-form" id="hubForm" novalidate>
            <h2>Sans l’appareil photo</h2>
            <label for="hubAddr">Adresse de l’ordinateur</label>
            <div class="hub-ligne">
              <input class="champ" id="hubAddr" type="url" inputmode="url" autocapitalize="off" autocorrect="off"
                     spellcheck="false" placeholder="192.168.1.34:8088" value="${esc(lire() || '')}">
              <button type="button" class="btn btn-ghost" id="hubChercher">Chercher</button>
            </div>
            <label for="hubCode">Code affiché</label>
            <input class="champ hub-code" id="hubCode" type="text" inputmode="text" autocapitalize="characters" autocorrect="off"
                   autocomplete="off" spellcheck="false" placeholder="7F3A-92B1" maxlength="9">
            <p class="etat" id="hubEtat" role="status">${esc(messageInitial || '')}</p>
            <button type="submit" class="btn btn-secondary" id="hubGo">Connecter</button>
          </form>
          <p class="hub-aide">Les deux appareils doivent être sur le même Wi-Fi. Un code sert une seule fois, pendant 2 minutes.</p>
        </div>`);

        // On peut toujours repartir : l'app marche sans ordinateur. Le bouton
        // retour du téléphone ferme aussi, comme pour toute autre fenêtre.
        const retirer = () => { liberer?.(); veil.remove(); };
        const fermer = window.MH?.surcouche ? window.MH.surcouche(retirer) : retirer;
        const liberer = window.MH?.piegerFocus?.(veil, { surEchap: () => fermer() });
        veil.querySelector('#hubFermer').addEventListener('click', () => fermer());

        const champ = veil.querySelector('#hubAddr');
        const bouton = veil.querySelector('#hubGo');
        const etat = veil.querySelector('#hubEtat');

        const champCode = veil.querySelector('#hubCode');
        const boutonScan = veil.querySelector('#hubScan');
        const boutonChercher = veil.querySelector('#hubChercher');

        const dire = (texte, ton) => { etat.className = 'etat' + (ton ? ' ' + ton : ''); etat.textContent = texte; };

        // ── P2.8 : retrouver l'ordinateur sur le réseau ──────
        //
        // Taper « 192.168.1.34:8088 » au doigt est l'endroit où l'on fait le
        // plus de fautes de frappe — et l'adresse change toute seule au
        // renouvellement du bail DHCP. La découverte évite les deux.
        //
        // Le bouton reste VISIBLE même hors de l'application : il explique
        // alors pourquoi il ne peut rien faire. Un bouton qui disparaît laisse
        // croire que la fonction n'existe pas.
        const chercher = async (discret) => {
            if (!window.INKO_NATIF || !window.INKO_NATIF.decouvrirHubs) {
                if (!discret) dire('La recherche automatique n’existe que dans l’application Android. Saisis l’adresse à la main.', 'ko');
                return;
            }
            boutonChercher.disabled = true;
            dire('Recherche de l’ordinateur…');
            try {
                const r = await window.INKO_NATIF.decouvrirHubs(4000);
                const hubs = (r && r.hubs) || [];
                if (!hubs.length) {
                    // Le multicast est filtré sur beaucoup de réseaux : Wi-Fi
                    // invité, entreprise. Dire « rien trouvé » sans dire pourquoi
                    // ferait conclure que le PC est éteint.
                    dire(discret ? '' : 'Aucun ordinateur trouvé. Vérifie qu’Inko y est ouvert. Certains Wi-Fi bloquent la recherche : l’adresse saisie à la main marche quand même.', 'ko');
                    return;
                }
                // Un hub déjà connu passe devant : c'est presque toujours
                // celui qu'on cherche, et son identité le prouve.
                const connu = lireId();
                const prefere = hubs.find(h => connu && h.hubId === connu) || hubs[0];
                if (discret && champ.value) { dire(''); return; }   // saisie commencée entre-temps
                champ.value = prefere.url || ('http://' + prefere.hote + ':' + prefere.port);
                const nom = prefere.nom || champ.value;
                dire(hubs.length === 1 ? 'Trouvé : ' + nom
                    : hubs.length + ' ordinateurs trouvés. Le plus probable : ' + nom, 'ok');
            } catch (e) {
                dire(discret ? '' : 'Recherche impossible : ' + e.message, 'ko');
            } finally {
                boutonChercher.disabled = false;
            }
        };
        boutonChercher.addEventListener('click', () => chercher(false));
        if (!champ.value) chercher(true);

        const valider = async () => {
            const refuser = (texte) => { bouton.disabled = false; dire(texte, 'ko'); };
            let origine = normaliser(champ.value);
            if (!origine) { refuser('Cette adresse n’est pas valable.'); champ.focus(); return; }
            bouton.disabled = true;
            dire('Connexion à ' + origine + '…');

            // 1. Le serveur répond-il ? Sans ce contrôle, une adresse mal tapée
            //    serait acceptée en silence et toutes les pages échoueraient
            //    ensuite, sans que rien ne désigne la cause.
            const r = await tester(origine);
            if (!r.ok) { refuser(r.autreHub ? 'Ce n’est pas l’ordinateur auquel ce téléphone est lié.' : 'Pas de réponse à cette adresse. Vérifie que l’ordinateur est allumé, sur le même Wi-Fi.'); return; }

            // 2. Le code d’appairage désigne le COMPTE. Sans lui, on ne saurait
            //    pas quelle bibliothèque lire — et en supposer une ferait lire
            //    celle de quelqu’un d’autre (audit XVI.1).
            const code = String(champCode.value || '').trim().toUpperCase();
            if (!code) { refuser('L’ordinateur répond. Il manque le code qu’il affiche.'); champCode.focus(); return; }
            // 3. CNF-10 : chiffrer AVANT d'envoyer le code. Avec la clé du QR, un hub
            //    qui ne la prouve pas n'est pas le bon. Sans QR, on retient celle
            //    qu'il annonce ; s'il n'en a pas, il reste joint en http.
            const chiffree = await chiffrer(origine, _cleDuQR || r.cle);
            if (chiffree) origine = chiffree;
            else if (_cleDuQR && /^http:/.test(origine) && window.INKO_NATIF?.saitAncrer?.()) {
                refuser('L’ordinateur qui répond n’est pas celui du QR code. Rien n’a été enregistré.');
                return;
            }
            const a = await appairer(origine, code, _idDuQR);
            if (!a.ok) { refuser(a.raison); return; }
            dire('Connecté. Chargement…', 'ok');
            setTimeout(() => window.location.reload(), 500);
        };

        // Scan du QR — `BarcodeDetector` est présent dans le WebView Android
        // récent. Absent, on ne masque PAS le bouton : on explique, et la saisie
        // manuelle reste là. Un bouton qui disparaît laisse croire que la
        // fonction n’existe pas, là où un message dit quoi faire.
        boutonScan.addEventListener('click', async () => {
            if (!('BarcodeDetector' in window)) {
                dire('Cet appareil ne sait pas lire les QR codes. Saisis l’adresse et le code.', 'ko');
                return;
            }
            try {
                const flux = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
                const video = document.createElement('video');
                video.setAttribute('playsinline', '');
                video.srcObject = flux;
                const vue = document.createElement('div');
                vue.className = 'hub-plein hub-scan';
                vue.innerHTML = '<p>Vise le QR code affiché sur l’ordinateur.</p><button type="button" class="btn btn-secondary">Annuler</button>';
                vue.prepend(video);
                veil.appendChild(vue);
                await video.play();

                const detecteur = new window.BarcodeDetector({ formats: ['qr_code'] });
                const arreter = () => { flux.getTracks().forEach(t => t.stop()); vue.remove(); };
                const boucle = async () => {
                    if (!video.isConnected) return;
                    try {
                        const codes = await detecteur.detect(video);
                        if (codes.length) {
                            const charge = lireCharge(codes[0].rawValue);
                            if (charge) {
                                arreter();
                                _idDuQR = charge.hubId || null;
                                _cleDuQR = charge.cle || null;
                                if (charge.hub) champ.value = charge.hub;
                                champCode.value = charge.code;
                                valider();
                                return;
                            }
                        }
                    } catch (e) { /* image illisible : on retente */ }
                    requestAnimationFrame(boucle);
                };
                vue.querySelector('button').addEventListener('click', arreter);
                boucle();
            } catch (e) {
                dire(e.name === 'NotAllowedError' ? 'L’accès à l’appareil photo est refusé. Saisis l’adresse et le code.'
                    : 'L’appareil photo ne répond pas. Saisis l’adresse et le code.', 'ko');
            }
        });

        // La touche « Aller » du clavier passe de l'adresse au code, puis valide.
        veil.querySelector('#hubForm').addEventListener('submit', (e) => {
            e.preventDefault();
            if (document.activeElement === champ && !champCode.value) { champCode.focus(); return; }
            valider();
        });
    }

    // Trace lisible dans logcat (Capacitor y renvoie la console). Elle sert au
    // contrôle automatique de démarrage : sans elle, « l'écran de configuration
    // s'affiche-t-il ? » ne se vérifiait qu'à l'œil, sur une capture.
    console.log('[inko-hub] etat=' + (window.INKO_HUB ? 'configure:' + window.INKO_HUB : 'non-configure')
        + ' jeton=' + (window.INKO_TOKEN ? 'present' : 'absent'));

    /**
     * Le premier ecran, en mode autonome. Il PRESENTE, il ne barre pas :
     * un bouton pour continuer sans PC, un autre pour en connecter un.
     *
     * Il n'est montre qu'une fois. Reposer la question a chaque lancement
     * ferait de l'option un mur deguise — exactement ce qu'on retire.
     */
    function accueilAutonome() {
        // Trace lue par `scripts/mobile/emulateur-demarrage.sh` : c'est elle qui
        // prouve, sur un vrai Android, que l'app ne laisse pas l'utilisateur
        // devant une page vide sans issue.
        console.log('[inko-hub] accueil-autonome-affiche');
        const v = plein('inko-accueil-autonome', 'iaTitre', `
        <div class="hub-affiche scene-vague"><h1 id="iaTitre">Bienvenue dans Inko</h1></div>
        <div class="hub-corps">
          <p>Lis dès maintenant sur ce téléphone. Tes lectures, tes fichiers et tes notes y restent.</p>
          <button type="button" class="btn btn-primary" id="iaSeul">Commencer</button>
          <button type="button" class="btn btn-ghost" id="iaLier">Connecter un ordinateur</button>
          <p class="hub-aide">Un ordinateur où tourne Inko apporte ses sources et garde tes appareils à jour. Tu peux le connecter plus tard, dans Paramètres.</p>
        </div>`);
        window.MH?.piegerFocus?.(v);

        const retenir = () => { try { localStorage.setItem('inko_autonome_vu', '1'); } catch (e) { /* stockage refuse */ } };
        v.querySelector('#iaSeul').addEventListener('click', () => { retenir(); v.remove(); });
        v.querySelector('#iaLier').addEventListener('click', () => { retenir(); v.remove(); ecran(''); });
    }

    // ── Rien de configuré : l'app s'ouvre QUAND MEME ────────
    //
    // Le mur d'appairage a longtemps ete presente comme legitime : « sans hub
    // et sans rien de telecharge, il n'y a rien a montrer ». C'etait vrai de
    // l'implementation, pas de l'utilisateur. Installer une application et
    // tomber sur « configure un serveur » avant d'avoir rien vu, c'est lui
    // demander de meriter son acces — et la plupart des gens desinstallent.
    //
    // Le rapport est inverse : l'application s'ouvre, et connecter un PC
    // devient une OPTION, dans les parametres, quand on en veut plus. C'est
    // ce que fait Discord avec son QR code : l'app marche, et le scan ajoute
    // quelque chose.
    //
    // `INKO_AUTONOME` dit aux pages qu'elles ne doivent RIEN attendre du
    // reseau. Sans ce drapeau, `api.js` se rabat sur `localhost:8088` — une
    // adresse qui n'existe pas sur un telephone : chaque appel partirait
    // attendre un delai d'expiration, et l'app aurait l'air cassee plutot que
    // simplement non connectee.
    // Défini AVANT le retour anticipé ci-dessous : un téléphone jamais
    // appairé doit pouvoir ouvrir l'écran d'appairage depuis les réglages.
    window.INKO_changerHub = () => ecran('');

    if (!window.INKO_HUB) {
        window.INKO_AUTONOME = true;
        const ouvrir = () => chapitresHorsLigne().then((n) => {
            // Des chapitres deja la : la personne connait l'app, rien a presenter.
            // Sans PC n'est pas « hors ligne » (MOB-15) : ses sources repondent.
            // La vraie perte de reseau, global.js la dit.
            if (n) return;
            // Premiere ouverture : on presente le choix UNE fois, et on le
            // retient. Reposer la question a chaque lancement transformerait
            // l'option en mur deguise.
            // `localStorage` peut LEVER, pas seulement rendre null : navigation
            // privee, cookies bloques, certains WebView d'entreprise. Sans
            // cette garde, l'exception remontait dans la chaine de promesses
            // et l'ecran d'accueil ne s'affichait jamais — mesure faite dans
            // un navigateur qui refuse le stockage, ou l'appel a bien leve
            // « Access is denied for this document ».
            //
            // En cas de doute on MONTRE l'ecran : le revoir une fois de trop
            // est benin, ne jamais le voir laisse l'utilisateur devant une app
            // qui a l'air vide sans expliquer pourquoi.
            let dejaVu = false;
            try { dejaVu = !!localStorage.getItem('inko_autonome_vu'); } catch (e) { dejaVu = false; }
            if (!dejaVu) accueilAutonome();
        });
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ouvrir);
        else ouvrir();
        return;
    }

    // ── Appairé : le téléphone reste AUTONOME (modèle Spotify) ──
    //
    // Avant, appairer un PC faisait du téléphone un simple client : PC éteint,
    // il ne restait que les chapitres téléchargés. Désormais le téléphone lit
    // et écrit toujours chez lui ; `synchro.js` échange avec le PC dès qu'il
    // répond, et `api.js` ne lui confie que ce que le téléphone ne sait pas
    // faire seul.
    window.INKO_AUTONOME = true;

    // ── P2.3 : hub injoignable ≠ application inutile ────────
    // Première version : un hub qui ne répond plus rouvrait l'écran de
    // configuration, PAR-DESSUS tout. C'était un mur — et précisément dans le
    // métro, avec des chapitres téléchargés sur l'appareil, l'app devenait
    // inutilisable alors qu'elle avait tout ce qu'il fallait pour lire.
    //
    // La règle : on ne bloque QUE s'il n'y a rien à lire. Sinon on annonce le
    // mode hors ligne, on laisse la page ouverte, et on propose les deux
    // sorties utiles — les téléchargements, et la correction de l'adresse.
    /**
     * P2.8 / VIII.44, point 2 : « Re-découverte mDNS au démarrage : chercher
     * `_inko._tcp.local`, comparer le `hub_id` annoncé, mettre à jour
     * l'adresse EN SILENCE. »
     *
     * C'est le point qui rend le reste utile. Le bail DHCP change, le hub
     * déménage — et l'utilisateur n'a rien fait, ne comprend pas, et devrait
     * aller rescanner un QR devant le PC pour un événement dont il n'est pas
     * responsable.
     *
     * Le silence n'est possible QUE parce que l'identité existe : on ne
     * bascule que vers un hub dont le `hubId` annoncé est celui mémorisé à
     * l'appairage. Un hub inconnu, même seul sur le réseau, n'est jamais
     * adopté tout seul — c'est exactement le danger que l'audit signale.
     *
     * @returns {Promise<boolean>} true si l'adresse a été corrigée
     */
    async function retrouverParDecouverte() {
        const connu = lireId();
        if (!connu || !window.INKO_NATIF || !window.INKO_NATIF.decouvrirHubs) return false;
        const r = await window.INKO_NATIF.decouvrirHubs(4000);
        const cible = ((r && r.hubs) || []).find(h => h.hubId === connu);
        if (!cible || !cible.url) return false;
        // CNF-10 : l'annonce ne prouve rien. Un hub connu par sa clé doit la
        // montrer à sa nouvelle adresse ; jamais de retour au http.
        if (lireCle()) {
            if (cible.url.replace(/^http:/, 'https:') === window.INKO_HUB) return false;
            const chiffree = await chiffrer(cible.url, lireCle());
            if (!chiffree) return false;
            ecrire(chiffree);
            window.INKO_HUB = chiffree;
            return true;
        }
        if (cible.url === window.INKO_HUB) return false;

        // On VERIFIE avant d'écrire : une annonce mDNS peut être périmée (le
        // hub vient de s'éteindre, l'annonce met des minutes à expirer).
        // Écrire une adresse morte remplacerait une panne par une autre.
        const essai = await tester(cible.url);
        if (!essai.ok) return false;

        ecrire(cible.url);
        window.INKO_HUB = cible.url;
        console.log('[inko-hub] adresse corrigée par découverte : ' + cible.url);
        return true;
    }

    /**
     * API-10 : l'app et le hub ne parlent plus le même contrat. On ne bloque
     * pas — une partie peut encore marcher, et refuser transformerait une mise
     * à jour en panne — mais on dit QUOI mettre à jour, au lieu de laisser une
     * page planter sur un champ absent sans que rien ne désigne la cause.
     */
    function bandeauContrat(ecart, versionHub) {
        const v = versionHub ? ' (' + versionHub + ')' : '';
        annoncer({
            id: 'inko-contrat', ton: 'alerte',
            texte: ecart === 'app'
                ? 'Mets l’app à jour : la version d’Inko sur ton ordinateur' + v + ' est trop récente pour elle.'
                : 'Mets Inko à jour sur ton ordinateur : sa version' + v + ' est trop ancienne pour cette app.',
            croix: () => {},
        });
    }

    /** La carte de bas de page de l'app, dès que global.js est là pour la poser. */
    function annoncer(o) {
        if (window.MH?.annonce) return window.MH.annonce(o);
        window.addEventListener('load', () => window.MH?.annonce?.(o), { once: true });
        return null;
    }

    window.addEventListener('load', async () => {
        const r = await tester(window.INKO_HUB);
        // CNF-10 : un téléphone lié avant le chiffrement y passe sans rien demander.
        // Les pages suivantes partent de la nouvelle adresse.
        if (r.ok && r.hubId && r.hubId === lireId() && !lireCle()) {
            const chiffree = await chiffrer(window.INKO_HUB, r.cle);
            if (chiffree) ecrire(chiffree);
        }
        if (r.ok && r.ecart) bandeauContrat(r.ecart, r.version);
        if (r.ok) return;

        // Avant de conclure à une panne : le hub a peut-être simplement changé
        // d'adresse. On recharge alors la page, parce que les appels partis
        // avant la correction ont déjà échoué — et remettre chaque état à jour
        // un par un serait dix fois le même travail, fait dix fois à moitié.
        if (!r.autreHub && await retrouverParDecouverte()) {
            window.location.reload();
            return;
        }

        // Un AUTRE hub a repris l'adresse : ce n'est pas une panne reseau, et
        // le mode hors ligne serait un mensonge. On le dit, et on renvoie vers
        // le seul geste qui repare — refaire l'appairage devant le PC.
        if (r.autreHub) {
            ecran('Une autre machine a pris l’adresse ' + window.INKO_HUB + '. Scanne un nouveau code sur ton ordinateur.');
            return;
        }

        // Le PC ne répond pas : l'app continue seule. On le signale, sans
        // bloquer — c'est le cas normal hors de la maison.
        window.INKO_HORS_LIGNE = true;
        pastillePcAbsent(r.raison);
    });

    /** Pastille discrète « PC injoignable — mode autonome », refermable. */
    function pastillePcAbsent(raison) {
        let vu = false;
        try { vu = sessionStorage.getItem('inko_pc_absent_vu') === '1'; } catch (e) { vu = false; }
        if (vu) return;
        const el = annoncer({
            id: 'inko-pc-absent',
            texte: 'Ton ordinateur ne répond pas (' + raison + '). Continue ici : tout se synchronisera à son retour.',
            croix: () => { try { sessionStorage.setItem('inko_pc_absent_vu', '1'); } catch (e) { /* sans importance */ } },
        });
        setTimeout(() => el?.remove(), 9000);
    }

    function esc(t) {
        return String(t == null ? '' : t)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    // ── VIII.44 : le telephone change de Wi-Fi ──────────────
    // « Detection, bascule hors ligne, reprise au retour — sans
    // intervention. » Sans ca, on quitte la maison et l'app continue d'appeler
    // une adresse locale qui ne designe plus rien : trente secondes d'attente
    // par page, puis une erreur reseau qui n'explique pas qu'on a simplement
    // change de reseau.
    //
    // On ne bascule PAS a la moindre variation : un changement de reseau ne
    // dit pas que le hub est parti — il peut etre joignable depuis le nouveau.
    // On reteste, et c'est le resultat qui decide.
    if (window.INKO_NATIF) {
        let derniere = null;
        window.INKO_NATIF.surReseau(async (etat) => {
            const cle = etat.connecte ? etat.type : 'aucun';
            if (cle === derniere) return;           // meme etat : rien de neuf
            derniere = cle;

            if (!etat.connecte) {
                // Plus de reseau du tout : inutile de tester quoi que ce soit.
                // La personne, elle, l'apprend de global.js : un seul bandeau.
                if (!window.INKO_HORS_LIGNE && await chapitresHorsLigne()) window.INKO_HORS_LIGNE = true;
                return;
            }

            const r = await tester(window.INKO_HUB);
            if (r.ok) {
                // Le PC est revenu : l'app n'a jamais cessé de marcher, on
                // lève simplement le drapeau et on lance une synchronisation.
                window.INKO_HORS_LIGNE = false;
                document.getElementById('inko-pc-absent')?.remove();
                window.INKO_SYNCHRO?.synchroniser?.();
                return;
            }
            // Changer de réseau, c'est justement le moment où l'adresse du hub
            // n'est plus la bonne : on rentre chez soi, le PC a redémarré, la
            // box lui a donné un autre bail. La découverte le retrouve sans
            // rien demander.
            if (!r.autreHub && await retrouverParDecouverte()) {
                window.location.reload();
                return;
            }
            if (window.INKO_HORS_LIGNE) return;     // deja signale
            window.INKO_HORS_LIGNE = true;
            pastillePcAbsent(r.raison);
        });
    }

    // Permet de changer de hub depuis les réglages de l'app.
    window.INKO_changerHub = () => ecran('');
})();
