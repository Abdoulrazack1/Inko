// ============================================================
// test/unit/mobile/mode-autonome.test.js — l'app mobile s'ouvre sans PC
// ------------------------------------------------------------
// L'application Android exigeait un hub AVANT de montrer quoi que ce soit :
// on installait, et on tombait sur « configure un serveur ». Le commentaire
// qui gardait ce mur le disait légitime — « sans hub et sans rien de
// téléchargé, il n'y a rien à montrer ». C'était vrai de l'implémentation,
// pas de l'utilisateur : la plupart des gens désinstallent à cet écran.
//
// Le rapport est inversé : l'app s'ouvre, et connecter un ordinateur devient
// une option dans les réglages. Ces tests protègent l'inversion, parce qu'un
// mur se réintroduit facilement — il suffit d'un `return` de plus.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', '..');
const hub = fs.readFileSync(path.join(ROOT, 'web', 'assets', 'js', 'hub.js'), 'utf8');
const api = fs.readFileSync(path.join(ROOT, 'web', 'assets', 'js', 'api.js'), 'utf8');
const globalJs = fs.readFileSync(path.join(ROOT, 'web', 'assets', 'js', 'global.js'), 'utf8');

test('sans hub, l’app ne pose plus d’écran bloquant d’office', () => {
    // La branche « aucun hub configuré » ne doit plus appeler `ecran('')`
    // directement : c'est lui, le mur.
    const branche = /if \(!window\.INKO_HUB\) \{([\s\S]*?)\n    \}/.exec(hub);
    assert.ok(branche, 'la branche « aucun hub » doit rester lisible');
    assert.ok(!/^\s*ecran\('/m.test(branche[1]),
        'l’écran de configuration ne doit plus s’ouvrir sans que l’utilisateur le demande');
    assert.match(branche[1], /INKO_AUTONOME\s*=\s*true/,
        'le mode autonome doit être signalé aux pages');
});

test('le choix d’ouverture n’est présenté qu’une fois', () => {
    // Reposer la question à chaque lancement ferait de l'option un mur
    // déguisé — le défaut qu'on vient de retirer, sous un autre nom.
    assert.match(hub, /localStorage\.getItem\('inko_autonome_vu'\)/);
    assert.match(hub, /localStorage\.setItem\('inko_autonome_vu'/);
});

test('l’écran d’accueil propose les DEUX voies, sans en imposer une', () => {
    const ecran = /function accueilAutonome\(\)([\s\S]*?)\n    \}/.exec(hub);
    assert.ok(ecran, 'accueilAutonome doit exister');
    assert.match(ecran[1], /iaSeul/, 'un bouton pour continuer sans ordinateur');
    assert.match(ecran[1], /iaLier/, 'un bouton pour en connecter un');
    // Le bouton « sans ordinateur » doit simplement fermer, jamais rouvrir la
    // configuration par une porte dérobée.
    assert.match(ecran[1], /#iaSeul'\)\.addEventListener\('click', \(\) => \{ retenir\(\); v\.remove\(\); \}\)/);
});

test('connecter un ordinateur reste possible plus tard', () => {
    // Retirer le mur ne doit pas retirer la porte : sans ce point d'entrée,
    // le mode autonome deviendrait un cul-de-sac.
    assert.match(hub, /window\.INKO_changerHub\s*=/,
        'les réglages doivent pouvoir rouvrir la configuration du hub');
});

test('en mode autonome, aucun appel ne part vers un serveur inexistant', () => {
    // Sans ce raccourci, `API_BASE` vaut `http://localhost:8088/api` — une
    // adresse qui n'existe sur aucun téléphone. Chaque appel attendrait son
    // délai complet, et une page qui en enchaîne trente paraîtrait GELÉE :
    // l'app aurait l'air cassée là où elle est seulement non connectée.
    const bloc = /if \(window\.INKO_AUTONOME\) \{([\s\S]*?)\n        \}/.exec(api);
    assert.ok(bloc, 'api.js doit court-circuiter en mode autonome');
    assert.match(bloc[1], /throw e/, 'l’appel doit échouer tout de suite');
    assert.match(bloc[1], /autonome = true/, 'l’erreur doit être reconnaissable');
    // Et le message doit dire QUOI FAIRE, pas seulement ce qui ne va pas.
    assert.match(bloc[1], /Param.tres/, 'le message doit indiquer où connecter un ordinateur');
});

test('« autonome » et « hors ligne » restent deux états distincts', () => {
    // Hors ligne = un hub existe mais ne répond pas (on réessaiera).
    // Autonome  = il n'y en a pas, et c'est un choix.
    // Les confondre ferait réessayer indéfiniment vers rien, ou inversement
    // abandonnerait un hub simplement éteint.
    assert.match(api, /window\.INKO_HORS_LIGNE && method === 'GET'/);
    assert.ok(api.indexOf('INKO_HORS_LIGNE && method') < api.indexOf('if (window.INKO_AUTONOME)'),
        'le cas hors-ligne doit rester traité en premier');
});

test('l’écran de démarrage Android ne porte plus le gabarit Capacitor', () => {
    // C'est le PREMIER écran que voit quiconque ouvre l'app : corriger
    // l'icône du lanceur sans corriger celui-ci laissait le X bleu bien
    // visible. Mesuré : 11 `splash.png` du gabarit, un par densité.
    const res = path.join(ROOT, 'android', 'app', 'src', 'main', 'res');
    const restants = [];
    for (const d of fs.readdirSync(res)) {
        if (fs.existsSync(path.join(res, d, 'splash.png'))) restants.push(d + '/splash.png');
    }
    assert.deepEqual(restants, [], `splash.png du gabarit encore présents : ${restants.join(', ')}`);
    // UXD-19 : le système dessine l'écran, d'après le thème de lancement.
    const styles = fs.readFileSync(path.join(res, 'values', 'styles.xml'), 'utf8');
    assert.match(styles, /windowSplashScreenAnimatedIcon">@drawable\/demarrage_icone</);
    // `<bitmap>` n'accepte qu'une image matricielle : un vecteur y laisserait un écran vide.
    const icone = fs.readFileSync(path.join(res, 'drawable', 'demarrage_icone.xml'), 'utf8');
    assert.ok(!/<bitmap/.test(icone) && /@drawable\/splash_kanji/.test(icone));
});

// ── Sans hub, on ne parle pas de « session expirée » ─────────
//
// Neuf pages passent par `MH.guestNotice()` quand elles n'ont rien à
// afficher. Il ne connaissait que deux situations : serveur en panne, ou
// session perdue. En mode autonome il n'y a AUCUNE session — par conception —
// et ces pages annonçaient pourtant « Ta session a expiré ou tu n'es pas
// connecté », avec un bouton « Se reconnecter » qui recharge la page. On
// appuie, la page revient identique, on recommence : c'est un cul-de-sac,
// et il est présenté comme une panne dont on serait responsable.
//
// Relevé par l'audit des contrôles : « Se reconnecter » ressortait inerte sur
// `import`, `profil` et `stats` en mode autonome UNIQUEMENT.
test('guestNotice reconnaît le mode autonome, et ne parle plus de session', () => {
    const bloc = /window\.MH\.guestNotice = function[\s\S]*?\n    \};/.exec(globalJs);
    assert.ok(bloc, 'guestNotice doit rester lisible');
    assert.match(bloc[0], /INKO_AUTONOME/,
        'le mode autonome doit être une situation à part entière');
    assert.match(bloc[0], /Aucun ordinateur connecté/,
        'le titre doit nommer la vraie cause : il manque un hub, pas une session');
    assert.match(bloc[0], /INKO_changerHub/,
        'le bouton doit ouvrir le réglage du hub — recharger ne changerait jamais rien');
});

test('guestNotice ne propose pas « recharger » là où ça ne peut rien donner', () => {
    const bloc = /window\.MH\.guestNotice = function[\s\S]*?\n    \};/.exec(globalJs);
    // L'action est choisie AVANT d'être posée dans le gabarit : les deux
    // rendus (compact et complet) doivent la partager, sinon l'un des deux
    // garde l'ancien comportement sans que personne le voie.
    //
    // Elle était posée en attribut `onclick`, que la CSP de l'application
    // installée bloque (DESK-01) : le bouton était donc MORT là où ça
    // compte, sur les huit écrans qui affichent ce bandeau. Ce qui est
    // vérifié reste l'intention — une seule décision pour deux rendus —
    // sur le mécanisme qui, lui, fonctionne partout.
    assert.match(bloc[0], /const quoi = autonome \? 'hub' : 'recharger';/,
        'l’action doit être décidée une fois, pour les deux rendus');
    const rendus = bloc[0].match(/data-invite="\$\{quoi\}"/g) || [];
    assert.equal(rendus.length, 2,
        'le rendu compact ET le rendu complet doivent utiliser la même action');
    assert.ok(!/onclick=/.test(bloc[0]),
        'plus aucun gestionnaire en attribut : la CSP de l’app installée les bloque');
    // Et le geste existe vraiment, une fois, pour tout le monde.
    assert.match(globalJs, /\[data-invite\]/,
        'un seul écouteur délégué, pas un rebranchement à chaque rendu');
});
