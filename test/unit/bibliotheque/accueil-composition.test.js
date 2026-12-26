// ============================================================
// test/unit/bibliotheque/accueil-composition.test.js — la composition de l'accueil
// ------------------------------------------------------------
// La page posait trois compositions de même poids : une salutation de
// 36 px qui ne dit rien, trois tuiles de statistiques encadrées, et une
// bande de reprise dont les deux tiers étaient vides. L'objet qui répond
// à la question de l'écran — « où est-ce que je m'étais arrêté ? » —
// était le PLUS PETIT de la page.
//
// La première correction n'a fait que recomposer DANS le même langage :
// une carte arrondie plus grande, posée sur un gris. Mesuré, ce langage
// était le vrai défaut — 163 surfaces arrondies sur une seule page, dont
// 139 au même rayon de 12 px. Aucune palette ne corrige ça.
//
// UXD-73 : la reprise a d'abord été une étagère de tranches, où un bouton
// commun changeait de série selon la latte survolée. Elle est devenue une
// lecture en grand (couverture entière) et des rangées, chacune avec sa
// propre lecture et ses propres gestes. UXD-80 : la couverture en grand fait le
// décor du bloc, et les suivantes passent dessous, en cartes.
//
// Mesure de l'inspecteur de direction artistique : 0 FAIL à 1440, 768 et
// 390, trois défenses écrites au rapport.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const lire = (...p) => fs.readFileSync(path.join(__dirname, '..', '..', '..', ...p), 'utf8');
// La carte d'une lecture en cours est commune à la bibliothèque : coquille.css (UXD-82).
const CSS = (lire('web', 'assets', 'css', 'accueil.css') + '\n' + lire('web', 'assets', 'css', 'coquille.css')).replace(/\r\n/g, '\n');
const GLOBAL = lire('web', 'assets', 'css', 'global.css').replace(/\r\n/g, '\n');
const JS = lire('web', 'assets', 'js', 'accueil.js');
const HTML = lire('web', 'accueil.html');

const regle = (src, sel) => {
    const m = new RegExp('(^|\\n)[^\\n{}]*\\' + sel + '(?![a-z0-9-])[^\\n{}]*\\{([^}]*)\\}').exec(src);
    return m ? m[2] : null;
};

test('le titre est celui d\'un écran, pas d\'une page d\'accroche', () => {
    const h = regle(CSS, '.home-hello');
    // UXD-06 : --t-xl va de 20 à 24 px selon la largeur (echelle-typographique).
    assert.match(h, /font-size:\s*var\(--t-xl\)/, 'un écran d’application titre entre 18 et 32 px');
});

test('les chiffres sont une phrase, plus des tuiles encadrées', () => {
    assert.ok(!/\.home-stat\b/.test(CSS), 'les tuiles ont disparu');
    assert.match(HTML, /<ul class="home-chiffres"/, 'remplacées par une vraie liste');
    assert.match(regle(CSS, '.home-chiffres'), /tabular-nums/,
        'des chiffres qui changent de largeur d’un chargement à l’autre dansent');
});

test('la couverture de la reprise est l\'objet, pas le contenu d\'une carte', () => {
    for (const mort of ['.cont-hero', '.cont-item', '.cont-row', '.latte', '.etagere']) {
        assert.ok(!new RegExp('\\' + mort + '(?![a-z0-9-])').test(CSS),
            `${mort} appartient à l'ancienne grammaire`);
    }
    const couv = regle(lire('web', 'assets', 'css', 'coquille.css'), '.rep-couv');
    assert.ok(couv, '.rep-couv doit exister');
    assert.ok(!/border-radius|box-shadow|border:/.test(couv), 'ni rayon, ni ombre, ni cadre');
    assert.match(CSS, /\.rep-lien \.rep-couv \{[^}]*aspect-ratio: var\(--carte-ratio\)/, 'une couverture entière, pas une tranche');
    // Le décor est la même image, floutée ; un voile garde le texte lisible, et
    // les thèmes qui l'exigent (contraste élevé, liseuse) le retirent.
    const BLOCS = lire('web', 'assets', 'css', 'blocs.css');
    assert.match(lire('web', 'assets', 'js', 'eventail.js'), /<span class="decor" aria-hidden="true">/);
    assert.match(BLOCS, /\.decor img \{[^}]*blur\(/);
    assert.match(BLOCS, /html\[data-theme="contrast"\] \.decor > img/);
    assert.match(BLOCS, /html\[data-encre\] \.decor > img/);
});

test('la jauge porte la vraie progression', () => {
    assert.match(CSS, /\.rep-jauge > span \{[^}]*width: var\(--part\)[^}]*background: var\(--accent\)/);
    assert.match(JS, /rep-jauge[^`]*--part:\$\{pct\(e\)\}%/);
});

test('chaque reprise porte ses propres gestes', () => {
    // Un bouton commun sous sept lattes proposait de reprendre l'une pendant
    // que l'autre était sous la souris.
    assert.match(JS, /<a class="rep-lien" href="\$\{lien\(e\)\}"><span class="sr-only">Reprendre<\/span>/);
    assert.match(JS, /data-plus="\$\{e\.mangaId\}"[^`]*aria-label="Autres actions pour « \$\{e\.title\} »"/);
    assert.ok(!/pointerenter/.test(JS), 'plus rien ne change sous la souris');
});

test('les rayons parlent la même langue que la reprise', () => {
    // UXD-78 : le même arrondi pour toutes les couvertures, pris au jeton.
    const couv = regle(CSS, '.shelf-cover');
    assert.match(couv, /border-radius: var\(--carte-rayon\)/);
    assert.ok(!/box-shadow/.test(regle(CSS, '.shelf-badge') || ''),
        'le compte de non-lus est une donnée posée à plat, pas un bijou flottant');
    const fleche = regle(CSS, '.shelf-arrow');
    assert.ok(!/border-radius:\s*50%/.test(fleche) && !/box-shadow/.test(fleche),
        'deux ronds bordés et ombrés sont du mobilier déguisé en objet');
});

test('cinq rangées identiques sont devenues trois poids', () => {
    // Trois rangées de couvertures de même taille sous trois titres : on ne
    // les distinguait plus. Elles n'appelaient pas trois sections.
    for (const mort of ['id="shelfPopular"', 'id="shelfLatest"', 'id="shelfReco"']) {
        assert.ok(!HTML.includes('<section class="shelf" ' + mort),
            mort + ' ne doit plus être une section à lui seul');
    }
    assert.match(HTML, /<section class="shelf decouvrir" id="shelfDecouvrir">/);
    assert.match(HTML, /role="tablist"/, 'trois entrées dans une seule section');
    // Et la pile mise de côté est plus légère que les nouveautés.
    assert.match(CSS, /\.shelf--pile \.shelf-track \{[^}]*--rail: 112px/,
        'ce qu’on a mis de côté ne pèse pas autant que ce qui vient de sortir');
    // L'onglet actif se marque par son encre : la couleur est aux données.
    const onglet = regle(CSS, '.decouvrir-onglet.on');
    assert.ok(onglet && !/background/.test(onglet),
        'un onglet actif n’est pas une pastille colorée');
});

test('les sections que je n\'avais pas regardées', () => {
    // L'en-tête : sept icônes, chacune dans sa pastille bordée. C'est le
    // mobilier qui se fait remarquer au lieu de la page.
    const ic = regle(GLOBAL, '.header-icon-btn');
    assert.ok(!/border-radius:\s*50%/.test(ic), 'une commande n’est pas un objet rond');
    assert.ok(!/border: 1px/.test(ic), 'ni un objet encadré');

    // UXD-91 : l'accueil d'un compte neuf montre des œuvres, pas un vide. Son
    // module ne se charge que là : quelqu'un qui lit déjà n'en paie rien.
    assert.ok(!/cont-empty/.test(CSS + JS), 'le sceau seul au milieu d’un vide est parti');
    assert.match(JS, /MH\.charger\('assets\/js\/accueil-debut\.js'\)/);
    assert.ok(!/accueil-debut|genres\.css/.test(HTML), 'rien de tout cela dans la page de tout le monde');

    // Le pied répétait la navigation du haut.
    const g = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'global.js'), 'utf8');
    assert.ok(!/<h4>Explorer<\/h4>/.test(g), 'la colonne qui redisait la barre du haut');
    assert.ok(!/style="background:none;border:1px solid var\(--border2\)/.test(g),
        'les boutons de langue portaient leur dessin en attribut');
});

test('les chiffres s\'accordent', () => {
    // « 1 chapitres ce mois » : le cas se produit tous les premiers du mois.
    assert.match(JS, /chapters_this_month === 1 \? 'chapitre' : 'chapitres'/);
});

test("rien n’est posé par-dessus l’œuvre", () => {
    // Le cœur était un rond noir flouté posé SUR la couverture, sur
    // chaque carte d'une page qui en compte quarante. Deux torts : il
    // abîme la seule chose belle de l'écran, et une icône dans une
    // pastille teintée est le signe le plus sûr d'une interface
    // fabriquée en série. Le projet avait déjà tranché pour le doigt :
    // ces actions passent par l'appui long, « où elles ont de la place ».
    const cat = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'catalogue.js'), 'utf8');
    for (const [nom, src, couv] of [['accueil.js', JS, 'shelf-cover'], ['catalogue.js', cat, 'manga-card-cover']]) {
        // Le gabarit est une chaîne de template : on découpe de l'ouverture
        // de la couverture jusqu'à la fermeture de son conteneur.
        const i = src.indexOf('class="' + couv + '"');
        assert.ok(i > 0, nom + ' : la couverture doit exister');
        assert.ok(!src.slice(i, src.indexOf('</div>', i)).includes('card-fav-btn'),
            nom + ' : le cœur ne se pose plus sur la couverture');
    }
    // `regle()` prendrait `.manga-card .card-fav-btn` en premier : on veut
    // la règle de base, celle qui commence la ligne.
    const c = /\n\.card-fav-btn \{([^}]*)\}/.exec(GLOBAL)[1];
    assert.ok(!/position: absolute/.test(c), 'il vit dans la ligne du titre');
    assert.ok(!/border-radius:\s*50%/.test(c) && !/backdrop-filter/.test(c),
        'plus de rond, plus de flou : un glyphe');
    assert.match(c, /background: none/, 'et plus de fond');
    assert.match(GLOBAL, /\.card-fav-btn\.is-fav \{ color: var\(--red\); \}/,
        'il prend la couleur quand il porte un état');
});

test('ce que la direction artistique interdit a disparu', () => {
    // UXD-79 : le bouton plein porte un relief léger (une arête claire, une
    // ombre courte). Un dégradé ou un halo coloré au repos restent exclus.
    const plein = regle(GLOBAL, '.btn-primary') || '';
    assert.ok(!/gradient|glow/.test(plein) && !/box-shadow:[^;]*var\(--accent\)/.test(plein),
        'un bouton principal garde une couleur franche, sans dégradé ni halo');
    assert.ok(!/text-shadow/.test(CSS),
        'la lisibilité sur une image vient du voile, pas d’une ombre portée sur le texte');
    assert.ok(!/font-size:\s*10px/.test(regle(GLOBAL, '.mnav-item') || ''),
        'rien sous 11 px, pas même un libellé d’onglet');
    // Une icône dans un rond teinté sur chaque couverture est le signe le
    // plus sûr d'une interface fabriquée en série.
    assert.match(GLOBAL, /@media \(hover: hover\) \{\s*\n\s*\.card-fav-btn \{ opacity: 0;/,
        'le cœur apparaît au survol');
    assert.match(CSS, /#shelfNew \.card-fav-btn \{ display: none; \}/,
        'et disparaît là où toutes les séries sont suivies — un marqueur qui vaut pour tout le rang ne marque rien');
});
