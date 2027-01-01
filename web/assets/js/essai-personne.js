// ============================================================
// essai-personne.js — faire essayer Inko à quelqu'un, et en garder un score (UXD-30)
// ------------------------------------------------------------
// Cinq tâches chronométrées, puis les dix questions du SUS (System Usability
// Scale, J. Brooke, 1986), une par écran. Cinq personnes suffisent à trouver la
// plupart des blocages ; le score dit si une version est plus simple que la
// précédente. Rien ne quitte l'appareil : les essais restent dans ce navigateur
// et s'exportent à la main.
//
// Chargé par parametres.js, au clic.
// ============================================================
(function () {
    'use strict';
    const MH = window.MH, CLE = 'inko_essais_personnes', MAX = 60;

    const TACHES = [
        'Trouve une série et ouvre son premier chapitre.',
        'Ajoute cette série à ta bibliothèque.',
        'Reprends la lecture là où tu t’étais arrêté.',
        'Télécharge un chapitre pour le lire sans réseau.',
        'Passe Inko en thème sombre.',
    ];
    // Une question sur deux est tournée à l'envers, pour qu'on lise vraiment.
    const QUESTIONS = [
        'J’aimerais utiliser Inko souvent.',
        'Je trouve Inko compliqué pour rien.',
        'Je trouve Inko facile à utiliser.',
        'J’aurais besoin d’aide pour m’en servir.',
        'Les différentes parties vont bien ensemble.',
        'Je trouve qu’il y a trop d’incohérences.',
        'La plupart des gens apprendraient vite à s’en servir.',
        'Je trouve Inko lourd à utiliser.',
        'Je me suis senti à l’aise en l’utilisant.',
        'J’ai dû apprendre beaucoup de choses avant de pouvoir m’en servir.',
    ];

    /** Le score SUS, de 0 à 100. `reponses` : dix notes de 1 à 5. */
    function score(reponses) {
        if (!Array.isArray(reponses) || reponses.length !== 10 || reponses.some((r) => !(r >= 1 && r <= 5))) return null;
        return reponses.reduce((n, r, i) => n + (i % 2 ? 5 - r : r - 1), 0) * 2.5;
    }
    /** La moyenne des scores connus est de 68 ; au-dessus de 80, les gens en parlent autour d'eux. */
    const avis = (s) => (s >= 80 ? 'Très simple à utiliser' : s >= 68 ? 'Plutôt simple' : s >= 50 ? 'À améliorer' : 'Difficile à utiliser');
    const moyenne = (l) => Math.round(l.reduce((n, e) => n + e.score, 0) / l.length * 10) / 10;

    const lire = () => { try { const l = JSON.parse(localStorage.getItem(CLE) || '[]'); return Array.isArray(l) ? l.filter((e) => e && typeof e.score === 'number') : []; } catch (e) { return []; } };
    const ecrire = (l) => { try { localStorage.setItem(CLE, JSON.stringify(l.slice(-MAX))); return true; } catch (e) { return false; } };
    async function version() {
        try { const h = await (await fetch('/api/health')).json(); if (h.version) return h.version; } catch (e) { /* sans PC */ }
        try { return /^inko-(\d+\.\d+\.\d+)/.exec((await caches.keys()).find((k) => /^inko-\d/.test(k)) || '')?.[1] || ''; } catch (e) { return ''; }
    }

    function style() {
        MH.poserStyle('essai-personne', '.ep{display:grid;gap:var(--sp-4);min-height:260px;align-content:start}'
            + '.ep p{margin:0;color:var(--text2)}.ep .ep-dit{color:var(--text);font-size:var(--t-l);font-weight:600;line-height:1.35}'
            + '.ep-avance{height:4px;border-radius:var(--r-trait);background:var(--bg4);overflow:hidden}.ep-avance i{display:block;height:100%;background:var(--text);transition:width var(--transition)}'
            + '.ep-notes{display:grid;grid-template-columns:repeat(5,1fr);gap:var(--sp-2)}'
            + '.ep-notes button{min-height:56px;border:0;border-radius:var(--r-controle);background:var(--bg3);color:var(--text);font:inherit;font-size:var(--t-l);font-weight:600;cursor:pointer}'
            + '.ep-notes button:hover{background:var(--bg4)}'
            + '.ep-bouts{display:flex;justify-content:space-between;color:var(--text2);font-size:var(--t-s)}'
            + '.ep-gestes{display:flex;flex-wrap:wrap;gap:var(--sp-2)}'
            + '.ep-score{display:flex;align-items:baseline;gap:var(--sp-3)}.ep-score strong{font-size:3rem;line-height:1;font-variant-numeric:tabular-nums}'
            + '.ep-liste{display:grid;gap:var(--sp-2);margin:0;padding:0;list-style:none}.ep-liste li{display:flex;justify-content:space-between;gap:var(--sp-3);padding:var(--sp-3);border-radius:var(--r-carte);background:var(--bg3)}'
            + '.ep-liste b{font-variant-numeric:tabular-nums}');
    }

    function ouvrir() {
        style();
        const corps = document.createElement('div');
        corps.className = 'ep';
        corps.setAttribute('aria-live', 'polite');
        const f = MH.feuille({ titre: 'Faire essayer Inko', hauteur: 'filtres', contenu: corps });
        const essai = { taches: [], reponses: [] };
        const peindre = (html, geste) => {
            corps.innerHTML = html;
            corps.querySelectorAll('[data-ep]').forEach((b) => b.addEventListener('click', () => geste(/** @type {HTMLElement} */ (b).dataset.ep)));
            /** @type {HTMLElement|null} */ (corps.querySelector('button'))?.focus({ preventScroll: true });
        };
        const barre = (n, sur) => MH.html`<div class="ep-avance" aria-hidden="true"><i data-l="${Math.round(n / sur * 100)}"></i></div>`;
        const remplir = () => { const i = /** @type {HTMLElement|null} */ (corps.querySelector('.ep-avance i')); if (i) i.style.width = i.dataset.l + '%'; };

        function debut() {
            const passes = lire();
            const parVersion = new Map();
            passes.forEach((e) => parVersion.set(e.version || '?', [...(parVersion.get(e.version || '?') || []), e]));
            peindre(MH.html`<p>Prête Inko à quelqu’un qui ne le connaît pas. Cinq choses à faire, puis dix phrases à noter : dix minutes. Ne l’aide pas, regarde où ça bloque.</p>
                <div class="ep-gestes"><button type="button" class="btn btn-primary" data-ep="go">Commencer</button>
                    ${passes.length ? MH.html`<button type="button" class="btn btn-secondary" data-ep="export">Exporter</button><button type="button" class="btn btn-ghost" data-ep="vider">Effacer les essais</button>` : ''}</div>
                ${parVersion.size ? MH.html`<ul class="ep-liste">${[...parVersion].reverse().map(([v, l]) => MH.html`<li><span>Version ${v}<br><small>${l.length} ${l.length > 1 ? 'personnes' : 'personne'}</small></span><b>${moyenne(l)} / 100</b></li>`)}</ul>` : ''}
                <p><small>Tout reste sur cet appareil.</small></p>`, async (g) => {
                if (g === 'go') return tache(0);
                if (g === 'export') { await MH.charger('assets/js/exports.js'); window.MHExports.enregistrerFichier('inko-essais.csv', enCsv(passes), 'text/csv;charset=utf-8'); return; }
                if (await MH.confirm('Effacer tous les essais gardés sur cet appareil ?', { okText: 'Effacer', danger: true })) { ecrire([]); debut(); }
            });
        }
        function tache(i) {
            if (i >= TACHES.length) return question(0);
            const t0 = Date.now();
            peindre(MH.html`${barre(i, TACHES.length)}<p>${i + 1} sur ${TACHES.length}</p><p class="ep-dit">${TACHES[i]}</p>
                <p>Inko reste ouvert derrière : ouvre-le dans un autre onglet ou sur un autre appareil.</p>
                <div class="ep-gestes"><button type="button" class="btn btn-primary" data-ep="1">C’est fait</button><button type="button" class="btn btn-secondary" data-ep="0">Abandon</button></div>`, (g) => {
                essai.taches.push({ ok: g === '1', s: Math.round((Date.now() - t0) / 1000) });
                tache(i + 1);
            });
            remplir();
        }
        function question(i) {
            if (i >= QUESTIONS.length) return fin();
            peindre(MH.html`${barre(i, QUESTIONS.length)}<p>${i + 1} sur ${QUESTIONS.length}</p><p class="ep-dit">${QUESTIONS[i]}</p>
                <div class="ep-notes" role="group" aria-label="Ton avis">${[1, 2, 3, 4, 5].map((n) => MH.html`<button type="button" data-ep="${n}">${n}</button>`)}</div>
                <div class="ep-bouts"><span>Pas du tout d’accord</span><span>Tout à fait d’accord</span></div>`, (g) => { essai.reponses.push(+g); question(i + 1); });
            remplir();
        }
        async function fin() {
            const s = score(essai.reponses);
            const v = await version();
            const garde = ecrire([...lire(), { ...essai, score: s, version: v, le: new Date().toISOString().slice(0, 10) }]);
            const faites = essai.taches.filter((t) => t.ok).length;
            peindre(MH.html`<div class="ep-score"><strong>${s}</strong><span>${avis(s)}</span></div>
                <p>${faites} tâches réussies sur ${TACHES.length}.</p>
                <p>${garde ? 'L’essai est gardé sur cet appareil.' : 'Cet appareil a refusé de garder l’essai : note le score.'}</p>
                <div class="ep-gestes"><button type="button" class="btn btn-primary" data-ep="fin">Terminer</button><button type="button" class="btn btn-secondary" data-ep="encore">Voir tous les essais</button></div>`,
            (g) => (g === 'fin' ? f.fermer() : (essai.taches = [], essai.reponses = [], debut())));
        }
        debut();
    }

    function enCsv(l) {
        const lignes = [['date', 'version', 'score', ...TACHES.map((_, i) => `tache_${i + 1}_s`), ...QUESTIONS.map((_, i) => `q${i + 1}`)]];
        for (const e of l) lignes.push([e.le, e.version, e.score, ...TACHES.map((_, i) => { const t = e.taches?.[i]; return !t ? '' : t.ok ? t.s : 'abandon'; }), ...QUESTIONS.map((_, i) => e.reponses?.[i] ?? '')]);
        return window.MHExports?.csv ? window.MHExports.csv(lignes) : lignes.map((r) => r.join(',')).join('\n');
    }

    MH.essaiPersonne = { ouvrir, score, avis };
})();
