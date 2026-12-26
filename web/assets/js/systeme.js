// ============================================================
// systeme.js — le système de style, lu dans la feuille, pas récité
// ------------------------------------------------------------
// Une page de documentation qui liste des valeurs à la main ment au premier
// changement, et personne ne s'en aperçoit : c'est précisément ce qui est
// arrivé au monospace. « notes.css » appelait var(--font-mono, …) pour un
// jeton que personne n'avait jamais défini — le repli masquait le trou, et
// quatre piles monospace différentes cohabitaient sans que rien ne le dise.
//
// Donc cette page ne récite rien. Elle DÉCOUVRE :
//   · les jetons, en relisant les feuilles de style réellement servies ;
//   · leurs valeurs, en les demandant au navigateur dans le thème courant ;
//   · les trous, en comparant ce qui est appelé à ce qui est défini.
//
// Conséquence recherchée : supprimer un jeton fait disparaître sa vignette,
// en ajouter un le fait apparaître, et en appeler un qui n'existe pas
// l'affiche en rouge. La page ne peut pas se périmer sans qu'on le voie.
(function () {
    'use strict';

    const $ = (s, r) => (r || document).querySelector(s);
    const racine = document.documentElement;
    const val = (j) => getComputedStyle(racine).getPropertyValue(j).trim();

    // ── Les familles qu'on sait présenter ───────────────────
    // L'ordre est celui du raisonnement : d'abord ce qui porte (surfaces,
    // texte), ensuite ce qui structure (type, rayons, espace), enfin ce qui
    // décore. Un préfixe absent ne produit PAS de section vide : la page
    // n'affiche que ce que la feuille contient vraiment.
    const FAMILLES = [
        {
            titre: 'Surfaces et texte',
            quoi: 'Les fonds empilés du plus bas au plus haut, et les trois niveaux de texte qui se posent dessus.',
            jetons: ['--cadre', '--bg', '--bg2', '--bg3', '--bg4', '--border', '--border2', '--text', '--text2', '--text3'],
        },
        {
            titre: 'Accents',
            quoi: 'La couleur de marque et les quatre couleurs d’état. Les variantes « -text » sont celles qu’on peut lire en texte sur le fond.',
            jetons: ['--accent', '--accent-text', '--orange', '--orange2', '--green', '--green-text', '--blue', '--blue-text', '--amber', '--amber-text', '--red', '--red-text', '--badge-grey', '--sur-couleur', '--sur-aplat-fixe'],
        },
        {
            titre: 'Typographie',
            quoi: 'Une police par rôle. Chaque exemple est écrit dans la sienne.',
            jetons: ['--font-head', '--font-body', '--font-read', '--font-mono'],
        },
        { titre: 'Échelle de texte', prefixe: '--t-', quoi: 'Les tailles autorisées. Chaque ligne est rendue à sa vraie taille.' },
        { titre: 'Rayons', prefixe: '--r-', quoi: 'Du trait de progression à la feuille. Chaque boîte porte son propre rayon.' },
        { titre: 'Élévations', prefixe: '--e-', quoi: 'Les hauteurs au-dessus du fond. Chaque carte projette son ombre réelle.' },
        { titre: 'Espacement', prefixe: '--sp-', quoi: 'Les écarts autorisés, dessinés à leur vraie largeur.' },
        { titre: 'Gouttière de page', prefixe: '--page-', quoi: 'La marge d’une page de contenu. Le bas est plus généreux : la barre du téléphone passe par-dessus la fin de la page.' },
        { titre: 'Mouvement', prefixe: '--transition', quoi: 'Trois durées : un contrôle qui répond, un objet qui se déplace, une valeur qui parcourt sa course.' },
        { titre: 'Grille de cartes', prefixe: '--grille-', quoi: 'La largeur d’une carte et l’espace entre elles. Le nombre de colonnes suit la fenêtre, la carte garde sa taille.' },
        { titre: 'Puces', prefixe: '--puce-', quoi: 'Une puce se clique pour filtrer : elle a une vraie cible, contrairement à une pastille qui ne fait qu’annoncer.' },
        { titre: 'Cibles tactiles', prefixe: '--h-', quoi: 'La hauteur d’un onglet, d’une puce et d’un segment sous le doigt.' },
        { titre: 'Pastilles', prefixe: '--pastille-', quoi: 'Une petite marque posée sur une carte ou une ligne : elle annonce un état.' },
        { titre: 'Jauges', prefixe: '--jauge-', quoi: 'Les trois épaisseurs de barre de progression, leur piste, leur couleur et leur durée.' },
        {
            titre: 'Boutons',
            quoi: 'Le fond d’un bouton neutre, la lumière sur le bord du bouton plein, et les deux voiles du bouton discret.',
            jetons: ['--bouton', '--bouton-trait', '--bouton-arete', '--voile', '--voile2'],
        },
        { titre: 'Champ de saisie', prefixe: '--champ-', quoi: 'Le fond d’un champ, son filet, son rayon, sa taille. Une page qui veut un champ plus dense change ces jetons, pas le champ.' },
        { titre: 'Carte de série', prefixe: '--carte-', quoi: 'Les proportions d’une carte de série, son rayon et la densité de sa légende.' },
        { titre: 'Graphiques', prefixe: '--graph-', quoi: 'Les couleurs des graphiques : elles se distinguent entre elles et restent lisibles sous du texte.' },
        { titre: 'Assiduité', prefixe: '--hm', quoi: 'Les degrés du calendrier de lecture, du vide au plus dense.' },
        {
            titre: 'Mouvement',
            quoi: 'Survole une vignette : elle parcourt la courbe qu’elle décrit.',
            jetons: ['--transition', '--ease', '--ease-out', '--ease-spring'],
        },
        {
            titre: 'Palette d’origine',
            quoi: 'Papier, encre, kaki, indigo et sceau : les cinq couleurs dont tout le reste descend.',
            jetons: ['--washi', '--sumi', '--kakishibu', '--ai', '--hanko'],
        },
        {
            titre: 'Verre',
            quoi: 'Les barres translucides : leur fond, leur filet et leur flou.',
            jetons: ['--glass-bg', '--glass-border', '--glass-inner', '--glass-blur', '--orange-glow', '--ring'],
        },
        { titre: 'Affiche', prefixe: '--affiche-', quoi: 'Le bloc sombre qui porte une couverture floutée : son fond, ses textes, ses voiles, et le bouton clair posé dessus. En contraste élevé et en mode liseuse, il redevient un encadré.' },
        {
            titre: 'Aplats',
            quoi: 'Le rouge du premier écran, le signe pâle, le rideau derrière une fenêtre, l’ombre posée sur une image, le fond d’un état et le dos d’un livre sans couverture.',
            jetons: ['--sceau', '--sceau2', '--signe-pale', '--rideau', '--ombre', '--fond-vert', '--fond-ambre', '--fond-bleu', '--dos-gris', '--dos-gris2'],
        },
        {
            titre: 'Mesures d’interface',
            quoi: 'Les hauteurs que plusieurs pages partagent pour s’aligner.',
            jetons: ['--header-h', '--haut-h', '--titlebar-h', '--zone-haut', '--zone-bas', '--zone-gauche', '--zone-droite', '--reader-chrome', '--reader-tb', '--mh-barre-onglets'],
        },
        { titre: 'Plans', prefixe: '--plan-', quoi: 'Qui passe devant qui, du menu au verrou. Un message reste toujours devant la feuille ou la fenêtre qui l’a provoqué.' },
        {
            titre: 'Densité',
            quoi: 'Un nombre que les marges des listes multiplient : serré à la souris, ample au doigt, réglable dans Paramètres.',
            jetons: ['--densite'],
        },
        {
            titre: 'Lecture de roman',
            quoi: 'Posés par le lecteur d’après tes réglages : ils n’ont pas de valeur ici.',
            jetons: ['--novel-bg', '--novel-fg', '--novel-size', '--novel-lh', '--novel-width', '--novel-font'],
        },
    ];

    // Les anciens noms restent pour ne rien casser ; ils ne méritent pas une
    // vignette à eux, mais ils ne sont pas « morts » non plus.
    const ALIAS = {
        '--radius': '--r-carte', '--radius2': '--r-controle', '--radius3': '--r-feuille',
        '--shadow-1': '--e-pose', '--shadow-2': '--e-souleve', '--shadow-3': '--e-flottant',
    };

    // ── Lire les feuilles réellement servies ────────────────
    // La liste vient du précache du service worker : c'est le seul endroit du
    // dépôt qui connaisse TOUTES les feuilles, et il est régénéré à chaque
    // build. Coder la liste ici la ferait mentir dès la prochaine feuille.
    async function sources() {
        const lire = async (n) => {
            try { const r = await fetch(n); return r.ok ? { nom: n, texte: await r.text() } : null; }
            catch (e) { return null; }
        };
        try {
            const sw = await (await fetch('/service-worker.js', { cache: 'no-store' })).text();
            const tries = (ext) => [...new Set((sw.match(new RegExp(`['"][^'"]*\\.${ext}['"]`, 'g')) || [])
                .map(s => s.slice(1, -1))
                .filter(s => !/^https?:/.test(s)))];
            const listes = tries('js');
            const [css, js] = await Promise.all([
                Promise.all(tries('css').map(lire)),
                Promise.all(listes.map(lire)),
            ]);
            // Les scripts chargés à la demande ne sont pas dans la liste : ceux
            // qu'on vient de lire les nomment.
            const deja = new Set(listes.map((n) => n.split('/').pop()));
            const autres = [...new Set(js.filter(Boolean).flatMap(({ texte }) => texte.match(/assets\/js\/[\w-]+\.js/g) || []))]
                .filter((n) => !deja.has(n.split('/').pop())).map((n) => '/' + n);
            return { css: css.filter(Boolean), js: [...js, ...await Promise.all(autres.map(lire))].filter(Boolean) };
        } catch (e) { return { css: [], js: [] }; }
    }

    // ── Ce qui est défini, ce qui est appelé ────────────────
    // Un jeton ne vit pas forcément dans une feuille. Sept des huit premiers
    // « trous » que cette page a signalés étaient en fait posés à l'exécution
    // — `setProperty('--pivot-l', …)` dans le lecteur, `style="--mc:…"` dans
    // le journal. Les compter comme des manques, c'était crier au loup sept
    // fois pour un vrai loup : plus personne ne regarde la huitième.
    function depouiller({ css, js }) {
        const definis = new Map(), appeles = new Map(), poses = new Map();
        for (const { nom, texte } of css) {
            for (const m of texte.matchAll(/(--[a-z0-9-]+)\s*:/gi)) {
                if (!definis.has(m[1])) definis.set(m[1], nom);
            }
            for (const m of texte.matchAll(/var\(\s*(--[a-z0-9-]+)\s*(,?)/gi)) {
                if (!appeles.has(m[1])) appeles.set(m[1], { ou: nom, repli: m[2] === ',' });
            }
        }
        for (const { nom, texte } of js) {
            // Les deux façons dont le script POSE une variable : l'API, et la
            // déclaration qu'il écrit, dans un attribut `style` ou une feuille.
            for (const m of texte.matchAll(/setProperty\(\s*['"`](--[a-z0-9-]+)/gi)) {
                if (!poses.has(m[1])) poses.set(m[1], nom);
            }
            for (const m of texte.matchAll(/["'`{;\s](--[a-z0-9-]+)\s*:/gi)) {
                if (!poses.has(m[1])) poses.set(m[1], nom);
            }
            // Et les deux façons dont il les LIT. Sans ça, la page déclarait
            // morts les huit `--graph-*` et les quatre `--hm*`, qui sont
            // pourtant appelés — depuis les graphiques, en JavaScript.
            for (const m of texte.matchAll(/var\(\s*(--[a-z0-9-]+)\s*(,?)/gi)) {
                if (!appeles.has(m[1])) appeles.set(m[1], { ou: nom, repli: m[2] === ',' });
            }
            for (const m of texte.matchAll(/getPropertyValue\(\s*['"`](--[a-z0-9-]+)/gi)) {
                if (!appeles.has(m[1])) appeles.set(m[1], { ou: nom, repli: false });
            }
        }
        return { definis, appeles, poses };
    }

    // ── Contraste : calculé, pas supposé ────────────────────
    const canal = (c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
    const sonde = document.createElement('span');
    /** [r, g, b, opacité] d'une couleur, telle que le navigateur la calcule ; null s'il la refuse. */
    function composantes(couleur) {
        sonde.style.color = '';
        sonde.style.color = couleur;
        if (!sonde.style.color) return null;          // valeur que le navigateur refuse
        document.body.appendChild(sonde);
        const calculee = getComputedStyle(sonde).color;
        sonde.remove();
        const v = calculee.match(/-?[\d.]+(?:e-?\d+)?/g);
        if (!v) return null;
        // `color-mix` rend « color(srgb 0.5 …) » : des fractions, pas des octets.
        const echelle = /^color\(srgb/.test(calculee) ? 255 : 1;
        return [...v.slice(0, 3).map(x => Number(x) * echelle), v[3] === undefined ? 1 : Number(v[3])];
    }
    function lum(couleur) {
        const c = composantes(couleur);
        if (!c) return null;
        // Un filet à 13 % d'encre se voit à travers : c'est le mélange avec le
        // fond de la page qui a un contraste, pas l'encre seule.
        const fond = c[3] < 1 ? composantes(val('--bg')) : null;
        const [r, g, b] = c.slice(0, 3).map((x, i) => canal((fond ? x * c[3] + fond[i] * (1 - c[3]) : x) / 255));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }
    function rapport(a, b) {
        const la = lum(a), lb = lum(b);
        if (la === null || lb === null) return null;
        return Math.round(((Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)) * 100) / 100;
    }

    const estCouleur = (v) => /^(#|rgb|hsl|color-mix|oklch)/i.test(v);
    const estOmbre = (v) => /\d+px\s+[-\d]/.test(v) && /rgba?\(/.test(v);
    const estPolice = (v) => /serif|sans-serif|monospace/.test(v) && !/px|rgba?\(/.test(v);
    const estDuree = (v) => /^[\d.]+m?s$/.test(v);
    const estCourbe = (v) => /^(cubic-bezier|ease|linear|steps)/.test(v);
    const estLongueur = (v) => /^-?[\d.]+(px|rem|ch|em)$/.test(v);

    // Les guillemets aussi : `echapper` remplit des attributs `style="…"`, et
    // une valeur contenant `"` en sortait (alerte CodeQL).
    const echapper = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

    // ── Rendu : chaque jeton se montre en FAISANT son travail ──
    // Un tableau de codes hexadécimaux ne dit rien de ce qu'on a entre les
    // mains. Une pastille peinte avec la vraie valeur, une boîte portant son
    // vrai rayon, une carte projetant sa vraie ombre, si.
    function vignette(nom, valeur, famille) {
        const el = document.createElement('div');
        el.className = 'sy-v';
        let apercu, note = '';

        if (estPolice(valeur)) {
            apercu = `<div class="sy-ap sy-specimen" style="--v:${echapper(valeur)}">Aa Gg — 0123</div>`;
        } else if (estOmbre(valeur)) {
            apercu = `<div class="sy-ap"><div class="sy-carte" style="--v:${echapper(valeur)}"></div></div>`;
        } else if (estCouleur(valeur)) {
            // L'encre posée SUR l'aplat : jamais une couleur écrite en dur, mais
            // le jeton qui ressort le mieux sur cette couleur-là. Le blanc
            // prévu pour l'accent était illisible sur un fond de papier.
            const encre = ['--sur-couleur', '--text', '--bg'].map(val).filter(Boolean)
                .reduce((x, y) => ((rapport(y, valeur) || 0) > (rapport(x, valeur) || 0) ? y : x));
            apercu = `<div class="sy-ap sy-aplat" style="--v:${echapper(valeur)};--encre:${echapper(encre)}"><span>Aa</span></div>`;
            // Le seuil n'est pas le même selon le travail que fait la couleur :
            // 4,5:1 pour du texte (WCAG 1.4.3), 3:1 pour un objet graphique
            // qu'on doit seulement distinguer (1.4.11).
            const graphique = /Graphiques|Assiduité/.test(famille), seuil = graphique ? 3 : 4.5;
            // Un texte se juge sur le fond ; un aplat, avec l'encre posée dessus.
            const mesure = graphique || /text/.test(nom) ? rapport(valeur, val('--bg')) : rapport(encre, valeur);
            if (mesure !== null) note = `${mesure}:1${mesure < seuil ? ` — sous ${seuil}` : ''}`;
        } else if (estDuree(valeur) || estCourbe(valeur)) {
            const duree = estDuree(valeur) ? valeur : (val('--transition') || '.25s');
            const courbe = estCourbe(valeur) ? valeur : 'linear';
            apercu = `<div class="sy-ap sy-piste"><i style="--v:${echapper(duree)} ${echapper(courbe)}"></i></div>`;
            note = 'au survol';
        } else if (estLongueur(valeur)) {
            if (famille === 'Échelle de texte') {
                apercu = `<div class="sy-ap sy-specimen sy-specimen--taille" style="--v:${echapper(valeur)}">Le poids d’un titre</div>`;
            } else if (famille === 'Rayons') {
                apercu = `<div class="sy-ap"><div class="sy-boite" style="--v:${echapper(valeur)}"></div></div>`;
            } else {
                apercu = `<div class="sy-ap"><div class="sy-ecart" style="--v:${echapper(valeur)}"></div></div>`;
            }
        } else {
            apercu = `<div class="sy-ap sy-brut">${echapper(valeur) || '—'}</div>`;
        }

        el.dataset.jeton = nom;
        el.innerHTML = apercu
            + `<button type="button" class="sy-nom" title="Copier">${echapper(nom)}</button>`
            + `<div class="sy-val">${valeur ? echapper(valeur) : '<em>vide</em>'}</div>`
            + (note ? `<div class="sy-note">${echapper(note)}</div>` : '');
        return el;
    }

    function rendre(definis) {
        const hote = $('#sy-familles');
        hote.innerHTML = '';
        const montres = new Set();

        for (const f of FAMILLES) {
            const noms = f.prefixe
                ? [...definis.keys()].filter(j => j.startsWith(f.prefixe)).sort()
                : f.jetons.filter(j => definis.has(j));
            if (!noms.length) continue;

            const sec = document.createElement('section');
            sec.className = 'sy-fam';
            sec.innerHTML = `<h2>${echapper(f.titre)}</h2><p class="sy-quoi">${echapper(f.quoi)}</p>`;
            const grille = document.createElement('div');
            grille.className = 'sy-grille';
            for (const n of noms) { grille.appendChild(vignette(n, val(n), f.titre)); montres.add(n); }
            sec.appendChild(grille);
            hote.appendChild(sec);
        }
        return montres;
    }

    // ── Le contrôle : ce que la page ne sait PAS montrer ────
    // La partie la plus utile de la page, et la seule qui se plaigne.
    function controler({ definis, appeles, poses }, montres) {
        // Certains noms se fabriquent : `'var(--graph-' + n + ')'` dans les
        // statistiques. Ce qu'on lit alors, c'est un PRÉFIXE, pas un jeton —
        // la page le comptait comme un appel vers le vide, et déclarait morts
        // les deux `--graph-*` que ce code est seul à employer.
        const prefixes = [...appeles.keys()].filter(j => j.endsWith('-'));
        const estAppele = (j) => appeles.has(j) || prefixes.some(p => j.startsWith(p));
        const reels = [...appeles.entries()].filter(([j]) => !j.endsWith('-'));

        const trous = reels.filter(([j]) => !definis.has(j) && !poses.has(j));
        const vivants = reels.filter(([j]) => !definis.has(j) && poses.has(j));
        const muets = [...definis.keys()].filter(j => !estAppele(j) && !ALIAS[j]);
        const hors = [...definis.keys()].filter(j => !montres.has(j) && !ALIAS[j]);

        const bloc = (titre, quoi, items, ton) => (items.length
            ? `<div class="sy-ctl ${ton}"><h3><b>${items.length}</b> ${titre}</h3>`
              + `<p class="sy-quoi">${quoi}</p><ul>${items.map(i => `<li>${i}</li>`).join('')}</ul></div>`
            : `<div class="sy-ctl ok"><h3><b>0</b> ${titre}</h3><p class="sy-quoi">${quoi}</p></div>`);
        $('#syTrous').textContent = trous.length ? String(trous.length) : '';

        $('#sy-controle').innerHTML =
            bloc('appelés, définis nulle part',
                'Un var() sans définition tombe sur son repli, ou sur rien. C’est un défaut à corriger.',
                trous.map(([j, d]) => `<code>${echapper(j)}</code> — appelé dans ${echapper(d.ou)}${d.repli ? ', avec un repli qui masque le trou' : ''}`), 'mal')
            + bloc('posés à l’exécution',
                'Un script leur donne une valeur, élément par élément : l’angle d’une page, la couleur d’une couverture. C’est normal.',
                vivants.map(([j, d]) => `<code>${echapper(j)}</code> — appelé dans ${echapper(d.ou)}, posé par ${echapper((poses.get(j) || '').split('/').pop())}`), 'info')
            + bloc('définis, jamais appelés',
                'Un jeton prévu pour un seul thème, ou un reste à retirer. À relire de temps en temps.',
                muets.map(j => `<code>${echapper(j)}</code>`), 'tiede')
            + bloc('définis, absents de cette page',
                'Aucune famille ne les range : ils ne sont donc décrits nulle part.',
                hors.map(j => `<code>${echapper(j)}</code>`), 'tiede');
    }

    // ── Les trois vues, le thème de la page, le filtre ──────
    const VUES = ['composants', 'jetons', 'controle'];
    const onglet = (v) => document.getElementById('syVue-' + v);
    const panneau = (v) => document.getElementById(onglet(v).getAttribute('aria-controls'));
    function montrer(vue, focus) {
        for (const v of VUES) {
            const on = v === vue;
            onglet(v).setAttribute('aria-selected', String(on));
            onglet(v).tabIndex = on ? 0 : -1;
            panneau(v).hidden = !on;
        }
        if (focus) onglet(vue).focus();
    }
    function vues() {
        const liste = $('#syVues');
        // Une adresse avec une ancre de composant (« #carte ») ouvre les composants.
        montrer(VUES.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'composants');
        liste.addEventListener('click', (e) => {
            const b = /** @type {Element} */ (e.target).closest('[role="tab"]');
            if (!b) return;
            const v = b.id.replace('syVue-', '');
            montrer(v);
            history.replaceState(history.state, '', v === 'composants' ? location.pathname : '#' + v);
        });
        liste.addEventListener('keydown', (e) => {
            const pas = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
            if (!pas) return;
            e.preventDefault();
            const ici = VUES.findIndex((v) => onglet(v).getAttribute('aria-selected') === 'true');
            montrer(VUES[(ici + pas + VUES.length) % VUES.length], true);
        });
    }

    // Le thème choisi ici n'est pas gardé : on regarde un composant dans les
    // cinq éditions sans toucher à son propre réglage.
    const THEMES = [['light', 'Clair'], ['dark', 'Sombre'], ['amoled', 'Noir'], ['contrast', 'Contraste'], ['encre', 'Liseuse']];
    function themes() {
        const zone = $('#syThemes');
        const actuel = () => (racine.hasAttribute('data-encre') ? 'encre' : racine.getAttribute('data-theme'));
        const marquer = () => zone.querySelectorAll('.puce').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.theme === actuel())));
        zone.innerHTML = THEMES.map(([id, nom]) => `<button type="button" class="puce" data-theme="${id}" aria-pressed="false">${nom}</button>`).join('');
        zone.addEventListener('click', (e) => {
            const b = /** @type {HTMLElement} */ (/** @type {Element} */ (e.target).closest('.puce'));
            if (!b) return;
            const encre = b.dataset.theme === 'encre';
            window.Theme.applyEncre(encre ? 'oui' : 'non');
            window.Theme.apply(encre ? 'light' : b.dataset.theme);
        });
        marquer();
        return marquer;
    }

    /** « rayon » ne laisse que les jetons et les familles qui en parlent. */
    function filtrer() {
        const mot = $('#syFiltre').value.trim().toLowerCase();
        let reste = 0;
        document.querySelectorAll('.sy-fam').forEach((f) => {
            const famille = f.querySelector('h2').textContent.toLowerCase().includes(mot);
            let ici = 0;
            f.querySelectorAll('.sy-v').forEach((v) => {
                const oui = famille || v.dataset.jeton.includes(mot);
                v.hidden = !oui;
                if (oui) ici++;
            });
            f.hidden = !ici;
            reste += ici;
        });
        $('#syRien').hidden = reste > 0;
    }

    function chiffres(releve, feuilles) {
        const c = window.MHComposants;
        $('#syFaits').innerHTML = [[c?.compte, 'composants'], [c?.icones, 'icônes'], [releve.definis.size, 'jetons'], [feuilles, 'feuilles relues']]
            .filter(([n]) => n).map(([n, quoi]) => `<li><b>${n}</b> <span>${quoi}</span></li>`).join('');
    }

    async function demarrer() {
        vues();
        const marquer = themes();
        let passe = () => {};
        // Le thème change les valeurs, pas la liste des jetons : on redessine.
        new MutationObserver(() => { marquer(); passe(); })
            .observe(racine, { attributes: true, attributeFilter: ['data-theme', 'data-encre'] });

        const brut = await sources();
        if (!brut.css.length) {
            $('#sy-source').textContent = 'Feuilles de style illisibles.';
            $('#sy-familles').innerHTML = '';
            return;
        }
        $('#sy-source').textContent = `${brut.css.length} feuille${brut.css.length > 1 ? 's' : ''} de style`
            + ` et ${brut.js.length} script${brut.js.length > 1 ? 's' : ''} relus`;

        const releve = depouiller(brut);
        chiffres(releve, brut.css.length);
        passe = () => { controler(releve, rendre(releve.definis)); filtrer(); };
        passe();
        $('#syFiltre').addEventListener('input', filtrer);
        $('#sy-familles').addEventListener('click', (e) => {
            const v = /** @type {HTMLElement} */ (/** @type {Element} */ (e.target).closest('.sy-nom')?.parentElement);
            if (v) window.MHComposants?.copier(`var(${v.dataset.jeton})`, 'Jeton copié');
        });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', demarrer);
    else demarrer();
})();
