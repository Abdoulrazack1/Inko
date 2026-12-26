// ============================================================
// downloads.js — Téléchargement hors-ligne des chapitres
// ============================================================
// Métadonnées dans IndexedDB ('inko-dl' > 'chapters'),
// images dans le Cache API ('inko-offline'). Le service-worker
// sert ces images depuis le cache (online comme offline).
// Expose window.Downloads.
// ============================================================
(function () {
    'use strict';

    const DB_NAME = 'inko-dl';
    const STORE = 'chapters';
    const CACHE = 'inko-offline';

    function openDB() {
        return new Promise((resolve, reject) => {
            const req = indexedDB.open(DB_NAME, 1);
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains(STORE)) {
                    const os = db.createObjectStore(STORE, { keyPath: 'chapterId' });
                    os.createIndex('mangaId', 'mangaId', { unique: false });
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
    }

    function tx(db, mode) { return db.transaction(STORE, mode).objectStore(STORE); }
    function reqP(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }

    // MOB-32 : sur un profil enfant, ce que les autres ont téléchargé ne se voit pas.
    const visibles = async (liste) => (window.InkoLecteurSeul ? window.InkoLecteurSeul.visibles('chapitres', liste, (c) => c.chapterId) : liste);

    async function getMeta(chapterId) {
        const db = await openDB();
        const meta = await reqP(tx(db, 'readonly').get(chapterId));
        return meta && (await visibles([meta]))[0];
    }
    async function putMeta(meta) {
        const db = await openDB();
        return reqP(tx(db, 'readwrite').put(meta));
    }
    async function delMeta(chapterId) {
        const db = await openDB();
        return reqP(tx(db, 'readwrite').delete(chapterId));
    }
    /**
     * CPT-15 : sur un hub partagé, un compte peut être limité à tant de
     * chapitres par jour. Demandé au seul endroit par où passe tout
     * téléchargement. Un chapitre déjà gardé, même incomplet, ne compte pas ;
     * un hub muet ne bloque rien, il n'a rien refusé.
     */
    async function autoriser(chapterId) {
        const API = window.API;
        if (!API?.me?.noterTelechargement || !API.isLoggedIn?.() || (window.INKO_AUTONOME && !window.INKO_HUB)) return;
        if (await getMeta(chapterId).catch(() => null)) return;
        try { await API.me.noterTelechargement(String(chapterId)); }
        catch (e) {
            if (e?.data?.code !== 'QUOTA_TELECHARGEMENTS') return;
            throw Object.assign(new Error(e.data.error), { code: e.data.code });
        }
    }

    async function allMeta() {
        const db = await openDB();
        return visibles(await reqP(tx(db, 'readonly').getAll()));
    }

    // Un dossier par chapitre : supprimer un téléchargement redevient une
    // seule opération, au lieu d'énumérer des centaines de fichiers dont les
    // noms devraient être devinés à partir d'URL qu'on n'a plus.
    // L'identifiant est assaini : il vient d'une source distante, et il finit
    // dans un CHEMIN DE FICHIER — un `../` y serait une écriture hors du bac
    // à sable de l'application.
    // ── Les hotes qui refusent le CORS, retenus le temps de la session ──
    //
    // `fetchPage` tente chaque page en direct avant de se replier sur le
    // proxy, et c'est voulu : une reponse directe est non-opaque et evite de
    // faire transiter tout le volume par le hub. Mais rien ne retenait le
    // refus, donc la tentative vouee a l'echec etait refaite A CHAQUE PAGE.
    //
    // Mesure en telechargeant trois chapitres (source weebcentral, hote
    // `hot.planeptune.us`) : 393 erreurs de console, soit une requete perdue
    // par page. Le cout n'est pas que du bruit dans la console — c'est un
    // aller-retour reseau par page, sur l'operation la plus longue de
    // l'application, et une console si noyee qu'elle masque les vraies
    // erreurs.
    //
    // Portee SESSION, et pas `localStorage` : un hote peut changer de
    // configuration, et une memoire persistee serait fausse sans un mecanisme
    // d'expiration qui couterait plus cher que la tentative qu'il economise.
    // Au rechargement, une page paie une sonde et retrouve la reponse.
    const corsRefuse = new Set();
    const origineDe = (url) => {
        try { return new URL(url, location.href).origin; } catch (e) { return ''; }
    };

    function dossierChapitre(chapterId) {
        return 'chapitres/' + String(chapterId).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 120);
    }

    // L'extension ne sert qu'au diagnostic (ouvrir le dossier et reconnaître
    // les fichiers) : le WebView décide du type au contenu, pas au nom.
    function extensionDe(url) {
        const m = /\.(jpe?g|png|webp|gif|avif)(?:$|[?#])/i.exec(String(url || ''));
        return m ? '.' + m[1].toLowerCase() : '.img';
    }

    // DL-07 : dans l'application Android, le téléphone télécharge de son côté.
    // Ce qu'il a fini depuis la dernière visite est rangé avant qu'on regarde.
    const fond = () => window.INKO_FOND || null;
    const aJour = async () => { if (fond()) await fond().pret(); };

    const Downloads = {
        async has(chapterId) {
            await aJour();
            try { return !!(await getMeta(chapterId)); } catch (e) { return false; }
        },
        autoriser,

        // État des téléchargements en cours (audit B-4 + pause/reprise).
        // Machine à états par chapitre : 'running' | 'paused' | 'cancelled'.
        _active: new Map(),      // chapterId -> { state }
        isDownloading(chapterId) { return this._active.has(chapterId) || !!fond()?.tient(chapterId); },
        state(chapterId) {
            if (fond()?.tient(chapterId)) return window.DlFile?.enPause() ? 'paused' : 'running';
            return this._active.get(chapterId)?.state || null;
        },
        // Pour le téléphone, la file entière se met en pause : il n'en a qu'une.
        _file(chapterId, pause) {
            if (!fond()?.tient(chapterId) || !window.DlFile) return false;
            if (window.DlFile.enPause() !== pause) window.DlFile.basculerPause();
            return true;
        },
        cancel(chapterId) { if (fond()?.tient(chapterId) && window.DlFile) { window.DlFile.retirer(chapterId); return true; } const t = this._active.get(chapterId); if (t) { t.state = 'cancelled'; return true; } return false; },
        pause(chapterId)  { if (this._file(chapterId, true)) return true; const t = this._active.get(chapterId); if (t && t.state === 'running') { t.state = 'paused'; return true; } return false; },
        resume(chapterId) { if (this._file(chapterId, false)) return true; const t = this._active.get(chapterId); if (t && t.state === 'paused') { t.state = 'running'; return true; } return false; },

        // info : { mangaId, chapterId, chapterNum, mangaTitle, cover, source }
        // pages : [{ url, urlSaver }]  (déjà résolues)
        // Reprend là où un précédent essai s'était arrêté : les pages déjà en
        // cache sont sautées (permet la reprise après pause ET la relance d'un
        // téléchargement incomplet sans re-télécharger ce qui existe).
        async download(info, pages, onProgress) {
            if (!('caches' in window)) throw new Error('Cache API indisponible');
            await autoriser(info.chapterId);
            // Audit M5 : garde-fou de stockage — sur téléphone surtout, aucun
            // avertissement n'existait avant de saturer l'appareil.
            try {
                const st = await this.storage();
                if (st.quota && st.usage / st.quota > 0.9) {
                    window.MH?.toast?.(`Stockage presque plein (${Math.round(st.usage / 1048576)} Mo utilisés) — supprime d’anciens téléchargements.`);
                    throw new Error('Stockage de l\'appareil presque plein');
                }
                // FEA-13 : un téléchargement d'avance ne parle pas — il n'a pas été demandé.
                if (st.quota && st.usage / st.quota > 0.75 && !info.auto) {
                    window.MH?.toast?.('Attention : le stockage de l\'appareil se remplit.');
                }
            } catch (e) {
                if (/presque plein/.test(e.message)) throw e;
                window.MH?.err?.('downloads.js', e);   // estimate() indisponible : on continue
            }
            if (fond()) return fond().prendre(info, pages.map(p => p.url).filter(Boolean), onProgress);
            // Demandée ICI, au premier téléchargement, et pas au chargement de
            // la page : une demande de persistance sans contexte est plus
            // volontiers refusée, et l'utilisateur n'a aucune raison de la voir
            // avant d'avoir voulu garder quelque chose.
            const persistant = await this.demanderPersistance();
            if (!persistant && !info.auto) {
                // On ne bloque PAS : un téléchargement non persistant reste
                // utile aujourd'hui. Mais on le dit — promettre du hors-ligne
                // que le système peut effacer sans prévenir serait mentir.
                window.MH?.toast?.('Téléchargement lancé — le système pourra l’effacer s’il manque de place.');
            }

            const cache = await caches.open(CACHE);
            const urls = pages.map(p => p.url).filter(Boolean);
            const sleep = ms => new Promise(r => setTimeout(r, ms));
            const token = { state: 'running' };
            this._active.set(info.chapterId, token);
            // Nettoie les pages mises en cache si on ANNULE (pas si on met en pause).
            const cleanupPartial = async (cachedUrls) => {
                await Promise.all(cachedUrls.map(u => cache.delete(u).catch(() => {})));
            };
            // Bloque tant que l'état est 'paused' ; retourne false si annulé pendant la pause.
            async function waitIfPaused() {
                while (token.state === 'paused') await sleep(250);
                return token.state !== 'cancelled';
            }

            // Récupère une page avec un STATUT LISIBLE (audit — un 403/404 ne doit plus
            // être compté comme « téléchargé »). L'ancien fetch no-cors renvoyait une
            // réponse opaque (status 0, ok=false illisible) : impossible de savoir si la
            // page avait vraiment été récupérée. On tente d'abord un fetch CORS direct
            // (statut lisible + réponse non-opaque, meilleure pour l'offline) ; si le CDN
            // bloque CORS, on retombe sur le proxy serveur same-origin (statut lisible lui
            // aussi). null = échec réel détecté.
            const base = (window.API && API.base) || '';
            async function fetchPage(url) {
                // Une planche déjà lue est en cache sur le hub : on la lui
                // demande d'abord, sans qu'il interroge la source (`cache=seul`
                // rend 404 sinon). Le direct reste la voie par défaut pour le
                // reste, et c'est voulu — voir `corsRefuse`.
                if (base) {
                    try {
                        const enCache = await fetch(base + '/img?u=' + encodeURIComponent(url) + '&cache=seul');
                        if (enCache.ok) return enCache;
                    } catch (e) { /* hub injoignable : le direct tranchera */ }
                }
                const origine = origineDe(url);
                // Sans proxy, on tente le direct quoi qu'il arrive : c'est la
                // seule voie.
                const direct = !(base && corsRefuse.has(origine));
                if (direct) {
                    try {
                        const r = await fetch(url, { mode: 'cors' });
                        if (r.ok) return r;                     // statut HTTP OK et lisible
                        if (r.status >= 400) return null;       // 403/404… échec confirmé
                    } catch (e) { /* CORS bloqué ou réseau coupé : le repli tranchera */ }
                }
                if (base) {
                    try {
                        const pr = await fetch(base + '/img?u=' + encodeURIComponent(url));
                        if (pr.ok) {
                            // Le proxy passe là où le direct a échoué : c'est
                            // l'hôte qui nous refuse, pas le réseau qui manque.
                            //
                            // La distinction est tout l'intérêt de la
                            // condition : un échec des DEUX côtés est une
                            // coupure réseau, et la retenir ferait passer
                            // toute la session par le hub une fois le réseau
                            // revenu — en punissant durablement les hôtes qui,
                            // eux, acceptaient le direct.
                            if (direct && origine) corsRefuse.add(origine);
                            return pr;
                        }
                    } catch (e) { /* échec réseau */ }
                }
                return null;
            }

            let done = 0, failed = 0;
            const cached = [];
            // La copie de sûreté n'existe QUE quand elle sert.
            //
            // Doubler le stockage d'un lecteur de manga n'est pas anodin : on
            // parle de gigaoctets. Or si la persistance a été ACCORDÉE, le
            // Cache API n'est plus évinçable — il n'y a rien contre quoi se
            // prémunir, et la copie ne ferait que remplir l'appareil deux fois
            // plus vite, ce qui provoquerait exactement le manque de place
            // qu'elle prétend couvrir.
            //
            // Elle se déclenche donc sur le cas RÉEL : dans l'APK, et seulement
            // quand la persistance a été refusée.
            const fichiersActifs = !persistant
                && !!(window.INKO_NATIF && window.INKO_NATIF.fichiersDisponibles());
            const fichiers = [];
            try {
                for (const url of urls) {
                    // Pause : on attend ici sans consommer de réseau ; annulation possible pendant la pause.
                    if (!(await waitIfPaused())) { await cleanupPartial(cached); throw new Error('__cancelled__'); }
                    if (token.state === 'cancelled') { await cleanupPartial(cached); throw new Error('__cancelled__'); }
                    // Page déjà présente (reprise / relance) : on la compte sans re-télécharger.
                    if (await cache.match(url)) { cached.push(url); done++; if (onProgress) onProgress(done, urls.length); continue; }
                    let resp = null;
                    for (let attempt = 0; attempt < 2 && !resp; attempt++) {
                        resp = await fetchPage(url);
                        if (!resp && attempt === 0) await sleep(300);
                    }
                    if (resp) {
                        try {
                            // P2.3 : DEUX destinations, et ce n'est pas de la
                            // redondance gratuite.
                            //
                            // Le Cache API sert la lecture : le service worker
                            // l'interroge de façon transparente, la planche
                            // garde son URL d'origine, et rien d'autre dans
                            // l'application n'a besoin de savoir qu'elle est
                            // hors ligne.
                            //
                            // Mais il est « best-effort » : Android le vide sous
                            // pression mémoire, sans prévenir. La persistance
                            // demandée en P2.3 peut être REFUSÉE — elle l'a été
                            // à l'essai. Le stockage privé de l'application,
                            // lui, n'est jamais évincé par le système.
                            //
                            // Le fichier est donc la copie de SÛRETÉ, celle qui
                            // permet de réparer un cache évincé sans réseau —
                            // c'est-à-dire dans la seule situation où
                            // l'utilisateur ne peut rien faire d'autre.
                            const clone = fichiersActifs ? resp.clone() : null;
                            await cache.put(url, resp);
                            cached.push(url);
                            if (clone) {
                                const uri = await window.INKO_NATIF.ecrireFichier(
                                    dossierChapitre(info.chapterId) + '/' + fichiers.length + extensionDe(url),
                                    await clone.blob());
                                fichiers.push(uri || null);
                            }
                        } catch (e) { failed++; }
                    }
                    else failed++;
                    done++;
                    if (onProgress) onProgress(done, urls.length);
                    await sleep(60);   // ménage le CDN (évite le rate-limit)
                }

                const okCount = urls.length - failed;
                // Rien n'a pu être récupéré → vrai échec, on ne prétend pas avoir téléchargé.
                if (urls.length && okCount === 0) throw new Error('Aucune page n\'a pu être téléchargée');

                await putMeta({
                    chapterId: info.chapterId, mangaId: info.mangaId,
                    chapterNum: info.chapterNum ?? null, mangaTitle: info.mangaTitle || '',
                    cover: info.cover || '', source: info.source || '',
                    pages: urls, count: urls.length, savedAt: Date.now(),
                    incomplete: failed > 0, failed,
                    // FEA-13 : gardé d'avance par le lecteur, pas à la main. Seul
                    // ce qui porte cette marque peut être retiré automatiquement.
                    ...(info.auto ? { auto: true } : {}),
                    // Parallèle à `pages`, index par index. Absent hors de
                    // l'APK, et c'est ce qui rend la lecture sûre : un `null`
                    // ou un tableau vide fait simplement retomber sur l'URL.
                    fichiers: fichiersActifs ? fichiers : undefined,
                });
                // Plafond de stockage : ce qui dépasse s'évince maintenant, en
                // arrière-plan — le chapitre qu'on vient d'obtenir est lisible.
                this.appliquerBudget({ garder: info.chapterId }).catch(() => { /* sans contexte : rien n'est évincé */ });
                return { count: urls.length, failed };
            } finally {
                this._active.delete(info.chapterId);
            }
        },

        /**
         * DL-07 : un chapitre que le téléphone a téléchargé. Ses images sont des
         * fichiers de l'application, jamais évincés : rien à copier dans le cache.
         */
        async adopter(info, { urls, fichiers, octets, absentes, dossier, range }) {
            const avant = await getMeta(info.chapterId).catch(() => null);
            await putMeta({
                chapterId: info.chapterId, mangaId: info.mangaId,
                chapterNum: info.chapterNum ?? null, mangaTitle: info.mangaTitle || '',
                cover: info.cover || '', source: info.source || '',
                pages: urls, count: urls.length, savedAt: Date.now(),
                incomplete: absentes > 0, failed: absentes,
                ...(info.auto ? { auto: true } : {}),
                fichiers, octets, dossier, ...(range ? { range: true } : {}),
            });
            // Le même chapitre, gardé par une version d'avant : sa copie ne sert plus.
            if (avant && !avant.dossier) {
                if ('caches' in window) { const c = await caches.open(CACHE); await Promise.all((avant.pages || []).map(u => c.delete(u).catch(() => {}))); }
                if (avant.fichiers) await window.INKO_NATIF?.supprimerDossier(dossierChapitre(info.chapterId));
            }
            this.appliquerBudget({ garder: info.chapterId }).catch(() => { /* sans contexte : rien n'est évincé */ });
        },

        // Téléchargement d'un chapitre de ROMAN (texte) — stocké dans IndexedDB.
        // info : { mangaId, chapterId, chapterNum, chapterTitle, mangaTitle, cover, source }
        async downloadText(info, content) {
            await autoriser(info.chapterId);
            await putMeta({
                chapterId: info.chapterId, mangaId: info.mangaId,
                chapterNum: info.chapterNum ?? null, chapterTitle: info.chapterTitle || '',
                mangaTitle: info.mangaTitle || '', cover: info.cover || '',
                source: info.source || '', kind: 'novel',
                text: content || '', pages: [], count: 1, savedAt: Date.now(),
            });
            return { ok: true };
        },

        /**
         * L'adresse à donner à une balise <img> pour une planche hors ligne.
         *
         * Le fichier PASSE AVANT le cache, et pas l'inverse : il est le seul
         * dont on soit certain qu'il existe encore. Le Cache API, s'il est
         * intact, aurait servi la même image — mais s'il a été évincé, la
         * requête part sur le réseau, qui est justement absent.
         *
         * @param {object} meta  métadonnées du chapitre (Downloads.get)
         * @param {number} i     index de la planche
         */
        srcPage(meta, i) {
            const url = meta && meta.pages && meta.pages[i];
            const uri = meta && meta.fichiers && meta.fichiers[i];
            if (uri && window.INKO_NATIF) {
                const src = window.INKO_NATIF.srcFichier(uri);
                if (src) return src;
            }
            return url || null;
        },

        async remove(chapterId) {
            const meta = await getMeta(chapterId);
            if (meta && 'caches' in window) {
                const cache = await caches.open(CACHE);
                await Promise.all((meta.pages || []).map(u => cache.delete(u).catch(() => {})));
            }
            // Et la copie de sûreté. L'oublier serait le pire des deux mondes :
            // « supprimé » à l'écran, l'espace toujours occupé sur l'appareil,
            // et rien pour le retrouver — les métadonnées qui portaient les
            // chemins viennent de disparaître.
            if (meta?.dossier && fond()) await fond().supprimer(meta.dossier);
            else if (meta && meta.fichiers && window.INKO_NATIF) {
                await window.INKO_NATIF.supprimerDossier(dossierChapitre(chapterId));
            }
            await delMeta(chapterId);
        },

        /**
         * Vérifie qu'un chapitre téléchargé a encore toutes ses planches.
         *
         * « Complet » n'était constaté qu'au téléchargement. Or le Cache API
         * peut être évincé ensuite par le système (la page des téléchargements
         * le dit elle-même) : un chapitre complet hier pouvait perdre des
         * planches sans que rien ne le signale — et l'on ne le découvrait
         * qu'en le lisant, hors ligne, c'est-à-dire trop tard pour réparer.
         *
         * Une planche copiée dans le stockage privé de l'APK (`fichiers`)
         * compte comme présente : ce stockage-là n'est jamais évincé.
         * Le constat est écrit dans les métadonnées, pour que l'avertissement
         * et le bouton « Relancer » existants le reprennent.
         *
         * @returns {Promise<{ total: number, manquantes: number } | null>}
         */
        async verifier(chapterId) {
            const meta = await getMeta(chapterId);
            if (!meta || meta.kind === 'novel' || !(meta.pages || []).length || !('caches' in window)) return null;
            let manquantes = 0;
            if (meta.dossier && fond()) manquantes = await fond().manquantes(meta);   // sur la carte, un fichier se déplace
            else {
                const cache = await caches.open(CACHE);
                for (let i = 0; i < meta.pages.length; i++) {
                    if (meta.fichiers && meta.fichiers[i]) continue;
                    if (!(await cache.match(meta.pages[i]))) manquantes++;
                }
            }
            const avant = meta.incomplete ? (meta.failed || 0) : 0;
            if (manquantes !== avant) {
                await putMeta({ ...meta, incomplete: manquantes > 0, failed: manquantes, verifieAt: Date.now() });
            }
            return { total: meta.pages.length, manquantes };
        },

        async get(chapterId) { await aJour(); return getMeta(chapterId); },
        async list() { await aJour(); return (await allMeta()).sort((a, b) => b.savedAt - a.savedAt); },

        // Liste groupée par manga
        async byManga() {
            const all = await this.list();
            const groups = {};
            all.forEach(c => {
                groups[c.mangaId] = groups[c.mangaId] || { mangaId: c.mangaId, title: c.mangaTitle, mangaTitle: c.mangaTitle, cover: c.cover, source: c.source, chapters: [] };
                groups[c.mangaId].chapters.push(c);
            });
            return Object.values(groups);
        },

        async removeManga(mangaId) {
            const all = await this.list();
            await Promise.all(all.filter(c => c.mangaId === mangaId).map(c => this.remove(c.chapterId)));
        },

        async storage() {
            try {
                if (navigator.storage?.estimate) {
                    const e = await navigator.storage.estimate();
                    if (fond()) {   // les chapitres sont des fichiers, que le navigateur ne compte pas
                        const usage = (e.usage || 0) + (await allMeta()).reduce((n, c) => n + (c.octets || 0), 0);
                        return { usage, quota: usage + await fond().libre(), persistant: true };
                    }
                    return {
                        usage: e.usage || 0,
                        quota: e.quota || 0,
                        persistant: await this.estPersistant(),
                    };
                }
            } catch (e) { window.MH?.err?.('downloads.js', e); }
            return { usage: 0, quota: 0, persistant: false };
        },

        // ── P2.3 : sans ça, Android peut TOUT effacer ───────────
        // Le stockage d'un WebView est « best-effort » par défaut : sous
        // pression mémoire, le système est libre de le vider — sans prévenir,
        // et sans que l'application puisse s'y opposer.
        //
        // Concrètement : on télécharge dix chapitres pour le train, le
        // téléphone se remplit d'autre chose entre-temps, et le matin du
        // départ il ne reste rien. C'est exactement le scénario pour lequel on
        // télécharge, et le seul où l'échec ne se rattrape pas — il n'y a plus
        // de réseau pour recommencer.
        //
        // `persist()` demande le mode PERSISTANT : les données ne sont alors
        // effacées que par l'utilisateur lui-même. La demande peut être
        // refusée (le navigateur décide, souvent selon l'engagement de
        // l'utilisateur : app installée, visites répétées) — d'où
        // `estPersistant()`, qui dit l'état RÉEL plutôt que ce qu'on espérait.
        async demanderPersistance() {
            try {
                if (!navigator.storage?.persist) return false;
                if (await navigator.storage.persisted()) return true;
                return await navigator.storage.persist();
            } catch (e) { window.MH?.err?.('downloads.js', e); return false; }
        },

        async estPersistant() {
            try { return !!(navigator.storage?.persisted && await navigator.storage.persisted()); }
            catch (e) { return false; }
        },

        async count() { await aJour(); try { return (await allMeta()).length; } catch (e) { return 0; } },

        // ── Poids reel par serie (audit AMEL-78) ─────────────
        // `navigator.storage.estimate()` ne donne qu'un TOTAL : on savait que
        // 6 Mo etaient pris, jamais PAR QUOI. Sans cette repartition, « liberer
        // de la place » revient a supprimer au hasard.
        //
        // La taille se mesure sur les reponses reellement en cache : le nombre
        // de pages ne dit rien du poids (une planche couleur pese dix fois une
        // page de texte). On lit `content-length` quand il est la, sinon on
        // mesure le blob. Borne a 24 chapitres par serie : au-dela l'estimation
        // est deja bonne et lire 500 blobs figerait l'onglet.
        // ── Export CBZ ──────────────────────────────────────────
        // Ce qui est téléchargé ne se lisait que dans Inko. Un CBZ (une
        // archive ZIP d'images, le format de toutes les liseuses de BD) le
        // rend lisible ailleurs, ou archivable. Rien n'est retéléchargé : les
        // pages viennent du cache, et une page absente est comptée, pas
        // inventée. Une page par fichier, un dossier par chapitre, dans
        // l'ordre ; `ComicInfo.xml` porte le titre pour les liseuses qui le lisent.
        nomPage(chapitre, index, type) {
            const n = parseFloat(chapitre);
            // Toujours une décimale : « 0010.0 » et « 0010.5 ». Avec « 0010 »,
            // le « . » se classe avant le « / » et un tri sur le chemin complet
            // — celui de beaucoup de liseuses — rangeait le 10.5 AVANT le 10.
            const ch = Number.isFinite(n)
                ? n.toFixed(1).padStart(6, '0')
                : String(chapitre || 'x').replace(/[^\w.-]+/g, '_');
            const ext = /png/.test(type) ? 'png' : /webp/.test(type) ? 'webp' : /gif/.test(type) ? 'gif' : /avif/.test(type) ? 'avif' : 'jpg';
            return `Chapitre ${ch}/${String(index + 1).padStart(3, '0')}.${ext}`;
        },
        // DL-08 : de quoi ranger l'archive dans Komga, Kavita ou une liseuse —
        // la série, le nombre de chapitres et de pages, la source et la langue
        // quand on les connaît. Un champ inconnu n'est pas écrit.
        comicInfo(titre, chapitres, { pages = null, source = null, langue = null } = {}) {
            const x = (t) => String(t ?? '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
            const champ = (nom, v) => (v == null || v === '' ? '' : `  <${nom}>${x(v)}</${nom}>\n`);
            return `<?xml version="1.0" encoding="utf-8"?>\n<ComicInfo>\n  <Series>${x(titre)}</Series>\n`
                + champ('Count', chapitres) + champ('PageCount', pages) + champ('LanguageISO', langue)
                + champ('Publisher', source)
                + `  <Notes>Exporté depuis Inko : ${chapitres} chapitre(s).</Notes>\n</ComicInfo>\n`;
        },
        nomCbz(titre) {
            return `${String(titre || '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'serie'}.cbz`;
        },
        /** DL-06 : ce qui est encore dans l'application alors qu'un dossier est choisi. */
        async aRanger() { return (await this.list()).filter(c => c.dossier && !c.range && !c.incomplete); },
        async ranger(c) {
            const d = await fond().sortir(c);
            if (d.range) await putMeta({ ...c, fichiers: d.fichiers, octets: d.octets, range: true });
            return !!d.range;
        },

        /** Une planche téléchargée : depuis le cache, ou le fichier privé de l'APK. `null` si elle manque. */
        async blobPage(c, i) {
            let r = await (await caches.open(CACHE)).match(c.pages[i]);
            if (!r && c.fichiers?.[i]) { try { r = await fetch(this.srcPage(c, i)); } catch (e) { r = null; } }
            if (!r || r.ok === false) return null;
            const b = await r.blob();
            return b.type ? b : b.slice(0, b.size, r.headers.get('content-type') || '');
        },
        async exporterCbz(mangaId, /** @type {any} */ { onProgress } = {}) {
            if (typeof window.JSZip === 'undefined') throw new Error('Archivage indisponible sur cette page');
            const chapitres = (await this.list())
                .filter(c => c.mangaId === mangaId && c.kind !== 'novel' && (c.pages || []).length)
                .sort((a, b) => (parseFloat(a.chapterNum) || 0) - (parseFloat(b.chapterNum) || 0));
            if (!chapitres.length) throw new Error('Aucun chapitre en images à exporter');
            const zip = new window.JSZip();
            let pages = 0, manquantes = 0;
            const total = chapitres.reduce((n, c) => n + c.pages.length, 0);
            for (const c of chapitres) {
                for (let i = 0; i < c.pages.length; i++) {
                    const blob = await this.blobPage(c, i);
                    if (blob) { zip.file(this.nomPage(c.chapterNum, i, blob.type), blob); pages++; } else manquantes++;
                    onProgress?.(pages + manquantes, total);
                }
            }
            const titre = chapitres[0].mangaTitle || mangaId;
            zip.file('ComicInfo.xml', this.comicInfo(titre, chapitres.length, {
                pages, source: window.MH?.sourceName?.(chapitres[0].source) || chapitres[0].source || null, langue: chapitres[0].lang || null,
            }));
            // Les images sont déjà compressées : les recompresser ne gagne rien.
            const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE', mimeType: 'application/vnd.comicbook+zip' });
            return { blob, nom: this.nomCbz(titre), chapitres: chapitres.length, pages, manquantes };
        },
        // DL-08 : plusieurs séries d'un coup. Une seule série donne son CBZ ;
        // plusieurs, une archive qui contient un CBZ par série (les navigateurs
        // bloquent une rafale de téléchargements). Une série sans image est
        // comptée à part, sans arrêter les autres.
        async exporterCbzLot(mangaIds, /** @type {any} */ { onProgress } = {}) {
            const ids = [...new Set(mangaIds)];
            const faits = [], ratees = [];
            for (let i = 0; i < ids.length; i++) {
                onProgress?.(i, ids.length);
                try { faits.push(await this.exporterCbz(ids[i])); }
                catch (e) { ratees.push({ mangaId: ids[i], raison: e.message }); }
            }
            onProgress?.(ids.length, ids.length);
            if (!faits.length) throw new Error('Aucune de ces séries n’a de chapitre en images à exporter');
            const bilan = {
                series: faits.length, ratees, chapitres: faits.reduce((n, r) => n + r.chapitres, 0),
                pages: faits.reduce((n, r) => n + r.pages, 0), manquantes: faits.reduce((n, r) => n + r.manquantes, 0),
            };
            if (faits.length === 1) return { ...bilan, blob: faits[0].blob, nom: faits[0].nom };
            const zip = new window.JSZip();
            const pris = new Set();
            for (const r of faits) {
                // Deux séries au même titre (deux sources) : « Titre (2).cbz ».
                let nom = r.nom, n = 2;
                while (pris.has(nom.toLowerCase())) nom = r.nom.replace(/\.cbz$/, ` (${n++}).cbz`);
                pris.add(nom.toLowerCase());
                zip.file(nom, r.blob);
            }
            const d = new Date(), p = (x) => String(x).padStart(2, '0');
            const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE', mimeType: 'application/zip' });
            return { ...bilan, blob, nom: `inko-cbz-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.zip` };
        },

        // ── Purge intelligente ──────────────────────────────────
        // « Tout supprimer » ou série par série : rien entre les deux. Or ce
        // qu'on veut supprimer en premier, c'est ce qu'on a DÉJÀ LU, et
        // jamais ce qu'on s'apprête à lire. Règles :
        //   · protégé : le chapitre où l'on en est, et tout ce qui le suit
        //     dans une série en cours — c'est pour ça qu'on a téléchargé ;
        //   · d'abord : les chapitres lus (marqués lus, ou avant la position),
        //     le plus anciennement téléchargé en premier ;
        //   · ensuite, seulement si on demande plus de place : les chapitres
        //     de séries jamais commencées, du plus ancien au plus récent.
        // `contexte` : { lus: Set(chapterId), position: { mangaId: numéro } }.
        planPurge(chapitres, contexte, /** @type {any} */ { octets = Infinity, poidsDe = () => 0, inclureNonCommencees = false } = {}) {
            const lus = contexte?.lus || new Set();
            const position = contexte?.position || {};
            const num = (c) => { const n = parseFloat(c.chapterNum); return Number.isFinite(n) ? n : null; };
            const classe = (c) => {
                const pos = position[c.mangaId];
                if (lus.has(c.chapterId)) return 'lu';
                if (pos != null && num(c) != null && num(c) < pos) return 'lu';
                if (pos != null) return 'protege';          // série en cours : la suite reste
                return 'non-commencee';
            };
            const parAge = (a, b) => (a.savedAt || 0) - (b.savedAt || 0);
            const candidats = chapitres.filter(c => classe(c) === 'lu').sort(parAge)
                .concat(inclureNonCommencees ? chapitres.filter(c => classe(c) === 'non-commencee').sort(parAge) : []);
            const retenus = [];
            let libere = 0;
            for (const c of candidats) {
                if (libere >= octets) break;
                retenus.push(c);
                libere += poidsDe(c);
            }
            return { aSupprimer: retenus, octets: libere, proteges: chapitres.filter(c => classe(c) === 'protege').length };
        },

        // ── Budget de stockage ──────────────────────────────────
        // Un plafond, en octets (réglage `dlBudget`, 0 ou absent : aucun). Quand
        // les téléchargements le dépassent, l'excédent s'évince tout seul, selon
        // `planPurge` : le déjà lu d'abord, puis les séries jamais commencées ;
        // jamais le chapitre en cours ni la suite d'une série commencée. Si ce
        // qui reste protégé dépasse encore le plafond, on le laisse dépasser —
        // supprimer ce qu'on s'apprête à lire serait pire que le dépassement.
        budget() {
            const v = Number(window.Storage?.getPref?.('dlBudget'));
            return Number.isFinite(v) && v > 0 ? v : 0;
        },
        async appliquerBudget({ garder = null } = {}) {
            const plafond = this.budget();
            if (!plafond || !window.API?.me) return { evinces: 0 };
            const tailles = await this.sizeByManga();
            const total = tailles.reduce((n, t) => n + t.bytes, 0);
            if (total <= plafond) return { evinces: 0, total };
            // Ce qui a été lu vient du serveur ; sans lui, on ne devine pas.
            const [lus, prog] = await Promise.all([window.API.me.readChapters(), window.API.me.progress()]);
            const set = new Set();
            Object.values(lus || {}).forEach(l => (l || []).forEach(c => set.add(c.chapterId)));
            const position = {};
            Object.entries(prog || {}).forEach(([id, p]) => { const n = parseFloat(p.chapter); if (Number.isFinite(n)) position[id] = n; });
            const moyennes = new Map(tailles.map(t => [t.mangaId, t.chapters ? t.bytes / t.chapters : 0]));
            const chapitres = (await this.list()).filter(c => c.chapterId !== garder);
            const plan = this.planPurge(chapitres, { lus: set, position }, {
                octets: total - plafond, poidsDe: (c) => moyennes.get(c.mangaId) || 0, inclureNonCommencees: true,
            });
            for (const c of plan.aSupprimer) await this.remove(c.chapterId);
            if (plan.aSupprimer.length) {
                window.MH?.toast?.(`Plafond de stockage : ${plan.aSupprimer.length} ancien(s) chapitre(s) retiré(s)`);
            }
            return { evinces: plan.aSupprimer.length, total, libere: plan.octets };
        },

        // ── Poids d'un chapitre, AVANT de télécharger ──────────
        // Lancer « toute la série » sans savoir si c'est 80 Mo ou 4 Go, c'est
        // découvrir la réponse quand le téléphone est plein. On estime d'après
        // ce qui est DÉJÀ en cache : les chapitres de cette série d'abord (même
        // source, même qualité d'image), sinon la moyenne de tous les
        // téléchargements, sinon une valeur prudente, annoncée comme telle.
        async poidsChapitre(mangaId) {
            const DEFAUT = 6 * 1048576;
            let tailles = [];
            try { tailles = await this.sizeByManga(); } catch (e) { /* cache illisible */ }
            const ici = tailles.find(t => t.mangaId === mangaId && t.chapters && t.bytes);
            if (ici) return { octets: Math.round(ici.bytes / ici.chapters), base: 'serie' };
            const tot = tailles.reduce((a, t) => ({ o: a.o + (t.bytes || 0), c: a.c + (t.bytes ? t.chapters : 0) }), { o: 0, c: 0 });
            if (tot.c >= 3) return { octets: Math.round(tot.o / tot.c), base: 'moyenne' };
            return { octets: DEFAUT, base: 'defaut' };
        },

        async sizeByManga() {
            if (!('caches' in window)) return [];
            const cache = await caches.open(CACHE);
            const groups = await this.byManga();
            const out = [];
            for (const g of groups) {
                let octets = 0, mesures = 0;
                const echantillon = g.chapters.slice(0, 24);
                for (const c of echantillon) {
                    if (c.octets) { octets += c.octets; mesures += (c.pages || []).length; continue; }
                    for (const url of (c.pages || [])) {
                        try {
                            const r = await cache.match(url);
                            if (!r) continue;
                            const cl = parseInt(r.headers.get('content-length') || '', 10);
                            octets += Number.isFinite(cl) && cl > 0 ? cl : (await r.clone().blob()).size;
                            mesures++;
                        } catch (e) { /* entree illisible : ignoree */ }
                    }
                }
                // Extrapolation quand on n'a mesure qu'une partie des chapitres :
                // annoncer le poids de l'echantillon serait faux, et sous-estimer
                // fait supprimer la mauvaise serie.
                const facteur = echantillon.length ? g.chapters.length / echantillon.length : 1;
                out.push({
                    mangaId: g.mangaId, title: g.title, cover: g.cover, source: g.source,
                    chapters: g.chapters.length,
                    bytes: Math.round(octets * facteur),
                    estimated: facteur > 1,
                    measured: mesures,
                });
            }
            return out.sort((a, b) => b.bytes - a.bytes);
        },
    };

    window.Downloads = Downloads;
})();
