// reglages-texte.js — les réglages de lecture d'un texte (UXD-27)
//
// Taille, interligne, police, thème, marges… : les mêmes pour un roman de
// source et pour un EPUB importé, gardés au même endroit. Sortis de
// lecture.js, qui les gardait pour lui : un livre importé n'avait aucun
// réglage. Ne dépend pas de global.js, que le lecteur de fichiers ne charge pas.
(function () {
    'use strict';
    const MH = window.MH = window.MH || {};
    const polices = async () => { if (!window.MHPolices) await MH.charger('assets/js/polices-perso.js'); };

    /**
     * @param {object} o
     * @param {() => HTMLElement|null} o.zone  l'élément qui porte les variables `--novel-*`
     * @param {() => void} [o.apres]   après chaque application
     * @param {boolean} [o.pages]      mode pages, règle et lecture bionique (lecteur de romans)
     * @param {() => boolean} [o.bionique]
     * @param {{id: string, libelle: string, action: () => void}[]} [o.outils]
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
        const ns = { size: 17, lh: 1.85, width: 60, font: 'serif', theme: 'dark', mode: 'scroll', para: 1, marge: null, justif: '0', cesure: '0', regle: '0', bionique: '0' };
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
        const THEMES = {
            dark:  { bg: '#0d0d0f', fg: '#d8d8de' },
            black: { bg: '#000000', fg: '#c9c9cf' },
            sepia: { bg: '#f1e7d0', fg: '#3b2f1d' },
            light: { bg: '#ffffff', fg: '#24242a' },
            // FEA-12 : contraste maximal, dans les deux sens. L'e-ink coupe en
            // plus toute animation : sur une liseuse, chaque transition est un
            // rafraîchissement d'écran raté.
            contraste: { bg: '#000000', fg: '#ffffff' },
            eink:      { bg: '#ffffff', fg: '#000000' },
        };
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
            const t = THEMES[ns.theme] || THEMES.dark;
            w.style.setProperty('--novel-bg', t.bg);
            w.style.setProperty('--novel-fg', t.fg);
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


        // ── Panneau de réglages typo ──
        let fermerReglages = () => {};
        function toggleSettings() {
            if (document.getElementById('novelSettings')) { fermerReglages(); return; }
            const panel = document.createElement('div');
            panel.id = 'novelSettings';
            panel.className = 'novel-settings-pop';
            const marge = ns.marge || (window.innerWidth <= 600 ? 16 : 20);
            const seg = (key, opts, cur) => `<div class="ns-seg" data-key="${key}">` +
                opts.map(o => `<button data-val="${o.v}" class="${cur == o.v ? 'on' : ''}">${o.l}</button>`).join('') + `</div>`;
            panel.innerHTML = `
                <div class="ns-head"><span>Réglages de lecture</span><button class="ns-close" id="nsClose" aria-label="Fermer les réglages de lecture">✕</button></div>
                <div class="ns-label"><span>Thème</span></div>
                ${seg('theme', [{v:'dark',l:'Sombre'},{v:'black',l:'Noir'},{v:'sepia',l:'Sépia'},{v:'light',l:'Clair'},{v:'contraste',l:'Contraste'},{v:'eink',l:'E-ink'}], ns.theme)}
                <div class="ns-label"><span>Taille du texte</span><span id="nsSizeVal">${ns.size}px</span></div>
                <input type="range" id="nsSize" class="ns-range" min="13" max="26" step="1" value="${ns.size}">
                <div class="ns-label"><span>Interligne</span><span id="nsLhVal">${ns.lh}</span></div>
                <input type="range" id="nsLh" class="ns-range" min="1.4" max="2.4" step="0.05" value="${ns.lh}">
                <div class="ns-label"><span>Largeur de colonne</span><span id="nsWidthVal">${ns.width} caractères</span></div>
                <input type="range" id="nsWidth" class="ns-range" min="45" max="100" step="5" value="${ns.width}">
                <div class="ns-label"><span>Police</span></div>
                ${seg('font', [{v:'serif',l:'Serif'},{v:'sans',l:'Sans'},{v:'mono',l:'Mono'},{v:'aere',l:'Aérée'}].concat(policePerso ? [{v:'perso',l:'Ma police'}] : []), ns.font)}
                <div class="ns-polices">
                    <button type="button" class="btn btn-secondary btn-sm" id="nsPoliceImporter">${policePerso ? 'Changer de police…' : 'Importer une police…'}</button>
                    ${policePerso ? '<button type="button" class="btn btn-secondary btn-sm" id="nsPoliceRetirer">Retirer ma police</button>' : ''}
                    <input type="file" id="nsPoliceFichier" accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2" hidden>
                </div>
                ${pages ? `<div class="ns-label"><span>Mode de lecture</span></div>
                ${seg('mode', [{v:'scroll',l:'Défilement'},{v:'pages',l:'Pages'}], ns.mode)}` : ''}
                ${outils.length ? '<div class="ns-label"><span>Nettoyage du texte</span><span id="nsNetVal"></span></div>' : ''}
                ${outils.map((o) => `<button type="button" class="btn btn-secondary btn-sm ns-net" id="${o.id}">${o.libelle}</button>`).join('')}`;
            panel.querySelector('[data-key="font"]').previousElementSibling.insertAdjacentHTML('beforebegin', `<div class="ns-label"><span>Espace entre paragraphes</span><span id="nsParaVal">${Math.round(ns.para * 100)} %</span></div>
                <input type="range" id="nsPara" class="ns-range" min="0" max="3" step="0.25" value="${ns.para}" aria-label="Espace entre paragraphes">
                <div class="ns-label"><span>Marges de l'écran</span><span id="nsMargeVal">${marge}px</span></div>
                <input type="range" id="nsMarge" class="ns-range" min="4" max="60" step="4" value="${marge}" aria-label="Marges de l'écran">
                <div class="ns-label"><span>Alignement</span></div>
                ${(seg('justif', [{v:'0',l:'À gauche'},{v:'1',l:'Justifié'}], ns.justif))}
                <div class="ns-label"><span>Couper les mots longs</span></div>
                ${(seg('cesure', [{v:'0',l:'Non'},{v:'1',l:'Oui'}], ns.cesure))}
                ${pages ? `<div class="ns-label"><span>Règle de lecture</span></div>
                ${seg('regle', [{v:'0',l:'Non'},{v:'1',l:'Oui'}], ns.regle)}
                <div class="ns-label"><span>Lecture bionique</span></div>
                ${bionique() ? seg('bionique', [{v:'0',l:'Non'},{v:'1',l:'Oui'}], ns.bionique) : '<p class="ns-note">Ce navigateur ne sait pas l’afficher.</p>'}` : ''}`);
            const maPolice = panel.querySelector('[data-val="perso"]');
            if (maPolice) maPolice.textContent = policePerso;
            // Chaque thème se montre : son fond, son encre.
            panel.querySelectorAll('[data-key="theme"] button').forEach((b) => {
                b.style.setProperty('--fond', THEMES[b.dataset.val].bg);
                b.style.setProperty('--encre', THEMES[b.dataset.val].fg);
            });
            document.body.appendChild(panel);
            panel.querySelectorAll('input[type=\"range\"]').forEach((r) => window.MHBarre?.jauge(r));
            const retirer = () => panel.remove();
            // Le retour d'Android referme la feuille, il ne quitte pas le chapitre.
            fermerReglages = MH.surcouche ? MH.surcouche(retirer) : retirer;

            panel.querySelector('#nsClose').addEventListener('click', () => fermerReglages());
            // ROM-05 : importer sa police (OpenDyslexic, par exemple), gardée sur cet appareil.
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
            outils.forEach((o) => panel.querySelector('#' + o.id).addEventListener('click', () => { fermerReglages(); o.action(); }));
            ouvert();
            panel.querySelector('#nsSize').addEventListener('input', e => {
                document.getElementById('nsSizeVal').textContent = e.target.value + 'px';
                saveSetting('size', +e.target.value);
            });
            panel.querySelector('#nsLh').addEventListener('input', e => {
                document.getElementById('nsLhVal').textContent = e.target.value;
                saveSetting('lh', +e.target.value);
            });
            panel.querySelector('#nsWidth').addEventListener('input', e => {
                document.getElementById('nsWidthVal').textContent = e.target.value + ' caractères';
                saveSetting('width', +e.target.value);
            });
            panel.querySelector('#nsPara').addEventListener('input', e => {
                document.getElementById('nsParaVal').textContent = Math.round(e.target.value * 100) + ' %';
                saveSetting('para', +e.target.value);
            });
            panel.querySelector('#nsMarge').addEventListener('input', e => {
                document.getElementById('nsMargeVal').textContent = e.target.value + 'px';
                saveSetting('marge', +e.target.value);
            });
            panel.querySelectorAll('.ns-seg').forEach(sg => {
                const key = sg.dataset.key;
                sg.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
                    sg.querySelectorAll('button').forEach(x => x.classList.remove('on'));
                    b.classList.add('on');
                    saveSetting(key, b.dataset.val);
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
