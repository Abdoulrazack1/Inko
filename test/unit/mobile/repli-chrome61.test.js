'use strict';
// Le WebView d'Android 8 ignore `gap` en flexbox, color-mix(), min/max/clamp()
// et jette toute règle dont UN sélecteur lui est inconnu. Vu sur émulateur :
// boutons collés, onglet actif sans couleur.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const fs = require('node:fs');
const path = require('node:path');
const { replier, replierDansJs, lire, enPixels, melanger, ecrireEnClair } = require('../../../scripts/build/repli-chrome61');

const plat = (css) => css.replace(/\s+/g, ' ');
const sansGap = (css, ctx) => { const n = lire(replier(css, ctx)).find((x) => /not \(appearance/.test(x.tete || '')); return n ? n.enfants : []; };
const poses = (l) => l.map((r) => `${r.tete} ${r.decls[0].join(':')}`);

test('gap devient une marge entre frères, selon le sens', () => {
    assert.deepEqual(poses(sansGap('.a{display:flex;gap:8px}')), ['.a > * + * margin-left:8px', '.a > svg:only-child margin-right:8px']);
    assert.deepEqual(poses(sansGap('.a{display:flex;flex-direction:column;gap:8px 2px}')), ['.a > * + * margin-top:8px']);
    assert.deepEqual(poses(sansGap('.a{display:flex;flex-wrap:wrap;gap:4px 6px}')), ['.a > * margin-right:6px', '.a > * margin-bottom:4px']);
    assert.deepEqual(poses(sansGap('.a{display:flex;gap:var(--sp-2)}')), ['.a > * + * margin-left:var(--sp-2)', '.a > svg:only-child margin-right:var(--sp-2)']);
});

test('une grille garde son gap : ce moteur le lit', () => {
    assert.deepEqual(sansGap('.a{display:grid;gap:8px}'), []);
});

test('une variante ou une requête média qui change le sens annule la marge d’avant', () => {
    assert.deepEqual(poses(sansGap('.a{display:flex;gap:8px} .a.col{flex-direction:column}')).slice(2),
        ['.a.col > * + * margin-top:8px', '.a.col > * + * margin-left:0', '.a.col > svg:only-child margin-right:0']);
    const media = sansGap('.a{display:flex;gap:8px} @media (max-width:600px){.a{display:block}}')[2];
    assert.deepEqual(poses(media.enfants), ['.a > * + * margin-left:0', '.a > svg:only-child margin-right:0']);
});

test('les conteneurs connus d’une feuille servent à la suivante', () => {
    const ctx = { etats: new Map() };
    replier('.barre{display:flex;gap:8px}', ctx);
    assert.deepEqual(poses(sansGap('.barre{gap:2px}', ctx)), ['.barre > * + * margin-left:2px', '.barre > svg:only-child margin-right:2px']);
});

test('color-mix : calculé, sans figer un thème', () => {
    const j = new Map([['--acc', '#ff8800'], ['--bg2', '#ffffff']]);
    assert.equal(melanger('in srgb, var(--acc) 14%, transparent', j), 'rgba(255, 136, 0, 0.14)');
    assert.equal(melanger('in srgb, var(--acc) 62%, var(--text)', j), 'var(--acc)');
    assert.equal(melanger('in srgb, var(--acc) 14%, var(--bg2)', j), 'var(--bg2)');
    assert.equal(melanger('in srgb, var(--bg2) 88%, transparent', j), 'var(--bg2)', 'un voile blanc calculé recouvrirait le thème sombre');
    assert.equal(melanger('in srgb, var(--inconnu) 10%, transparent', j), null);
});

test('min, max, clamp : en pixels pour un téléphone, ou la borne qui ne déborde pas', () => {
    assert.equal(enPixels('clamp(20px, 2vw, 24px)'), 20);
    assert.equal(Math.round(enPixels('min(560px, calc(100vw - 32px))')), 379);
    assert.equal(enPixels('min(100%, 3px)'), null);
    assert.match(plat(replier('b{width:min(440px, 100%)}')), /^b \{ width: 100%; \} @supports \(width: min\(1px, 2px\)\) \{ b \{ width: min\(440px, 100%\); \} \}/);
});

test('un sélecteur inconnu ne fait plus jeter ses voisins', () => {
    const r = lire(replier('a:hover, a:focus-visible{color:red}')).map((n) => n.tete);
    assert.deepEqual(r, ['a:hover', 'a:focus-visible']);
});

test('url(data:…;…) et guillemets traversent sans être coupés', () => {
    const css = '.i{background:url("data:image/svg+xml;utf8,<svg a=\'{}\'/>");color:red}';
    assert.ok(replier(css).includes('url("data:image/svg+xml;utf8,<svg a=\'{}\'/>")'));
});

test('les feuilles tenues par un script passent aussi, les gabarits HTML non', () => {
    const css = 'const CSS = `\n.x{display:flex;gap:${g}px}`;';
    assert.match(replierDansJs(css, {}), /\.x > \* \+ \* \{\s*margin-left: \$\{g\}px;/);
    const html = 'el.textContent = `<b style="gap:1px">{a:b}</b>`; const styleX = `bonjour {monde}`;';
    assert.equal(replierDansJs(html, {}), html);
});

test('toutes les feuilles du dépôt se relisent après repli', () => {
    const esbuild = require('esbuild');
    const dir = path.join(__dirname, '..', '..', '..', 'web', 'assets', 'css');
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.css'))) {
        const brut = esbuild.transformSync(fs.readFileSync(path.join(dir, f), 'utf8'), { target: 'chrome61', loader: 'css' }).code;
        assert.deepEqual(esbuild.transformSync(replier(brut), { loader: 'css' }).warnings.map((w) => w.text), [], f);
    }
});

// ── Les barres du système ───────────────────────────────────
test('les barres suivent le thème de l’application, et son changement', async () => {
    const appels = [];
    const w = new JSDOM('<html data-theme="dark"></html>', { url: 'http://localhost/', runScripts: 'outside-only' }).window;
    let bg = '#111113';
    w.getComputedStyle = () => ({ getPropertyValue: () => ' ' + bg });
    w.Capacitor = { isNativePlatform: () => true, Plugins: { InkoBarres: { peindre: (o) => { appels.push(o); return Promise.resolve(); } } } };
    w.eval(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'natif.js'), 'utf8'));
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(appels[0].fond, '#111113');
    assert.equal(appels[0].sombre, true);
    bg = '#eeece6';
    w.document.documentElement.setAttribute('data-theme', 'light');
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(appels[appels.length - 1].sombre, false);
});

test('les barres prolongent l’en-tête, et le lecteur sombre reste sombre en thème clair (MOB-15)', async () => {
    const peindre = async (fondDuCorps) => {
        const appels = [];
        const w = new JSDOM('<html data-theme="light"><body></body></html>', { url: 'http://localhost/', runScripts: 'outside-only' }).window;
        w.getComputedStyle = (e) => ({ getPropertyValue: (n) => (n === '--cadre' ? '#edeae3' : e === w.document.body ? fondDuCorps : '#f7f5f0') });
        w.Capacitor = { isNativePlatform: () => true, Plugins: { InkoBarres: { peindre: (o) => { appels.push({ ...o }); return Promise.resolve(); } } } };
        w.eval(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'natif.js'), 'utf8'));
        await new Promise((r) => setTimeout(r, 20));
        return appels[0];
    };
    assert.deepEqual(await peindre('#f7f5f0'), { fond: '#f7f5f0', barres: '#edeae3', sombre: false });
    assert.deepEqual(await peindre('#08080a'), { fond: '#08080a', barres: '#08080a', sombre: true });
});

test('la scène de démarrage part quand la page montre son contenu, une seule fois (UXD-131)', async () => {
    let levees = 0;
    const w = new JSDOM('<html data-theme="dark"></html>', { url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true }).window;
    w.Capacitor = { isNativePlatform: () => true, Plugins: { InkoBarres: { peindre: () => Promise.resolve(), lever: () => { levees++; return Promise.resolve(); } } } };
    w.eval(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'natif.js'), 'utf8'));
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(levees, 0, 'le thème connu ne suffit pas : la page est encore vide');
    w.INKO_NATIF.leverScene(); w.INKO_NATIF.leverScene();
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(levees, 1);
    w.close();
});

test('`inset` devient quatre bords, quelles que soient ses valeurs', () => {
    const bords = (v) => { const css = replier(`.a { inset: ${v}; }`); return ['top', 'right', 'bottom', 'left'].map((b) => css.match(new RegExp(`${b}: ([^;]+);`))?.[1]); };
    assert.deepEqual(bords('0'), ['0', '0', '0', '0']);
    assert.deepEqual(bords('0 var(--x)'), ['0', 'var(--x)', '0', 'var(--x)']);
    assert.deepEqual(bords('auto 0 0'), ['auto', '0', '0', '0']);
    assert.deepEqual(bords('auto 8px calc(8px + var(--bas)) !important'), ['auto !important', '8px !important', 'calc(8px + var(--bas)) !important', '8px !important']);
    assert.doesNotMatch(replier('@media (max-width: 600px) { .a { inset: 0; } }'), /inset/);
});

test('une feuille posée par MH.poserStyle a les mêmes replis qu’un fichier', () => {
    const js = replierDansJs("MH.poserStyle('x-css', `.barre{display:flex;gap:8px;inset:auto 0 0}`);", {});
    assert.match(js, /\.barre > \* \+ \* \{\s*margin-left: 8px;/);
    assert.doesNotMatch(js, /inset/);
});

test('`:is()` est écrit en clair, sans changer qui passe devant', () => {
    assert.deepEqual(ecrireEnClair('.a :is(.b, .c)'), ['.a .b', '.a .c']);
    assert.deepEqual(ecrireEnClair('.x:is(p, .y):hover'), ['p.x:not(._):hover', '.x.y:hover']);
    assert.deepEqual(ecrireEnClair('html :is(.o, .p > button)'), ['html .o:not(x-x)', 'html .p > button']);
    // Plusieurs niveaux ailleurs que derrière la racine : le sens changerait.
    assert.deepEqual(ecrireEnClair('.a :is(.b .c, .d)'), ['.a :is(.b .c, .d)']);
    // Une seule forme inconnue ne doit pas emporter les autres.
    assert.match(replier('.a :is(.b, .c:focus-visible) { color: red; }'), /\.a \.b[^{,]* \{/);
});

test('`:not(a, b)` et `:where()` ont un repli réservé aux vieux moteurs', () => {
    const vieux = (css) => sansGap(css).map((r) => r.tete);
    assert.deepEqual(lire(replier('.a:not(.b, .c) { color: red; }')).map((n) => n.enfants ? n.enfants[0].tete : n.tete), ['.a:not(.b, .c)', '.a:not(.b):not(.c)']);
    assert.deepEqual(vieux(":where(button, a[href], [role='button']) > * { position: relative; }"), ["button > *, a > *, [role='button'] > *"]);
});

test('aucune feuille de l’app ne garde un `:is()` qu’Android 8 jetterait', () => {
    const dossier = path.join(__dirname, '../../../web/assets/css');
    const restes = fs.readdirSync(dossier).filter((f) => f.endsWith('.css')).flatMap((f) => {
        const voir = (l) => l.flatMap((n) => (n.enfants ? voir(n.enfants) : n.decls && /:is\(/.test(n.tete) && !/:has\(/.test(n.tete) ? [f + ' : ' + n.tete] : []));
        return voir(lire(replier(fs.readFileSync(path.join(dossier, f), 'utf8'))));
    });
    assert.deepEqual(restes, []);
});
