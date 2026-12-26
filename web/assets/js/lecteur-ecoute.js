// lecteur-ecoute.js — A11-07 : le texte d'une page, case par case, lisible et à voix haute
//
// Une planche est une image : un lecteur d'écran n'en dit que « Page 3 ». Ici,
// les gouttières découpent la planche en cases, dans l'ordre de lecture ;
// chacune part au moteur de texte du hub (LEC-15), et son texte se lit, se dit,
// ou s'annonce tout seul à chaque page. Le dessin lui-même n'est pas décrit.
//
// `L` est l'état du lecteur, en LECTURE SEULE : seul chapitre.js le modifie.
window.MHLecteur = window.MHLecteur || {};
window.MHLecteur.ecoute = function (L, moteur, octets) {
    'use strict';
    const MH = window.MH, T = window.MHLecteur.texte(L);
    const LARGEUR = 320, UNI = .98, GOUTTIERE = .008, CASE_MINI = .07, CASES_MAX = 14, ATTENTE_IMAGE = 20000;
    const pref = (k) => window.Storage?.getPref?.(k);
    const poser = (k, v) => window.Storage?.setPref?.(k, v);
    const lues = new Map();      // une page relue ne repart pas au moteur
    const synth = window.speechSynthesis && window.SpeechSynthesisUtterance ? window.speechSynthesis : null;

    /**
     * Les cases d'une planche, dans l'ordre où on les lit. On coupe en rangées,
     * puis chaque rangée en cases, puis encore. Une bande unie ne porte aucun
     * texte : la jeter ne perd rien. Pure, testée.
     * @param {Uint8ClampedArray} px  RGBA de la vignette
     * @param {boolean} droite        de droite à gauche
     */
    function decouperCases(px, w, h, droite) {
        const sortie = [];
        const lum = (x, y) => { const i = (y * w + x) * 4; return .299 * px[i] + .587 * px[i + 1] + .114 * px[i + 2]; };
        /** Les morceaux pleins d'un axe, séparés par de vraies gouttières. */
        function morceaux(b, lignes) {
            const [a0, a1, t0, t1] = lignes ? [b.y0, b.y1, b.x0, b.x1] : [b.x0, b.x1, b.y0, b.y1];
            const mini = Math.max(2, Math.round((lignes ? h : w) * GOUTTIERE)), petit = (lignes ? Math.min(h, w * 1.6) : w) * CASE_MINI;
            const vide = (a) => {
                let clairs = 0, sombres = 0;
                for (let t = t0; t < t1; t++) { const l = lignes ? lum(t, a) : lum(a, t); if (l >= 225) clairs++; else if (l <= 30) sombres++; }
                return Math.max(clairs, sombres) >= (t1 - t0) * UNI;
            };
            const r = [];
            let debut = -1, blanc = 0;
            for (let a = a0; a < a1; a++) {
                if (vide(a)) blanc++;
                else { if (debut < 0) debut = a; else if (blanc >= mini) { r.push([debut, a - blanc]); debut = a; } blanc = 0; }
            }
            if (debut >= 0) r.push([debut, a1 - blanc]);
            // Un titre ou une ligne de texte hors case n'est pas une case : il rejoint sa voisine.
            for (let i = 0; r.length > 1 && i < r.length;) {
                if (r[i][1] - r[i][0] >= petit) { i++; continue; }
                const j = i === 0 || (i < r.length - 1 && r[i + 1][0] - r[i][1] < r[i][0] - r[i - 1][1]) ? i : i - 1;
                r.splice(j, 2, [r[j][0], r[j + 1][1]]);
                i = j;
            }
            return r;
        }
        function couper(b, lignes, fond) {
            const m = morceaux(b, lignes);
            if (!m.length) return;
            const boites = m.map(([d, f]) => (lignes ? { ...b, y0: d, y1: f } : { ...b, x0: d, x1: f }));
            if (!lignes && droite) boites.reverse();
            // Plus rien ne se coupe, dans aucun sens : c'est une case.
            if (boites.length === 1 && fond) { sortie.push(boites[0]); return; }
            for (const x of boites) couper(x, !lignes, boites.length === 1);
        }
        couper({ x0: 0, y0: 0, x1: w, y1: h }, true, false);
        if (sortie.length < 2 || sortie.length > CASES_MAX) return [{ x: 0, y: 0, l: 1, h: 1 }];
        return sortie.map((b) => ({ x: b.x0 / w, y: b.y0 / h, l: (b.x1 - b.x0) / w, h: (b.y1 - b.y0) / h }));
    }

    /** Une seule phrase après l'autre : « WHO? » n'a pas besoin d'un point de plus. */
    const suite = (textes) => textes.filter(Boolean).map((t) => (/[\p{L}\p{N}]$/u.test(t) ? t + '.' : t)).join(' ');
    const accorde = () => !moteur.ailleurs || pref('ocr_accord_pages') === moteur.ailleurs;
    /** Le texte des cases d'une planche. `avance(i, n)` suit les cases lues. */
    async function lireImage(img, langue, avance) {
        const cle = `${L.currentChap.id}|${img.dataset.idx}|${langue}`;
        if (lues.has(cle)) return lues.get(cle);
        const im = await T.ouvrirImage(await octets(img));
        const v = MH.zoomCase.vignette(im, LARGEUR);
        const zones = v ? decouperCases(v.px, v.w, v.h, L.rs.direction === 'rtl') : [{ x: 0, y: 0, l: 1, h: 1 }];
        const textes = [];
        for (const z of zones) {
            avance?.(textes.length + 1, zones.length);
            const d = T.decouper(im, z);
            textes.push((await window.API.moteurs.lire({ image: d.image, vertical: langue === 'ja', epars: true, langue })).texte);
        }
        lues.set(cle, textes);
        if (lues.size > 60) lues.delete(lues.keys().next().value);
        return textes;
    }

    /** Les planches affichées, dans l'ordre : une, ou deux côte à côte. */
    function planches() {
        const toutes = /** @type {HTMLImageElement[]} */ ([...document.querySelectorAll('#readerPagesArea .reader-page-img[data-idx]')]);
        return toutes.filter((i) => (L.readMode === 'scroll' ? +i.dataset.idx === L.currentPage - 1 : i.offsetParent !== null || !i.complete))
            .sort((a, b) => +a.dataset.idx - +b.dataset.idx);
    }
    const prete = (img) => (img.complete && img.naturalWidth ? Promise.resolve() : new Promise((ok, ko) => {
        const fin = setTimeout(() => ko(new Error('Cette page n’est pas encore chargée.')), ATTENTE_IMAGE);
        img.addEventListener('load', () => { clearTimeout(fin); ok(); }, { once: true });
    }));

    // ── La voix de l'appareil ───────────────────────────────
    function taire() { synth?.cancel(); }
    function dire(textes, langue, fini) {
        taire();
        const reste = textes.filter(Boolean);
        reste.forEach((t, i) => {
            const u = new window.SpeechSynthesisUtterance(t);
            const court = (x) => String(x || '').toLowerCase().split(/[-_]/)[0];
            const v = (synth.getVoices() || []).filter((x) => court(x.lang) === langue);
            u.lang = langue;
            if (v.length) { u.voice = v.find((x) => x.default) || v[0]; u.lang = u.voice.lang; }
            u.rate = parseFloat(pref('tts_vitesse')) || 1;
            if (i === reste.length - 1) u.onend = u.onerror = () => fini?.();
            synth.speak(u);
        });
        if (!reste.length) fini?.();
    }

    // ── À chaque page ───────────────────────────────────────
    let tour = 0;
    /** Une page s'affiche : elle s'annonce, ou se dit, si on l'a demandé. */
    async function pageAffichee() {
        const n = ++tour, mode = pref('ecoute_pages');
        taire();
        if ((mode !== 'annonce' && mode !== 'voix') || !accorde()) return;
        // On feuillette : seule la page où l'on s'arrête est lue.
        await new Promise((r) => setTimeout(r, 700));
        const langue = T.langueDe(moteur), tout = [];
        try {
            for (const img of planches()) {
                if (n !== tour) return;
                await prete(img);
                if (n !== tour) return;
                const textes = await lireImage(img, langue);
                tout.push(...textes);
                img.alt = `Page ${+img.dataset.idx + 1}. ${suite(textes)}`.trim();
            }
            if (n !== tour) return;
            if (mode === 'voix' && synth) dire(tout, langue);
            else MH.announce(suite(tout) || 'Aucun texte sur cette page.');
        } catch (e) { if (n === tour) MH.announce('Le texte de cette page n’a pas pu être lu.'); }
    }

    // ── La feuille « Texte de la page » ─────────────────────
    async function ouvrir() {
        const imgs = planches().filter((i) => i.naturalWidth);
        if (!imgs.length) { MH.toast('Cette page n’est pas encore chargée.'); return; }
        if (!MH.feuille) await MH.charger('assets/js/feuille.js');
        let langue = T.langueDe(moteur), textes = [], n = 0;
        const mode = pref('ecoute_pages') || '';
        const f = document.createElement('div');
        f.className = 'lt-feuille';
        f.innerHTML = MH.html`<label class="lt-langue"><span>Langue du texte</span>${MH.brut(T.choixLangue(moteur, langue))}</label>
            <p class="lt-etat" role="status"></p>
            <ol class="lt-cases" data-no-i18n hidden></ol>
            <div class="lt-gestes" hidden><button type="button" class="btn btn-secondary btn-sm" data-dire>Écouter</button></div>
            <label class="lt-langue"><span>Pour les pages suivantes</span><select class="champ" data-suite>
                <option value="">Ne rien lire tout seul</option>
                <option value="annonce" ${mode === 'annonce' ? 'selected' : ''}>Annoncer le texte à mon lecteur d’écran</option>
                ${synth ? MH.html`<option value="voix" ${mode === 'voix' ? 'selected' : ''}>Dire le texte à voix haute</option>` : ''}</select></label>`;
        const un = (s) => /** @type {any} */ (f.querySelector(s));
        const etat = un('.lt-etat'), liste = un('.lt-cases'), gestes = un('.lt-gestes'), bouton = un('[data-dire]');
        const silence = () => { taire(); bouton.textContent = 'Écouter'; };

        async function relire() {
            const moi = ++n;
            silence();
            liste.hidden = gestes.hidden = true;
            etat.textContent = 'Lecture…';
            textes = [];
            try {
                for (const img of imgs) {
                    const t = await lireImage(img, langue, (i, nb) => { if (moi === n) etat.textContent = nb > 1 ? `Lecture de la case ${i} sur ${nb}…` : 'Lecture…'; });
                    if (moi !== n) return;
                    textes.push(...t);
                }
                const pleines = textes.filter(Boolean);
                etat.textContent = pleines.length ? '' : 'Aucun texte trouvé sur cette page. Vérifie la langue.';
                liste.lang = langue;
                liste.innerHTML = MH.html`${pleines.map((t) => MH.html`<li>${t}</li>`)}`;
                liste.hidden = !pleines.length;
                gestes.hidden = !pleines.length || !synth;
            } catch (e) { if (moi === n) etat.textContent = (e.data && e.data.error) || MH.messageErreur(e, { onRetry: relire }).titre; }
        }
        un('select[data-langue]').addEventListener('change', (e) => { langue = e.target.value; T.garderLangue(langue); if (accorde()) relire(); });
        un('[data-suite]').addEventListener('change', (e) => poser('ecoute_pages', e.target.value));
        bouton.addEventListener('click', () => {
            if (bouton.textContent !== 'Écouter') { silence(); return; }
            bouton.textContent = 'Arrêter';
            dire(textes, langue, () => { bouton.textContent = 'Écouter'; });
        });
        tour++; taire();      // l'annonce en cours laisse la place à la feuille
        MH.feuille({ titre: 'Texte de la page', hauteur: 'filtres', contenu: f, onFermeture: () => { n++; taire(); } });
        if (accorde()) { await relire(); return; }
        etat.innerHTML = MH.html`<span>Les pages que tu fais lire seront envoyées à ce serveur, choisi par l’administrateur :</span> <strong data-no-i18n>${moteur.ailleurs}</strong> <button type="button" class="btn btn-secondary btn-sm">Accepter</button>`;
        etat.querySelector('button').addEventListener('click', () => { poser('ocr_accord_pages', moteur.ailleurs); relire(); });
    }

    return { ouvrir, pageAffichee, decouperCases };
};
