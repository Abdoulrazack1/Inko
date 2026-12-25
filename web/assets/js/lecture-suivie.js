// ============================================================
// lecture-suivie.js — lire et écouter le même livre (FMT-11)
// ------------------------------------------------------------
// Certains EPUB portent leur narration : un fichier son, et une table (SMIL)
// qui dit à quelle seconde commence chaque phrase. Ici, la phrase entendue se
// voit, la page la suit, et toucher une phrase y emmène le son. On passe donc
// du texte à l'audio, et retour, sans chercher où l'on en était.
//
// Sert les EPUB importés (localreader.js), qui se passe de global.js : rien
// ici n'en dépend. Tout vient du fichier du livre, rien du réseau.
// ============================================================
(function () {
    'use strict';
    const VITESSES = [1, 1.25, 1.5, 1.75, 2, 0.75];
    const CLE = 'inko_narration', GARDES = 50, MAX_PHRASES = 20000;
    const ECART = 0.25;       // deux phrases collées dans le son s'enchaînent sans couper
    const ICONES = {
        avant: '<path d="M18 5v14L8 12z"/><path d="M6 5v14"/>', apres: '<path d="M6 5v14l10-7z"/><path d="M18 5v14"/>',
        lire: '<path d="M7 4v16l13-8z" fill="currentColor"/>', pause: '<path d="M7 5h3v14H7zM14 5h3v14h-3z" fill="currentColor"/>', croix: '<path d="M18 6 6 18M6 6l12 12"/>',
    };
    const icone = (n, t = 20) => `<svg viewBox="0 0 24 24" width="${t}" height="${t}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONES[n]}</svg>`;

    /** Une heure SMIL en secondes : « 0:01:02.5 », « 62.5s », « 500ms », « 1.5min ». Pure, testée. */
    function temps(brut) {
        const t = String(brut || '').trim().replace(/^npt=/, '');
        const h = /^(?:(\d+):)?(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/.exec(t);
        if (h) return (+h[1] || 0) * 3600 + +h[2] * 60 + +h[3];
        const n = /^(\d+(?:\.\d+)?)(h|min|s|ms)?$/.exec(t);
        return n ? +n[1] * { h: 3600, min: 60, s: 1, ms: 0.001 }[n[2] || 's'] : NaN;
    }

    /**
     * Les phrases d'une table SMIL, dans l'ordre. Pure, testée.
     * @param {Document} doc @param {(chemin: string) => string} resoudre  un chemin de la table vers un chemin du livre
     * @returns {{ texte: string, id: string, son: string, debut: number, fin: number }[]}
     */
    function phrases(doc, resoudre) {
        const l = [];
        for (const p of doc.getElementsByTagNameNS('*', 'par')) {
            const cible = p.getElementsByTagNameNS('*', 'text')[0]?.getAttribute('src') || '', a = p.getElementsByTagNameNS('*', 'audio')[0];
            const [chemin, id] = cible.split('#'), debut = temps(a?.getAttribute('clipBegin') || '0'), fin = temps(a?.getAttribute('clipEnd'));
            // Sans son, sans repère ou avec des heures à l'envers : la phrase se lit, elle ne s'entend pas.
            if (!id || !a?.getAttribute('src') || !(debut >= 0) || !(fin > debut)) continue;
            l.push({ texte: resoudre(chemin), id, son: resoudre(a.getAttribute('src')), debut, fin });
            if (l.length >= MAX_PHRASES) break;
        }
        return l;
    }

    const lireGardes = () => { try { return JSON.parse(localStorage.getItem(CLE) || '{}') || {}; } catch (e) { return {}; } };
    const garder = (o) => { try { localStorage.setItem(CLE, JSON.stringify(o)); } catch (e) { /* stockage plein : on reprendra au texte visible */ } };

    /**
     * @param {{
     *   livre: string, titre: () => string, narrateur: string,
     *   zone: () => HTMLElement, bouton: HTMLElement,
     *   chapitre: () => number, nomDe: (i: number) => string,
     *   phrasesDe: (i: number) => Promise<ReturnType<typeof phrases>>,
     *   suivant: (i: number) => number,
     *   son: (chemin: string) => Promise<Blob>,
     *   passerA: (i: number) => Promise<any>,
     * }} o  `suivant` : le prochain chapitre raconté, ou -1
     */
    function creer(o) {
        const lecteur = new Audio();
        let liste = [], ici = -1, ouvert = false, voulu = false, fichier = '', adresse = '', tour = 0, barre = null, minuteur = 0;
        const element = (p) => document.getElementById('livre-' + p.id);
        const un = (s) => /** @type {HTMLElement} */ (barre.querySelector(s));

        async function charger(chemin) {
            if (chemin === fichier) return;
            const b = await o.son(chemin);
            if (adresse) URL.revokeObjectURL(adresse);
            adresse = URL.createObjectURL(b);
            fichier = chemin;
            lecteur.src = adresse;
            lecteur.defaultPlaybackRate = lecteur.playbackRate = vitesse();
        }
        const vitesse = () => VITESSES.find((v) => v === lireGardes().vitesse) || 1;

        /** La phrase d'où partir : la dernière entendue si elle est encore à l'écran, sinon la première visible. */
        function depart() {
            const visible = (p) => { const b = element(p)?.getBoundingClientRect(); return !!b && b.bottom > 72 && b.top < window.innerHeight; };
            const g = lireGardes()[o.livre], i = g && g.chapitre === o.chapitre() ? liste.findIndex((p) => p.id === g.id) : -1;
            if (i >= 0 && visible(liste[i])) return i;
            const v = liste.findIndex(visible);
            if (v >= 0) return v;
            return Math.max(0, liste.findIndex((p) => (element(p)?.getBoundingClientRect().top || 0) > 0));
        }

        /** Va à la phrase `i` et la joue si l'écoute est en cours. */
        async function aller(i) {
            const p = liste[i], n = ++tour;
            if (!p) return;
            montrer(i);
            try {
                await charger(p.son);
                if (n !== tour) return;
                if (lecteur.readyState < 1) await new Promise((ok, non) => { lecteur.addEventListener('loadedmetadata', ok, { once: true }); lecteur.addEventListener('error', () => non(new Error('audio')), { once: true }); });
                if (n !== tour) return;
                lecteur.currentTime = p.debut;
                if (voulu) await lecteur.play();
            } catch (e) {
                if (n !== tour || (e && e.name === 'AbortError')) return;
                voulu = false; peindre();
                window.MH?.toast?.(e && e.name === 'NotAllowedError' ? 'Touche Reprendre pour lancer la voix' : 'Le son de ce passage est illisible');
            }
        }
        function montrer(i) {
            if (i === ici && element(liste[i])?.classList.contains('tts-reading')) return;
            ici = i;
            o.zone().querySelectorAll('.tts-reading').forEach((e) => e.classList.remove('tts-reading'));
            const e = element(liste[i]);
            if (e) {
                e.classList.add('tts-reading');
                e.scrollIntoView({ behavior: document.hidden ? 'auto' : 'smooth', block: 'center' });
            }
            garder(Object.fromEntries([...Object.entries(lireGardes()).filter(([k]) => k !== o.livre), [o.livre, { chapitre: o.chapitre(), id: liste[i].id }]].slice(-GARDES)));
            peindre();
        }

        /** Le son avance : passer à la phrase qu'on entend. */
        function suivre() {
            clearTimeout(minuteur);
            const p = liste[ici], t = lecteur.currentTime;
            if (!ouvert || !p || lecteur.paused || lecteur.seeking) return;
            if (t < p.fin - 0.02) {
                // `timeupdate` ne passe que quatre fois par seconde : la fin de la phrase a son minuteur.
                minuteur = window.setTimeout(suivre, Math.max(20, ((p.fin - t) / lecteur.playbackRate) * 1000));
                return;
            }
            const s = liste[ici + 1];
            if (!s) { finChapitre(); return; }
            // La suite est au même endroit du même son : on ne touche à rien, la voix ne coupe pas.
            if (s.son === fichier && Math.abs(s.debut - t) <= ECART) { montrer(ici + 1); suivre(); } else aller(ici + 1);
        }
        async function finChapitre() {
            const n = o.suivant(o.chapitre());
            if (n < 0) { arreter(); window.MH?.toast?.('Fin du livre'); return; }
            lecteur.pause();
            await changer(n);
        }
        lecteur.addEventListener('timeupdate', suivre);
        lecteur.addEventListener('playing', () => { suivre(); peindre(); });
        lecteur.addEventListener('ended', () => { if (ouvert && voulu) { if (liste[ici + 1]) aller(ici + 1); else finChapitre(); } });
        // Un casque débranché ou un appel met le son en pause : la barre le montre.
        lecteur.addEventListener('pause', () => { if (!lecteur.ended && !lecteur.seeking && lecteur.readyState > 2 && voulu && liste[ici] && lecteur.currentTime < liste[ici].fin) { voulu = false; peindre(); } });

        // ── La barre : celle de la voix de synthèse, moins les réglages de voix ──
        function poserBarre() {
            if (barre) return;
            barre = document.createElement('section');
            barre.id = 'narrationBar';
            barre.className = 'voix-barre';
            barre.setAttribute('aria-label', 'Écoute du livre');
            barre.innerHTML = `<div class="voix-rang">
                <p class="voix-ou"><strong data-no-i18n></strong><small data-no-i18n></small></p>
                <div class="voix-gestes"><button type="button" data-tts="avant" title="Phrase précédente" aria-label="Phrase précédente">${icone('avant')}</button>
                <button type="button" data-tts="jouer"></button>
                <button type="button" data-tts="apres" title="Phrase suivante" aria-label="Phrase suivante">${icone('apres')}</button></div>
                <button type="button" class="voix-allure" data-tts="vitesse"></button>
                <button type="button" data-tts="stop" title="Arrêter l’écoute" aria-label="Arrêter l’écoute">${icone('croix')}</button></div>`;
            barre.addEventListener('click', (e) => {
                const quoi = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-tts]'))?.dataset.tts;
                if (quoi === 'jouer') basculer();
                else if (quoi === 'avant') aller(Math.max(0, ici - 1));
                else if (quoi === 'apres') { if (liste[ici + 1]) aller(ici + 1); else finChapitre(); }
                else if (quoi === 'vitesse') {
                    const v = VITESSES[(VITESSES.indexOf(vitesse()) + 1) % VITESSES.length];
                    garder({ ...lireGardes(), vitesse: v });
                    lecteur.playbackRate = v;
                    peindre();
                } else if (quoi === 'stop') arreter();
            });
            document.body.append(barre);
            document.body.classList.add('voix-ouverte');
        }
        function peindre() {
            window.MH?.ecouteDeLecture?.(ouvert && voulu);
            o.bouton.classList.toggle('active', ouvert);
            o.bouton.setAttribute('aria-pressed', String(ouvert));
            if ('mediaSession' in navigator) navigator.mediaSession.playbackState = !ouvert ? 'none' : voulu ? 'playing' : 'paused';
            if (!barre) return;
            const b = un('[data-tts="jouer"]'), nom = voulu ? 'Pause' : 'Reprendre', v = String(vitesse()).replace('.', ',') + '×';
            if (b.title !== nom) { b.innerHTML = icone(voulu ? 'pause' : 'lire', 24); b.title = nom; b.setAttribute('aria-label', nom); }
            un('strong').textContent = o.nomDe(o.chapitre());
            un('small').textContent = o.narrateur || o.titre();
            un('.voix-allure').textContent = v;
            un('.voix-allure').setAttribute('aria-label', `Vitesse : ${v}`);
            barre.style.setProperty('--p', `${liste.length ? ((ici + 1) / liste.length) * 100 : 0}%`);
        }
        function annoncer() {
            if (!('mediaSession' in navigator) || !window.MediaMetadata) return;
            navigator.mediaSession.metadata = new window.MediaMetadata({ title: o.nomDe(o.chapitre()), artist: o.narrateur, album: o.titre() });
            for (const [geste, faire] of Object.entries({ play: basculer, pause: basculer, previoustrack: () => aller(Math.max(0, ici - 1)), nexttrack: () => (liste[ici + 1] ? aller(ici + 1) : finChapitre()), stop: arreter })) {
                try { navigator.mediaSession.setActionHandler(/** @type {any} */ (geste), ouvert ? faire : null); } catch (e) { /* geste inconnu de ce navigateur */ }
            }
        }

        // ── Les gestes ────────────────────────────────────────
        async function commencer() {
            const chapitre = o.chapitre();
            try { liste = (await o.phrasesDe(chapitre)).filter(element); }
            catch (e) { window.MH?.err?.('lecture-suivie.js', e); arreter(); window.MH?.toast?.('La narration de ce chapitre est illisible'); return; }
            // Une couverture, une page de titre : on va au premier chapitre raconté.
            if (!liste.length) { const n = o.suivant(chapitre); if (n >= 0) { await changer(n); return; } window.MH?.toast?.('La suite du livre n’est pas racontée'); arreter(); return; }
            ouvert = voulu = true;
            ici = -1;
            poserBarre();
            annoncer();
            await aller(depart());
        }
        function basculer() {
            voulu = !voulu;
            if (voulu) lecteur.play().catch(() => { voulu = false; peindre(); }); else lecteur.pause();
            peindre();
        }
        function arreter() {
            tour++;
            ouvert = voulu = false;
            clearTimeout(minuteur);
            lecteur.pause();
            barre?.remove(); barre = null;
            document.body.classList.remove('voix-ouverte');
            o.zone().querySelectorAll('.tts-reading').forEach((e) => e.classList.remove('tts-reading'));
            annoncer();
            peindre();
        }
        /** Va à un autre chapitre sans se taire. */
        async function changer(i) {
            tour++;
            lecteur.pause();
            await o.passerA(i);
            await commencer();
        }
        window.addEventListener('pagehide', arreter);
        // Toucher une phrase pendant l'écoute y emmène le son.
        document.addEventListener('click', (e) => {
            const cible = /** @type {HTMLElement} */ (e.target);
            if (!ouvert || !o.zone().contains(cible) || cible.closest('a, button') || getSelection()?.isCollapsed === false) return;
            const i = liste.findIndex((p) => element(p)?.contains(cible));
            if (i < 0) return;
            voulu = true;
            aller(i);
        });
        return { basculer: () => (ouvert ? arreter() : commencer()), changer, arreter, active: () => ouvert };
    }

    window.MHLectureSuivie = { creer, phrases, temps };
})();
