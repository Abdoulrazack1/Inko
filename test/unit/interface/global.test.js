// ============================================================
// test/frontend.global.test.js — MH (assets/js/global.js)
// ------------------------------------------------------------
// Audit QUAL-02 : 7 900 lignes de JS frontend sans un seul test. On couvre ici
// les fonctions dont une régression ne casse RIEN de visible — elle rend la
// page fausse, lente ou vulnérable en silence. Chaque bloc correspond à un
// constat d'audit déjà corrigé : ces tests existent pour qu'il ne revienne pas.
'use strict';

// ── Revenir là où on était ──────────────────────────────────
//
// Ouvrir une série depuis la bibliothèque puis revenir renvoyait en haut de
// page. Sur 495 séries, c'est une grande partie de la liste à refaire défiler
// à chaque aller-retour.
//
// Le navigateur sait le faire, mais seulement sur Précédent : l'application
// navigue par `location.href`, ce qui est une navigation NEUVE.
//
// Vérifié dans le navigateur : bibliothèque défilée à 900 px sur 37 191,
// ouverture d'une fiche, retour — position rétablie à 900 et stable pendant
// 5,4 secondes, sans dériver pendant que la liste finissait de grandir.
const { test: testDefilement } = require('node:test');
const assertDefilement = require('node:assert');
const fsDefilement = require('fs');
const pathDefilement = require('path');

testDefilement('le défilement est rendu au retour, sans voler la main', () => {
    const src = fsDefilement.readFileSync(
        pathDefilement.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'global.js'), 'utf8'
    ).replace(/\r\n/g, '\n');

    const bloc = /function memoriserDefilement\(\)([\s\S]*?)\n    \}\n/.exec(src);
    assertDefilement.ok(bloc, 'memoriserDefilement doit rester lisible');

    // La clé porte l'URL COMPLÈTE : deux filtres différents de la même page
    // sont deux positions différentes.
    assertDefilement.match(bloc[1], /location\.pathname \+ location\.search/,
        'la position doit être mémorisée par URL complète, filtres compris');

    // Les listes se remplissent après coup : restaurer une seule fois, au
    // chargement, ne ferait rien — la page n'a pas encore sa hauteur.
    assertDefilement.match(bloc[1], /scrollHeight - window\.innerHeight/,
        'la restauration doit attendre que la page ait la hauteur voulue');
    assertDefilement.match(bloc[1], /Date\.now\(\) - t0 < 2000/,
        'les tentatives doivent être bornées dans le temps');

    // Et surtout : le moindre geste de l'utilisateur annule la restauration.
    // Lui reprendre la main sur son défilement serait pire que de la lui
    // avoir fait perdre.
    assertDefilement.match(bloc[1], /'wheel', 'touchstart', 'keydown'/,
        'un geste de l’utilisateur doit abandonner la restauration');
    assertDefilement.match(bloc[1], /abandonne = true/, 'l’abandon doit être effectif');

    // Borné : sans cela, chaque recherche filtrée laisserait son entrée.
    assertDefilement.match(bloc[1], /cles\.length > 20/, 'le stockage doit être borné');
});

// ── Huit explications qui n'ont jamais été affichées ────────
//
// `MH.confirm` a pour signature `(message, opts)`. Huit appels passaient
// malgré tout un `opts.message` — par analogie avec `title`, qui lui est bien
// lu. Il n'était transmis nulle part : le texte disparaissait en silence.
//
// Les huit sont des actions destructrices, et le texte perdu était à chaque
// fois ce qu'on a besoin de savoir AVANT de répondre : ce que contient la
// sauvegarde qu'on restaure, qu'elle fusionne au lieu de remplacer, que la
// position de lecture survit à l'effacement de l'historique, qu'une extension
// désinstallée se réinstalle.
//
// Corrigé dans `MH.confirm` et non aux huit endroits : un neuvième appel
// écrirait la même chose et serait perdu pareil.
//
// Vérifié dans le navigateur : titre et message rendus tous les deux.
const { test: testConfirm } = require('node:test');
const assertConfirm = require('node:assert');
const fsConfirm = require('fs');
const pathConfirm = require('path');

testConfirm('MH.confirm affiche le message passé en option', () => {
    const src = fsConfirm.readFileSync(
        pathConfirm.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'global.js'), 'utf8'
    ).replace(/\r\n/g, '\n');

    const bloc = /window\.MH\.confirm = \(message, opts = \{\}\) => mhModal\(\{([\s\S]*?)\}\);/.exec(src);
    assertConfirm.ok(bloc, 'MH.confirm doit rester lisible');

    assertConfirm.match(bloc[1], /message: opts\.message \|\| message/,
        'l’option doit primer sur le premier argument');
    // Quand les deux sont donnés, le premier argument devient le titre : c'est
    // ce que ces huit appels voulaient dire.
    assertConfirm.match(bloc[1], /title: opts\.message \? \(opts\.title \|\| message\) : opts\.title/,
        'le premier argument doit devenir le titre quand un message est fourni');

    // Et la garde qui compte vraiment : aucun appelant ne doit plus voir son
    // explication disparaître. Si ce compte tombe à zéro, c'est que quelqu'un
    // a « nettoyé » les appels — et le correctif ci-dessus devient inutile.
    const dossier = pathConfirm.join(__dirname, '..', '..', '..', 'web', 'assets', 'js');
    let appels = 0;
    for (const f of fsConfirm.readdirSync(dossier).filter((x) => x.endsWith('.js'))) {
        const s = fsConfirm.readFileSync(pathConfirm.join(dossier, f), 'utf8');
        for (const m of s.matchAll(/MH\.confirm\(/g)) {
            if (/message:/.test(s.slice(m.index, m.index + 400))) appels++;
        }
    }
    assertConfirm.ok(appels >= 5,
        `au moins cinq appels passent opts.message (trouvés : ${appels})`);
});

const { test } = require('node:test');
const assert = require('node:assert');
const { loadGlobal } = require('../../helpers/dom');

// Un seul chargement pour tout le fichier : global.js n'a pas d'état mutable
// partagé entre ces fonctions, et recharger un DOM par test coûterait ~1 s pièce.
const win = loadGlobal();
win.eval(require('fs').readFileSync(require('path').join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'cloche.js'), 'utf8'));
const MH = win.MH;

// Vérifie l'injection sur le DOM RÉSULTANT, pas sur la chaîne HTML.
// Chercher « <script> » ou « onerror= » dans le texte produit est trompeur :
// une charge utile correctement échappée contient toujours ces caractères, en
// tant que texte affiché. La seule question qui compte est : après insertion,
// le document contient-il un nœud ou un attribut capable de s'exécuter ?
function noeudsExecutables(html) {
    const hote = win.document.createElement('div');
    hote.innerHTML = html;
    return {
        scripts: hote.querySelectorAll('script').length,
        iframes: hote.querySelectorAll('iframe').length,
        gestionnaires: attributsEvenementiels(html).length,
    };
}
function attributsEvenementiels(html) {
    const hote = win.document.createElement('div');
    hote.innerHTML = html;
    const trouves = [];
    hote.querySelectorAll('*').forEach(el => {
        for (const a of el.attributes) if (/^on/i.test(a.name)) trouves.push(a.name);
    });
    return trouves;
}

// ── SEC-01 : échappement HTML ────────────────────────────────
// La faille d'origine : un titre de série contenant du HTML était inséré tel
// quel dans `innerHTML`. La charge utile ci-dessous est celle qui a servi à
// démontrer l'injection pendant l'audit.
test('esc neutralise la charge utile qui exploitait SEC-01', () => {
    const out = MH.esc('<img src=x onerror=alert(1)>');
    assert.ok(!out.includes('<'), 'aucun chevron ouvrant ne doit subsister');
    assert.ok(!out.includes('>'), 'aucun chevron fermant ne doit subsister');
    assert.strictEqual(out, '&lt;img src=x onerror=alert(1)&gt;');
});

test('esc échappe aussi les quotes — sinon on sort d’un attribut', () => {
    // Le cas le plus facile à oublier : sans échapper " et ', une valeur
    // injectée dans href="..." peut fermer l'attribut et en ouvrir un autre
    // (onmouseover=…), sans jamais utiliser de chevron.
    assert.strictEqual(MH.esc('a"b\'c&d'), 'a&quot;b&#39;c&amp;d');
    // On vérifie le RÉSULTAT PARSÉ, pas la chaîne : chercher « onmouseover »
    // dans du HTML échappé donne un faux positif, puisque le texte échappé
    // contient légitimement ces caractères. Seul le DOM dit la vérité.
    assert.deepStrictEqual(
        attributsEvenementiels(`<a href="${MH.esc('" onmouseover="alert(1)')}">x</a>`), [],
        'une valeur échappée ne doit produire aucun gestionnaire d’événement');
});

test('esc traite null, undefined et les nombres sans lever', () => {
    assert.strictEqual(MH.esc(null), '');
    assert.strictEqual(MH.esc(undefined), '');
    assert.strictEqual(MH.esc(42), '42');
    assert.strictEqual(MH.esc(0), '0');   // piège classique : 0 est falsy
});

// ── PERF-08 / BUG-14 : routage des images par le proxy ───────
// L'audit avait relevé 326 images chargées en direct depuis des hôtes tiers :
// fuite de l'adresse IP de l'utilisateur vers le site scrapé, et casse dès que
// l'hôte refuse le hotlink.
test('cover route les URL externes par /api/img', () => {
    assert.strictEqual(
        MH.cover('https://cdn.exemple.fr/a.jpg', null),
        '/api/img?u=' + encodeURIComponent('https://cdn.exemple.fr/a.jpg'));
});

test('cover ne double PAS le proxy sur une URL déjà proxifiée', () => {
    // Une double proxification produit /api/img?u=%2Fapi%2Fimg... → 404.
    assert.strictEqual(MH.cover('/api/img?u=x', null), '/api/img?u=x');
});

test('téléphone sans PC : la couverture vient de la source, jamais d’un proxy absent', () => {
    const w = win;
    const u = 'https://uploads.mangadex.org/covers/a/b.jpg';
    w.INKO_AUTONOME = true;
    try {
        assert.strictEqual(w.MH.cover(u, null), u);
        assert.strictEqual(w.MH.cover('http://pc:8088/api/img?u=' + encodeURIComponent(u), null), u);
        w.INKO_HUB = 'http://pc:8088';
        assert.match(w.MH.cover(u, null), /\/img\?u=/, 'appairé, le PC reste le chemin normal');
        // …et s'il ne répond pas, l'image va chercher l'originale, une fois.
        const img = w.document.createElement('img');
        img.src = 'http://pc:8088/api/img?u=' + encodeURIComponent(u);
        w.document.body.appendChild(img);
        img.dispatchEvent(new w.Event('error'));
        assert.strictEqual(img.src, u);
    } finally { delete w.INKO_AUTONOME; delete w.INKO_HUB; }
});

test('cover laisse intactes les URL locales et data:', () => {
    assert.strictEqual(MH.cover('data:image/png;base64,AA', null), 'data:image/png;base64,AA');
    assert.strictEqual(MH.cover('/assets/img/x.png', null), '/assets/img/x.png');
});

test('cover retombe sur le repli quand il n’y a pas d’image', () => {
    assert.strictEqual(MH.cover(null, 'REPLI'), 'REPLI');
    assert.strictEqual(MH.cover('', 'REPLI'), 'REPLI');
});

test('placeholderCover produit une image autonome, sans requête réseau', () => {
    const p = MH.placeholderCover('abc');
    assert.ok(p.startsWith('data:image/svg+xml'), 'doit être une data-URI, pas une URL');
    // Stable : la même série doit garder la même couverture de repli d'une
    // page à l'autre, sinon la grille scintille à chaque rendu.
    assert.strictEqual(p, MH.placeholderCover('abc'));
    assert.notStrictEqual(p, MH.placeholderCover('def'));
});

// ── Affichage des numéros de chapitre ────────────────────────
test('chapNum n’affiche pas de décimale inutile', () => {
    assert.strictEqual(String(MH.chapNum(12)), '12');
    assert.strictEqual(String(MH.chapNum(12.0)), '12');
    assert.strictEqual(String(MH.chapNum(12.5)), '12.5');
});

test('chapNum dégrade proprement une valeur absente', () => {
    // Les sources scrapées renvoient parfois null : il faut un repli lisible
    // plutôt que « NaN » ou « null » dans l'interface.
    assert.strictEqual(MH.chapNum(null), '?');
    assert.strictEqual(MH.chapNum(undefined), '?');
});

// ── Dates relatives ──────────────────────────────────────────
test('relTime rend une durée lisible et bornée', () => {
    const ilYA = (ms) => MH.relTime(new Date(Date.now() - ms).toISOString());
    assert.match(ilYA(90 * 1000), /min/);
    assert.match(ilYA(3 * 86400 * 1000), /3\s*j/);
    assert.match(ilYA(5 * 3600 * 1000), /h/);
});

test('relTime ne produit jamais « Invalid Date »', () => {
    // Une date absente ou malformée ne doit pas afficher un message technique.
    for (const mauvais of [null, undefined, '', 'pas-une-date']) {
        const out = String(MH.relTime(mauvais));
        assert.ok(!/Invalid Date|NaN/.test(out),
            `relTime(${JSON.stringify(mauvais)}) a produit « ${out} »`);
    }
});

// ── notifItemHTML : rendu de contenu venant du serveur ───────
// Titre, corps et lien d'une notification peuvent contenir un titre de série,
// donc du texte tiers. C'est un point d'injection direct.
test('notifItemHTML échappe le titre, le corps et le lien', () => {
    const html = MH.notifItemHTML({
        id: 1, type: 'chapter',
        title: '<script>alert(1)</script>',
        body:  '"><img src=x onerror=alert(2)>',
        link:  '" onmouseover="alert(3)',
        read: false, at: new Date().toISOString(),
    });
    assert.deepStrictEqual(noeudsExecutables(html), { scripts: 0, iframes: 0, gestionnaires: 0 },
        'aucun nœud ni attribut exécutable ne doit naître d’une notification');
});

test('esc neutralise aussi les charges utiles sans chevron', () => {
    // Rappel de ce que ces tests vérifient VRAIMENT : le texte hostile a le
    // droit d’apparaître à l’écran, il n’a pas le droit de s’exécuter.
    const html = `<div title="${MH.esc('x" onfocus="alert(1)" autofocus="')}">t</div>`;
    assert.deepStrictEqual(attributsEvenementiels(html), []);
});

test('notifItemHTML affiche une date valide à partir du champ « at » du serveur', () => {
    // notif.controller.js mappe created_at → at. Si l'un des deux côtés
    // renomme le champ, l'interface afficherait « Invalid Date » sans erreur.
    const html = MH.notifItemHTML({ id: 1, type: 'chapter', title: 'T', at: new Date().toISOString() });
    assert.ok(!html.includes('Invalid Date'), 'le champ « at » doit être celui que lit le rendu');
});

test('UXD-63 : la série en titre, ce qui lui arrive dessous', () => {
    const m = (title, body, type = 'new_chapter') => Object.values(MH._motsNotif({ type, title, body }));
    assert.deepStrictEqual(m('Nouveau chapitre', 'Berserk · Chap. 375'), ['Berserk', 'Chap. 375']);
    assert.deepStrictEqual(m('3 nouveaux chapitres', 'Re:Zero · Arc 4 · 3 chapitres à lire (reprends au 12.5)'), ['Re:Zero · Arc 4', '3 nouveaux chapitres · reprends au 12.5']);
    assert.deepStrictEqual(m('De retour après 5 mois', 'Vagabond reprend : chap. 328 — tu l’avais mise de côté'), ['Vagabond', 'De retour après 5 mois · chap. 328 — tu l’avais mise de côté']);
    assert.deepStrictEqual(m('Nouveau chapitre', 'Berserk'), ['Nouveau chapitre', 'Berserk']);
    assert.deepStrictEqual(m('Rappel', 'Berserk · dix chapitres t’attendent', 'rappel_serie'), ['Rappel', 'Berserk · dix chapitres t’attendent']);
});

test('notifItemHTML distingue lue et non lue', () => {
    const nonLue = MH.notifItemHTML({ id: 1, type: 'chapter', title: 'T', read: false, at: new Date().toISOString() });
    const lue    = MH.notifItemHTML({ id: 1, type: 'chapter', title: 'T', read: true,  at: new Date().toISOString() });
    assert.ok(nonLue.includes('unread'));
    assert.ok(!lue.includes('unread'));
});

// ── Filtrage du contenu adulte ───────────────────────────────
test('isAdultManga reconnaît le classement pornographique', () => {
    assert.strictEqual(MH.isAdultManga({ contentRating: 'pornographic' }), true);
    assert.strictEqual(MH.isAdultManga({ contentRating: 'safe' }), false);
    assert.strictEqual(MH.isAdultManga({}), false);
    // Une source peut l'être en entier : on la passe par son identifiant ou par sa fiche.
    MH._sourcesAdultes = new Set(['rouge']);
    assert.strictEqual(MH.isAdultManga({}, 'rouge'), true);
    assert.strictEqual(MH.isAdultManga({}, 'bleue'), false);
    assert.strictEqual(MH.isAdultManga({}, true), true);
});

test('nsfwCardAttrs marque la carte pour que le CSS puisse la flouter', () => {
    assert.match(MH.nsfwCardAttrs({ contentRating: 'pornographic' }), /data-nsfw="1"/);
    assert.strictEqual(MH.nsfwCardAttrs({ contentRating: 'safe' }), '');
});

// ── Vocabulaire manga / roman ────────────────────────────────
test('unitLabel emploie le bon mot selon le type de source', () => {
    assert.strictEqual(MH.unitLabel('weebcentral'), 'Chapitre');
    assert.strictEqual(MH.unitLabel('weebcentral', { short: true }), 'Chap.');
});

// ── Lien vers le lecteur ─────────────────────────────────────
test('readerHref encode ses paramètres', () => {
    const href = MH.readerHref('m 1', 'c&1', 'weebcentral');
    assert.ok(!/[ ]/.test(href), 'aucune espace brute dans une URL');
    assert.ok(href.includes('chapter=c%261'), 'le & doit être encodé, sinon il coupe la query');
});

// ── UserData : la fusion, et pourquoi ce n'est pas un remplacement ──
//
// `ready()` réécrivait `data` avec la copie serveur, en préservant `bookmarks`
// par une exception écrite à la main. Le problème que cette exception règle
// n'a pourtant rien de propre à `bookmarks` : il se pose pour TOUTE clé que le
// serveur ne connaît pas encore.
//
// Constaté en ajoutant la file « à lire ensuite » : on met une série de côté,
// l'écriture locale part tout de suite, la synchronisation 700 ms plus tard —
// et si on change de page entre les deux, `ready()` réécrit tout avec une
// copie serveur où `file` n'existe pas. La série disparaît sans un mot.
test('UserData.ready fusionne au lieu de remplacer', () => {
    const fs = require('fs');
    const path = require('path');
    const src = fs.readFileSync(
        path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'userdata.js'), 'utf8');

    const bloc = /const \{ bookmarks: _ignore, \.\.\.reste \} = s\.userdata;([\s\S]*?)persistLocal\(\);/.exec(src);
    assert.ok(bloc, 'la reprise des réglages doit rester lisible');
    assert.match(bloc[1], /for \(const \[k, v\] of Object\.entries\(local\)\)/,
        'les clés absentes du serveur doivent garder leur valeur locale');
    assert.match(bloc[1], /reste\[k\] === undefined/,
        'on ne réécrit que ce que le serveur ignore');
});

test('UserData déclare la file « à lire ensuite » dans ses valeurs par défaut', () => {
    const fs = require('fs');
    const path = require('path');
    const src = fs.readFileSync(
        path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'userdata.js'), 'utf8');
    // Sans entrée dans DEFAULTS, `file()` rendrait `undefined` sur un profil
    // neuf, et l'accueil planterait avant d'avoir affiché quoi que ce soit.
    // `[^}]*` ne franchirait pas l'accolade de `notes: {}` — on lit la ligne.
    const ligne = src.split('\n').find((l) => l.includes('const DEFAULTS ='));
    assert.ok(ligne, 'DEFAULTS doit rester lisible');
    assert.match(ligne, /file: \[\]/, '`file` doit figurer dans DEFAULTS');
    for (const m of ['file()', 'dansLaFile', 'basculerFile', 'retirerDeLaFile']) {
        assert.ok(src.includes(m), `UserData doit exposer ${m}`);
    }
});

// ── « Tu as la dernière version » est une AFFIRMATION ────────
//
// Elle s'affichait dès que la vérification échouait. `check()` avalait
// l'erreur, rendait `hasUpdate: false`, et rien ne distinguait « vérifié,
// rien de neuf » de « je n'ai pas pu regarder ». On repartait rassuré sur
// une vérification qui n'avait pas eu lieu.
//
// Le déclencheur est concret : l'appel partait à CHAQUE chargement de page,
// sans cache, sur un quota anonyme de soixante par heure et par adresse IP.
// Une session de lecture soutenue l'épuise, et l'app cesse alors de voir les
// nouvelles versions — en silence.
test('une vérification de mise à jour ratée ne se déguise pas en « à jour »', () => {
    const fs = require('fs');
    const path = require('path');
    const JS = path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js');
    const global_ = fs.readFileSync(path.join(JS, 'mise-a-jour.js'), 'utf8');
    const param = require('../../helpers/source-lecteur').sourcePage('parametres.js');

    // Le résultat doit porter la RAISON de l'échec, pas seulement son absence.
    const bloc = /async check\(\{ forcer = false \} = \{\} \)?\s*\{([\s\S]*?)\n        \},/.exec(global_)
        || /async check\(([\s\S]*?)\n        \},/.exec(global_);
    assert.ok(bloc, 'appUpdates.check doit rester lisible');
    assert.match(bloc[1], /echec/, 'le résultat doit porter la raison de l’échec');
    assert.match(bloc[1], /x-ratelimit-remaining/,
        'le quota épuisé est un refus de répondre, pas une absence de version');

    // Un cache, sinon chaque page consomme un appel du quota.
    assert.match(global_, /const CLE_MAJ = 'inko_maj_cache'/, 'le relevé doit être mémorisé');
    assert.match(global_, /MAJ_TTL/, 'le relevé doit expirer');

    // Et la page Paramètres doit LIRE cette raison avant de rassurer.
    const i = param.indexOf('Tu as la dernière version');
    assert.ok(i > 0, 'le message « à jour » doit rester lisible');
    const avant = param.slice(Math.max(0, i - 700), i);
    assert.match(avant, /r\.echec/,
        'le « ✓ » ne doit s’afficher qu’après une vérification qui a abouti');
});
