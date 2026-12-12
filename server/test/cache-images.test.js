// ============================================================
// cache-images.test.js — le cache disque du proxy d'images
// ------------------------------------------------------------
// Le cache du proxy etait un `Map` : il mourait avec le processus. Or l'app
// de bureau relance son serveur a CHAQUE ouverture — chaque session repartait
// donc a froid, et une planche lue hier se retelechargeait aujourd'hui. Le
// TTL de sept jours ne servait a rien : le cache n'a jamais vecu jusque-la.
//
// Ce que la mesure justifiait, et elle seule :
//
//     page en cache :      5 – 46 ms
//     page a froid  :  3 700 – 20 000 ms
//
// Un facteur cent a mille. C'est le seul ecart de ce chemin qui depasse
// franchement la variance de la source — mesuree a 3x d'un moment a l'autre.
// La concurrence du lecteur n'a PAS ete touchee pour cette raison : les
// releves se contredisaient d'une minute sur l'autre, et regler une constante
// sur du bruit aurait ete pire que ne rien faire.
//
// Ces tests portent sur les DECISIONS qui rendent ce cache sur : l'ecriture
// atomique, le quota, et le fait qu'une panne de disque n'empeche jamais de
// lire.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

// Les fins de ligne sont NORMALISEES avant toute recherche. Ce fichier
// cherche des motifs qui contiennent des sauts de ligne, et le
// controleur est tenu en CRLF sous Windows : sans normalisation,
// `indexOf` rendait -1, la tranche partait jusqu'a la fin du fichier, et
// le test accusait `cache=seul` de telecharger — alors que le code
// n'avait pas bouge d'une ligne. Un test qui depend des fins de ligne
// finit par mentir, et c'est le reste du depot qui a raison : les
// fichiers de `test/unit` normalisent tous.
const SRC = fs.readFileSync(
    path.join(__dirname, '..', 'controllers', 'image.controller.js'), 'utf8')
    .split('\r\n').join('\n');

test('le cache disque ecrit de facon atomique', () => {
    const bloc = /async function poserSurDisque\([\s\S]*?\n\}/.exec(SRC);
    assert.ok(bloc, 'poserSurDisque doit rester lisible');

    // Sans fichier temporaire puis renommage, une ecriture interrompue
    // laisserait une image TRONQUEE que la lecture suivante servirait comme
    // valide. Un defaut silencieux, et le pire genre : l'utilisateur voit une
    // planche coupee sans qu'aucune erreur ne soit levee.
    assert.match(bloc[0], /\.tmp/, 'l’ecriture doit passer par un fichier temporaire');
    assert.match(bloc[0], /rename\(/, 'la publication doit etre un renommage');
    const iEcrit = bloc[0].indexOf('writeFile');
    const iRenomme = bloc[0].indexOf('rename(');
    assert.ok(iEcrit > 0 && iRenomme > iEcrit,
        'le renommage doit venir APRES l’ecriture, sinon il ne protege rien');
});

test('une panne de disque n’empeche jamais de lire', () => {
    // Disque plein, dossier en lecture seule, hub sur un NAS : le cache disque
    // est un CONFORT. S'il devenait bloquant, il transformerait une lenteur en
    // panne — l'inverse de son objet.
    const poser = /async function poserSurDisque\([\s\S]*?\n\}/.exec(SRC);
    assert.match(poser[0], /catch/, 'l’ecriture doit absorber son echec');

    const lire = /async function surDisque\([\s\S]*?\n\}/.exec(SRC);
    assert.ok(lire, 'surDisque doit rester lisible');
    assert.match(lire[0], /catch/, 'la lecture doit absorber son echec');

    // Et le chemin de la requete doit repasser au telechargement, pas echouer.
    assert.match(SRC, /fichier disparu ou illisible/,
        'un fichier illisible doit renvoyer au telechargement');
});

test('le dossier est borne, et l’eviction reste hors du chemin d’une requete', () => {
    const bloc = /async function evincer\([\s\S]*?\n\}/.exec(SRC);
    assert.ok(bloc, 'evincer doit rester lisible');

    // Un balayage de plusieurs milliers de fichiers ne doit pas s'ajouter a
    // l'attente d'une page : il est borne dans le temps.
    assert.match(bloc[0], /derniereEviction/, 'l’eviction doit etre espacee dans le temps');
    assert.match(bloc[0], /sort\(\(a, b\) => a\.age - b\.age\)/,
        'les plus anciens doivent partir en premier');
    assert.match(SRC, /IMG_DISK_CACHE_MB/, 'le quota doit etre reglable');

    // Et elle est lancee APRES la reponse, jamais avant.
    assert.match(SRC, /poserSurDisque\(url, img\.buf, img\.type\)\.then\(evincer\)/,
        'l’ecriture et l’eviction doivent suivre la reponse, pas la precéder');
});

test('le delai distingue un hote MORT d’un hote LENT', () => {
    // `-m 20` plafonnait le transfert ENTIER. Mesure sur une vraie source :
    // 3 700 a 9 000 ms par planche seule, 17 000 a 25 000 ms quand plusieurs
    // partent ensemble. Le plafond tombait donc en plein telechargement d'une
    // image valide, le proxy rendait un echec, et le lecteur affichait une
    // page vide — indistinguable d'une image manquante.
    assert.match(SRC, /'--connect-timeout', '10'/,
        'dix secondes pour etablir la connexion : au-dela, l’hote ne repond pas');
    assert.match(SRC, /IMG_TIMEOUT_S \|\| '60'/,
        'le transfert doit avoir son propre plafond, plus large');
    assert.ok(!/'-m', '20'/.test(SRC), 'l’ancien plafond unique de 20 s ne doit plus exister');
});

test('le cache disque ne sert jamais une entree perimee', () => {
    const bloc = /async function surDisque\([\s\S]*?\n\}/.exec(SRC);
    // Sans cette borne, une image supprimee a la source resterait servie
    // indefiniment — le disque, lui, ne se vide pas tout seul.
    assert.match(bloc[0], /Date\.now\(\) - st\.mtimeMs > TTL/,
        'l’age du fichier doit etre compare au TTL');
});

// ── `cache=seul` : les téléchargements profitent du cache ─────
//
// Les téléchargements hors ligne passent en direct par choix (le volume ne
// transite pas par le hub). Une planche déjà lue était donc retéléchargée à
// la source — 4 à 20 s au lieu de 46 ms — alors qu'elle dormait sur le disque
// du hub. `cache=seul` sert depuis le cache ou répond 404, sans jamais
// ouvrir de connexion vers la source. Vérifié contre le serveur réel :
// absente → 404 « ABSENT », posée sur disque → 200 « DISK », hôte non
// autorisé → 403 comme avant.
test('cache=seul sert depuis le cache ou rend 404, sans jamais toucher la source', () => {
    const i = SRC.indexOf("const seulCache = req.query.cache === 'seul';");
    assert.notEqual(i, -1, 'le mode cache=seul doit exister');
    const bloc = SRC.slice(i, SRC.indexOf('\n    }\n', i));
    assert.match(bloc, /servirDepuisCache\(url, res\)/);
    assert.match(bloc, /status\(404\)[\s\S]*no-store/, 'une absence ne doit pas être mise en cache par le navigateur');
    assert.ok(!/fetchImage/.test(bloc), 'aucun téléchargement dans ce mode');
    // La liste des domaines autorisés s'applique toujours, avant.
    assert.ok(SRC.indexOf('if (!hostAllowed(host))') < i, 'le contrôle de domaine reste en tête');
    // Et la résolution DNS anti-SSRF n'a lieu que pour un vrai téléchargement.
    assert.ok(SRC.indexOf('const safe = await resolveSafeHost(host);') > i);
});

// PER-05 : une couverture déjà reçue se revalide en 304, sans corps.
test('ETag sur /api/img : empreinte du contenu, 304 si le navigateur l’a déjà', () => {
    const { envoyerImage, etiquette } = require('../controllers/image.controller')._internes;
    const buf = Buffer.from('une couverture');
    const fausse = (inm) => {
        const r = { entetes: {}, statut: 200, corps: null, req: { headers: inm ? { 'if-none-match': inm } : {} } };
        r.set = (k, v) => { r.entetes[k] = v; return r; };
        r.status = (s) => { r.statut = s; return r; };
        r.end = (b) => { r.corps = b === undefined ? null : b; return r; };
        return r;
    };
    const e = etiquette(buf);
    assert.match(e, /^"[A-Za-z0-9_-]{27}"$/);
    assert.strictEqual(etiquette(Buffer.from('une autre')) === e, false, 'un autre contenu, une autre empreinte');

    const premier = fausse();
    envoyerImage(premier, buf, 'image/webp', 'MISS');
    assert.strictEqual(premier.statut, 200);
    assert.strictEqual(premier.entetes.ETag, e);
    assert.strictEqual(premier.entetes['Cache-Control'], 'public, max-age=604800, immutable');
    assert.ok(premier.corps.equals(buf));

    for (const inm of [e, `W/${e}`, `"autre", ${e}`, '*']) {
        const r = fausse(inm);
        envoyerImage(r, buf, 'image/webp', 'HIT', e);
        assert.strictEqual(r.statut, 304, inm);
        assert.strictEqual(r.corps, null, 'pas de corps sur un 304');
    }
    const change = fausse('"perime"');
    envoyerImage(change, buf, 'image/webp', 'DISK');
    assert.strictEqual(change.statut, 200);
    // Les trois chemins (mémoire, disque, téléchargement) passent par là.
    assert.strictEqual((SRC.match(/(?<!function )envoyerImage\(res, /g) || []).length, 3);
});
