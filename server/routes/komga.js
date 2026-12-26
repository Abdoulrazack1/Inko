// routes/komga.js — les adresses d'un serveur Komga, servies par Inko (INT-10)
// ------------------------------------------------------------
// Chemins, noms et verbes sont ceux de https://komga.org/docs/openapi/komga-api :
// ils ne changent pas selon nos envies. Seules celles qu'une application de
// lecture demande existent ; les autres répondent 404.
//
// Une application s'identifie comme une liseuse (nom du compte et jeton,
// opds.controller.js) ; « claim » seul est public, il se demande avant.
'use strict';
const router = require('express').Router();
const { refusLimiter } = require('../middleware/security');
const { schema, T } = require('../lib/schema');
const { authOpds } = require('../controllers/opds.controller');
const Komga = require('../controllers/komga.controller');

const RECHERCHE = { condition: T.objet(), fullTextSearch: T.texte(200) };

router.get   ('/api/v1/claim', Komga.revendique);
router.use(refusLimiter, authOpds);
router.get   ('/api/v1/users/me', Komga.moi);
router.get   ('/api/v2/users/me', Komga.moi);
router.get   ('/api/v1/libraries', Komga.bibliotheques);
router.get   ('/api/v1/libraries/:id', Komga.uneBibliotheque);
router.get   ('/api/v1/series', Komga.series);
router.post  ('/api/v1/series/list', schema(RECHERCHE), Komga.chercherSeries);
router.get   ('/api/v1/series/new', Komga.nouvelles);
router.get   ('/api/v1/series/latest', Komga.misesAJour);
router.get   ('/api/v1/series/updated', Komga.misesAJour);
router.get   ('/api/v1/series/:id', Komga.uneSerie);
router.get   ('/api/v1/series/:id/thumbnail', Komga.couvertureSerie);
router.get   ('/api/v1/series/:id/books', Komga.livresDeSerie);
router.get   ('/api/v2/series/:id/read-progress/tachiyomi', Komga.suiviSerie);
router.put   ('/api/v2/series/:id/read-progress/tachiyomi', schema({ lastBookNumberSortRead: T.nombre().requis() }), Komga.suivreSerie);
router.post  ('/api/v1/books/list', schema(RECHERCHE), Komga.chercherLivres);
router.get   ('/api/v1/books/:id', Komga.unLivre);
router.get   ('/api/v1/books/:id/next', Komga.suivant);
router.get   ('/api/v1/books/:id/previous', Komga.precedent);
router.get   ('/api/v1/books/:id/thumbnail', Komga.couvertureLivre);
router.get   ('/api/v1/books/:id/pages', Komga.pages);
router.get   ('/api/v1/books/:id/pages/:numero', Komga.planche);
router.get   ('/api/v1/books/:id/pages/:numero/raw', Komga.planche);
router.patch ('/api/v1/books/:id/read-progress', schema({ page: T.nombre(), completed: T.booleen() }), Komga.progresserLivre);
router.get   ('/api/v1/collections', Komga.listes);
router.get   ('/api/v1/collections/:id/series', Komga.seriesDeListe);
router.get   ('/api/v1/readlists', Komga.pageVide);
router.get   ('/api/v2/authors', Komga.pageVide);
// Les filtres d'une application : Inko ne range pas ses séries ainsi. Une liste
// vide les masque, une erreur ferait échouer l'écran entier.
for (const filtre of ['genres', 'tags', 'publishers', 'languages', 'age-ratings', 'sharing-labels', 'authors']) {
    router.get('/api/v1/' + filtre, Komga.vide);
}
router.use((req, res) => res.status(404).json({ status: 404, error: 'Inko ne sert pas cette adresse de Komga.', message: 'Inko ne sert pas cette adresse de Komga.', violations: [] }));

module.exports = router;
