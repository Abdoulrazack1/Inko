// ============================================================
// voix.js — un roman lu à voix haute, chapitre après chapitre (ROM-07, FEA-11, ROM-06)
// ------------------------------------------------------------
// Le même outil pour les romans en ligne (lecture.js) et les EPUB importés
// (localreader.js, qui se passe de global.js : rien ici n'en dépend).
//
// Deux moteurs, une seule façon de leur parler. On leur confie un chapitre, puis
// ceux d'après, en paragraphes ; ils disent où ils en sont.
//  · le navigateur (Web Speech API) : il parle tant que la page est ouverte ;
//  · l'app Android (VoixService) : la voix vit hors de la page. Elle continue
//    écran éteint, se commande depuis l'écran verrouillé et le casque.
//
// La page suit : le paragraphe et le mot dits se voient, le chapitre change sous
// les yeux, la progression s'enregistre. Écran éteint aussi.
// ============================================================
(function () {
    'use strict';

    const VITESSES = [0.75, 1, 1.25, 1.5, 1.75, 2];
    const HAUTEURS = [[0.8, 'Grave'], [1, 'Normale'], [1.2, 'Aiguë']];
    const MINUTERIES = [[0, 'Jamais'], [15, '15 min'], [30, '30 min'], [45, '45 min'], [60, '1 h'], [-1, 'Fin du chapitre']];
    const CLE_REPRISE = 'inko_tts_reprise';
    const SIGNES_PAR_SECONDE = 15;      // une voix à 1×, pour dire combien il reste
    const NOTER_MS = 20000;             // écran éteint, la place s'enregistre au plus à ce rythme

    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const dire = (texte) => window.MH?.toast?.(texte);
    const ICONES = {
        avant: '<path d="M18 5v14L8 12z"/><path d="M6 5v14"/>',
        apres: '<path d="M6 5v14l10-7z"/><path d="M18 5v14"/>',
        lire: '<path d="M7 4v16l13-8z" fill="currentColor"/>',
        pause: '<path d="M7 5h3v14H7zM14 5h3v14h-3z" fill="currentColor"/>',
        reglages: '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="3"/><circle cx="8" cy="17" r="3"/>',
        croix: '<path d="M18 6 6 18M6 6l12 12"/>',
    };
    const icone = (n, t = 20) => `<svg viewBox="0 0 24 24" width="${t}" height="${t}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONES[n]}</svg>`;

    // ── Le texte à dire ──────────────────────────────────────
    const BLOCS = 'h1,h2,h3,h4,h5,h6,p,li,dt,dd,td,figcaption', BOITES = 'div,section,article,blockquote';
    /**
     * Les morceaux d'un chapitre, dans l'ordre, chacun une fois. Un livre mal
     * découpé met son texte dans des `div` : on les prend quand rien de plus
     * précis ne s'y trouve. « * * * » ne se lit pas.
     * @param {ParentNode} racine
     * @returns {HTMLElement[]}
     */
    function blocs(racine) {
        // ROM-16 : la traduction est posée à côté de l'original. On lit l'un ou l'autre, jamais les deux.
        const cache = /** @type {HTMLElement} */ (racine).closest?.('.trad-seule') ? '.nv-orig' : '.nv-trad';
        const tous = /** @type {HTMLElement[]} */ ([...racine.querySelectorAll(BLOCS + ',' + BOITES)]);
        return tous.filter((el) => {
            if (el.closest(cache) || (el.matches(BOITES) && el.querySelector('.nv-trad'))) return false;
            if (!/[\p{L}\p{N}]/u.test(el.textContent || '')) return false;
            return el.matches(BLOCS) ? !el.parentElement?.closest(BLOCS) : !el.querySelector(BLOCS + ',' + BOITES) && !el.closest(BLOCS);
        });
    }
    const texteDe = (el) => (el.textContent || '').replace(/\s+$/, '');

    // ── La voix, par langue (ROM-06) ─────────────────────────
    // La voix française ne doit pas lire un roman anglais, et l'inverse.
    const langueCourte = (l) => String(l || '').toLowerCase().split(/[-_]/)[0] || 'fr';
    /** La voix retenue pour cette langue si elle existe encore, sinon une de la langue, sinon du français. */
    function choisirVoix(voices, lang, preferee) {
        const l = langueCourte(lang);
        const de = (code) => (v) => v.lang && langueCourte(v.lang) === code;
        return (preferee && voices.find((v) => v.voiceURI === preferee && de(l)(v)))
            || voices.find((v) => de(l)(v) && v.default) || voices.find(de(l))
            || voices.find(de('fr')) || voices[0] || null;
    }
    const pref = (cle) => window.Storage?.getPref?.(cle);
    /** Lit une préférence rangée par langue (objet { fr: …, en: … }). */
    function parLangue(p, lang) {
        return p && typeof p === 'object' && !Array.isArray(p) ? p[langueCourte(lang)] : undefined;
    }
    function retenirParLangue(cle, lang, valeur) {
        const avant = pref(cle);
        const o = avant && typeof avant === 'object' && !Array.isArray(avant) ? { ...avant } : {};
        if (valeur == null) delete o[langueCourte(lang)]; else o[langueCourte(lang)] = valeur;
        window.Storage?.setPref?.(cle, o);
    }
    function reglagesDe(lang) {
        const v = parseFloat(pref('tts_vitesse')), h = Number(parLangue(pref('tts_hauteur'), lang));
        return {
            langue: langueCourte(lang), voix: parLangue(pref('tts_voix'), lang) || '',
            vitesse: VITESSES.includes(v) ? v : 1, hauteur: HAUTEURS.some(([x]) => x === h) ? h : 1,
        };
    }

    // ── La reprise, au mot près ──────────────────────────────
    /** Note (ou oublie, si `pos` est nul) l'endroit d'un chapitre ; garde les `max` plus récents. */
    function noterReprise(reprises, chapterId, pos, maintenant, max = 30) {
        const id = String(chapterId);
        const liste = Object.entries(reprises && typeof reprises === 'object' ? reprises : {}).filter(([c]) => c !== id);
        if (pos) liste.push([id, { idx: pos.idx, position: pos.position, t: maintenant }]);
        liste.sort((a, b) => (b[1].t || 0) - (a[1].t || 0));
        return Object.fromEntries(liste.slice(0, max));
    }
    function reprises() {
        try { return JSON.parse(localStorage.getItem(CLE_REPRISE) || '{}') || {}; } catch (e) { return {}; }
    }
    function retenir(id, pos, quand = Date.now()) {
        try { localStorage.setItem(CLE_REPRISE, JSON.stringify(noterReprise(reprises(), id, pos, quand))); } catch (e) { /* stockage refusé */ }
    }

    // ── Le moteur du navigateur ──────────────────────────────
    /** Le début du mot qui contient la position `i` (ou le suit, sur un blanc). */
    function debutDuMot(texte, i) {
        let k = Math.max(0, Math.min(i, texte.length));
        while (k > 0 && !/\s/.test(texte[k - 1])) k--;
        return k;
    }
    /**
     * Même contrat que FileVoix et VoixService, côté Android.
     * @param {SpeechSynthesis} synth
     */
    function moteurNavigateur(synth) {
        let file = [], idx = 0, position = 0, complet = false, etat = 'arret', auChapitre = false, echecs = 0;
        let r = reglagesDe('fr'), courant = null, reveil, chrono, suivre = (_) => {};
        const prevenir = (raison = '') => { if (file[0]) suivre({ etat, chapitre: file[0].id, idx, position, raison }); };
        function taire() { courant = null; synth.cancel(); }
        function parler() {
            const c = file[0];
            while (c && idx < c.textes.length && !c.textes[idx].slice(position).trim()) { idx++; position = 0; }
            if (!c || idx >= c.textes.length) { auBout(); return; }
            const debut = position, u = new SpeechSynthesisUtterance(c.textes[idx].slice(debut));
            const v = choisirVoix(synth.getVoices() || [], r.langue, r.voix);
            if (v) { u.voice = v; u.lang = v.lang; }
            u.rate = r.vitesse; u.pitch = r.hauteur;
            u.onboundary = (e) => { if (u === courant && Number.isFinite(e.charIndex)) { position = debut + e.charIndex; prevenir(); } };
            const passer = () => { idx++; position = 0; parler(); };
            u.onend = () => { if (u === courant) { echecs = 0; passer(); } };
            // Un moteur qui échoue sans arrêt ferait défiler tout le livre sans un mot.
            u.onerror = () => { if (u !== courant) return; if (++echecs >= 3) suspendre('moteur'); else passer(); };
            courant = u;
            synth.speak(u);
            prevenir();
        }
        function auBout() {
            const arret = auChapitre;
            if (file.length > 1) {
                file.shift(); idx = 0; position = 0; etat = 'joue';
                if (arret) { auChapitre = false; suspendre('minuterie'); } else parler();
            } else if (complet || arret) finir(complet ? 'fin' : 'minuterie');
            else { etat = 'attente'; prevenir(); }
        }
        function suspendre(raison = '') { taire(); etat = 'pause'; prevenir(raison); }
        function finir(raison = '') { taire(); clearInterval(reveil); clearTimeout(chrono); auChapitre = false; etat = 'arret'; prevenir(raison); }
        function reprendre() {
            etat = 'joue'; echecs = 0;
            clearInterval(reveil);
            // Chrome, sur ordinateur, suspend la synthèse après une quinzaine de
            // secondes. Sur Android, `pause()` coupe l'énoncé : on n'y touche pas.
            if (!/Android/i.test(navigator.userAgent)) reveil = setInterval(() => { if (etat === 'joue' && synth.speaking) { synth.pause(); synth.resume(); } }, 10000);
            parler();
        }
        const gestes = { pause: () => suspendre(), reprendre, arreter: () => finir() };
        return {
            nom: 'navigateur', avance: 1,
            suivre(f) { suivre = f; },
            async lire({ chapitre, idx: i, position: p, reglages }) {
                taire();
                file = [chapitre]; complet = false; auChapitre = false; r = reglages;
                clearTimeout(chrono);
                idx = i; position = debutDuMot(chapitre.textes[i] || '', p);
                reprendre();
            },
            ajouter(c) {
                if (!c) complet = true; else if (!file.some((x) => x.id === c.id)) file.push(c);
                if (etat === 'attente') auBout();
            },
            commande(nom) {
                if (!file.length || etat === 'arret') return;
                if (gestes[nom]) { gestes[nom](); return; }
                taire();
                if (etat === 'attente') etat = 'joue';
                if (nom === 'avant') { if (position <= 40 && idx > 0) idx--; }
                else if (idx + 1 < file[0].textes.length) idx++;
                else { auBout(); return; }
                position = 0;
                if (etat === 'joue') parler(); else prevenir();
            },
            regler(nouveaux) { r = nouveaux; if (etat === 'joue') { taire(); position = debutDuMot(file[0].textes[idx] || '', position); parler(); } },
            minuter(minutes) {
                clearTimeout(chrono);
                auChapitre = minutes < 0;
                if (minutes > 0) chrono = setTimeout(() => suspendre('minuterie'), minutes * 60000);
            },
            async voix(langue) {
                return (synth.getVoices() || []).filter((v) => v.lang && langueCourte(v.lang) === langue)
                    .map((v) => ({ voiceURI: v.voiceURI, nom: v.name + (v.localService === false ? ' (en ligne)' : ''), lang: v.lang, default: v.default }));
            },
            async etat() { return { etat }; },
        };
    }

    // ── Le moteur de l'app Android ───────────────────────────
    /** Android nomme ses voix « fr-fr-x-frd-local » : on les numérote, les meilleures d'abord. */
    function nommerVoix(liste) {
        const pays = new Set(liste.map((v) => v.pays).filter(Boolean)).size > 1;
        return [...liste].sort((a, b) => String(a.pays).localeCompare(String(b.pays)) || Number(b.localService) - Number(a.localService) || (b.qualite || 0) - (a.qualite || 0) || a.voiceURI.localeCompare(b.voiceURI))
            .map((v, i) => ({ ...v, nom: `Voix ${i + 1}${pays && v.pays ? `, ${v.pays}` : ''}${v.localService ? '' : ' (en ligne)'}` }));
    }
    function moteurAndroid(V) {
        let suivre = (_) => {};
        V.addListener('voix', (e) => suivre(e));
        const chiffres = (r) => ({ langue: r.langue, voix: r.voix, vitesse: Math.round(r.vitesse * 100), hauteur: Math.round(r.hauteur * 100) });
        const image = (livre) => (!livre.discret && window.INKO_NATIF?.widgets?.vignette?.(livre.couverture)) || {};
        return {
            nom: 'android', avance: 2,
            suivre(f) { suivre = f; },
            lire({ chapitre, idx, position, reglages, livre }) {
                const { cle = '', url = '' } = image(livre);
                return V.lire({
                    id: chapitre.id, titre: livre.discret ? '' : chapitre.titre, textes: chapitre.textes, idx, position,
                    livre: livre.discret ? '' : livre.titre, cle, couverture: url, agent: navigator.userAgent, ...chiffres(reglages),
                });
            },
            ajouter: (c, livre) => V.ajouter(c ? { id: c.id, titre: livre.discret ? '' : c.titre, textes: c.textes } : {}),
            commande: (nom) => V.commande({ nom }),
            regler: (r) => V.regler(chiffres(r)),
            minuter: (minutes) => V.minuter({ minutes }),
            voix: async (langue) => nommerVoix((await V.voix({ langue })).voix || []),
            etat: () => V.etat(),
            installer: () => V.installer(),
        };
    }
    function moteur() {
        const V = window.Capacitor?.Plugins?.InkoVoix;
        if (V?.lire) return moteurAndroid(V);
        return 'speechSynthesis' in window && window.SpeechSynthesisUtterance ? moteurNavigateur(window.speechSynthesis) : null;
    }

    // ── Le mot dit, dans la page ─────────────────────────────
    /** Le mot qui commence à `position` dans `el`, comme une plage de texte. */
    function plageDuMot(el, position) {
        const it = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let vu = 0;
        for (let n = it.nextNode(); n; n = it.nextNode()) {
            const t = n.nodeValue || '';
            if (vu + t.length <= position) { vu += t.length; continue; }
            const debut = position - vu, fin = /[\s—–]/.exec(t.slice(debut + 1)), plage = document.createRange();
            plage.setStart(n, debut);
            plage.setEnd(n, fin ? debut + 1 + fin.index : t.length);
            return plage;
        }
        return null;
    }
    const surligner = (plage) => {
        if (!window.CSS?.highlights || typeof window.Highlight !== 'function') return;
        if (plage) CSS.highlights.set('inko-voix', new window.Highlight(plage)); else CSS.highlights.delete('inko-voix');
    };

    /** « 1,25× » */
    const fois = (v) => String(v).replace('.', ',') + '×';
    /** Combien de minutes de voix il reste, arrondi vers le haut. */
    function minutesRestantes(textes, idx, position, vitesse) {
        let signes = -position;
        for (let i = idx; i < textes.length; i++) signes += textes[i].length;
        return Math.max(0, signes) / SIGNES_PAR_SECONDE / vitesse / 60;
    }

    /**
     * @param {{
     *   zone: () => HTMLElement|null,
     *   bouton: string,
     *   langue: () => string,
     *   chapitre: () => { id: string, titre: string },
     *   livre: () => { titre: string, couverture?: string|null, discret?: boolean },
     *   apres: (id: string) => Promise<{ id: string, titre: string, textes: string[] }|null>,
     *   passerA: (id: string) => Promise<boolean>,
     *   lu?: () => void,
     *   avance?: () => void,
     * }} o
     */
    function creer(o) {
        const m = moteur();
        let paras = [], textes = [];
        let s = null;                       // la séance : { etat, chapitre, idx, position }
        let tour = 0, prets = [], tout = false, cherche = false, prochainEssai = 0;
        let passage = false, note = 0, minuterie = 0, finMinuterie = 0, horloge;
        let barre = null;

        const reglages = () => reglagesDe(o.langue());
        const $ = (sel) => barre?.querySelector(sel);

        function relever() {
            const zone = o.zone();
            paras = zone ? blocs(zone) : [];
            textes = paras.map(texteDe);
        }

        // ── Commencer ─────────────────────────────────────────
        /** Où l'on s'était arrêté, si c'est encore sous les yeux ; sinon le premier paragraphe visible. */
        function depart() {
            const r = reprises()[o.chapitre().id];
            if (r && paras[r.idx]) {
                const haut = paras[r.idx].getBoundingClientRect().top;
                if (haut > -window.innerHeight && haut < 2 * window.innerHeight) return { idx: r.idx, position: r.position, repris: true };
            }
            const i = paras.findIndex((p) => { const b = p.getBoundingClientRect(); return b.bottom > 72 && b.right > 0; });
            return { idx: Math.max(0, i), position: 0 };
        }
        async function commencer(d) {
            if (!m) { dire('Synthèse vocale non supportée'); return; }
            relever();
            if (!textes.length) { stop(); dire('Rien à lire dans ce chapitre'); return; }
            const c = o.chapitre(), ou = d || depart();
            tour++; prets = [c.id]; tout = false; prochainEssai = 0;
            s = { etat: 'joue', chapitre: c.id, idx: ou.idx, position: ou.position };
            minuterie = 0;
            poserBarre();
            marquer(true);
            try { await m.lire({ chapitre: { id: c.id, titre: c.titre, textes }, idx: ou.idx, position: ou.position, livre: o.livre(), reglages: reglages() }); }
            catch (e) { window.MH?.err?.('voix.js', e); fermer(); dire('La lecture audio n’a pas pu démarrer'); return; }
            if (ou.repris) dire('Lecture audio, reprise où tu t’étais arrêté');
            preparer();
        }

        /** Garde un ou deux chapitres d'avance : écran éteint, rien n'attend le réseau. */
        async function preparer() {
            if (cherche || tout || !s || Date.now() < prochainEssai) return;
            cherche = true;
            const g = tour, encore = () => s && g === tour;
            try {
                while (encore() && !tout && prets.length - 1 - prets.indexOf(s.chapitre) < m.avance) {
                    const c = await o.apres(prets[prets.length - 1]);
                    if (!encore()) break;
                    if (c) prets.push(c.id); else tout = true;
                    m.ajouter(c, o.livre());
                }
            } catch (e) {
                window.MH?.err?.('voix.js', e);
                prochainEssai = Date.now() + 15000;
                if (encore() && s.etat === 'attente') { m.commande('pause'); dire('Le chapitre suivant ne se charge pas'); }
            } finally {
                cherche = false;
                if (s && g !== tour) preparer();
            }
        }

        // ── Suivre ce qui se dit ──────────────────────────────
        const RAISONS = {
            minuterie: 'Lecture audio arrêtée : minuterie écoulée', fin: 'Lecture audio terminée',
            moteur: 'La voix de cet appareil ne répond pas', occupe: 'Le son est pris par une autre application',
            langue: 'Aucune voix de cet appareil ne parle la langue de ce livre',
        };
        async function suivre(e) {
            if (!s) return;
            const avant = s;
            s = { etat: e.etat, chapitre: String(e.chapitre), idx: e.idx, position: e.position };
            if (s.etat === 'arret') { conclure(e.raison); return; }
            if (s.chapitre !== o.chapitre().id) { if (!passage) await changerDePage(avant); return; }
            if (e.raison) dire(RAISONS[e.raison]);
            if (s.etat !== avant.etat) { peindre(); window.MH?.ecouteDeLecture?.(s.etat === 'joue'); }
            if (s.etat !== 'joue') retenir(s.chapitre, s);
            marquer(s.idx !== avant.idx || s.chapitre !== avant.chapitre);
            if (s.idx !== avant.idx || s.etat === 'attente') preparer();
        }
        /** La voix est passée au chapitre d'après : la page l'y suit. */
        async function changerDePage(avant) {
            passage = true;
            const vers = s.chapitre;
            let ok = false;
            try {
                if (avant.idx >= textes.length - 1) { retenir(avant.chapitre, null); o.lu?.(); }
                ok = await o.passerA(vers);
            } catch (e) { window.MH?.err?.('voix.js', e); }
            passage = false;
            if (!s) return;
            if (!ok) { m.commande('arreter'); return; }
            relever();
            if (s.chapitre !== o.chapitre().id) { await changerDePage({ chapitre: vers, idx: -1 }); return; }
            peindre(); marquer(true); preparer();
        }
        function conclure(raison) {
            const fini = raison === 'fin';
            retenir(s.chapitre, fini ? null : s);
            if (fini && s.chapitre === o.chapitre().id) o.lu?.();
            fermer();
            if (raison) dire(RAISONS[raison]);
        }
        /** Montre le paragraphe et le mot ; écran éteint, note seulement où l'on en est. */
        function marquer(nouveau) {
            const el = paras[s.idx];
            if (nouveau) {
                paras.forEach((p) => p.classList.remove('tts-reading'));
                if (el) { el.classList.add('tts-reading'); el.scrollIntoView({ behavior: document.hidden || window.MH?.encreActive?.() ? 'auto' : 'smooth', block: 'center' }); }
                window.MH?.gesteDeLecture?.();
                peindreReste();
                if (document.hidden && Date.now() - note > NOTER_MS) { note = Date.now(); o.avance?.(); }
            }
            surligner(el && !document.hidden && s.etat !== 'attente' ? plageDuMot(el, s.position) : null);
        }
        document.addEventListener('visibilitychange', () => { if (s) { if (document.hidden) { note = Date.now(); o.avance?.(); } else marquer(true); } });

        function boutonActif(oui) {
            const b = document.getElementById(o.bouton);
            if (b) { b.classList.toggle('active', oui); b.setAttribute('aria-pressed', String(oui)); }
        }

        // ── La barre ──────────────────────────────────────────
        // Un petit lecteur posé au bas de la page : où l'on en est, trois gestes,
        // et ses réglages qui se déplient au-dessus.
        function poserBarre() {
            clearInterval(horloge);
            horloge = setInterval(peindreReste, 30000);
            if (barre) { peindre(); return; }
            barre = document.createElement('section');
            barre.id = 'ttsBar';
            barre.className = 'voix-barre';
            barre.setAttribute('aria-label', 'Lecture audio');
            barre.innerHTML = `<div class="voix-rang">
                    <p class="voix-ou"><strong></strong><small></small></p>
                    <div class="voix-gestes">
                        <button type="button" data-tts="avant" title="Paragraphe précédent" aria-label="Paragraphe précédent">${icone('avant')}</button>
                        <button type="button" data-tts="jouer"></button>
                        <button type="button" data-tts="apres" title="Paragraphe suivant" aria-label="Paragraphe suivant">${icone('apres')}</button>
                    </div>
                    <button type="button" data-tts="reglages" aria-expanded="false" aria-controls="voixReglages" title="Voix, vitesse et minuterie" aria-label="Voix, vitesse et minuterie">${icone('reglages')}</button>
                    <button type="button" data-tts="stop" title="Arrêter la lecture audio" aria-label="Arrêter la lecture audio">${icone('croix')}</button>
                </div>
                <div class="voix-reglages" id="voixReglages" hidden></div>`;
            barre.addEventListener('click', (e) => {
                const b = /** @type {HTMLElement} */ (e.target).closest('[data-tts]');
                if (!b) return;
                const quoi = /** @type {HTMLElement} */ (b).dataset.tts;
                if (quoi === 'jouer') m.commande(s.etat === 'pause' ? 'reprendre' : 'pause');
                else if (quoi === 'stop') stop();
                else if (quoi === 'reglages') deplier();
                else m.commande(quoi);
            });
            barre.addEventListener('keydown', (e) => {
                const panneau = $('#voixReglages');
                if (e.key !== 'Escape' || panneau.hidden) return;
                e.stopPropagation();
                deplier();
                $('[data-tts="reglages"]').focus();
            });
            document.body.appendChild(barre);
            document.body.classList.add('voix-ouverte');
            peindre();
        }
        function peindre() {
            if (!barre || !s) return;
            boutonActif(true);   // la barre du haut est redessinée à chaque chapitre
            const b = $('[data-tts="jouer"]'), nom = s.etat === 'pause' ? 'Reprendre' : 'Pause', c = o.chapitre();
            b.innerHTML = icone(s.etat === 'pause' ? 'lire' : 'pause', 24);
            b.title = nom; b.setAttribute('aria-label', nom);
            $('.voix-ou strong').textContent = c.titre;
            peindreReste();
        }
        function peindreReste() {
            if (!barre || !s) return;
            if (minuterie > 0 && Date.now() >= finMinuterie) minuterie = 0;
            const reste = minutesRestantes(textes, s.idx, s.position, reglages().vitesse);
            const arret = minuterie > 0 ? `Arrêt dans ${Math.max(1, Math.ceil((finMinuterie - Date.now()) / 60000))} min` : minuterie < 0 ? 'Arrêt à la fin du chapitre' : '';
            const quoi = s.etat === 'attente' ? 'Le chapitre suivant arrive…' : arret || (reste < 1 ? 'Moins d’une minute' : `Encore ${Math.ceil(reste)} min`);
            const petit = $('.voix-ou small');
            if (petit.textContent !== quoi) petit.textContent = quoi;
            const total = textes.reduce((n, t) => n + t.length, 0) || 1, faits = textes.slice(0, s.idx).reduce((n, t) => n + t.length, 0) + s.position;
            barre.style.setProperty('--p', `${Math.min(100, (faits / total) * 100)}%`);
        }

        // ── Ses réglages ──────────────────────────────────────
        const puces = (nom, cle, choix, actuel) => `<div class="voix-choix voix-${cle}" role="group" aria-label="${nom}"><span>${nom}</span><div>${choix.map(([v, t]) =>
            `<button type="button" class="puce" data-${cle}="${v}" aria-pressed="${v === actuel}">${t}</button>`).join('')}</div></div>`;
        function deplier() {
            const panneau = $('#voixReglages'), ouvert = panneau.hidden;
            panneau.hidden = !ouvert;
            $('[data-tts="reglages"]').setAttribute('aria-expanded', String(ouvert));
            if (!ouvert) return;
            const r = reglages();
            panneau.innerHTML = puces('Vitesse', 'vitesse', VITESSES.map((v) => [v, fois(v)]), r.vitesse)
                + `<div class="voix-choix"><label for="voixNom">Voix</label><div class="voix-nom"><select class="champ" id="voixNom" disabled></select></div></div>`
                + puces('Hauteur', 'hauteur', HAUTEURS, r.hauteur)
                + puces('S’arrêter tout seul', 'arret', MINUTERIES, minuterie);
            panneau.onclick = (e) => {
                const b = /** @type {HTMLElement} */ (e.target).closest('.puce');
                if (!b) return;
                const d = /** @type {HTMLElement} */ (b).dataset, l = o.langue();
                b.parentElement.querySelectorAll('.puce').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
                if (d.vitesse) window.Storage?.setPref?.('tts_vitesse', d.vitesse);
                if (d.hauteur) retenirParLangue('tts_hauteur', l, d.hauteur === '1' ? null : Number(d.hauteur));
                if (d.arret) { minuterie = Number(d.arret); finMinuterie = Date.now() + minuterie * 60000; m.minuter(minuterie); } else m.regler(reglages());
                peindreReste();
            };
            listerVoix(panneau.querySelector('.voix-nom'), r);
        }
        async function listerVoix(zone, r) {
            const choix = zone.querySelector('select');
            let voix = [];
            try { voix = await m.voix(r.langue); } catch (e) { window.MH?.err?.('voix.js', e); }
            if (!voix.length) {
                const p = document.createElement('p');
                p.textContent = `Aucune voix « ${r.langue} » sur cet appareil : la lecture prend la plus proche.`;
                zone.replaceChildren(p);
            } else {
                const actuelle = choisirVoix(voix, r.langue, r.voix);
                choix.innerHTML = voix.map((v) => `<option value="${esc(v.voiceURI)}"${v === actuelle ? ' selected' : ''}>${esc(v.nom)}</option>`).join('');
                choix.disabled = false;
                choix.addEventListener('change', () => { retenirParLangue('tts_voix', o.langue(), choix.value); m.regler(reglages()); });
            }
            if (!m.installer) return;
            const b = document.createElement('button');
            b.type = 'button'; b.className = 'btn-ghost'; b.textContent = 'Ajouter une voix';
            b.addEventListener('click', () => m.installer().catch(() => dire('Aucun moteur vocal sur ce téléphone')));
            zone.append(b);
        }

        // ── Finir ─────────────────────────────────────────────
        function fermer() {
            s = null; tour++;
            clearInterval(horloge);
            barre?.remove(); barre = null;
            document.body.classList.remove('voix-ouverte');
            paras.forEach((p) => p.classList.remove('tts-reading'));
            surligner(null);
            window.MH?.ecouteDeLecture?.(false);
            boutonActif(false);
        }
        function stop() {
            if (!s) return;
            retenir(s.chapitre, s);
            fermer();
            m.commande('arreter');
        }
        /** Une page qui part emporte la suite des chapitres : la voix s'arrête, la place reste. */
        window.addEventListener('pagehide', stop);

        m?.suivre(suivre);
        return {
            dispo: !!m,
            active: () => !!s,
            toggle() { if (s) stop(); else commencer(); },
            stop,
            /** Va à un autre chapitre sans se taire. */
            async changer(id) { if (await o.passerA(id)) await commencer({ idx: 0, position: 0 }); },
            /** Lit à partir du paragraphe qui contient ce nœud. */
            depuis(noeud) {
                relever();
                const i = paras.findIndex((p) => p.contains(noeud));
                return commencer({ idx: Math.max(0, i), position: 0 });
            },
            /**
             * Le chapitre est affiché. Dans l'app, la voix a pu s'arrêter ou
             * continuer sans la page : on reprend le fil.
             */
            async pret() {
                if (m?.nom !== 'android') return;
                let e;
                try { e = await m.etat(); } catch (x) { window.MH?.err?.('voix.js', x); return; }
                if (e.etat === 'arret') { if (e.chapitre && e.t > (reprises()[e.chapitre]?.t || 0)) retenir(e.chapitre, e, e.t); }
                else if (!s) m.commande('arreter');
            },
        };
    }

    window.MHVoix = { creer, blocs, dispo: () => !!moteur(), textes: (racine) => blocs(racine).map(texteDe), _: { blocs, choisirVoix, parLangue, langueCourte, noterReprise, debutDuMot, moteurNavigateur, nommerVoix, plageDuMot, minutesRestantes } };
})();
