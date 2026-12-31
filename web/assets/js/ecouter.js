// ============================================================
// ecouter.js — écouter un livre audio importé (FMT-08)
// ------------------------------------------------------------
// Un M4B est un livre entier, avec ses chapitres. Un livre découpé en MP3 est
// fait de parties qui se suivent : la fin de l'une ouvre la suivante, et la
// liste montre les parties à la place des chapitres.
//
// Le son vient du hub par morceaux (une adresse à jeton, voir audio-fichier.js),
// ou du téléphone lui-même quand il n'a pas de hub. La position part avec les
// réglages du compte : on reprend au même mot sur un autre appareil.
//
// M27 : un livre de LibriVox (`?livre=`) s'écoute pareil, sans être importé. Sa
// position est une seule entrée, qui dit la partie. Sans livre, la page montre
// le catalogue (livres-audio.js).
// ============================================================
(function () {
    'use strict';
    const MH = window.MH, API = window.API;
    const CLE = 'inko_ecoute_v1';
    const SAUT = 30;                       // secondes, pour les deux boutons ronds
    const NOTER = 5000, ENVOYER = 30000;   // position : ici toutes les 5 s, au hub toutes les 30 s
    const VITESSES = [0.8, 1, 1.25, 1.5, 1.75, 2];
    const MINUTES = [5, 10, 15, 30, 45, 60];
    const PAUSE_LONGUE = 5 * 60 * 1000, RAPPEL = 10;   // après une longue pause, on réentend dix secondes

    const son = new Audio();
    son.preload = 'metadata';
    let fichiers = [];                     // un seul pour un M4B, dans l'ordre pour des MP3
    let ici = 0, detail = null, chapitres = [], suite = null;
    let gratuit = null;                    // le livre de LibriVox, quand c'en est un
    let voulu = 0, vouluJouer = false, tour = 0, relance = false;
    let vitesse = 1, minuteur = null, pauseLe = 0, chAffiche = -1;
    const details = new Map(), $ = (id) => document.getElementById(id);

    const reglages = () => { try { return JSON.parse(localStorage.getItem(CLE) || '{}') || {}; } catch (e) { return {}; } };
    /** « 4:07 », « 1:12:30 ». */
    function horloge(s) {
        const t = Math.max(0, Math.floor(s || 0)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), r = String(t % 60).padStart(2, '0');
        return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
    }
    const fois = (v) => `${MH.nombre(v)}×`;

    // ── Où l'on en est ───────────────────────────────────────
    const temps = () => (son.readyState >= 1 ? son.currentTime : voulu);
    const dureeFichier = (i = ici) => (i === ici && Number.isFinite(son.duration) && son.duration > 0 ? son.duration : i === ici && detail?.duree) || fichiers[i]?.meta?.duree || 0;
    const total = () => fichiers.reduce((n, _f, i) => n + dureeFichier(i), 0);
    const avant = () => fichiers.slice(0, ici).reduce((n, _f, i) => n + dureeFichier(i), 0);
    function chapitreIci() {
        const t = temps() + 0.25;
        let k = 0;
        chapitres.forEach((c, i) => { if (c.f === ici && c.debut <= t) k = i; });
        return k;
    }
    function dresser() {
        const l = detail?.chapitres || [];
        if (fichiers.length > 1) chapitres = fichiers.map((f, i) => ({ f: i, debut: 0, duree: dureeFichier(i), titre: f.meta?.titre || f.title }));
        else if (l.length > 1) chapitres = l.map((c, i) => ({ f: 0, debut: c.debut, duree: Math.max(0, (l[i + 1] ? l[i + 1].debut : dureeFichier()) - c.debut), titre: c.titre || `Chapitre ${i + 1}` }));
        else chapitres = [{ f: 0, debut: 0, duree: dureeFichier(), titre: '' }];
    }

    // ── Le fichier et le son ─────────────────────────────────
    function detailDe(f) {
        if (!details.has(f.id)) {
            const p = (async () => {
                if (gratuit) {
                    // Une adresse d'écoute ratée est oubliée : on en redemande.
                    gratuit = await MH.livresAudio.livre(gratuit.id, relance);
                    return { duree: f.meta.duree, chapitres: [], pochette: gratuit.pochette, flux: gratuit.parties[f.rang].flux };
                }
                if (!window.INKO_AUTONOME || !window.INKO_FICHIERS_LOCAUX) {
                    const d = await API.local.audio(f.id);
                    return { ...d, flux: API.base + d.flux, pochette: d.pochette ? API.base + d.pochette : '' };
                }
                const b = await window.INKO_FICHIERS_LOCAUX.blob(f.id);
                let a = { duree: 0, chapitres: [], pochette: null };
                try { a = await MH.audioLivre.lireBlob(b, { image: true }); } catch (e) { MH.err('ecouter.js', e); }
                const image = a.pochette?.octets && URL.createObjectURL(new Blob([a.pochette.octets], { type: a.pochette.mime }));
                return { duree: a.duree || 0, chapitres: a.chapitres || [], pochette: image || '', flux: URL.createObjectURL(b) };
            })();
            details.set(f.id, p);
            p.catch(() => details.delete(f.id));
        }
        return details.get(f.id);
    }
    /** Ouvre une partie à un endroit, et y joue ou non. */
    async function ouvrir(i, t, jouer) {
        const moi = ++tour;
        son.pause();
        ici = i; voulu = Math.max(0, t || 0); vouluJouer = jouer;
        const d = await detailDe(fichiers[i]);
        if (moi !== tour) return;
        detail = d;
        dresser();
        son.src = d.flux;
        son.load();
        if (fichiers.length > 1 && !gratuit) history.replaceState(history.state, '', API.local.lien(fichiers[i].id, fichiers[i].type));
    }
    son.addEventListener('loadedmetadata', () => {
        son.playbackRate = vitesse;
        if (voulu) son.currentTime = Math.min(voulu, Math.max(0, son.duration - 1));
        relance = false;
        dresser();
        peindreListe();
        peindreTemps();
        if (vouluJouer) jouer();
    });
    son.addEventListener('error', async () => {
        if (!son.getAttribute('src')) return;
        // Une adresse d'écoute vaut douze heures : une nouvelle, une fois, au même endroit.
        if (!relance) {
            relance = true;
            if (gratuit) details.clear(); else details.delete(fichiers[ici].id);
            try { await ouvrir(ici, temps() || voulu, vouluJouer || !son.paused); return; } catch (e) { MH.err('ecouter.js', e); }
        }
        const codec = !gratuit && son.error?.code === 4 && navigator.onLine !== false;
        MH.annonce({ id: 'ecErreur', ton: 'alerte', texte: codec ? 'Cet appareil n’arrive pas à lire ce fichier audio.' : gratuit ? 'Le son n’arrive plus. Vérifie ta connexion à Internet.' : 'Le son n’arrive plus. Vérifie que le hub est allumé.',
            actions: [{ texte: 'Réessayer', principal: true, faire: () => { relance = false; ouvrir(ici, temps() || voulu, true).catch(MH.toastErreur); } }] });
    });

    function jouer() {
        if (pauseLe && Date.now() - pauseLe > PAUSE_LONGUE) son.currentTime = Math.max(0, son.currentTime - RAPPEL);
        pauseLe = 0; vouluJouer = true;
        son.play().catch((e) => { if (e.name !== 'AbortError') { vouluJouer = false; peindreJeu(); } });
    }
    function basculer() {
        if (son.paused) { if (finie()) allerAuDebut(); else jouer(); } else { vouluJouer = false; son.pause(); }
    }
    const finie = () => ici === fichiers.length - 1 && son.readyState >= 1 && son.duration - son.currentTime < 1;
    const allerAuDebut = () => (ici ? ouvrir(0, 0, true) : (son.currentTime = 0, jouer()));

    // ── Se déplacer ──────────────────────────────────────────
    function placer(i, t) {
        const enJeu = !son.paused || vouluJouer;
        if (i !== ici) { ouvrir(i, t, enJeu).catch(MH.toastErreur); return; }
        voulu = t;
        if (son.readyState >= 1) son.currentTime = Math.max(0, Math.min(t, son.duration - 0.2));
        if (minuteur?.fin !== undefined) minuteur.fin = chapitreIci();   // « à la fin du chapitre » suit le chapitre choisi
        peindreTemps();
        noter(true);
    }
    function sauter(s) {
        const t = temps() + s;
        if (t < 0 && ici) placer(ici - 1, Math.max(0, dureeFichier(ici - 1) + t));
        else if (t >= dureeFichier() && ici < fichiers.length - 1) placer(ici + 1, 0);
        else placer(ici, Math.max(0, t));
    }
    function chapitre(sens) {
        const k = chapitreIci(), c = chapitres[k];
        // Comme un lecteur de musique : « précédent » revient d'abord au début de celui-ci.
        const vers = sens < 0 && temps() - c.debut > 5 ? k : k + sens;
        const v = chapitres[Math.max(0, Math.min(chapitres.length - 1, vers))];
        if (vers < chapitres.length) placer(v.f, v.debut);
    }

    // ── Garder la position, compter le temps ─────────────────
    let noteLe = 0, envoiLe = 0, credit = 0, creditLe = 0;
    function noter(envoi) {
        const f = fichiers[ici], t = Date.now();
        if (!f || !dureeFichier()) return;
        noteLe = t;
        if (envoi || t - envoiLe > ENVOYER) { envoiLe = t; envoi = true; }
        const p = { mode: 'audio', temps: Math.round(temps() * 10) / 10, total: Math.round(dureeFichier()) };
        if (gratuit) {
            const avance = total() ? Math.min(1, (avant() + temps()) / total()) : 0;
            Object.assign(p, { partie: ici, titre: gratuit.titre, auteurs: gratuit.auteurs.slice(0, 2), avance: Math.round(avance * 1000) / 1000, fini: ici === fichiers.length - 1 && p.temps >= p.total - 5 });
        }
        MH.positions.garder(gratuit ? MH.livresAudio.cle(gratuit.id) : f.id, p, { envoi: Boolean(envoi) });
    }
    /** Le temps écouté compte comme du temps de lecture, écran éteint compris (STA-03). */
    function verser(tout) {
        if (credit < (tout ? 5 : 30)) return;
        API.me.ajouterTempsLecture(Math.round(credit), gratuit ? null : { mangaId: String(fichiers[0].id), source: 'fichier' });
        credit = 0;
    }
    function mesurer() {
        const t = performance.now(), s = creditLe ? Math.min(120, (t - creditLe) / 1000) : 0;
        creditLe = son.paused ? 0 : t;
        credit += s;
        verser(false);
        if (minuteur?.reste) endormir(s);
    }

    // ── S'endormir ───────────────────────────────────────────
    function endormir(s) {
        minuteur.reste -= s;
        if (minuteur.reste > 0) { son.volume = Math.min(1, Math.max(0.05, minuteur.reste / 10)); return; }
        regler(null);
        vouluJouer = false;
        son.pause();
    }
    function regler(m) { minuteur = m; son.volume = 1; peindreMinuteur(); }

    son.addEventListener('timeupdate', () => {
        mesurer();
        const k = chapitreIci();
        if (minuteur?.fin !== undefined && k !== minuteur.fin && !son.paused) { regler(null); vouluJouer = false; son.pause(); }
        peindreTemps();
        if (!son.paused && Date.now() - noteLe > NOTER) noter();
    });
    son.addEventListener('playing', () => { creditLe = performance.now(); document.getElementById('ecErreur')?.remove(); peindreJeu(); });
    son.addEventListener('play', () => peindreJeu());
    son.addEventListener('waiting', () => { mesurer(); creditLe = 0; });
    son.addEventListener('pause', () => { mesurer(); creditLe = 0; pauseLe = Date.now(); peindreJeu(); if (son.readyState >= 1) noter(true); verser(true); });
    son.addEventListener('ended', () => {
        noter(true);
        if (ici < fichiers.length - 1) {
            const dodo = minuteur?.fin !== undefined;
            if (dodo) regler(null);
            ouvrir(ici + 1, 0, !dodo).catch(MH.toastErreur);
        } else { vouluJouer = false; peindreJeu(); }
    });
    window.addEventListener('pagehide', () => { if (son.readyState >= 1 && son.currentTime) { noter(true); MH.positions.envoyer(); } mesurer(); verser(true); });

    // ── L'écran ──────────────────────────────────────────────
    const livre = () => fichiers[0];
    const nomDuLivre = () => (fichiers.length > 1 && livre().meta?.serie) || livre().title;
    const auteurs = () => (livre().meta?.auteurs || []).slice(0, 3).join(', ');
    const voix = () => (livre().meta?.narrateurs || []).filter((n) => !(livre().meta?.auteurs || []).includes(n)).slice(0, 2).join(', ');
    const rond = (id, nom, ico, extra = '') => MH.html`<button type="button" class="ec-rond" id="${id}" aria-label="${nom}" title="${nom}">${MH.brut(MH.icon(ico, 26))}${extra}</button>`;

    function peindre() {
        const image = detail.pochette || MH.fichiersListe.urlCouverture(livre().cover || ''), titre = nomDuLivre(), m = livre().meta || {}, lu = voix(), parties = fichiers.length > 1;
        const faits = [m.editeur, m.annee, (m.genres || []).slice(0, 3).join(', ')].filter(Boolean).join(' · ');
        document.title = `Inko — ${titre}`;
        $('ecPage').innerHTML = MH.html`
            <section class="ec affiche" id="ecPoste" aria-label="${titre}">
                ${image ? MH.html`<span class="decor" aria-hidden="true"><img src="${image}" alt=""></span>` : ''}
                <div class="ec-pochette">${image ? MH.html`<img src="${image}" alt="">` : MH.html`<span class="ec-nue" aria-hidden="true">${MH.brut(MH.icon('casque', 56))}</span>`}</div>
                <div class="ec-corps">
                    <div class="ec-dit"><h1>${titre}</h1>${auteurs() ? MH.html`<p>${auteurs()}</p>` : ''}${lu ? MH.html`<p class="ec-voix"><span>Lu par</span> <b>${lu}</b></p>` : ''}</div>
                    <div class="ec-pupitre">
                        <p class="ec-chap" id="ecChap" aria-live="polite"></p>
                        <input type="range" class="rs-range" id="ecCurseur" min="0" max="1" step="1" value="0" aria-label="${chapitres.length > 1 && !parties ? 'Position dans le chapitre' : 'Position dans le livre'}">
                        <div class="ec-temps"><span id="ecDepuis"></span><span class="ec-reste" id="ecReste"></span><span id="ecVers"></span></div>
                        <div class="ec-gestes" role="group" aria-label="Lecture">
                            ${rond('ecPrec', parties ? 'Partie précédente' : 'Chapitre précédent', 'precedent')}
                            ${rond('ecMoins', 'Reculer de 30 secondes', 'reculer', MH.html`<i aria-hidden="true">${SAUT}</i>`)}
                            <button type="button" class="ec-jouer" id="ecJouer" aria-label="Écouter">${MH.brut(MH.icon('play', 34))}</button>
                            ${rond('ecPlus', 'Avancer de 30 secondes', 'avancer', MH.html`<i aria-hidden="true">${SAUT}</i>`)}
                            ${rond('ecSuiv', parties ? 'Partie suivante' : 'Chapitre suivant', 'suivant')}
                        </div>
                        <div class="ec-outils">
                            <button type="button" class="ec-outil" id="ecVitesse" aria-haspopup="dialog"><b id="ecVitesseV"></b><span>Vitesse</span></button>
                            <button type="button" class="ec-outil" id="ecMinuteur" aria-haspopup="dialog">${MH.brut(MH.icon('moon', 20))}<span id="ecMinuteurV">Minuteur</span></button>
                            <a class="ec-outil ec-vers-liste" href="#ecListe" hidden>${MH.brut(MH.icon('layers', 20))}<span>${parties ? 'Parties' : 'Chapitres'}</span></a>
                        </div>
                    </div>
                </div>
            </section>
            <section class="ec-liste" id="ecListe" aria-label="${parties ? 'Parties' : 'Chapitres'}" tabindex="-1" hidden></section>
            ${m.resume || faits || gratuit ? MH.html`<section class="ec-propos"><h2>À propos de ce livre</h2>${m.resume ? MH.html`<p>${m.resume}</p>` : ''}${faits ? MH.html`<p class="ec-faits">${faits}</p>` : ''}${gratuit ? MH.html`<p class="ec-faits"><a href="${gratuit.page}" target="_blank" rel="noopener noreferrer">Enregistré par LibriVox, dans le domaine public</a></p>` : ''}</section>` : ''}
            ${suite ? MH.html`<a class="chemin ec-suite" href="${API.local.lien(suite.id, suite.type)}"><span class="chemin-ico" aria-hidden="true">${MH.brut(MH.icon('casque', 22))}</span><span class="chemin-texte"><small>La suite</small><b>${suite.title}</b></span></a>` : ''}`;
        window.MHCouleur?.teinter($('ecPoste'), /** @type {HTMLImageElement} */ (document.querySelector('.ec .decor img')));
        brancher();
        peindreListe();
        peindreVitesse();
        peindreMinuteur();
        peindreJeu();
        peindreTemps();
    }
    function peindreListe() {
        const zone = $('ecListe');
        if (!zone) return;
        const seul = chapitres.length < 2;
        zone.hidden = seul;
        for (const id of ['ecPrec', 'ecSuiv']) $(id).hidden = seul;
        document.querySelector('.ec-vers-liste').hidden = seul;
        if (seul) return;
        const parties = fichiers.length > 1;
        zone.innerHTML = MH.html`<h2>${parties ? 'Parties' : 'Chapitres'} <span>${chapitres.length}</span></h2>
            <ol>${chapitres.map((c, i) => MH.html`<li><button type="button" data-ch="${i}"><span class="ec-n">${i + 1}</span><span class="ec-nom">${c.titre}</span><span class="ec-d">${c.duree ? horloge(c.duree) : ''}</span></button></li>`)}</ol>`;
        chAffiche = -1;
        peindreTemps();
    }
    const mettre = (id, texte) => { const el = $(id); if (el && el.textContent !== texte) el.textContent = texte; };
    function peindreTemps() {
        const curseur = /** @type {HTMLInputElement|null} */ ($('ecCurseur'));
        if (!curseur) return;
        const k = chapitreIci(), c = chapitres[k], long = c.duree || dureeFichier(), dans = Math.max(0, temps() - c.debut);
        if (!curseur.dataset.tenu) {
            curseur.max = String(Math.max(1, Math.floor(long)));
            curseur.value = String(Math.floor(dans));
            curseur.style.setProperty('--p', `${long ? Math.min(100, (dans / long) * 100) : 0}%`);
            curseur.setAttribute('aria-valuetext', `${horloge(dans)} sur ${horloge(long)}`);
            mettre('ecDepuis', horloge(dans));
            mettre('ecVers', `−${horloge(long - dans)}`);
        }
        const reste = (total() - avant() - temps()) / vitesse;
        mettre('ecReste', !total() ? '' : reste < 1 ? 'Terminé' : `Encore ${MH.fichiersListe.duree(reste)}`);
        if (minuteur?.reste) peindreMinuteur();
        if (k === chAffiche) return;
        chAffiche = k;
        mettre('ecChap', c.titre);
        document.querySelectorAll('#ecListe [data-ch]').forEach((b, i) => { if (i === k) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
        ecranVerrouille();
    }
    function peindreJeu() {
        const b = $('ecJouer');
        if (!b) return;
        const joue = !son.paused, nom = joue ? 'Pause' : 'Écouter';
        b.setAttribute('aria-label', nom); b.title = nom;
        b.innerHTML = MH.icon(joue ? 'pause' : 'play', 34);
        document.body.classList.toggle('ec-joue', joue);
        if ('mediaSession' in navigator) navigator.mediaSession.playbackState = joue ? 'playing' : 'paused';
    }
    function peindreVitesse() { mettre('ecVitesseV', fois(vitesse)); }
    function peindreMinuteur() {
        mettre('ecMinuteurV', !minuteur ? 'Minuteur' : minuteur.reste ? MH.fichiersListe.duree(minuteur.reste) : 'Fin du chapitre');
        $('ecMinuteur')?.classList.toggle('actif', !!minuteur);
    }

    // ── Les commandes du système : écran verrouillé, casque, montre ──
    function ecranVerrouille() {
        if (!('mediaSession' in navigator)) return;
        const ms = navigator.mediaSession, c = chapitres[chapitreIci()], image = detail?.pochette || '';
        ms.metadata = new window.MediaMetadata({ title: c.titre || nomDuLivre(), artist: auteurs(), album: nomDuLivre(), artwork: image ? [{ src: image }] : [] });
        const gestes = { play: jouer, pause: () => { vouluJouer = false; son.pause(); }, seekbackward: () => sauter(-SAUT), seekforward: () => sauter(SAUT), previoustrack: () => chapitre(-1), nexttrack: () => chapitre(1), seekto: (d) => placer(ici, d.seekTime) };
        for (const [nom, f] of Object.entries(gestes)) { try { ms.setActionHandler(/** @type {any} */ (nom), f); } catch (e) { /* geste inconnu de ce navigateur */ } }
    }

    // ── Vitesse et minuteur ──────────────────────────────────
    function changerVitesse(v) {
        vitesse = Math.round(Math.min(3, Math.max(0.5, v)) * 20) / 20;
        son.defaultPlaybackRate = vitesse; son.playbackRate = vitesse;
        localStorage.setItem(CLE, JSON.stringify({ ...reglages(), vitesse }));
        peindreVitesse(); peindreTemps();
    }
    async function choisirVitesse() {
        await MH.charger('assets/js/feuille.js');
        const corps = document.createElement('div');
        corps.className = 'ec-feuille';
        corps.innerHTML = MH.html`<output class="ec-grand" for="ecVitesseR"></output>
            <input type="range" class="rs-range" id="ecVitesseR" min="0.5" max="3" step="0.05" aria-label="Vitesse">
            <div class="ec-puces" role="group" aria-label="Vitesses courantes">${VITESSES.map((v) => MH.html`<button type="button" class="puce" data-v="${v}">${fois(v)}</button>`)}</div>`;
        const r = corps.querySelector('input'), dire = corps.querySelector('output');
        const peindreIci = () => {
            dire.textContent = fois(vitesse);
            r.value = String(vitesse); r.setAttribute('aria-valuetext', fois(vitesse));
            r.style.setProperty('--p', `${((vitesse - 0.5) / 2.5) * 100}%`);
            corps.querySelectorAll('[data-v]').forEach((b) => b.setAttribute('aria-pressed', String(Number(/** @type {HTMLElement} */ (b).dataset.v) === vitesse)));
        };
        r.addEventListener('input', () => { changerVitesse(Number(r.value)); peindreIci(); });
        corps.addEventListener('click', (e) => { const b = /** @type {HTMLElement} */ (e.target).closest('[data-v]'); if (b) { changerVitesse(Number(/** @type {HTMLElement} */ (b).dataset.v)); peindreIci(); } });
        peindreIci();
        MH.feuille({ titre: 'Vitesse de lecture', hauteur: 'rapide', contenu: corps });
    }
    async function choisirMinuteur() {
        await MH.charger('assets/js/feuille.js');
        const corps = document.createElement('div');
        corps.className = 'ec-feuille';
        corps.innerHTML = MH.html`<p class="ec-aide">Le son baisse doucement, puis s’arrête. Ta place est gardée.</p>
            <div class="ec-puces ec-minutes" role="group" aria-label="Arrêter dans">${MINUTES.map((n) => MH.html`<button type="button" class="puce" data-min="${n}">${`${n} min`}</button>`)}</div>
            ${chapitres.length > 1 ? MH.html`<button type="button" class="btn btn-secondary" data-min="fin">À la fin du chapitre</button>` : ''}
            ${minuteur ? MH.html`<button type="button" class="btn btn-ghost" data-min="non">Ne plus s’arrêter</button>` : ''}`;
        const f = MH.feuille({ titre: 'Arrêter dans', hauteur: 'rapide', contenu: corps });
        corps.addEventListener('click', (e) => {
            const b = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-min]'));
            if (!b) return;
            const m = b.dataset.min;
            regler(m === 'non' ? null : m === 'fin' ? { fin: chapitreIci() } : { reste: Number(m) * 60 });
            f.fermer();
        });
    }

    function brancher() {
        const clic = (id, f) => $(id).addEventListener('click', f);
        clic('ecJouer', basculer);
        clic('ecMoins', () => sauter(-SAUT));
        clic('ecPlus', () => sauter(SAUT));
        clic('ecPrec', () => chapitre(-1));
        clic('ecSuiv', () => chapitre(1));
        clic('ecVitesse', () => choisirVitesse().catch(MH.toastErreur));
        clic('ecMinuteur', () => choisirMinuteur().catch(MH.toastErreur));
        const curseur = /** @type {HTMLInputElement} */ ($('ecCurseur'));
        // Tant qu'on tient le curseur, le son ne le reprend pas : on lit où l'on va tomber.
        curseur.addEventListener('input', () => {
            curseur.dataset.tenu = '1';
            const c = chapitres[chapitreIci()], long = c.duree || dureeFichier(), v = Number(curseur.value);
            curseur.style.setProperty('--p', `${long ? (v / long) * 100 : 0}%`);
            mettre('ecDepuis', horloge(v)); mettre('ecVers', `−${horloge(long - v)}`);
        });
        curseur.addEventListener('change', () => { delete curseur.dataset.tenu; placer(ici, chapitres[chapitreIci()].debut + Number(curseur.value)); });
        $('ecListe').addEventListener('click', (e) => {
            const b = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-ch]'));
            if (!b) return;
            const c = chapitres[Number(b.dataset.ch)];
            vouluJouer = true;
            if (c.f === ici) { placer(ici, c.debut); jouer(); } else ouvrir(c.f, c.debut, true).catch(MH.toastErreur);
        });
    }
    const TOUCHES = { ' ': basculer, k: basculer, ArrowLeft: () => sauter(-SAUT), ArrowRight: () => sauter(SAUT), n: () => chapitre(1), p: () => chapitre(-1), '+': () => changerVitesse(vitesse + 0.1), '-': () => changerVitesse(vitesse - 0.1) };
    document.addEventListener('keydown', (e) => {
        const f = TOUCHES[e.key.length === 1 ? e.key.toLowerCase() : e.key];
        if (!f || !fichiers.length || MH.toucheIgnoree(e) || document.querySelector('.mh-feuille')) return;
        // Espace sur un bouton le presse déjà.
        if (e.key === ' ' && /** @type {HTMLElement} */ (e.target).closest('button, a')) return;
        e.preventDefault();
        f();
    });

    async function reprendre(i, t, p) {
        const v = Number(reglages().vitesse);
        if (v >= 0.5 && v <= 3) { vitesse = v; son.defaultPlaybackRate = v; }
        await ouvrir(i, t && Date.now() - (p.at || 0) > PAUSE_LONGUE ? Math.max(0, t - RAPPEL) : t, false);
        peindre();
    }
    async function ouvrirGratuit(page, id) {
        let l;
        try { l = await MH.livresAudio.livre(id); } catch (e) {
            if (e.status !== 404) throw e;
            MH.poserEtatVide(page, { icone: 'casque', titre: 'Livre introuvable', texte: 'LibriVox ne propose pas ce livre, ou ne le propose plus.', niveau: 1, actions: [{ libelle: 'Livres audio gratuits', href: 'ecouter.html' }] });
            return;
        }
        await MH.positions.recevoir();
        gratuit = l;
        fichiers = l.parties.map((x, i) => ({ id: `${MH.livresAudio.cle(id)}#${i}`, rang: i, type: 'mp3', title: l.parties.length > 1 ? x.titre : l.titre, meta: { titre: x.titre, serie: l.titre, auteurs: l.auteurs, duree: x.duree, resume: l.resume } }));
        const p = MH.positions.lire(MH.livresAudio.cle(id));
        if (!p || p.fini || !fichiers[p.partie]) await reprendre(0, 0, p);
        // Arrêté sur les derniers mots d'une partie : la suivante.
        else if (p.temps >= p.total - 5 && fichiers[p.partie + 1]) await reprendre(p.partie + 1, 0, p);
        else await reprendre(p.partie, p.temps, p);
    }
    async function demarrer() {
        const page = $('ecPage'), params = new URLSearchParams(location.search), id = params.get('id'), libre = params.get('livre');
        await (API.ready || Promise.resolve());
        if (!API.isLoggedIn()) { page.innerHTML = MH.html`<div class="ec-vide">${MH.brut(MH.guestNotice())}</div>`; return; }
        try {
            if (!id) {
                await MH.charger('assets/js/livres-audio.js');
                if (libre) await ouvrirGratuit(page, libre); else await MH.livresAudio.catalogue(page);
                return;
            }
            const r = await API.local.list(), items = Array.isArray(r) ? r : (r.items || []);
            const it = items.find((x) => String(x.id) === id);
            if (!it) {
                MH.poserEtatVide(page, { icone: 'casque', titre: 'Livre introuvable', texte: 'Il a peut-être été supprimé. Tes autres fichiers sont toujours là.', niveau: 1, actions: [{ libelle: 'Mes fichiers', href: 'import.html' }] });
                return;
            }
            if (!/^(m4b|mp3)$/.test(it.type)) { location.replace(API.local.lien(it.id, it.type)); return; }
            await MH.positions.recevoir();
            const serie = MH.fichiersListe.grouper(items).series.find((s) => s.tomes.some((t) => t.id === it.id));
            fichiers = serie && serie.parties ? serie.tomes : [it];
            suite = serie && !serie.parties ? serie.tomes[serie.tomes.findIndex((t) => t.id === it.id) + 1] || null : null;
            const p = MH.positions.lire(it.id), lu = p && p.mode === 'audio' && p.temps < p.total - 5 ? p.temps : 0;
            await reprendre(fichiers.findIndex((f) => f.id === it.id), lu, p);
        } catch (e) { MH.err('ecouter.js', e); MH.poserEtatErreur(page, e, { onRetry: demarrer }); }
    }
    MH.ecoute = { horloge, etat: () => ({ ici, temps: temps(), vitesse, minuteur, chapitre: chapitreIci() }) };
    document.addEventListener('DOMContentLoaded', () => { MH.initPage('bibliotheque'); demarrer(); });
})();
