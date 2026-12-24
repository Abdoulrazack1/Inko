// ============================================================
// grille-fenetre.js — une grande bibliothèque qui ne pose que ce qui se voit (BIB-01)
// ------------------------------------------------------------
// Au-delà de quelques centaines de séries, la grille s'arrêtait et demandait
// « Afficher 60 de plus » : pour voir la dernière de 10 000 séries, il fallait
// 160 appuis, et la barre de défilement mentait sur la longueur de la page.
//
// Ici, seules les rangées proches de l'écran existent. Deux cales tiennent la
// place des autres : la page a sa vraie longueur dès l'ouverture, et le nombre
// d'éléments ne dépend plus du nombre de séries.
//
// Différence avec liste-virtuelle.js (les chapitres) : les rangées n'ont pas
// toutes la même hauteur. Chacune est mesurée quand elle est posée ; celles
// qu'on n'a pas encore vues ont une hauteur estimée, et l'écart est rattrapé
// sans que ce qui est à l'écran bouge.
//
// Ce que cette grille tient :
//   · une carte dont le contenu n'a pas changé garde son élément : choisir ou
//     épingler une série ne fait pas clignoter les autres ;
//   · la carte qui a le focus n'est pas retirée quand elle sort un peu de
//     l'écran ; partie trop loin, Tab y revient ;
//   · changer la largeur de la fenêtre garde la même série sous les yeux.
//
// Le défilement est celui de la page.
// ============================================================
(function () {
    'use strict';
    const MH = window.MH = window.MH || /** @type {any} */ ({});
    if (MH.grilleFenetre) return;

    const RESERVE = 1.25;    // écrans posés d'avance, de chaque côté
    const SEUIL = 0.5;       // on ne repose des rangées que s'il en reste moins que ça
    const RETENUE = 40;      // rangées : jusqu'où la carte au focus reste posée

    /**
     * @param {HTMLElement} grille
     * @param {{ rendre: (el: any) => string, pleine: (el: any) => boolean, largeur?: (el: any) => number }} o
     *   `rendre` donne UN élément ; `pleine` : l'élément occupe toute la largeur (un titre de section) ;
     *   `largeur` : la largeur d'un élément, pour les vues où elles diffèrent (l'étagère).
     */
    function grilleFenetre(grille, o) {
        let elements = [], lignes = [], ligneDe = [], hauteurs = [], tops = [];
        let estCarte = 0, estTitre = 0, ecart = 0, forme = '', tete = null, prevu = 0, vivante = false, inegales = false, perdu = -1;
        let debut = 0, fin = 0;               // rangées posées
        const posees = new Map();             // indice de l'élément → { el, html, classe }
        const cale = () => { const d = document.createElement('div'); d.className = 'gf-cale'; d.setAttribute('aria-hidden', 'true'); return d; };
        const haut = cale(), bas = cale();

        // ── Découper en rangées ─────────────────────────────
        function lireForme() {
            const s = getComputedStyle(grille);
            const colonnes = s.display.includes('grid') ? s.gridTemplateColumns.split(' ').filter((x) => parseFloat(x)).length || 1 : 1;
            ecart = parseFloat(s.rowGap) || 0;
            const large = grille.clientWidth - (parseFloat(s.paddingLeft) || 0) - (parseFloat(s.paddingRight) || 0);
            return { colonnes, large, entre: parseFloat(s.columnGap) || 0, cle: `${grille.className.replace(/ ?\bgf\b/, '')}|${colonnes}|${large}` };
        }
        function decouper({ colonnes, large, entre }) {
            lignes = []; ligneDe = new Array(elements.length);
            let ligne = null, occupe = 0;
            elements.forEach((el, i) => {
                const pleine = o.pleine(el), l = inegales && !pleine ? o.largeur(el) : 0;
                const tient = ligne && !pleine && !ligne.pleine && (inegales ? occupe + entre + l <= large : ligne.a - ligne.de < colonnes);
                if (tient) { ligne.a = i + 1; occupe += entre + l; }
                else { ligne = { de: i, a: i + 1, pleine }; occupe = l; lignes.push(ligne); }
                ligneDe[i] = lignes.length - 1;
            });
            hauteurs = new Array(lignes.length).fill(0);
        }
        const hauteur = (i) => hauteurs[i] || (lignes[i].pleine ? estTitre || 56 : estCarte || 290);
        function placer() {
            tops = new Array(lignes.length + 1);
            let y = 0;
            for (let i = 0; i < lignes.length; i++) { tops[i] = y; y += hauteur(i); }
            tops[lignes.length] = y;
        }
        /** La rangée qui se trouve à `y` pixels du début. */
        function rangeeA(y) {
            let a = 0, b = lignes.length - 1;
            while (a < b) { const m = (a + b + 1) >> 1; if (tops[m] <= y) a = m; else b = m - 1; }
            return a;
        }
        const origine = () => (tete ? tete.getBoundingClientRect().height : 0) + grille.getBoundingClientRect().top;

        // ── Poser et retirer ────────────────────────────────
        function poserEntre(de, a, frais) {
            const iDe = lignes[de].de, iA = lignes[a - 1].a;
            for (const [i, p] of posees) if (i < iDe || i >= iA) { p.el.remove(); posees.delete(i); }
            if (de > 0) { haut.style.height = Math.max(0, tops[de] - ecart) + 'px'; if (tete) tete.after(haut); else grille.prepend(haut); } else haut.remove();
            if (a < lignes.length) { bas.style.height = Math.max(0, tops[lignes.length] - tops[a] - ecart) + 'px'; grille.append(bas); } else bas.remove();
            let avant = de > 0 ? haut : tete;
            let attente = [];
            const verser = (suivant) => {
                if (!attente.length) return;
                const html = attente.map((x) => x.html).join('');
                if (suivant) suivant.insertAdjacentHTML('beforebegin', html); else grille.insertAdjacentHTML('beforeend', html);
                let el = avant ? avant.nextElementSibling : grille.firstElementChild;
                for (const x of attente) { posees.set(x.i, { el, html: x.html, classe: el.className }); avant = el; el = el.nextElementSibling; }
                attente = [];
            };
            for (let i = iDe; i < iA; i++) {
                const p = posees.get(i);
                if (p && !frais) { verser(p.el); avant = p.el; continue; }
                const html = o.rendre(elements[i]).trim();
                // `classe` : choisir une carte la change sans la refaire.
                if (p && p.html === html && p.classe === p.el.className) { verser(p.el); avant = p.el; continue; }
                if (p) { p.el.remove(); posees.delete(i); }
                attente.push({ i, html });
            }
            verser(a < lignes.length ? bas : null);
            debut = de; fin = a;
        }
        /** Vraies hauteurs des rangées posées. Renvoie true si une hauteur a changé. */
        function mesurer() {
            let change = false;
            const y = [];
            for (let r = debut; r < fin; r++) y.push(posees.get(lignes[r].de).el.getBoundingClientRect());
            const cartes = [];
            y.forEach((b, k) => {
                const r = debut + k, suivante = y[k + 1];
                const h = suivante ? suivante.top - b.top : b.height + ecart;
                // Sans mise en page (page cachée), rien à apprendre.
                if (h <= 8) return;
                if (Math.abs(h - hauteurs[r]) >= 0.5) { hauteurs[r] = h; change = true; }
                if (lignes[r].pleine) estTitre = estTitre || h; else cartes.push(h);
            });
            if (!estCarte && cartes.length) estCarte = cartes.reduce((s, h) => s + h, 0) / cartes.length;
            return change;
        }

        function peindre({ frais = false, cible = -1 } = {}) {
            if (!vivante || !lignes.length) return;
            const vh = window.innerHeight || 800;
            for (let tour = 0; tour < 4; tour++) {
                const y = -origine();
                let vu = [rangeeA(y), rangeeA(y + vh)];
                if (cible >= 0) vu = [Math.min(vu[0], cible), Math.max(vu[1], cible)];
                const assez = !frais && vu[0] >= debut && vu[1] < fin
                    && (debut === 0 || y - tops[debut] > vh * SEUIL) && (fin === lignes.length || tops[fin] - y - vh > vh * SEUIL);
                if (assez) return;
                let de = Math.min(vu[0], rangeeA(y - vh * RESERVE)), a = Math.max(vu[1], rangeeA(y + vh * (1 + RESERVE))) + 1;
                const f = indiceDe(document.activeElement);
                if (f >= 0) {
                    const r = ligneDe[f];
                    if (r < de && de - r <= RETENUE) de = r; else if (r >= a && r - a < RETENUE) a = r + 1;
                    perdu = r < de || r >= a ? f : -1;
                }
                // Une rangée à l'écran sert de repère : elle ne bouge pas.
                const repere = lignes[Math.min(Math.max(vu[0], debut), Math.max(debut, fin - 1))]?.de ?? -1;
                const garde = posees.get(repere), avant = garde && !frais ? garde.el.getBoundingClientRect().top : null;
                poserEntre(de, a, frais);
                frais = false;
                if (mesurer()) {
                    placer();
                    if (de > 0) haut.style.height = Math.max(0, tops[de] - ecart) + 'px';
                    if (a < lignes.length) bas.style.height = Math.max(0, tops[lignes.length] - tops[a] - ecart) + 'px';
                }
                if (avant !== null && garde.el.isConnected) {
                    const d = garde.el.getBoundingClientRect().top - avant;
                    if (Math.abs(d) >= 1) window.scrollBy({ top: d, behavior: 'instant' });
                }
            }
        }
        const indiceDe = (n) => {
            const el = n && n !== document.body && grille.contains(n) ? n : null;
            if (el) for (const [i, p] of posees) if (p.el.contains(el)) return i;
            return -1;
        };

        const surDefilement = () => { if (!prevu) prevu = requestAnimationFrame(() => { prevu = 0; peindre(); }); };
        /** Autre largeur : autres rangées. La première série visible reste où elle est. */
        function surTaille() {
            if (!grille.clientWidth) return;                    // cachée derrière un autre onglet
            const f = lireForme();
            if (f.cle === forme) { peindre(); return; }
            let i = -1, ou = 0;
            for (const [k, p] of [...posees].sort((x, y) => x[0] - y[0])) { const r = p.el.getBoundingClientRect(); if (r.bottom > 0) { i = k; ou = r.top; break; } }
            const enHaut = window.scrollY < 40;
            forme = f.cle; estCarte = estTitre = 0;
            decouper(f); placer();
            vider();
            peindre();
            if (i >= 0 && !enHaut) allerA(i, ou);
        }
        const veille = 'ResizeObserver' in window ? new ResizeObserver(() => requestAnimationFrame(() => { if (vivante) surTaille(); })) : null;
        // La carte au focus est partie loin de l'écran : Tab repart d'elle, pas du haut de la page.
        const surTouche = (e) => {
            if (e.key !== 'Tab' || perdu < 0 || document.activeElement !== document.body) return;
            e.preventDefault();
            allerA(perdu)?.focus({ preventScroll: true });
        };
        function vider() { for (const p of posees.values()) p.el.remove(); posees.clear(); haut.remove(); bas.remove(); debut = fin = 0; }

        /** Amène l'élément `i` à `ou` pixels du haut de l'écran, et le renvoie. */
        function allerA(i, ou = Math.round((window.innerHeight || 800) / 4)) {
            const r = ligneDe[i];
            if (r === undefined) return null;
            window.scrollBy({ top: origine() + tops[r] - ou, behavior: 'instant' });
            peindre({ cible: r });
            const el = posees.get(i)?.el;
            // Les rangées du dessus viennent d'être mesurées : un dernier réglage.
            if (el) { const d = el.getBoundingClientRect().top - ou; if (Math.abs(d) >= 1) { window.scrollBy({ top: d, behavior: 'instant' }); peindre({ cible: r }); } }
            return posees.get(i)?.el || null;
        }

        return {
            /**
             * Pose une liste. `memes` : les mêmes éléments, dans le même ordre — les hauteurs connues servent encore.
             * `inegales` : les éléments n'ont pas tous la même largeur.
             * @param {any[]} liste
             * @param {{ entete?: string, memes?: boolean, inegales?: boolean }} [p]
             */
            poser(liste, { entete = '', memes = false, inegales: diverses = false } = {}) {
                inegales = diverses;
                const f = lireForme();
                const suite = vivante && memes && f.cle === forme && liste.length === elements.length;
                if (f.cle !== forme) estCarte = estTitre = 0;
                elements = liste; forme = f.cle; perdu = -1;
                if (!suite) {
                    posees.clear(); debut = fin = 0;
                    decouper(f);
                }
                placer();
                // La page garde sa longueur pendant l'échange : elle ne remonte pas toute seule.
                if (!suite) { bas.style.height = tops[lignes.length] + 'px'; grille.textContent = ''; grille.append(bas); }
                tete?.remove(); tete = null;
                if (entete) { grille.insertAdjacentHTML('afterbegin', entete); tete = grille.firstElementChild; }
                if (!vivante) {
                    vivante = true;
                    grille.classList.add('gf');
                    window.addEventListener('scroll', surDefilement, { passive: true });
                    document.addEventListener('keydown', surTouche);
                    if (veille) veille.observe(grille); else window.addEventListener('resize', surTaille);
                }
                peindre({ frais: true });
            },
            /** Rend la grille à qui veut y poser autre chose. */
            quitter() {
                if (!vivante) return;
                vivante = false;
                vider(); tete?.remove(); tete = null; elements = []; lignes = [];
                grille.classList.remove('gf');
                window.removeEventListener('scroll', surDefilement);
                document.removeEventListener('keydown', surTouche);
                if (veille) veille.disconnect(); else window.removeEventListener('resize', surTaille);
            },
            allerA,
            get vivante() { return vivante; },
        };
    }

    MH.grilleFenetre = grilleFenetre;
})();
