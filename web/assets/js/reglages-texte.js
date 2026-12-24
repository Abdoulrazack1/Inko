// reglages-texte.js — les réglages de lecture d'un texte (UXD-27)
//
// Taille, interligne, police, thème, marges… : les mêmes pour un roman de
// source et pour un EPUB importé, gardés au même endroit. Sortis de
// lecture.js, qui les gardait pour lui : un livre importé n'avait aucun
// réglage. Ne dépend pas de global.js, que le lecteur de fichiers ne charge pas.
(function () {
    'use strict';
    const MH = window.MH = window.MH || /** @type {any} */ ({});
    const polices = async () => { if (!window.MHPolices) await MH.charger('assets/js/polices-perso.js'); };

    /**
     * @param {object} o
     * @param {() => HTMLElement|null} o.zone  l'élément qui porte les variables `--novel-*`
     * @param {() => void} [o.apres]   après chaque application
     * @param {boolean} [o.pages]      mode pages, règle et lecture bionique (lecteur de romans)
     * @param {() => boolean} [o.bionique]
     * @param {{id: string, libelle: string, icone?: string, action: () => void}[]} [o.outils]
     * @param {() => void} [o.ouvert]  le panneau vient de s'ouvrir
     */
    window.MHReglagesTexte = function ({ zone, apres = () => {}, pages = false, bionique = () => false, outils = [], ouvert = () => {} }) {
        // ── Réglages typo (persistés, préfixe novel_) ──
        // `mode` : 'scroll' (defilement continu, defaut) | 'pages' (audit AMEL-21)
        // ── Largeur de lecture : en CARACTÈRES, pas en pixels ──────
        // Mesuré avant : 720 px de colonne, texte à 17 px en Bitter, largeur de
        // caractère 9,01 px → **80 caractères par ligne**. Le confort de lecture
        // se situe entre 60 et 70 ; au-delà, l'œil perd le début de la ligne
        // suivante en revenant à la ligne.
        //
        // Mais le vrai défaut n'est pas le chiffre, c'est l'UNITÉ. Une largeur en
        // pixels ne suit pas la taille du texte : le même réglage de 720 px donne
        // 62 caractères à 22 px et 91 à 15 px. Le lecteur qui grossit son texte
        // pour mieux voir rétrécit sa ligne sans le vouloir, et celui qui le
        // réduit se retrouve avec des lignes interminables. Le curseur affichait
        // « 720px » dans les deux cas — un nombre qui ne dit rien de la lecture.
        //
        // En `ch`, la colonne suit la police. Mesuré sur le texte de Moby Dick,
        // nombre de caractères réellement rendus par ligne :
        //
        //     taille du texte     720 px (avant)     60 ch (après)
        //     15 px                    80                 65
        //     17 px                    71                 65
        //     22 px                    55                 65
        //     26 px                    46                 65
        //
        // L'ancien réglage donnait entre 46 et 80 caractères selon la taille
        // choisie — les deux extrêmes hors de la plage confortable, et dans des
        // sens opposés. Le nouveau en donne 65 à toutes les tailles.
        //
        // `ch` est la largeur du glyphe zéro, pas celle du caractère moyen. Sur
        // les trois polices proposées l'écart mesuré est de 0,93 (Bitter), 1,025
        // (Segoe UI) et 1,00 (mono) : le libellé « caractères » est donc juste à
        // 7 % près. Corriger par un facteur selon la police coûterait plus de
        // machinerie que l'écart n'en vaut, pour un réglage qu'on ajuste à l'œil.
        const ns = { size: 17, lh: 1.85, width: 60, font: 'serif', theme: 'auto', mode: 'scroll', para: 1, marge: null, justif: '0', cesure: '0', regle: '0', bionique: '0' };
        const FONTS = {
            serif: "'Bitter', Georgia, 'Times New Roman', serif",   // §13 : serif à faible contraste, pensée écran
            sans:  "'Segoe UI', system-ui, -apple-system, sans-serif",
            mono:  "'Cascadia Code', Consolas, monospace",
            // FEA-12 : une police pensée pour la lisibilité (dyslexie, basse
            // vision). Rien n'est téléchargé : Atkinson Hyperlegible ou
            // OpenDyslexic servent s'ils sont installés sur l'appareil, sinon
            // Verdana — grand œil, lettres bien distinctes. L'espacement accru
            // (classe novel-aere) fait l'autre moitié du travail.
            aere:  "'Atkinson Hyperlegible', 'Atkinson Hyperlegible Next', 'OpenDyslexic', Verdana, 'DejaVu Sans', 'Segoe UI', sans-serif",
            // ROM-05 : la police importée par le lecteur (polices-perso.js), avec
            // la police aérée en secours le temps qu'elle se charge.
            perso: "'InkoPolicePerso', 'Atkinson Hyperlegible', 'OpenDyslexic', Verdana, sans-serif",
        };
        let policePerso = null;   // nom de la police importée, s'il y en a une
        async function chargerPolicePerso() {
            try {
                await polices();
                policePerso = await window.MHPolices.charger();
            } catch (e) { policePerso = null; }
            // Police retirée sur un autre onglet, ou base effacée : on revient au serif sans toucher au choix enregistré.
            if (!policePerso && ns.font === 'perso') { ns.font = 'serif'; applySettings(); }
        }
        // Le papier : son fond, son encre, et le thème d'Inko dont il prend le
        // reste (accents, ombres, contrôles). `auto` : celui de l'interface.
        const THEMES = {
            auto:  { nom: 'Comme Inko' },
            light: { nom: 'Clair', bg: '#ffffff', fg: '#24242a', theme: 'light' },
            sepia: { nom: 'Sépia', bg: '#f1e7d0', fg: '#3b2f1d', theme: 'light' },
            dark:  { nom: 'Sombre', bg: '#0d0d0f', fg: '#d8d8de', theme: 'dark' },
            black: { nom: 'Noir', bg: '#000000', fg: '#c9c9cf', theme: 'amoled' },
            // FEA-12 : contraste maximal, dans les deux sens. L'e-ink coupe en
            // plus toute animation : sur une liseuse, chaque transition est un
            // rafraîchissement d'écran raté.
            contraste: { nom: 'Contraste', bg: '#000000', fg: '#ffffff', theme: 'amoled' },
            eink:      { nom: 'E-ink', bg: '#ffffff', fg: '#000000', theme: 'contrast' },
        };
        /** Toute la page prend le papier choisi, barres et panneaux compris (UXD-65). */
        function poserPapier() {
            const t = THEMES[ns.theme] || THEMES.auto;
            const racine = document.documentElement;
            if (racine.dataset.papier === (t.bg ? ns.theme : undefined)) return;
            if (t.bg) {
                racine.dataset.papier = ns.theme;
                racine.style.setProperty('--papier', t.bg);
                racine.style.setProperty('--encre-papier', t.fg);
            } else delete racine.dataset.papier;
            window.Theme?.poserPapier?.(t.bg ? { theme: t.theme, fond: t.bg } : null);
        }
        function loadSettings() {
            ['size', 'lh', 'width', 'font', 'theme', 'mode', 'para', 'marge', 'justif', 'cesure', 'regle', 'bionique'].forEach(k => {
                const v = window.Storage?.getPref('novel_' + k);
                if (v !== undefined && v !== null && v !== '') ns[k] = v;
            });
            ns.size  = +ns.size  || 17;
            ns.lh    = +ns.lh    || 1.85;
            ns.width = +ns.width || 60;
            ns.para  = Number.isFinite(+ns.para) ? +ns.para : 1;
            ns.marge = +ns.marge || null;   // rien de choisi : la feuille de style décide selon l'écran
            // Reprise d'un reglage ecrit AVANT le passage en caracteres : il
            // valait entre 540 et 980 pixels. Sans cette conversion, 720
            // serait relu comme 720 caracteres — une colonne dix fois trop
            // large, et le curseur bute a 100 sans pouvoir revenir.
            if (ns.width > 140) {
                const parCaractere = ns.size * 0.53;   // Bitter : 9,01 px mesures a 17 px
                ns.width = Math.max(45, Math.min(100, Math.round(ns.width / parCaractere / 5) * 5));
                window.Storage?.setPref('novel_width', ns.width);
            }
        }
        function saveSetting(k, v) {
            ns[k] = v;
            window.Storage?.setPref('novel_' + k, v);
            applySettings();
        }
        function applySettings() {
            const w = zone();
            if (!w) return;
            poserPapier();
            w.style.setProperty('--novel-size', ns.size + 'px');
            w.style.setProperty('--novel-lh', String(ns.lh));
            w.style.setProperty('--novel-width', ns.width + 'ch');
            w.style.setProperty('--novel-font', FONTS[ns.font] || FONTS.serif);
            // Audit AMEL-21 : le mode pages est porté par une classe, la mise en
            // colonnes étant entièrement CSS. Le JS ne s'occupe que de la mesure de
            // progression et du changement d'axe.
            w.classList.toggle('novel-paged', pages && ns.mode === 'pages');
            w.classList.toggle('novel-aere', ns.font === 'aere');
            // ROM-04 : espace entre paragraphes, marges, justification, césure.
            w.style.setProperty('--novel-para', String(ns.para));
            if (ns.marge) w.style.setProperty('--novel-marge', ns.marge + 'px');
            w.classList.toggle('novel-justifie', ns.justif === '1');
            w.classList.toggle('novel-cesure', ns.cesure === '1');
            document.body.classList.toggle('lecture-eink', ns.theme === 'eink');
            apres();
        }


        // ── Le panneau, en volets (UXD-97) ──
        // Dessiné d'abord dans Figma. Le papier et la lettre se choisissent sur ce
        // qu'ils donnent ; le reste est rangé par question. Mêmes pièces que les
        // réglages du lecteur de mangas (lecteur-panneau.css), sans global.js.
        const dessin = (corps) => `<svg viewBox="0 0 44 32" width="44" height="32" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${corps}</svg>`;
        const DESSINS = {
            scroll: dessin('<rect x="11" y="2" width="22" height="28" rx="2"/><path d="M22 9v13m-4-4 4 4 4-4"/>'),
            pages: dessin('<path d="M22 7c-4-3-10-3-18-2v20c8-1 14-1 18 2 4-3 10-3 18-2V5c-8-1-14-1-18 2Zm0 0v20"/>'),
            gauche: dessin('<path d="M8 6h28M8 13h20M8 20h26M8 27h14"/>'),
            justifie: dessin('<path d="M8 6h28M8 13h28M8 20h28M8 27h14"/>'),
        };
        let volet = 'texte';
        let fermerReglages = () => {};
        const choix = (cle, nom, options, actuel, classe) => `<div class="rs-rubrique"><span class="rs-nom" id="nsNom-${cle}">${nom}</span>
            <div class="rs-seg ${classe}" data-key="${cle}" role="group" aria-labelledby="nsNom-${cle}">${options.map((o) =>
        `<button type="button" data-val="${o.v}" class="${actuel == o.v ? 'on' : ''}" aria-pressed="${actuel == o.v}">${o.dessin || ''}<span>${o.l}</span></button>`).join('')}</div></div>`;
        const curseur = (cle, id, nom, min, max, pas, val, dit) => `<div class="rs-curseur"><label for="${id}">${nom}</label><output id="${id}Val" for="${id}">${dit(val)}</output>
            <input type="range" class="rs-range" id="${id}" data-regle="${cle}" min="${min}" max="${max}" step="${pas}" value="${val}"></div>`;
        const bascule = (cle, id, nom, aide) => `<label class="rs-ligne"><span>${nom}<small>${aide}</small></span><input type="checkbox" class="bascule" role="switch" id="${id}" data-bascule="${cle}"${ns[cle] === '1' ? ' checked' : ''}></label>`;
        // Ce que dit chaque curseur à côté de son nom.
        const DIT = {
            lh: (v) => String(v).replace('.', ','),
            width: (v) => `${v} caractères`,
            para: (v) => `${Math.round(v * 100)} %`,
            marge: (v) => `${v} px`,
        };
        const TAILLE = [13, 26];

        function corpsTexte() {
            const lettres = [{ v: 'serif', l: 'Serif' }, { v: 'sans', l: 'Sans' }, { v: 'mono', l: 'Mono' }, { v: 'aere', l: 'Aérée' }].concat(policePerso ? [{ v: 'perso', l: 'Ma police' }] : []);
            return `${choix('theme', 'Papier', Object.keys(THEMES).map((v) => ({ v, l: THEMES[v].nom })), ns.theme, 'ns-papiers')}
                <div class="rs-rubrique"><span class="rs-nom" id="nsNom-size">Taille du texte</span>
                    <div class="ns-taille" role="group" aria-labelledby="nsNom-size">
                        <button type="button" data-pas="-1" aria-label="Texte plus petit">A</button>
                        <output id="nsSizeVal" aria-live="polite">${ns.size} px</output>
                        <button type="button" data-pas="1" aria-label="Texte plus grand">A</button>
                    </div></div>
                ${choix('font', 'Police', lettres, ns.font, 'rs-seg--dessin ns-lettres')}
                <div class="ns-polices">
                    <button type="button" id="nsPoliceImporter">${policePerso ? 'Changer de police…' : 'Importer une police…'}</button>
                    ${policePerso ? '<button type="button" id="nsPoliceRetirer">Retirer ma police</button>' : ''}
                    <input type="file" id="nsPoliceFichier" accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2" hidden>
                </div>`;
        }
        const corpsPage = () => `${choix('justif', 'Alignement', [{ v: '0', l: 'À gauche', dessin: DESSINS.gauche }, { v: '1', l: 'Justifié', dessin: DESSINS.justifie }], ns.justif, 'rs-seg--dessin')}
            ${curseur('lh', 'nsLh', 'Interligne', 1.4, 2.4, 0.05, ns.lh, DIT.lh)}
            ${curseur('width', 'nsWidth', 'Largeur de colonne', 45, 100, 5, ns.width, DIT.width)}
            ${curseur('para', 'nsPara', 'Espace entre paragraphes', 0, 3, 0.25, ns.para, DIT.para)}
            ${curseur('marge', 'nsMarge', 'Marges de l’écran', 4, 60, 4, ns.marge || (window.innerWidth <= 600 ? 16 : 20), DIT.marge)}
            ${bascule('cesure', 'nsCesure', 'Couper les mots longs', 'Des lignes plus régulières, surtout en texte justifié')}`;
        const corpsLecture = () => `${choix('mode', 'Mode de lecture', [{ v: 'scroll', l: 'Défilement', dessin: DESSINS.scroll }, { v: 'pages', l: 'Pages', dessin: DESSINS.pages }], ns.mode, 'rs-seg--dessin')}
            ${bascule('regle', 'nsRegle', 'Règle de lecture', 'Deux lignes éclairées, le reste assombri')}
            ${bionique() ? bascule('bionique', 'nsBionique', 'Lecture bionique', 'Le début des mots ressort') : '<p class="rs-note">Ce navigateur ne sait pas afficher la lecture bionique.</p>'}
            ${outils.length ? `<section class="rs-groupe"><h3>Nettoyage du texte <span id="nsNetVal"></span></h3><div class="rs-actions">${outils.map((o) => `<button type="button" class="rs-action" id="${o.id}">${o.icone || ''}<span>${o.libelle}</span></button>`).join('')}</div></section>` : ''}`;

        function toggleSettings() {
            if (document.getElementById('novelSettings')) { fermerReglages(); return; }
            // Un livre importé n'a ni mode pages, ni règle, ni nettoyage.
            const VOLETS = [['texte', 'Papier et texte', corpsTexte], ['page', 'Mise en page', corpsPage]].concat(pages ? [['lecture', 'Lecture', corpsLecture]] : []);
            const panel = document.createElement('div');
            panel.id = 'novelSettings';
            panel.className = 'reader-settings-pop novel-settings-pop';
            panel.setAttribute('role', 'dialog');
            panel.setAttribute('aria-labelledby', 'nsTitre');
            panel.innerHTML = `<div class="rs-tete">
                    <h2 id="nsTitre">Réglages de lecture</h2>
                    <button type="button" class="rs-close" id="nsClose" aria-label="Fermer les réglages de lecture"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button>
                    <div class="rs-onglets" role="tablist" aria-label="Réglages">${VOLETS.map(([id, nom]) => `<button type="button" role="tab" id="nsOnglet-${id}" data-volet="${id}" aria-controls="nsVolet-${id}">${nom}</button>`).join('')}</div>
                </div>
                <div class="rs-corps">${VOLETS.map(([id, , corps]) => `<div class="rs-volet" role="tabpanel" id="nsVolet-${id}" aria-labelledby="nsOnglet-${id}">${corps()}</div>`).join('')}</div>`;
            const maPolice = panel.querySelector('[data-val="perso"] span');
            if (maPolice) maPolice.textContent = policePerso;
            panel.querySelectorAll('[data-key="theme"] button').forEach((b) => {
                const t = THEMES[b.dataset.val];
                if (t.bg) { b.style.setProperty('--fond', t.bg); b.style.setProperty('--encre', t.fg); }
            });
            panel.querySelectorAll('[data-key="font"] button').forEach((b) => b.style.setProperty('--lettre', FONTS[b.dataset.val]));
            document.body.appendChild(panel);
            window.MHBarre.volets(panel, volet, (id) => { volet = id; });
            panel.querySelector('.ns-papiers .on')?.scrollIntoView({ block: 'nearest', inline: 'center' });
            panel.querySelectorAll('input[type="range"]').forEach((r) => window.MHBarre.jauge(r));
            // Au clavier, on entre dans les réglages, et on revient d'où on vient.
            const avant = /** @type {HTMLElement|null} */ (document.activeElement);
            panel.tabIndex = -1;
            panel.focus({ preventScroll: true });
            const retirer = () => {
                const dedans = panel.contains(document.activeElement);
                panel.remove();
                if (dedans && avant?.isConnected) avant.focus({ preventScroll: true });
            };
            // Le retour d'Android referme la feuille, il ne quitte pas le chapitre.
            fermerReglages = MH.surcouche ? MH.surcouche(retirer) : retirer;
            panel.querySelector('#nsClose').addEventListener('click', () => fermerReglages());
            brancherPolices(panel);
            outils.forEach((o) => panel.querySelector('#' + o.id)?.addEventListener('click', () => { fermerReglages(); o.action(); }));
            ouvert();
            brancherChoix(panel);
        }

        // ROM-05 : importer sa police (OpenDyslexic, par exemple), gardée sur cet appareil.
        function brancherPolices(panel) {
            const fichierPolice = panel.querySelector('#nsPoliceFichier');
            panel.querySelector('#nsPoliceImporter').addEventListener('click', () => fichierPolice.click());
            fichierPolice.addEventListener('change', async () => {
                const f = fichierPolice.files && fichierPolice.files[0];
                if (!f) return;
                try {
                    await polices();
                    policePerso = await window.MHPolices.importer(f);
                    saveSetting('font', 'perso');
                    fermerReglages(); toggleSettings();
                    MH.toast?.(`Police « ${policePerso} » utilisée`);
                } catch (e) { MH.toast?.(e.message); }
            });
            panel.querySelector('#nsPoliceRetirer')?.addEventListener('click', async () => {
                await window.MHPolices.retirer();
                policePerso = null;
                if (ns.font === 'perso') saveSetting('font', 'serif');
                fermerReglages(); toggleSettings();
                MH.toast?.('Police retirée');
            });
        }

        function brancherChoix(panel) {
            const pas = [...panel.querySelectorAll('.ns-taille button')];
            const bornes = () => pas.forEach((b) => b.setAttribute('aria-disabled', String(+ns.size === TAILLE[+b.dataset.pas > 0 ? 1 : 0])));
            bornes();
            pas.forEach((b) => b.addEventListener('click', () => {
                saveSetting('size', Math.max(TAILLE[0], Math.min(TAILLE[1], +ns.size + +b.dataset.pas)));
                panel.querySelector('#nsSizeVal').textContent = ns.size + ' px';
                bornes();
            }));
            panel.querySelectorAll('[data-regle]').forEach((r) => r.addEventListener('input', () => {
                panel.querySelector('#' + r.id + 'Val').textContent = DIT[r.dataset.regle](+r.value);
                saveSetting(r.dataset.regle, +r.value);
            }));
            panel.querySelectorAll('[data-bascule]').forEach((c) => c.addEventListener('change', () => saveSetting(c.dataset.bascule, c.checked ? '1' : '0')));
            panel.querySelectorAll('.rs-seg').forEach((sg) => {
                const boutons = [...sg.querySelectorAll('button')];
                boutons.forEach((b) => b.addEventListener('click', () => {
                    boutons.forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
                    saveSetting(sg.dataset.key, b.dataset.val);
                }));
            });
        }

        return {
            valeurs: ns,
            basculer: toggleSettings,
            fermer: () => fermerReglages(),
            demarrer() { loadSettings(); applySettings(); chargerPolicePerso(); },
        };
    };
})();
