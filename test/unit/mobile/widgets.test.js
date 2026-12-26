// ============================================================
// test/unit/mobile/widgets.test.js — ce que la page dit aux widgets (P3.5, PLT-12)
// ------------------------------------------------------------
// `widgets.js` tourne ici pour de vrai, face à un faux téléphone. Côté Android,
// le lien d'un widget passe par `RaccourcisPlugin`, qui le valide avant de
// laisser la page naviguer : deux langages, un seul contrat. Quand ils
// divergent, il ne se passe RIEN, l'appui ouvre l'accueil sans un mot. La
// classe de caractères est donc lue DANS le Java.
// ============================================================
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..', '..', '..');
const lire = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const java = (f) => lire('android', 'app', 'src', 'main', 'java', 'app', 'inko', 'mobile', f);

function ouvrir({ manquent = [], cachees = [], adultes = [], file = [], hub = '', connecte = true, reseau = { ok: true } } = {}) {
    const dom = new JSDOM('<!doctype html><body></body>', { url: 'https://localhost/accueil.html', runScripts: 'outside-only' });
    const w = dom.window, appels = [], langues = [];
    const noter = (nom, r = {}) => async (o) => { appels.push([nom, o?.donnees ? { type: o.type, ...JSON.parse(o.donnees) } : o]); return typeof r === 'function' ? r(o) : r; };
    w.Capacitor = { Plugins: { InkoWidget: { maj: noter('maj', () => ({ ok: true, manquent: manquent.splice(0) })), majReprise: noter('majReprise', { manquent: [] }), couverture: noter('couverture', () => ({ ok: reseau.ok })), langue: async (o) => { langues.push(o.code); }, lu: noter('lu'), oublier: noter('oublier'), etat: noter('etat', { reprise: 1 }), poser: noter('poser', { ok: true }) } } };
    w.INKO_NATIF = {};
    w.INKO_HUB = hub;
    w.API = { isLoggedIn: () => connecte };
    w.UserData = { file: () => file };
    w.MH = {
        err: (_f, e) => { throw e; }, objectifHebdo: () => 10,
        proxify: (u) => (hub && /^http/.test(u) ? `${hub}/api/img?u=${encodeURIComponent(u)}` : u),
        cachees: { discrete: (f) => cachees.includes(f?.mangaId), serieCachee: (id) => cachees.includes(id) },
        isAdultManga: (m, s) => adultes.includes(s),
    };
    w.eval(lire('web', 'assets', 'js', 'widgets.js'));
    return { w, appels, langues, N: w.INKO_NATIF.widgets, dire: (nom, detail) => w.document.dispatchEvent(new w.CustomEvent(nom, { detail })) };
}
const souffler = () => new Promise((r) => setTimeout(r, 5));

/** La classe de caractères acceptée, extraite du greffon Android. */
function accepte(lien) {
    const m = /lien\.matches\("(\/\[[^"]+)"\)/.exec(java('RaccourcisPlugin.java'));
    assert.ok(m, 'la validation du lien doit être lisible dans RaccourcisPlugin.java');
    return new RegExp('^' + m[1].replace(/\\\\/g, '\\') + '$').test(lien);
}

// Des identifiants qui existent vraiment dans les catalogues.
const IDENTIFIANTS = ['solo-leveling', 'one-piece_(2024)', 'k-on!', 'tokyo~ghoul', "jojo's-bizarre-adventure", 'a*b', 'naruto 01', '日本語のタイトル', 'chap.5', 'a+b&c=d', '100%-manga', 'slash/dans/lid'];

test('tout lien fabriqué passe la validation d’Android, et désigne la bonne série', async () => {
    const p = ouvrir();
    for (const id of IDENTIFIANTS) await p.N.lecture({ manga: { id, title: 'T' }, source: 'mangadex', chapitre: { id: 'c/' + id, chapter: 1 } });
    p.dire('accueil:nouveautes', IDENTIFIANTS.slice(0, 6).map((id) => ({ mangaId: id, source: 's', title: 'T', unreadCount: 1 })));
    await souffler();
    const liens = p.appels.filter(([n]) => n === 'majReprise').map(([, o]) => o.lien);
    assert.equal(liens.length, IDENTIFIANTS.length);
    liens.forEach((l, i) => {
        assert.ok(accepte(l), `rejeté en silence : ${l}`);
        const q = new URL(l, 'https://x').searchParams;
        assert.deepEqual([q.get('manga'), q.get('chapter')], [IDENTIFIANTS[i], 'c/' + IDENTIFIANTS[i]]);
    });
    for (const e of p.appels.find(([n]) => n === 'maj')[1].entrees) assert.ok(accepte(e.l), e.l);
    // La raison d'être de l'encodage strict : sans lui, une partie est refusée.
    assert.ok(IDENTIFIANTS.some((id) => !accepte(`/serie.html?id=${encodeURIComponent(id)}`)));
    assert.match(java('RaccourcisPlugin.java'), /startsWith\("\/\/"\)/, 'le refus de « // » reste dans le greffon');
    assert.ok(!accepte('http://ailleurs.example/chapitre.html'));
});

test('une catégorie cachée ou une série pour adultes ne va jamais sur l’écran d’accueil', async () => {
    const f = (id, source = 's') => ({ id, mangaId: id, source, title: id, unreadCount: 2 });
    const p = ouvrir({ cachees: ['cachee'], adultes: ['x18'], file: [f('a'), f('cachee'), f('b', 'x18')] });
    p.dire('accueil:nouveautes', [f('a'), f('cachee'), f('b', 'x18')]);
    await p.N.lecture({ manga: { id: 'cachee' }, source: 's', chapitre: { id: 'c' } });
    await p.N.lecture({ manga: { id: 'b' }, source: 'x18', chapitre: { id: 'c' } });
    Object.defineProperty(p.w.document, 'hidden', { value: true });
    p.w.document.dispatchEvent(new p.w.Event('visibilitychange'));
    await souffler();
    assert.deepEqual(p.appels.map(([n, o]) => [n, o.type, o.total, o.entrees?.map((e) => e.t)]), [['maj', 'nouveautes', 1, ['a']], ['maj', 'file', 1, ['a']]]);
    // La file n'a pas bougé : on ne réveille pas le lanceur pour rien.
    p.w.document.dispatchEvent(new p.w.Event('visibilitychange'));
    await souffler();
    assert.equal(p.appels.length, 2);
});

test('les couvertures manquantes sont demandées au hub, une fois', async () => {
    const manquent = [], p = ouvrir({ hub: 'http://192.168.1.4:8088', manquent });
    const series = [{ mangaId: 'a', source: 's', title: 'A', unreadCount: 1, cover: 'https://img.test/a.webp' }, { mangaId: 'b', source: 's', title: 'B', unreadCount: 1, cover: 'data:image/png;base64,AA' }];
    p.dire('accueil:nouveautes', series);
    await souffler();
    const [a, b] = p.appels[0][1].entrees;
    assert.match(a.c, /^[a-f0-9]{16}$/);
    assert.match(java('Widgets.java'), /matches\("\[a-f0-9\]\{8,32\}"\)/, 'Android accepte cette forme de clé');
    assert.equal(b.c, '', 'une image importée ne voyage pas');
    assert.equal(p.appels.length, 1);
    manquent.push(a.c, 'ffffffffffffffff');
    p.dire('accueil:nouveautes', series);
    await souffler();
    const demandes = p.appels.filter(([n]) => n === 'couverture').map(([, o]) => o.url);
    assert.deepEqual(demandes, ['http://192.168.1.4:8088/api/img?u=https%3A%2F%2Fimg.test%2Fa.webp']);
});

test('une couverture qui n’est pas venue est redemandée à la page suivante', async () => {
    // Page quittée ou réseau coupé pendant le téléchargement : la file passait
    // pour déjà envoyée, et le widget gardait ses planches pour toujours.
    const manquent = [], reseau = { ok: false };
    const p = ouvrir({ manquent, reseau, file: [{ id: 'a', source: 's', title: 'A', cover: 'https://img.test/a.webp' }] });
    Object.defineProperty(p.w.document, 'hidden', { value: true });
    const veille = async () => { p.w.document.dispatchEvent(new p.w.Event('visibilitychange')); await souffler(); };
    const compte = () => p.appels.filter(([n]) => n === 'maj').length;
    await veille();
    const cle = p.appels[0][1].entrees[0].c;
    p.w.localStorage.removeItem('inko_widget_file');
    manquent.push(cle); await veille();
    assert.equal(p.w.localStorage.getItem('inko_widget_file'), null);
    reseau.ok = true; manquent.push(cle); await veille();
    assert.equal(compte(), 3);
    await veille();
    assert.equal(compte(), 3, 'tout est arrivé : plus rien à redire');
});

test('une série retirée quitte le widget, même si sa couverture n’est jamais venue', async () => {
    const file = [], manquent = [], p = ouvrir({ file, manquent, reseau: { ok: false } });
    Object.defineProperty(p.w.document, 'hidden', { value: true });
    const veille = async () => { p.w.document.dispatchEvent(new p.w.Event('visibilitychange')); await souffler(); };
    await veille();                                   // vide, et noté comme affiché
    file.push({ id: 'a', source: 's', title: 'A', cover: 'https://img.test/a.webp' });
    manquent.push(p.N.vignette('https://img.test/a.webp').cle);
    await veille();
    file.pop();
    await veille();
    assert.deepEqual(p.appels.filter(([n]) => n === 'maj').map(([, o]) => o.total), [0, 1, 0]);
});

test('les widgets parlent la langue d’Inko', async () => {
    const p = ouvrir();
    p.w.MH.lang = 'es';
    p.w.dispatchEvent(new p.w.Event('i18n:change'));
    await souffler();
    assert.equal(p.langues.at(-1), 'es');
    for (const f of ['WidgetReprise', 'WidgetNouveautes', 'WidgetFile', 'WidgetObjectif']) assert.match(java(`${f}.java`), /ctx = Widgets\.enLangue\(brut\)/, f);
    assert.match(java('Widgets.java'), /clear\(\)\.putString\(LANGUE/, 'un changement de profil ne la perd pas');
});

test('Inko déjà ouvert, l’appui prévient la page au lieu d’attendre la suivante', () => {
    assert.match(java('MainActivity.java'), /onNewIntent[\s\S]*deposerEtPrevenir\(intent\)/);
    const nom = /notifyListeners\("(\w+)"/.exec(java('RaccourcisPlugin.java'))[1];
    assert.ok(lire('web', 'assets', 'js', 'natif.js').includes(`addListener?.('${nom}', suivreRaccourci)`));
});

test('l’objectif part en compte par jour, et sur sept jours', async () => {
    const p = ouvrir(), jour = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    p.dire('accueil:stats', { heatmap: { [jour(1)]: 3, [jour(6)]: 2, [jour(7)]: 40 }, streak: { current: 4 } });
    await souffler();
    assert.deepEqual(p.appels[0][1], { type: 'objectif', jours: { [jour(1)]: 3, [jour(6)]: 2 }, dernier: jour(1), cible: 10, serie: 4 });
});

test('changer de compte vide les widgets', async () => {
    const p = ouvrir();
    p.w.localStorage.setItem('inko_widget_file', 'x');
    await p.N.oublier();
    assert.deepEqual(p.appels.map(([n]) => n), ['oublier']);
    assert.equal(p.w.localStorage.getItem('inko_widget_file'), null);
    const api = lire('web', 'assets', 'js', 'api.js');
    assert.equal(api.split('INKO_NATIF?.widgets?.oublier()').length - 1, 3, 'déconnexion, retour au sélecteur, autre profil');
});

// ── L'allure (UXD-132) ──────────────────────────────────────
const RES = path.join(ROOT, 'android', 'app', 'src', 'main', 'res');
const gabarits = fs.readdirSync(path.join(RES, 'layout')).filter((f) => f.startsWith('widget_'));

test('un widget ne contient que des vues qu’Android sait peindre à distance', () => {
    // Une seule autre vue, et le lanceur affiche « Problème de chargement du widget ».
    for (const f of gabarits) {
        const vues = [...fs.readFileSync(path.join(RES, 'layout', f), 'utf8').replace(/<!--[\s\S]*?-->/g, '').matchAll(/<([A-Z]\w+)/g)].map((m) => m[1]);
        assert.deepEqual(vues.filter((v) => !['FrameLayout', 'LinearLayout', 'ImageView', 'TextView'].includes(v)), [], f);
    }
});

test('chaque widget a son œuvre, et son texte se lit dessus dans les deux thèmes', () => {
    const scenes = fs.readFileSync(path.join(RES, 'values', 'scenes.xml'), 'utf8');
    const teinte = (n) => new RegExp(`name="${n}">(#[0-9a-f]{6})<`).exec(scenes)[1];
    const clarte = (h) => { const [r, v, b] = [1, 3, 5].map((i) => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * v + 0.0722 * b; };
    const contraste = (a, b) => { const [x, y] = [clarte(teinte(a)), clarte(teinte(b))].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
    for (const [texte, fond] of [['affiche_encre', 'scene_jour'], ['affiche_encre_douce', 'affiche_planche'], ['affiche_accent', 'scene_jour'], ['affiche_clair', 'affiche_sumi'], ['affiche_clair_doux', 'affiche_sumi'], ['affiche_vif', 'affiche_sumi']]) assert.ok(contraste(texte, fond) >= 4.5, `${texte} sur ${fond}`);
    // Une image ne change pas avec le thème du téléphone : la couleur du texte posé dessus non plus.
    const nuit = fs.readFileSync(path.join(RES, 'values-night', 'colors.xml'), 'utf8');
    assert.ok(!/affiche_|scene_/.test(nuit));
    for (const [f, oeuvre] of [['WidgetReprise', 'lecteurs'], ['WidgetNouveautes', 'oies'], ['WidgetFile', 'prunier'], ['WidgetObjectif', 'vague']]) {
        assert.ok(java(`${f}.java`).includes(`R.drawable.widget_${oeuvre}`), f);
        assert.ok(fs.existsSync(path.join(RES, 'drawable-nodpi', `widget_${oeuvre}.webp`)), oeuvre);
    }
});
