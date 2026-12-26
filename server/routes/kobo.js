// routes/kobo.js — les adresses que demande une liseuse Kobo (INT-05)
// ------------------------------------------------------------
// Chemins, noms et verbes sont ceux de la liseuse : ils ne changent pas selon
// nos envies. Le jeton dans l'adresse n'ouvre qu'elles (kobo.controller.js).
'use strict';
const router = require('express').Router({ mergeParams: true });
const { refusLimiter } = require('../middleware/security');
const { schema, T } = require('../lib/schema');
const Kobo = require('../controllers/kobo.controller');

router.use(refusLimiter);
router.use('/:jeton', (req, res, next) => Kobo.authKobo(req, res, next), suite());

function suite() {
    const r = require('express').Router({ mergeParams: true });
    r.get   ('/v1/initialization', Kobo.initialiser);
    r.post  ('/v1/auth/device', schema({}), Kobo.identifier);
    r.post  ('/v1/auth/refresh', schema({}), Kobo.identifier);
    r.get   ('/v1/library/sync', Kobo.synchroniser);
    r.get   ('/v1/library/:uuid/metadata', Kobo.metadonnees);
    r.get   ('/v1/library/:uuid/state', Kobo.lireLecture);
    r.put   ('/v1/library/:uuid/state', schema({ ReadingStates: T.liste(T.objet(), 10).requis() }), Kobo.garderLecture);
    r.delete('/v1/library/:uuid', Kobo.supprimer);
    r.get   ('/livre/:uuid.epub', Kobo.fichier);
    r.get   ('/couverture/:uuid/{*taille}', Kobo.couverture);
    r.get   ('/v1/user/loyalty/benefits', Kobo.avantages);
    r.all   ('/v1/analytics/gettests', Kobo.essais);
    r.use(Kobo.rien);
    return r;
}

module.exports = router;
