// ============================================================
// test/unit/interface/styles-hors-gabarit.test.js — un style que personne ne
// regarde n'est tenu par personne
// ------------------------------------------------------------
// Le test des réglages (#150) affirmait que `parametres.html` était
// « la seule page de l'application dans ce cas ». Mesuré : TREIZE autres
// portaient un bloc `<style>`, 407 lignes en tout.
//
// Ce n'est pas du rangement. Tout ce qui balaie `assets/css/*.css` est
// aveugle à un bloc `<style>` :
//
//   · le générateur du repli `aspect-ratio` pour Android 8 ;
//   · le test qui interdit une virgule traînante dans une liste de
//     sélecteurs ;
//   · les échelles de texte, de rayon et d'espacement ;
//   · tous les tests de composition.
//
// Ce que ça coûtait, concrètement : `liste.html` posait
// `aspect-ratio: var(--carte-ratio)` dans son bloc. Le générateur ne l'a
// jamais vu, donc la règle n'avait AUCUN repli, donc les couvertures de
// la liste partagée s'effondraient sur le WebView d'Android 8. Un bug
// qui partait dans l'APK, invisible pour 816 tests et cinq portillons.
//
// Sorties, les dix feuilles ont révélé huit violations déjà présentes :
// rayons littéraux, valeurs hors échelle, piles monospace en clair,
// blanc littéral en couleur de texte, et deux `.tag` qui redessinaient
// la famille des puces. Elles sont corrigées — mais le fait qu'elles
// aient pu vivre là des mois est le vrai sujet.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const RACINE = path.join(__dirname, '..', '..', '..');
const lire = (...p) => fs.readFileSync(path.join(RACINE, ...p), 'utf8')
    .replace(/\r\n/g, '\n');

// Deux pages ne chargent AUCUNE feuille, et c'est voulu : elles doivent
// s'afficher sans rien attendre.
//   · index.html     — la page d'entrée ;
//   · offline.html   — servie par le service worker quand il n'y a plus
//                      de réseau : aller chercher une feuille serait
//                      exactement ce qui ne peut pas marcher.
const AUTONOMES = ['index.html', 'offline.html'];

test('seules les pages autonomes gardent un bloc <style>', () => {
    const pages = fs.readdirSync(path.join(RACINE, 'web')).filter((f) => f.endsWith('.html'));
    assert.ok(pages.length > 20, `${pages.length} pages trouvées`);
    const fautives = pages.filter((p) => !AUTONOMES.includes(p)
        && /<style[\s>]/.test(lire('web', p)));
    assert.deepEqual(fautives, [],
        `styles à sortir vers assets/css/ :\n  ${fautives.join('\n  ')}`);
});

test('et une page autonome l’est vraiment', () => {
    // Si l'une d'elles se met à charger une feuille, elle n'a plus de
    // raison de garder son bloc — et l'exception ci-dessus devient un
    // trou par lequel tout repasse.
    for (const p of AUTONOMES) {
        const src = lire('web', p);
        assert.ok(!/<link rel="stylesheet"/.test(src),
            `${p} charge une feuille : son bloc <style> doit en sortir`);
    }
});

test('chaque page qui a sa feuille la charge', () => {
    const pages = fs.readdirSync(path.join(RACINE, 'web')).filter((f) => f.endsWith('.html'));
    const manquants = [];
    for (const p of pages) {
        const nom = p.replace(/\.html$/, '');
        if (!fs.existsSync(path.join(RACINE, 'web', 'assets', 'css', `${nom}.css`))) continue;
        if (!lire('web', p).includes(`assets/css/${nom}.css`)) manquants.push(p);
    }
    assert.deepEqual(manquants, [],
        `feuille présente mais pas liée :\n  ${manquants.join('\n  ')}`);
});

test('le repli Android 8 se pose sur un conteneur, jamais sur l’image', () => {
    // Le repli écrit `height: 0; padding-top: …` sur l'élément qui porte
    // le ratio, puis positionne son enfant `> img` par-dessus. Posé sur
    // une BALISE IMG, il lui donne une boîte de contenu haute de zéro :
    // la couverture disparaît. C'est ce que `liste.html` allait produire.
    const css = lire('web', 'assets', 'css', 'global.css');
    const bloc = /@supports not \(aspect-ratio[^)]*\) \{([\s\S]*?)\n\}/.exec(css);
    assert.ok(bloc, 'le bloc de repli');
    const fautifs = [];
    for (const m of bloc[1].matchAll(/^\s{4}(\S[^{]*?) \{ height: 0;/gm)) {
        // Un sélecteur qui se termine par `img` vise l'image elle-même.
        if (/\bimg$/.test(m[1].trim())) fautifs.push(m[1].trim());
    }
    assert.deepEqual(fautifs, [],
        `ces replis effaceraient l’image au lieu de la cadrer :\n  ${fautifs.join('\n  ')}`);
});

test('la gouttière d’une page vient d’un jeton', () => {
    // Dix feuilles écrivaient le même bloc centré, chacune à sa façon :
    // 26, 28 ou 30 px en haut, 20 ou 22 sur les côtés, 80 ou 90 en bas.
    // Personne ne l'avait choisi — elles ne se voyaient pas les unes les
    // autres.
    const css = lire('web', 'assets', 'css', 'global.css');
    for (const j of ['--page-haut', '--page-cote', '--page-bas']) {
        assert.ok(new RegExp(`${j}:`).test(css), `${j} est défini`);
    }
    const fautives = [];
    for (const f of fs.readdirSync(path.join(RACINE, 'web', 'assets', 'css'))) {
        if (!f.endsWith('.css')) continue;
        const src = lire('web', 'assets', 'css', f);
        // Le motif exact qui divergeait : un bloc centré à largeur maximale
        // qui pose aussi sa marge VERTICALE. Un conteneur qui ne gère que
        // les côtés (`padding: 0 var(--sp-5)`) n'est pas une gouttière de
        // page : il n'y a rien à unifier là.
        for (const m of src.matchAll(/max-width: \d+px; margin: 0 auto; padding: ([^;}]+)/g)) {
            const v = m[1].trim();
            if (v.startsWith('0 ') && v.split(/\s+/).length === 2) continue;
            if (!v.includes('var(--page-')) fautives.push(`${f} — padding: ${v}`);
        }
    }
    assert.deepEqual(fautives, [],
        `gouttières écrites à la main :\n  ${fautives.join('\n  ')}`);
});

test('une panne de page ne laisse pas un panneau vide à côté d’elle', () => {
    // `comparer.html` est une comparaison en deux colonnes. Ses deux
    // pannes de DÉMARRAGE — adresse incomplète, chapitre illisible —
    // écrivaient leur message dans la colonne A et rendaient la main. La
    // colonne B restait un panneau gris de 123 px, vide, sans un mot.
    const js = lire('web', 'assets', 'js', 'comparer.js');
    assert.match(js, /function panneDePage\(message, erreur\)/);
    const f = /function panneDePage\(message, erreur\) \{([\s\S]*?)\n    \}/.exec(js);
    assert.ok(f, 'la fonction');
    assert.match(f[1], /\$\('cmpB'\)\.hidden = true/, 'la seconde colonne s’efface');
    assert.match(f[1], /cmp-colonnes--seule/, 'et la première prend la largeur');
    assert.match(lire('web', 'assets', 'css', 'comparer.css'),
        /\.cmp-colonnes--seule \{ grid-template-columns: 1fr; \}/);
    // Les deux pannes de démarrage y passent. Une panne par COLONNE
    // reste dans sa colonne, elle : là, l'autre a du contenu.
    const demarrages = js.match(/panneDePage\(/g) || [];
    assert.equal(demarrages.length, 3, '1 définition + 2 appels');
});

test('une page porte son titre même quand elle n’a rien à montrer', async (t) => {
    // `liste.html` arrive par un lien partagé, sans compte : c'est la page la
    // plus susceptible d'être ouverte par quelqu'un qui ne connaît pas Inko.
    // Ses chemins qui n'aboutissent pas n'avaient AUCUN `h1` ; ceux de
    // `collection-detail.html` non plus.
    const { ouvrirPage } = require('../../helpers/page');
    const session = { token: 't', user: { id: 1, username: 'lectrice' } };
    for (const [page, requete, local, attendu] of [
        ['liste.html', '', {}, /Lien incomplet/],
        ['liste.html', '?id=9', {}, /n’existe pas/],
        ['collection-detail.html', '?id=9', {}, /Connecte-toi/],
        ['collection-detail.html', '?id=9', { mh_session: session }, /introuvable/],
    ]) {
        const p = await ouvrirPage(page, { requete, local, routes: {
            'GET /health': { ok: true }, 'GET /auth/me': { user: session.user }, 'GET /me/settings': {}, 'GET /me/favorites': [], 'GET /me/lists': [],
        } });
        t.after(p.fermer);
        await p.attendre(() => attendu.test(p.texte('#main h1')), `le titre de ${page}${requete}`);
        assert.equal(p.w.document.querySelectorAll('#main h1').length, 1, `${page}${requete} : un seul titre`);
        // Une propriété `--x` n'est pas un style : c'est une valeur que la feuille emploie (la teinte d'un signe).
        const enLigne = [...p.w.document.querySelectorAll('#main [style]')].filter((e) => !/^(\s*--[\w-]+\s*:[^;]+;?)+\s*$/.test(e.getAttribute('style')));
        assert.equal(enLigne.length, 0, `${page}${requete} : aucun style en ligne`);
    }
});
