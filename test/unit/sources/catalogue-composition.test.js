// ============================================================
// test/unit/sources/catalogue-composition.test.js — un filtre s'allume d'une
// seule façon, et rien ne se pose sur l'œuvre
// ------------------------------------------------------------
// Mesure de départ, page réelle, 24 couvertures : 274 surfaces arrondies
// pour 855 éléments — une sur trois —, huit rayons différents (50, 30,
// 20, 18, 12, 8, 6, 4), 50 `backdrop-filter`, 113 filets.
//
// Deux causes, et une seule phrase pour chacune.
//
// 1. La carte portait SEPT surfaces arrondies : la carte, son lien, le
//    cœur, le « + », le bouton « Lire » du calque de survol, la pastille
//    de genre et celle de statut. Vingt-quatre cartes par page.
//
// 2. Cette page avait QUATRE grammaires pour le même geste — allumer un
//    filtre : le genre (rayon 30, bordé, actif en orange pâle), le
//    statut (rayon 20, bordé, actif en aplat orange), la langue (idem),
//    les filtres rapides (idem). Et `.view-btn.active`, seul de son
//    espèce, le faisait déjà correctement : un pas de clarté.
//
// Le cœur (.card-fav-btn) appartient à la PR de l'accueil (#151), qui le
// descend dans la légende : ce fichier ne l'assertionne pas, pour ne pas
// produire un conflit là où il n'y a pas de désaccord.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const lire = (...p) => fs.readFileSync(path.join(__dirname, '..', '..', '..', ...p), 'utf8');
const CAT = lire('web', 'assets', 'css', 'catalogue.css').replace(/\r\n/g, '\n');
const GLOBAL = lire('web', 'assets', 'css', 'global.css').replace(/\r\n/g, '\n');
const JS = lire('web', 'assets', 'js', 'catalogue.js').replace(/\r\n/g, '\n');

const regle = (css, sel) => {
    const m = new RegExp('\\n' + sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' \\{([^}]*)\\}').exec(css);
    return m ? m[1] : null;
};

test('la couverture est l’objet, pas la carte autour', () => {
    const c = regle(GLOBAL, '.manga-card');
    assert.ok(c, '.manga-card');
    assert.ok(!/border-radius/.test(c), 'vingt-quatre cartes arrondies font vingt-quatre objets');
    assert.ok(!/border:/.test(c), 'ni filet');
    assert.ok(!/background:/.test(c), 'ni fond relevé');
    assert.ok(!/box-shadow/.test(regle(GLOBAL, '.manga-card:hover')), 'ni ombre au survol');
    // Le lien étendu portait le rayon de la carte, invisible mais compté.
    assert.ok(!/border-radius/.test(regle(GLOBAL, '.manga-card-link')));
});

test('le calque de survol a disparu', () => {
    // La carte ENTIÈRE est déjà un lien vers la série : un voile noir qui
    // se lève pour offrir un bouton « Lire » n'offrait rien de neuf.
    for (const sel of ['.manga-card-overlay', '.btn-read-overlay', '.btn-add-overlay']) {
        assert.ok(!new RegExp('\\' + sel + '\\b').test(GLOBAL), `${sel} n’a plus de règle`);
    }
    assert.ok(!/manga-card-overlay|btn-read-overlay/.test(JS), 'ni de DOM');
    assert.match(GLOBAL, /\.manga-card-link \{[^}]*inset: 0/, 'le lien couvre toujours la carte');
});

test('le « + » suit le cœur dans la légende', () => {
    const b = regle(GLOBAL, '.card-list-btn');
    assert.ok(b, '.card-list-btn');
    assert.ok(!/position: absolute/.test(b), 'il n’est plus posé sur la couverture');
    assert.ok(!/border-radius: 50%/.test(b), 'ni rond');
    assert.ok(!/backdrop-filter/.test(b), 'ni flouté');
    assert.ok(!/background: rgba\(0,0,0/.test(b), 'ni noir translucide');
    // Les actions sont rendues PAR la légende : `enrichSparseCards` remplace le
    // contenu de `.manga-card-info` par le retour de `cardInfoHTML`, et
    // l'enrichissement supprimait sinon le « + » et le cœur des cartes pauvres.
    assert.match(JS, /<div class="manga-card-info">\$\{cardInfoHTML\(m\)\}<\/div>/,
        'la légende est rendue d’un seul tenant');
    const legende = /function cardInfoHTML\(m\) \{[\s\S]*?\n    \}/.exec(JS);
    assert.ok(legende, 'cardInfoHTML');
    assert.match(legende[0], /<button class="card-list-btn"/, 'et elle rend ses actions');
    assert.match(legende[0], /<button class="card-fav-btn"/);
    // Et l'état du cœur est remis après chaque reconstruction, sinon une
    // œuvre en favori repasserait en « pas en favori » sous les yeux.
    assert.match(JS, /info\.innerHTML = cardInfoHTML\(full\);[\s\S]{0,260}?MH\.markFavorites\?\.\(card\)/);
});

test('deux rangées, et les actions ont leur colonne (UXD-83)', () => {
    // Mesuré autrefois à 1280 px : 24 cartes sur 24 avaient le cœur posé sur la
    // fin du statut. Une grille à deux colonnes : personne par-dessus personne.
    assert.ok(!/\.manga-card-info \.card-(fav|list)-btn \{[^}]*position: absolute/.test(GLOBAL));
    const info = regle(GLOBAL, '.manga-card-info');
    assert.match(info, /display: grid/);
    assert.match(info, /grid-template-columns: minmax\(0, 1fr\) auto/);
    // Chaque rangée a la hauteur d'une action, qu'elle en porte ou non.
    assert.match(regle(GLOBAL, '.manga-card-title'), /line-height: var\(--carte-action\)/);
    assert.match(regle(GLOBAL, '.manga-card-meta'), /min-height: var\(--carte-action\)/);
    assert.match(GLOBAL, /--carte-action:\s*22px;/);
    // Une seule ligne : c'est le nom de l'auteur qui cède, jamais le statut.
    assert.match(regle(GLOBAL, '.manga-card-meta > .mc-qui'), /text-overflow: ellipsis/);
    assert.match(regle(GLOBAL, '.manga-card-meta > *'), /flex: none/);
});

test('sur une carte étroite, on choisit — et on le dit', () => {
    const etroit = /@media \(max-width: 640px\) \{\s*\.manga-card-info \.card-list-btn[\s\S]*?\n\}/.exec(GLOBAL);
    assert.ok(etroit, 'la règle des cartes étroites');
    assert.match(etroit[0], /\.card-list-btn, \.manga-card-meta \.mc-year \{ display: none; \}/);
    // Le cœur RESTE : c'est le seul des deux boutons qui porte un état.
    assert.ok(!/card-fav-btn/.test(etroit[0]), 'le cœur reste');
    // Et le « + » est MASQUÉ, jamais retiré du balisage : le menu d'appui
    // long propose « Ajouter à une liste » en cliquant ce bouton-là.
    const gestes = lire('web', 'assets', 'js', 'cartes-gestes.js');
    assert.match(gestes, /\.card-list-btn\[data-addlist\]/);
    assert.match(gestes, /libelle: 'Ajouter à une liste', act: \(\) => listes\.click\(\)/);
});

test('le squelette réserve exactement ce que la carte occupera', () => {
    const js = lire('web', 'assets', 'js', 'global.js');
    const sq = /: '<div class="manga-card mh-sq"[\s\S]*?'<\/div><\/div>';/.exec(js);
    assert.ok(sq, 'le gabarit du squelette');
    for (const rangee of ['manga-card-title', 'manga-card-meta']) {
        assert.ok(sq[0].includes(rangee), `${rangee} est réservée`);
    }
    // `&nbsp;` : sans contenu, un span n'a aucune hauteur et la rangée
    // s'écrase. Avec, elle prend la ligne de SA rangée réelle.
    assert.match(sq[0], /<span class="skeleton">&nbsp;<\/span>/);
    // Et plus une seule hauteur recopiée.
    assert.ok(!/\.mh-sq \.manga-card-(title|meta) span \{[^}]*[ ;]height:/.test(GLOBAL),
        'plus de hauteur en dur sur les barres du squelette');
});

test('le statut n’est dit qu’une fois, et seulement s’il apprend quelque chose', () => {
    assert.ok(!/manga-card-badges/.test(JS), 'les trois pastilles ont quitté l’œuvre');
    assert.ok(!/>TERMINÉ</.test(JS) && !/>PAUSE</.test(JS) && !/>ROMAN</.test(JS),
        'et avec elles les capitales');
    assert.match(JS, /faits\.push\('<span class="mc-demo">Roman<\/span>'\)/,
        '« Roman » se lit dans la légende, comme dans la bibliothèque');
    assert.match(JS, /statusLabel && m\.status !== 'ongoing'/, '« En cours » est le cas courant');
    assert.match(JS, /<b class="sr-only">En cours<\/b>/, 'il reste dit aux lecteurs d’écran');
});

test('genre et statut ont la même forme', () => {
    // Rayon 4 pour l'un, rayon 20 pour l'autre, sur la même ligne.
    assert.ok(!/\.mc-demo \{/.test(GLOBAL), 'le genre n’est pas une donnée colorée : c’est du texte');
    const stat = regle(GLOBAL, '.manga-card-meta .mc-status');
    assert.ok(stat && !/border-radius/.test(stat), 'et le statut prend la forme qu’il a dans la bibliothèque');
    assert.match(GLOBAL, /\.mc-status::before \{[^}]*width: 5px/,
        'un point de 5 px et un mot');
    // Le statut garde sa couleur — c'est sa donnée — mais plus son aplat.
    for (const e of ['ongoing', 'completed', 'hiatus', 'cancelled']) {
        const r = new RegExp('\\.mc-status\\.mc-' + e + '\\s*\\{([^}]*)\\}').exec(GLOBAL);
        assert.ok(r, e);
        assert.match(r[1], /color: var\(--\w+-text\)/, `${e} garde sa couleur`);
        assert.ok(!/background/.test(r[1]), `${e} perd son aplat`);
    }
});

test('un filtre s’allume d’une seule façon', () => {
    // Trois familles de boutons pour le même geste. Elles partagent
    // désormais une règle, et une seule.
    const fam = ['.filter-tag', '.filter-status-btn', '.quick-filter-btn'];
    const commune = /\n\.filter-tag, \.filter-status-btn, \.quick-filter-btn \{([^}]*)\}/.exec(CAT);
    assert.ok(commune, 'une règle les porte toutes les trois');
    // Depuis #149, le rayon d’une puce vient de SA famille (--puce-rayon)
    // et non de l’échelle générale. Ce test avait été écrit avant elle.
    assert.match(commune[1], /border-radius: var\(--puce-rayon\)/, 'un seul rayon, celui de la famille');
    assert.ok(!/border: 1px/.test(commune[1]), 'et pas de filet');
    // Plus aucune d'entre elles ne garde sa propre géométrie.
    for (const sel of fam) {
        const seule = new RegExp('\\n\\' + sel + ' \\{').test(CAT);
        assert.ok(!seule, `${sel} n’a plus de règle à elle seule`);
    }
    // UXD-49 : l'actif se marque par l'encre pleine, comme toutes les puces.
    const actif = /\n\.filter-tag\.active, \.filter-status-btn\.active, \.quick-filter-btn\.active \{([^}]*)\}/.exec(CAT);
    assert.ok(actif, 'et une règle pour leur état actif');
    assert.match(actif[1], /background: var\(--puce-on-fond\)/);
    // La pagination rejoint .view-btn.active, qui le faisait déjà bien.
    assert.ok(!/\.page-btn\.active \{[^}]*var\(--orange\)/.test(CAT));
});

test('un panneau est un fond OU un filet, pas les deux', () => {
    for (const sel of ['.team-pick-card']) {
        const r = regle(CAT, sel);
        assert.ok(r, sel);
        assert.match(r, /background: var\(--bg[23]\)/, `${sel} : un pas de clarté`);
        assert.ok(!/border: 1px solid/.test(r), `${sel} : et pas en plus un filet`);
    }
});

test('rien ne descend sous onze pixels dans le catalogue', () => {
    const fautes = [];
    for (const m of CAT.matchAll(/([^\n{}]*)\{([^}]*font-size:\s*([\d.]+)px[^}]*)\}/g)) {
        if (Number(m[3]) < 11) fautes.push(`${m[1].trim()} — ${m[3]}px`);
    }
    assert.deepEqual(fautes, [], `sous le plancher :\n  ${fautes.join('\n  ')}`);
});

test('plus de petite capitale espacée dans le catalogue', () => {
    const fautes = [];
    for (const m of CAT.matchAll(/([^\n{}]*)\{([^}]*)\}/g)) {
        if (/text-transform:\s*uppercase/.test(m[2])) fautes.push(m[1].trim());
    }
    assert.deepEqual(fautes, [], `à passer en bas de casse :\n  ${fautes.join('\n  ')}`);
});
