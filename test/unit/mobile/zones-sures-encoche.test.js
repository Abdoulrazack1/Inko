// ============================================================
// test/unit/mobile/zones-sures-encoche.test.js — ce qui touche un bord de
// l'écran s'arrête avant l'heure, l'encoche et la barre de gestes (UXD-15)
// ------------------------------------------------------------
// Toutes les pages vont jusqu'aux bords (`viewport-fit=cover`) : Android 15
// l'impose, et le fond de l'application y gagne. Le prix, c'est que chaque
// élément collé à un bord doit compter avec les zones du système, par
// `--zone-haut`, `--zone-bas`, `--zone-gauche` et `--zone-droite`
// (global.css). Une règle oubliée, et un bouton passe sous l'heure.
//
// Le parcours réel, zones simulées, est dans test/e2e/bord-a-bord.spec.js. Ici,
// on relit les feuilles : la nouvelle barre de demain sera vue aussi.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const RACINE = path.join(__dirname, '..', '..', '..');
const CSS_DIR = path.join(RACINE, 'web', 'assets', 'css');
const pages = fs.readdirSync(path.join(RACINE, 'web')).filter((f) => f.endsWith('.html'));

/** Tout ce qui suit la zone, directement ou par une mesure qui l'inclut. */
const SUIT = /--zone-|--haut-h|--reader-(?:tb|nu)/;

/**
 * Collés à un bord, et pourtant à leur place. Chaque ligne dit pourquoi.
 */
const HORS_SUJET = {
    '.nt-cloche-tete': 'en haut de sa propre feuille, pas de l’écran',
    '.nt-cloche-tout': 'en bas de sa propre feuille',
    '.cmp-tete': 'en haut de la planche comparée',
    '.liste-reglage .list-modal-foot': 'au pied de sa fenêtre, qui porte la marge',
    '#readerDim, #readerWarm': 'un voile de couleur sur tout l’écran',
    '.eula-attente': 'un voile, son texte est au centre',
    '.im-voile': 'un voile, son texte est au centre',
    '.hub-plein': 'son en-tête et son pied portent la marge (.hub-tete, .hub-corps)',
    '.mt-revision': 'son en-tête et sa scène portent la marge',
    '#inko-titlebar': 'la barre de titre de Windows, sans zone du système',
    'select::picker(select)': 'la liste elle-même ; sa marge est dans le même bloc',
    '#inko-music': 'au-dessus des onglets au téléphone ; au bord sur grand écran',
};

/** Les règles `position: fixed|sticky` ancrées à un bord haut ou bas. */
function collesAuBord() {
    const out = [];
    for (const f of fs.readdirSync(CSS_DIR).filter((x) => x.endsWith('.css'))) {
        const src = fs.readFileSync(path.join(CSS_DIR, f), 'utf8').replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '');
        for (const m of src.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
            const corps = m[2];
            if (!/position:\s*(fixed|sticky)/.test(corps)) continue;
            if (!/\b(top|bottom):\s*0/.test(corps)) continue;
            out.push({ fichier: f, sel: m[1].trim().split('\n').pop().trim(), sur: SUIT.test(corps) });
        }
    }
    return out;
}

test('toutes les pages vont jusqu’aux bords de l’écran', () => {
    const sans = pages.filter((p) => !/<meta name="viewport"[^>]*viewport-fit=cover/.test(fs.readFileSync(path.join(RACINE, 'web', p), 'utf8')));
    assert.deepEqual(sans, [], 'une seule page sans l’option, et l’application change de cadre en y entrant');
});

test('Android est prévenu avant la première page, et ses barres sont transparentes', () => {
    const conf = JSON.parse(fs.readFileSync(path.join(RACINE, 'capacitor.config.json'), 'utf8'));
    assert.equal(conf.plugins.SystemBars.initialViewportFitValueHint, 'cover');
    const java = fs.readFileSync(path.join(RACINE, 'android', 'app', 'src', 'main', 'java', 'app', 'inko', 'mobile', 'BarresPlugin.java'), 'utf8');
    for (const appel of ['setStatusBarColor(Color.TRANSPARENT)', 'setNavigationBarColor(Color.TRANSPARENT)', 'setNavigationBarContrastEnforced(false)']) {
        assert.ok(java.includes(appel), appel);
    }
});

test('ce qui est collé à un bord compte avec les zones du système', () => {
    const releve = collesAuBord();
    assert.ok(releve.length > 8, 'le relevé trouve bien des éléments collés');
    const nus = releve.filter((r) => !r.sur && !(r.sel in HORS_SUJET)).map((r) => `${r.fichier} — ${r.sel}`);
    assert.deepEqual(nus, [], 'ajoute var(--zone-haut) ou var(--zone-bas) à ces règles');
});

test('les zones valent zéro quand le navigateur ne les connaît pas', () => {
    // Un `env()` écrit hors de @supports resterait tel quel dans la WebView
    // d'Android 8, et toute mesure qui en dépend serait jetée.
    const css = fs.readFileSync(path.join(CSS_DIR, 'global.css'), 'utf8');
    for (const z of ['haut', 'bas', 'gauche', 'droite']) assert.match(css, new RegExp(`--zone-${z}: 0px`));
    const ailleurs = fs.readdirSync(CSS_DIR).filter((f) => f.endsWith('.css'))
        .flatMap((f) => (fs.readFileSync(path.join(CSS_DIR, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').match(/env\(safe-area/g) || []).map(() => f));
    assert.deepEqual([...new Set(ailleurs)], ['global.css'], 'lis --zone-*, pas env()');
});
