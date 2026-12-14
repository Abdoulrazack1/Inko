// ============================================================
// test/e2e/audit-controles.spec.js — chaque bouton fait-il QUELQUE CHOSE ?
// ------------------------------------------------------------
// L'audit de mise en page mesure des boîtes. Il ne dit rien de l'essentiel :
// est-ce qu'appuyer sur un bouton produit un effet ? C'est le défaut le plus
// coûteux à découvrir soi-même, parce qu'il n'y a rien à voir — on appuie, et
// il ne se passe rien.
//
// L'audit d'origine avait déjà relevé cette famille (DESK-05 : « carte, zoom,
// changement de page morts »), et elle est revenue avec le mode autonome : un
// contrôle qui appelait le hub échoue désormais en silence.
//
// ── Comment on décide qu'un contrôle est INERTE ─────────────
//
// On photographie l'état avant, on actionne, on attend, on recompare. La
// signature couvre l'URL, le nombre de nœuds, une EMPREINTE du texte, une
// empreinte de toutes les classes du document, les boîtes de dialogue
// ouvertes, l'élément qui a le focus et la position de défilement. Chacun de
// ces sept points a été ajouté parce que son absence produisait de faux
// « INERTE » sur des contrôles qui marchaient — le détail est en commentaire
// au-dessus de chacun.
//
//   · NAVIGUE          — l'URL a changé : on revient en arrière ;
//   · AGIT             — le DOM, les classes, le focus ou le défilement ont
//                        changé : panneau ouvert, liste filtrée, bascule ;
//   · OUVRE UN ONGLET  — `target="_blank"` : la page courante ne bouge pas,
//                        et c'est normal. Non actionné, verdict certain ;
//   · MÊME PAGE        — un lien vers la page où l'on est déjà. Le pied de
//                        page en porte un partout, et il marchait ;
//   · RECHARGE LA PAGE — `location.reload()` rend un document identique à
//                        toutes les mesures. Une sentinelle posée avant le
//                        clic le trahit : si elle a disparu, la page est
//                        repartie du serveur ;
//   · INERTE           — rien n'a bougé. C'est un constat, PAS une
//                        condamnation : un bouton peut légitimement ne rien
//                        faire dans cet état (« Marquer lu » sans chapitre
//                        chargé). Le rapport le signale, un humain tranche.
//
// Un contrôle qui semble inerte est mesuré UNE SECONDE FOIS, 1,1 s plus tard,
// avant de conclure : sans cela le même lien de pied de page ressortait
// NAVIGUE sur une page et INERTE sur la suivante, au gré du réseau.
//
// ── Deux passes, et c'est là tout l'intérêt ─────────────────
//
// Le paquet est audité sans hub ni compte, puis via le hub, connecté. Inerte
// dans le seul mode autonome = dépendance au serveur. Inerte dans les DEUX =
// défaut. Sans cette comparaison, « inerte » ne voulait rien dire de
// décidable, et il fallait rouvrir chaque page à la main pour trancher.
//
// ── Ce qu'on n'actionne PAS ─────────────────────────────────
//
// Tout ce dont le libellé annonce une perte : supprimer, effacer, vider,
// réinitialiser, déconnexion, révoquer. Un audit ne doit pas détruire l'état
// qu'il mesure — et sur un vrai appareil, il détruirait celui de l'utilisateur.
//
// ── Ce que cet audit COÛTE, et à qui ────────────────────────
//
// La passe « hub » fait scraper de vraies sources : vingt-trois pages, près de
// mille contrôles actionnés. WeebCentral a fini par répondre 504 « source
// momentanément limitée ». Ce n'est pas gratuit pour les sites en face — à
// lancer quand on en a besoin, pas en boucle.
//
// Le détail vit dans test/helpers/audit-controles/ : `page.js` (ce qui
// s'exécute dans la page), `verdict.js` (que conclure), `parcours.js`,
// `serveurs.js`, `rapport.js`. Verdict et rapport ont leurs tests unitaires.
'use strict';

const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { PAQUET, servir, hubJoignable, lireReglages, rendreReglages } = require('../helpers/audit-controles/serveurs.js');
const { auditerMode } = require('../helpers/audit-controles/parcours.js');
const { composer } = require('../helpers/audit-controles/rapport.js');

const RAPPORT = path.join(__dirname, '..', '..', 'docs', 'audit', 'rapports', 'audit-controles.md');
// Le hub audite est celui que la configuration e2e demarre (base d'essai),
// jamais le serveur de developpement et sa vraie bibliotheque (DAT-04) :
// ce parcours CLIQUE des controles, donc il ecrit.
const BASE_HUB = process.env.INKO_HUB_AUDIT || `http://127.0.0.1:${process.env.E2E_PORT || 8088}`;

// Les 23 pages du paquet, pas les 16 « principales ».
//
// Huit pages n'avaient JAMAIS ete auditees — dont `lecture`, le lecteur de
// romans, et `localreader`, celui des fichiers importes : deux des trois
// surfaces de LECTURE d'une application de lecture. Un audit qui saute le
// coeur du produit rassure sans rien prouver.
//
// `besoin` dit ce qu'il faut a la page pour etre autre chose qu'un ecran
// d'erreur. Sans ces parametres, `serie.html` affiche « série introuvable » et
// ses vingt-cinq controles sont inertes A JUSTE TITRE — on auditait le message
// d'erreur, pas la page.
const PAGES = [
    { slug: 'accueil' },
    { slug: 'catalogue' },
    { slug: 'recherche' },
    { slug: 'bibliotheque' },
    { slug: 'serie', besoin: 'serie' },
    { slug: 'chapitre', besoin: 'chapitre' },
    { slug: 'lecture', besoin: 'chapitre' },
    { slug: 'collections' },
    { slug: 'collection-detail', besoin: 'collection' },
    { slug: 'notes' },
    { slug: 'notifications' },
    { slug: 'downloads' },
    { slug: 'import' },
    { slug: 'localreader' },
    { slug: 'parametres' },
    { slug: 'profil' },
    { slug: 'u', requete: '?u=demo&preview=1' },
    { slug: 'stats' },
    { slug: 'sources' },
    { slug: 'liste' },
    { slug: 'anilist' },
    { slug: 'confidentialite' },
    { slug: 'offline' },
];

// Pas de trace ni de vidéo : sur mille cinq cents contrôles, l'archive de
// Playwright finissait tronquée et emportait vingt et une minutes de mesures.
// `test.use` doit rester au niveau du FICHIER : dans un `describe`, Playwright
// refuse `video`.
test.use({ trace: 'off', video: 'off' });

function ecrire(parMode) {
    const { texte, communs } = composer(parMode);
    fs.mkdirSync(path.dirname(RAPPORT), { recursive: true });
    fs.writeFileSync(RAPPORT, texte);
    console.log('\n→ rapport écrit : docs/audit/rapports/audit-controles.md');
    console.log(`  ${communs} contrôle(s) inerte(s) dans TOUS les modes — c'est la liste à traiter.`);
}

test.describe('Audit fonctionnel — chaque contrôle, en autonome et via le hub', () => {
    test('actionner chaque contrôle et voir s’il produit un effet', async ({ browser }) => {
        // 90 min : deux passes, vingt-trois pages, près de mille contrôles
        // actionnés, et des sources tierces qui ralentissent sous la charge.
        test.setTimeout(90 * 60 * 1000);
        if (!fs.existsSync(PAQUET)) test.skip(true, 'paquet mobile absent');
        // INKO_AUDIT_PAGES=offline,liste : n'auditer que ces pages-là.
        const voulues = (process.env.INKO_AUDIT_PAGES || '').split(',').filter(Boolean);
        const pages = PAGES.filter((p) => !voulues.length || voulues.includes(p.slug));

        const paquet = await servir();
        const modes = [{ mode: 'autonome', base: paquet.base }];
        const hub = await hubJoignable(BASE_HUB);
        if (hub) modes.push({ mode: 'hub', base: BASE_HUB });
        else console.log(`  ⚠ hub injoignable sur ${BASE_HUB} — « inerte » ne voudra dire que « inerte SANS hub ni compte ».`);

        // Relevé AVANT la première page : la passe « hub » clique des contrôles
        // qui enregistrent, et ces réglages sont ceux de quelqu'un.
        const avant = hub ? await lireReglages(browser, BASE_HUB) : null;
        if (hub && !avant) console.log('  ⚠ réglages illisibles — la passe hub les modifiera sans pouvoir les rendre.');

        // Le rapport s'écrit dans un `finally` : ce qui a été mesuré est écrit,
        // même si la suite échoue.
        const parMode = [];
        try {
            for (const m of modes) {
                console.log(`\n── mode ${m.mode} (${m.base}) ──`);
                parMode.push({ ...m, resultats: await auditerMode(browser, m.base, pages) });
            }
        } finally {
            await paquet.fermer();
            if (avant) {
                console.log(await rendreReglages(browser, BASE_HUB, avant)
                    ? '  ✓ réglages du compte rendus à leur état d’avant l’audit'
                    : '  ⚠ réglages NON rendus — thème, mode de lecture et accent sont ceux de l’audit');
            }
            if (parMode.length) ecrire(parMode);
        }
        expect(parMode[0].resultats.length).toBe(pages.length);
    });
});
