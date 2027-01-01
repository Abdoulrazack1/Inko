// ============================================================
// natif.js — la couche Android, et rien d'autre
// ------------------------------------------------------------
// Chargé UNIQUEMENT dans l'APK (injecté par `scripts/mobile/build-mobile-www.js`),
// avant `hub.js`. Il expose `window.INKO_NATIF`, dont TOUTES les méthodes sont
// sûres à appeler sur le web : elles n'y font simplement rien.
//
// ── Pourquoi un adaptateur, et pas des appels directs ───────
//
// Les greffons Capacitor n'existent que dans l'APK. Les appeler directement
// depuis `chapitre.js` ou `downloads.js` obligerait chacun de ces fichiers à
// savoir s'il tourne dans une application ou dans un navigateur — vingt
// endroits à protéger, et le premier oubli casse le SITE, pas l'app. La
// détection se fait donc une seule fois, ici.
//
// Aucun `import` : le projet n'a pas d'empaqueteur, et n'en a pas besoin. Le
// pont Capacitor expose les greffons enregistrés sur `window.Capacitor.Plugins`
// dès l'injection de son runtime, avant tout script de page.
(function () {
    'use strict';

    const P = () => (window.Capacitor && window.Capacitor.Plugins) || {};
    const dansApp = !!(window.Capacitor && window.Capacitor.isNativePlatform
        && window.Capacitor.isNativePlatform());
    // Le CSS s'appuie sur cette classe pour l'habillage « application »
    // (pas de pied de page de site, pas de surbrillance au toucher…).
    if (dansApp) document.documentElement.classList.add('inko-app');

    /**
     * MOB-42 : parler au PC sans figer l'app.
     *
     * Android sert les fichiers de l'app un par un, et Capacitor fait passer
     * les `fetch` GET vers l'extérieur par ce même guichet, qui attend alors la
     * connexion et la réponse. PC éteint ou recherche longue : plus aucune page
     * ne s'ouvrait pendant ce temps. Les écritures passent déjà par le client
     * natif, qui attend à part ; les lectures de l'API le prennent aussi.
     * Les fichiers (livres, images) gardent `fetch`, qui les lit au fil de l'eau.
     */
    const fetchDOrigine = window.fetch;
    if (dansApp && window.Capacitor.getPlatform?.() === 'android' && fetchDOrigine) window.fetch = function (quoi, o = {}) {
        const url = typeof quoi === 'string' ? quoi : '', H = P().CapacitorHttp;
        const entetes = new Headers(o.headers || {});
        const lecture = /^get$/i.test(o.method || 'GET') && /^https?:\/\/[^?#]*\/api\//.test(url) && !url.startsWith(location.origin + '/')
            && (/json/.test(entetes.get('accept') || '') || /\/api\/health$/.test(url));
        if (!lecture || !H) return fetchDOrigine.apply(this, arguments);
        return new Promise((ok, ko) => {
            const arret = () => ko(Object.assign(new Error('abort'), { name: 'AbortError' }));
            if (o.signal?.aborted) { arret(); return; }
            o.signal?.addEventListener('abort', arret, { once: true });
            H.request({ url, method: 'GET', headers: Object.fromEntries(entetes), responseType: 'text', connectTimeout: 10000, readTimeout: 600000 }).then((r) => {
                const h = new Headers();
                for (const [k, v] of Object.entries(r.headers || {})) try { h.set(k, v); } catch (_) { /* en-tête mal formé : on s'en passe */ }
                // Android rend le JSON déjà lu ; `Response` attend du texte.
                const lu = /json/i.test(h.get('content-type') || '') && !(typeof r.data === 'string' && r.status >= 400);
                ok(new Response([204, 205, 304].includes(r.status) ? null : lu ? JSON.stringify(r.data) : r.data, { status: r.status, headers: h }));
            }).catch((e) => ko(new TypeError(e?.message || 'Failed to fetch')));
        });
    };

    // Toute méthode peut échouer : un greffon absent, une permission refusée,
    // une version d'Android qui ne l'implémente pas. Aucune de ces situations
    // ne doit interrompre ce que l'utilisateur était en train de faire — la
    // couche native est un CONFORT, jamais un passage obligé.
    async function sûr(fn, defaut) {
        try { return await fn(); } catch (e) { window.MH?.err?.('natif.js', e); return defaut; }
    }

    const N = {
        dansApp,

        // ── Retour physique (P2.7 / IX.7) ───────────────────
        // Poser un écouteur DÉSACTIVE le comportement par défaut de Capacitor.
        // Il faut donc le réécrire en entier, et c'est justement l'occasion :
        // le défaut ne connaît ni nos surcouches ni les téléchargements en
        // cours.
        async retour() {
            terminer();
            // 1. Une surcouche ouverte ? On la ferme, et on ne quitte rien.
            //    `MH.retour` a poussé une entrée d'historique pour ça.
            if (window.MH?.retour?.taille?.()) { history.back(); return; }

            // 2. Un écran empilé ? On revient. `history.length > 1` suffit :
            //    chaque page d'Inko est un document, donc une entrée.
            if (window.history.length > 1 && !estAccueil()) { history.back(); return; }

            // 3. On est à la racine : quitter. Mais un téléchargement en
            //    cours meurt avec le processus, et l'utilisateur ne le sait
            //    pas — il a lancé dix chapitres pour le train et referme
            //    l'app en croyant qu'ils continuent.
            const enCours = await telechargementsEnCours();
            if (enCours) {
                const ok = await (window.MH?.confirm
                    ? window.MH.confirm(
                        enCours + ' téléchargement(s) en cours. Quitter maintenant '
                        + 'les interrompra — ils reprendront à la prochaine ouverture, '
                        + 'mais rien ne se téléchargera d’ici là.',
                        { okText: 'Quitter quand même', cancelText: 'Rester', danger: true })
                    : Promise.resolve(true));
                if (!ok) return;
            }
            sûr(() => P().App.exitApp());
        },

        // ── Retour prédictif (UXD-16) ───────────────────────
        // Android 14 montre où mène le geste avant qu'on lâche. À la racine,
        // c'est lui qui anime la sortie ; ailleurs il nous donne l'avancement
        // du doigt, et la feuille — ou l'écran — le suit.
        gesteSuivi(avance, aDroite) {
            const el = suiveur();
            if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
            // Le doigt entraîne vite, puis résiste : l'effet reste un aperçu.
            const a = Math.min(1, Math.max(0, avance)), force = 1 - (1 - a) * (1 - a);
            el.classList.add('geste-retour');
            el.style.transition = 'none';
            el.style.transform = el.matches(FEUILLES)
                ? `translateY(${(force * 28).toFixed(1)}%)`
                : `translateX(${(force * (aDroite ? -24 : 24)).toFixed(1)}px) scale(${(1 - force * 0.06).toFixed(3)})`;
        },
        gesteAnnule() { relacher(true); },

        installerRetour() {
            const App = P().App;
            if (!App || !App.addListener) return false;
            App.addListener('backButton', () => N.retour());
            const R = P().InkoRetour;
            if (R) {
                // `history.length` compte aussi les pages d'AVANT une entrée
                // rendue : à la racine, seul l'accueil fait foi.
                let annonce = null;
                const annoncer = async () => {
                    const pris = !!window.MH?.retour?.taille?.() || !(estAccueil() || window.history.length <= 1)
                        || !!(await telechargementsEnCours());
                    if (pris === annonce) return;
                    annonce = pris;
                    // Les deux rappels ensemble : tant qu'un seul écoute, Android
                    // croit que l'application prendra le geste, et n'anime rien.
                    await sûr(() => App.toggleBackButtonHandler?.({ enabled: pris }));
                    await sûr(() => R.etat({ pris }));
                };
                annoncer();
                window.addEventListener('inko:surcouches', () => setTimeout(annoncer));
                window.addEventListener('pageshow', (e) => { if (!e.persisted) return; annonce = null; relacher(false); annoncer(); });
                // Un téléchargement commence ou finit sans prévenir personne.
                setInterval(() => { if (!document.hidden) annoncer(); }, 2000);
            }
            return true;
        },

        // ── Lecteur (IX.8) ──────────────────────────────────
        // « Au repos : rien. » La barre d'état fait partie de ce rien : une
        // planche qui s'arrête 24 px sous le haut de l'écran n'est pas
        // immersive, et l'heure au-dessus d'une case de manga est du bruit.
        immersion(actif) {
            const SB = P().StatusBar;
            if (!SB) return Promise.resolve(false);
            return sûr(async () => {
                if (actif) await SB.hide();
                else await SB.show();
                return true;
            }, false);
        },

        /**
         * Verrouille l'orientation. IX.8 : en lecture, une rotation
         * involontaire — on se retourne dans son lit — recompose la planche et
         * fait perdre sa place. Le verrou est un RÉGLAGE, jamais un défaut :
         * la double page en paysage a aussi ses adeptes.
         * @param {'portrait'|'landscape'|null} mode  null = libère
         */
        orientation(mode) {
            const SO = P().ScreenOrientation;
            if (!SO) return Promise.resolve(false);
            return sûr(async () => {
                if (!mode) { await SO.unlock(); return true; }
                await SO.lock({ orientation: mode });
                return true;
            }, false);
        },

        async orientationActuelle() {
            const SO = P().ScreenOrientation;
            if (!SO) return (screen.orientation?.type || '').startsWith('landscape') ? 'landscape' : 'portrait';
            const r = await sûr(() => SO.orientation(), null);
            return r && /landscape/.test(r.type || '') ? 'landscape' : 'portrait';
        },

        // ── Retour haptique ─────────────────────────────────
        // `navigator.vibrate` marche dans le WebView, mais rend la MÊME
        // secousse pour un appui long et pour une erreur. Les motifs d'Android
        // sont calibrés et reconnaissables sans regarder l'écran.
        vibrer(genre) {
            const H = P().Haptics;
            if (!H) {
                try { navigator.vibrate?.(genre === 'lourd' ? 25 : 15); } catch (e) { /* refusée */ }
                return Promise.resolve(false);
            }
            return sûr(async () => {
                if (genre === 'succes') await H.notification({ type: 'SUCCESS' });
                else if (genre === 'erreur') await H.notification({ type: 'ERROR' });
                else if (genre === 'avertissement') await H.notification({ type: 'WARNING' });
                else if (genre === 'selection') { await H.selectionStart(); await H.selectionChanged(); await H.selectionEnd(); }
                else await H.impact({ style: genre === 'lourd' ? 'HEAVY' : 'LIGHT' });
                return true;
            }, false);
        },

        // ── Réseau (VIII.44) ────────────────────────────────
        // « Le téléphone change de Wi-Fi (maison → travail) : détection,
        // bascule hors ligne, reprise au retour — sans intervention. »
        //
        // Sans ça, on quitte la maison et l'app continue d'appeler une adresse
        // locale qui ne désigne plus rien : trente secondes d'attente par page,
        // puis une erreur réseau qui n'explique rien.
        surReseau(rappel) {
            const Net = P().Network;
            if (!Net || !Net.addListener) {
                // Repli navigateur : moins fin — il ne distingue pas un
                // changement de réseau d'une simple reconnexion — mais il
                // couvre le cas qui compte, la perte de lien.
                window.addEventListener('online', () => rappel({ connecte: true, type: 'inconnu' }));
                window.addEventListener('offline', () => rappel({ connecte: false, type: 'aucun' }));
                return false;
            }
            // Android prévient à chaque variation du signal, toutes les deux ou trois secondes
            // en Wi-Fi : sans ce tri, le téléphone relié se resynchronisait sans fin.
            let dernier = '';
            Net.addListener('networkStatusChange', (s) => {
                const cle = s.connected ? s.connectionType || 'inconnu' : 'aucun';
                if (cle === dernier) return;
                dernier = cle;
                rappel({ connecte: !!s.connected, type: s.connectionType || 'inconnu' });
            });
            return true;
        },

        async reseau() {
            const Net = P().Network;
            if (!Net) return { connecte: navigator.onLine !== false, type: 'inconnu' };
            const s = await sûr(() => Net.getStatus(), null);
            return s ? { connecte: !!s.connected, type: s.connectionType || 'inconnu' }
                     : { connecte: navigator.onLine !== false, type: 'inconnu' };
        },

        // ── Découverte du hub (P2.8) ────────────────────────
        // Un WebView ne peut faire ni multicast ni socket brute : la découverte
        // passe par `NsdManager`, qui est DANS le framework Android.
        //
        // Elle ne CHOISIT pas. Elle rapporte ce qu'elle a vu, avec l'identité
        // que chaque hub annonce — et c'est `hub.js` qui décide, en comparant à
        // celle mémorisée lors de l'appairage. Se connecter au premier service
        // trouvé reviendrait à faire confiance à n'importe quelle machine du
        // réseau, ce que l'audit signale explicitement comme dangereux.
        /**
         * CNF-10 : ne plus parler qu'à un hub qui a cette clé (`null` : l'oublier).
         * false : application trop ancienne, le hub reste joint en http.
         */
        saitAncrer: () => !!P().InkoAncrage,
        ancrer(cle, hote) {
            const A = P().InkoAncrage;
            if (!A) return Promise.resolve(false);
            return sûr(async () => { await A.ancrer(cle ? { cle, hote } : {}); return true; }, false);
        },

        decouvrirHubs(dureeMs) {
            const D = P().InkoDecouverte;
            if (!D) return Promise.resolve({ hubs: [], raison: 'découverte indisponible' });
            return sûr(async () => {
                const r = await D.chercher({ dureeMs: dureeMs || 4000 });
                return { hubs: r.hubs || [], raison: r.raison || null };
            }, { hubs: [], raison: 'erreur de découverte' });
        },

        // ── Notifications (P2.5) ────────────────────────────
        // Le jeton FCM appartient à l'APPAREIL, pas au compte : le même
        // utilisateur sur deux téléphones en a deux, et révoquer un téléphone
        // perdu doit faire taire celui-là seulement.
        //
        // Rien n'est demandé au démarrage. Une demande d'autorisation sans
        // contexte se refuse d'un réflexe, et Android ne la repose plus : on
        // aurait perdu la fonction pour toujours, en échange de rien. Elle part
        // donc d'un geste explicite, depuis les réglages.
        async demanderNotifications() {
            const PN = P().PushNotifications;
            if (!PN) return { ok: false, raison: 'greffon absent' };
            return sûr(async () => {
                let p = await PN.checkPermissions();
                if (p.receive === 'prompt' || p.receive === 'prompt-with-rationale') {
                    p = await PN.requestPermissions();
                }
                if (p.receive !== 'granted') {
                    // VIII.47 : « Sans cette autorisation, {conséquence}. »
                    return { ok: false, raison: 'refusée',
                        consequence: 'tu ne seras pas prévenu des nouveaux chapitres ; '
                            + 'la vérification manuelle depuis la bibliothèque continue de marcher.' };
                }
                // Firebase passe par un hub : seul, le téléphone n'en a que faire.
                if (!window.INKO_HUB) return { ok: false, raison: 'sans PC' };
                const jeton = await new Promise((resolve) => {
                    // Un seul des deux arrive. Sans le minuteur, une erreur
                    // silencieuse de FCM laisserait l'écran de réglages figé
                    // sur « activation… » indéfiniment.
                    const fini = setTimeout(() => resolve(null), 15000);
                    PN.addListener('registration', (t) => { clearTimeout(fini); resolve(t.value || null); });
                    PN.addListener('registrationError', () => { clearTimeout(fini); resolve(null); });
                    PN.register();
                });
                if (!jeton) return { ok: false, raison: 'Google n’a pas délivré de jeton' };

                // ── Le canal doit EXISTER, sinon rien ne s'affiche ──
                // Depuis Android 8, une notification dont le `channel_id` est
                // inconnu est REJETÉE par le système — silencieusement. Le hub
                // envoie sur `chapitres` ; si ce canal n'a pas été créé ici,
                // tout part et rien n'arrive, et le diagnostic est
                // désespérant : le serveur dit « envoyé », Firebase dit
                // « délivré », et l'écran ne montre rien.
                //
                // Un canal DÉDIÉ, et pas celui par défaut : l'utilisateur peut
                // ainsi couper les alertes de chapitres depuis les paramètres
                // d'Android sans faire taire Inko en entier.
                await PN.createChannel({
                    id: 'chapitres',
                    name: 'Nouveaux chapitres',
                    description: 'Quand une série que tu suis publie un chapitre.',
                    importance: 3,        // par défaut : visible, sans son intrusif
                    // Écran verrouillé : 0 = privé. Le titre de l'œuvre n'y
                    // apparaît que si la personne autorise le contenu
                    // sensible dans les réglages d'Android ; sinon « Contenu
                    // masqué ». (1, public, l'imposait.) Android fige un canal
                    // à sa création : cela vaut pour les nouvelles
                    // installations, et chacun peut le régler dans Android.
                    visibility: 0,
                }).catch(() => { /* canal déjà présent, ou Android < 8 */ });

                installerOuvertureNotification();
                await window.API.devices.enregistrerJetonPush(jeton);
                return { ok: true };
            }, { ok: false, raison: 'erreur' });
        },

        /**
         * DL-07 : la notification de progression. Demandée au premier
         * téléchargement lancé à la main — le moment où elle sert —, une seule
         * fois : un refus est une réponse, et le téléchargement continue sans.
         */
        async demanderNotifTelechargement() {
            const PN = P().PushNotifications;
            if (!PN) return;
            await sûr(async () => {
                const p = await PN.checkPermissions();
                if (p.receive === 'prompt') await PN.requestPermissions();
            });
        },

        /**
         * Notifications SANS Firebase — le repli qui marche partout.
         *
         * FCM impose de créer un projet Google et de confier au serveur de
         * Google le fait de réveiller le téléphone. Pour un lecteur
         * AUTO-HÉBERGÉ dont le hub est le PC du salon, c'est une dépendance
         * étrange : passer par Mountain View pour apprendre qu'un chapitre est
         * arrivé sur une machine à trois mètres. Et sans les clés de
         * quelqu'un, la fonction n'existe pas du tout.
         *
         * Ici, le téléphone demande lui-même : `WorkManager` le réveille au
         * plus toutes les quinze minutes, il interroge le hub, et affiche ce
         * qui est nouveau. Aucun service Google, aucune clé, aucun compte.
         *
         * Les deux chemins coexistent : si FCM est configuré, il arrive plus
         * vite ; sinon celui-ci prend le relais. Ils lisent la MÊME source —
         * les notifications que le hub a déjà décidé de créer — donc jamais de
         * doublon de décision, seulement deux façons de l'apprendre.
         */
        async activerVeille(/** @type {any} */ { wifi } = {}) {
            const V = P().InkoVeille;
            if (!V) return { ok: false, raison: 'veille indisponible' };
            const url = window.INKO_HUB;
            const jeton = window.INKO_TOKEN;
            // MOB-29 : sans PC, le téléphone cherche lui-même dans ses sources.
            if (!url) {
                return sûr(async () => {
                    if (!V.configurerSeule) return { ok: false, raison: 'veille indisponible' };
                    const r = await V.configurerSeule(typeof wifi === 'boolean' ? { wifi } : {});
                    return { ok: true, transport: 'seule', wifi: !!r.wifi };
                }, { ok: false, raison: 'erreur' });
            }
            if (!jeton) {
                return { ok: false, raison: 'appareil pas encore appairé',
                    consequence: 'Appaire ce téléphone au hub, puis reviens activer les notifications.' };
            }
            return sûr(async () => {
                // On part de la notification la plus récente DÉJÀ existante :
                // au premier branchement, personne ne veut recevoir d'un coup
                // les trente notifications déjà lues sur le PC.
                let depuisId = 0;
                try {
                    const r = await window.API.notifications.list(1);
                    depuisId = (r && r.items && r.items[0] && r.items[0].id) || 0;
                } catch (e) { /* hub muet : on part de zéro, au pire un rappel */ }

                // MAJ-04 : `wifi` absent garde le réglage d'avant.
                const r = await V.configurer({ url, jeton, depuisId, ...(typeof wifi === 'boolean' ? { wifi } : {}) });
                return { ok: true, intervalleMinutes: r.intervalleMinutes || 15, transport: 'veille', wifi: !!r.wifi };
            }, { ok: false, raison: 'erreur' });
        },

        async arreterVeille() {
            const V = P().InkoVeille;
            if (!V) return false;
            return sûr(async () => { await V.arreter(); return true; }, false);
        },

        /** Plus de notification poussée : le hub oublie l'appareil d'abord, c'est lui qui les envoie. */
        async arreterNotifications() {
            return sûr(async () => {
                await window.API.devices.retirerJetonPush();
                await P().PushNotifications?.unregister?.();
                return true;
            }, false);
        },

        async etatVeille() {
            const V = P().InkoVeille;
            if (!V) return { configure: false };
            return sûr(() => V.etat(), { configure: false });
        },

        // ── Fichiers durables (P2.3) ────────────────────────
        // Le Cache API est « best-effort » : sous pression mémoire, Android le
        // vide sans prévenir. `navigator.storage.persist()` demande le mode
        // persistant, mais il peut être REFUSÉ — et il l'a été à l'essai.
        //
        // Le stockage privé de l'application, lui, n'est jamais évincé par le
        // système. C'est la seule promesse tenable pour « je télécharge dix
        // chapitres pour le train » : le seul cas où l'échec ne se rattrape
        // pas, puisqu'il n'y a plus de réseau pour recommencer.
        fichiersDisponibles() { return !!P().Filesystem; },

        /**
         * Écrit une réponse HTTP dans le stockage privé.
         * @returns {Promise<string|null>} l'URI du fichier, ou null
         */
        async ecrireFichier(chemin, blob) {
            const F = P().Filesystem;
            if (!F) return null;
            return sûr(async () => {
                // Base64 : le pont Capacitor ne transporte pas de binaire. Le
                // surcoût est de 33 %, payé une fois à l'écriture — la lecture,
                // elle, passe par `convertFileSrc` et ne traverse pas le pont.
                const b64 = await enBase64(blob);
                await F.writeFile({
                    path: chemin, data: b64, directory: 'DATA', recursive: true,
                });
                const { uri } = await F.getUri({ path: chemin, directory: 'DATA' });
                return uri || null;
            }, null);
        },

        /**
         * Transforme un URI de fichier en URL que le WebView sait charger.
         * Sans cette conversion, `file://` est bloqué par l'origine du WebView.
         */
        srcFichier(uri) {
            if (!uri) return null;
            // DL-06 : une page rangée dans un CBZ, lue par ImagesSources.java.
            if (/^cbz:/.test(uri)) return `${location.origin}/_inko_cbz_/${uri.slice(4)}`;
            try { return window.Capacitor?.convertFileSrc?.(uri) || null; }
            catch (e) { return null; }
        },

        async supprimerDossier(chemin) {
            const F = P().Filesystem;
            if (!F) return false;
            return sûr(async () => {
                await F.rmdir({ path: chemin, directory: 'DATA', recursive: true });
                return true;
            }, false);
        },

        // ── Touches de volume (IX.8) ────────────────────────
        // Le seul moyen de tourner une page SANS regarder l'écran ni changer
        // de prise : dans les transports, une main sur la barre, ou couché
        // dans le noir.
        //
        // La page DÉCLARE son intention plutôt que d'être interrogée à chaque
        // appui : `dispatchKeyEvent` doit répondre tout de suite si
        // l'événement est consommé, et attendre une réponse asynchrone
        // reviendrait à laisser passer la touche — donc à afficher le curseur
        // de volume du système par-dessus la planche à chaque page.
        toucherVolume(actif) {
            const V = P().InkoVolume;
            if (!V) return Promise.resolve(false);
            return sûr(async () => { await V.setActif({ actif: !!actif }); return true; }, false);
        },

        // ── Casque et montre (PLT-15) ───────────────────────
        // Le réglage est éteint au départ : pendant la lecture, ces boutons
        // ne commandent plus la musique.
        casquePossible() { return !!P().InkoCasque; },
        boutonsCasque(actif, titre = '', livre = '') {
            const C = P().InkoCasque;
            if (!C || (actif && window.Storage?.getPref?.('casque') !== 'on')) return Promise.resolve(false);
            return sûr(async () => { await C.setActif({ actif: !!actif, titre, livre }); return true; }, false);
        },

        // ── Identité de l'appareil ──────────────────────────
        // Le nom sert dans « Appareils connectés », côté PC, pour décider
        // lequel révoquer quand on en perd un. « Inko sur Linux armv8l » — ce
        // que rend `navigator.platform` — ne désigne rien : trois téléphones
        // de la maison porteraient le même nom.
        async nomAppareil() {
            const D = P().Device;
            if (!D) return null;
            const i = await sûr(() => D.getInfo(), null);
            if (!i) return null;
            const nom = [i.manufacturer, i.model].filter(Boolean).join(' ').trim();
            return nom || null;
        },
    };

    // Le pont Capacitor ne transporte que du texte : un binaire doit passer en
    // base64. `FileReader` plutôt que `btoa(String.fromCharCode(...))`, qui
    // dépasse la pile d'appels sur une planche de plusieurs centaines de
    // kilo-octets — un défaut qui n'apparaît QUE sur les grosses images, donc
    // jamais pendant les essais.
    function enBase64(blob) {
        return new Promise((resolve, reject) => {
            const fr = new FileReader();
            fr.onload = () => {
                const s = String(fr.result || '');
                const i = s.indexOf(',');
                resolve(i === -1 ? s : s.slice(i + 1));
            };
            fr.onerror = () => reject(fr.error || new Error('lecture impossible'));
            fr.readAsDataURL(blob);
        });
    }

    // Toucher une notification doit ouvrir CE chapitre, pas la page d'accueil.
    // Sans ça, on est prévenu qu'un chapitre est sorti, on touche, et on
    // atterrit sur l'accueil — d'où il faut retrouver la série à la main. La
    // notification perd alors la moitié de son intérêt.
    let _ouvertureInstallee = false;
    function installerOuvertureNotification() {
        if (_ouvertureInstallee) return;
        const PN = P().PushNotifications;
        if (!PN || !PN.addListener) return;
        _ouvertureInstallee = true;
        PN.addListener('pushNotificationActionPerformed', (action) => {
            const lien = action?.notification?.data?.link;
            if (!lien) return;
            // Le lien vient du hub, mais il transite par Google : on ne le
            // suit que s'il reste DANS l'application. Une URL absolue
            // ouvrirait un navigateur sur un site quelconque, avec la
            // notification d'Inko comme caution.
            // `//exemple.test/piege` passerait le motif ci-dessous — la barre
            // oblique fait partie de la classe. Ce n'est pas théorique : c'est
            // la forme d'URL protocole-relative, et elle est écrite exprès pour
            // ressembler à un chemin. Elle est écartée d'abord.
            if (/^\/\//.test(lien)) return;
            if (!/^\/[A-Za-z0-9_\-./?=&%]*$/.test(lien)) return;
            window.location.href = lien.replace(/^\//, '');
        });
    }

    // Ce qui suit le doigt : la surcouche du dessus, sinon l'écran.
    const FEUILLES = '.mh-feuille, .novel-settings-pop, .reader-settings-pop';
    function suiveur() {
        if (!window.MH?.retour?.taille?.()) return document.getElementById('main') || document.querySelector('main');
        const vus = [...document.querySelectorAll(FEUILLES + ', .mh-modal, .reader-pop, [role=menu], [role=dialog]')]
            .filter((e) => !e.closest('[hidden]') && e.getClientRects().length);
        return vus.pop() || null;
    }
    /** Le geste est allé au bout : la feuille finit sa descente, l'écran attend la page d'avant. */
    function terminer() {
        const el = /** @type {HTMLElement|null} */ (document.querySelector('.geste-retour'));
        if (!el) return;
        if (el.matches(FEUILLES)) { el.style.transition = 'transform var(--transition)'; el.style.transform = 'translateY(100%)'; }
        setTimeout(() => relacher(false), 600);
    }
    function relacher(anime) {
        document.querySelectorAll('.geste-retour').forEach((el) => {
            el.classList.remove('geste-retour');
            el.style.transition = anime ? 'transform var(--transition2)' : '';
            el.style.transform = '';
            if (anime) el.addEventListener('transitionend', () => { el.style.transition = ''; }, { once: true });
        });
    }

    function estAccueil() {
        const p = location.pathname.replace(/^.*\//, '');
        return !p || p === 'index.html' || p === 'accueil.html';
    }

    // Combien de téléchargements tournent ? `downloads.js` n'est pas présent
    // sur toutes les pages : son absence vaut « aucun ».
    async function telechargementsEnCours() {
        if (window.INKO_FOND) return 0;   // DL-07 : ils continuent application fermée
        try {
            const d = window.Downloads;
            if (!d || !d._active) return 0;
            let n = 0;
            d._active.forEach(t => { if (t && t.state === 'running') n++; });
            return n;
        } catch (e) { return 0; }
    }

    // ── Raccourcis de l'icône (P3.5) ────────────────────────
    // Android a déposé la page demandée ; on vient la chercher maintenant que
    // le document existe. Le sens est inversé exprès : faire naviguer le
    // WebView depuis `onCreate` partirait dans le vide — la page n'est pas
    // encore chargée — et un délai « qui marche la plupart du temps » échoue
    // précisément sur un téléphone lent, celui où le raccourci sert le plus.
    async function suivreRaccourci() {
        const R = P().InkoRaccourcis;
        if (!R) return;
        const r = await sûr(() => R.pageDemandee(), null);
        const page = r && r.page;
        if (!page) return;
        // On ne se déroute pas si on y est déjà : toucher « Bibliothèque »
        // depuis la bibliothèque provoquerait un rechargement complet pour
        // rien, et ferait perdre le défilement.
        if ((location.pathname + location.search).endsWith('/' + page)) return;
        window.location.href = page;
    }

    // ── Un livre reçu d'une autre application (MOB-23) ──────
    // « Ouvrir avec Inko » ou « Partager » depuis Fichiers, un mail, WhatsApp.
    // La page Importer fait le reste ; tant que personne n'est connecté, le
    // fichier attend côté Android et rien ne se perd.
    N.fichiersRecus = {
        prendre: async () => (await P().InkoOuverture.prendre()).fichiers || [],
        async lire(f) {
            const r = await fetch(f.adresse);
            if (!r.ok) throw new Error('L’application d’origine ne donne plus accès à ce fichier.');
            return new File([await r.blob()], f.nom);
        },
    };
    async function suivreOuvertures() {
        const O = P().InkoOuverture;
        if (!O) return;
        const nombre = await sûr(async () => (await O.enAttente()).nombre, 0);
        if (!nombre) return;
        await sûr(() => window.API?.ready, null);
        if (!window.API?.isLoggedIn?.()) return;
        if (window.MH?.importerRecus) window.MH.importerRecus();
        else if (!/\/import\.html$/.test(location.pathname)) window.location.href = 'import.html';
    }

    // ── Barres du système à la couleur du thème ─────────────
    // Capacitor les accorde au thème du téléphone ; celui d'Inko se choisit
    // dans l'application. La couleur est LUE dans la page plutôt que recopiée
    // ici : un sixième thème suivra tout seul. Lue sur <body> : le lecteur
    // redéfinit la sienne, et ses barres restaient blanches autour du noir.
    const clarte = (c) => {
        const m = /^#([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(c);
        return m ? (parseInt(m[1], 16) * 299 + parseInt(m[2], 16) * 587 + parseInt(m[3], 16) * 114) / 1000 : null;
    };
    N.peindreBarres = function () {
        const B = P().InkoBarres;
        if (!B) return Promise.resolve(false);
        return sûr(async () => {
            const lu = (e, nom) => getComputedStyle(e).getPropertyValue(nom).trim();
            const fond = lu(document.body || document.documentElement, '--bg');
            if (clarte(fond) == null) return false;
            // L'en-tête et les onglets ont leur propre teinte : les barres la
            // prolongent. Un lecteur n'a ni l'un ni l'autre.
            const cadre = lu(document.documentElement, '--cadre');
            const barres = fond === lu(document.documentElement, '--bg') && clarte(cadre) != null && !document.getElementById('novelWrap') ? cadre : fond;
            await B.peindre({ fond, barres, sombre: clarte(barres) < 128 });
            return true;
        }, false);
    };

    // ── La scène de démarrage (UXD-131) ─────────────────────
    // Elle partait dès que le thème était connu : une page encore vide passait
    // entre l'estampe et l'accueil. La page la lève quand son contenu est posé
    // et peint (deux images plus tard).
    let sceneLevee = false;
    N.leverScene = function () {
        const B = P().InkoBarres;
        if (sceneLevee || !B?.lever) return;
        sceneLevee = true;
        requestAnimationFrame(() => requestAnimationFrame(() => sûr(() => B.lever(), null)));
    };

    // ── Le clavier ouvert (UXD-15) ──────────────────────────
    // Android rétrécit la vue au-dessus du clavier : les onglets et le dock
    // montaient avec elle et mangeaient la moitié de ce qui restait. Ils
    // s'écartent le temps d'écrire (blocs.css), et le champ reste en vue.
    N.suivreClavier = function () {
        const racine = document.documentElement;
        const pleine = {};   // la plus grande hauteur vue, par largeur d'écran
        const ecrit = () => {
            const e = document.activeElement;
            return !!e && (e.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName));
        };
        const regarder = () => {
            const l = window.innerWidth, h = window.innerHeight;
            pleine[l] = Math.max(pleine[l] || 0, h);
            const ouvert = ecrit() && pleine[l] - h > 140;
            if (racine.hasAttribute('data-clavier') === ouvert) return;
            if (!ouvert) { racine.removeAttribute('data-clavier'); return; }
            racine.setAttribute('data-clavier', '');
            requestAnimationFrame(() => {
                const r = document.activeElement?.getBoundingClientRect();
                if (r && (r.bottom > window.innerHeight - 12 || r.top < 60)) document.activeElement.scrollIntoView({ block: 'center' });
            });
        };
        regarder();
        window.addEventListener('resize', regarder, { passive: true });
        document.addEventListener('focusout', () => setTimeout(regarder, 60));
    };

    window.INKO_NATIF = N;

    // Le retour physique s'installe tout de suite : c'est le seul greffon dont
    // l'absence se voit immédiatement, et l'installer plus tard laisserait une
    // fenêtre où le bouton retour quitte l'app depuis n'importe quel écran.
    if (dansApp) {
        N.installerRetour();
        N.suivreClavier();
        // Les jetons viennent de la feuille de style : on attend qu'elle soit lue.
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', N.peindreBarres);
        else N.peindreBarres();
        // Une page qui n'annonce pas son contenu, ou une source muette : on n'attend pas plus.
        window.addEventListener('load', () => setTimeout(N.leverScene, 2500));
        new MutationObserver(N.peindreBarres).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-papier'] });
        // Après le chargement : avant, `location.href` serait écrasé par la
        // navigation en cours.
        if (document.readyState === 'complete') suivreRaccourci();
        else window.addEventListener('load', suivreRaccourci);
        // Inko déjà ouvert : un widget, une notification ou l'icône demande une page.
        // Au retour à l'écran aussi, si l'annonce est passée pendant la veille.
        sûr(() => P().InkoRaccourcis?.addListener?.('demande', suivreRaccourci), null);
        document.addEventListener('visibilitychange', () => { if (!document.hidden && document.readyState === 'complete') suivreRaccourci(); });
        // Sans attendre « load » : la personne veut son livre, pas les images de l'accueil.
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', suivreOuvertures);
        else suivreOuvertures();
        // Inko déjà ouvert quand le livre arrive.
        P().InkoOuverture?.addListener?.('ouverture', suivreOuvertures);
    }
})();
