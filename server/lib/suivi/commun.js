// ============================================================
// lib/suivi/commun.js — joindre un service de suivi depuis le hub (SUI-02)
// ------------------------------------------------------------
// La forme d'une entrée, les conversions et les quatre services sans
// application enregistrée sont dans web/assets/js/suivi-regles.js : le
// téléphone sans PC s'en sert aussi. Ici, seulement la façon de les joindre.
// ============================================================
'use strict';
const axios = require('axios');
const VERSION = require('../../package.json').version;
const regles = require('../du-site')('assets/js/suivi-regles.js');

const AGENT = `Inko/${VERSION} (+https://github.com/Abdoulrazack1/Inko)`;
const { ErreurSuivi } = regles;

/**
 * Une requête vers un service. `http` est remplaçable dans les tests.
 * Un 401/403 devient RECONNECTER ; un 5xx, une coupure ou un délai, DISTANT.
 */
async function requete(o, nomService) {
    let r;
    try {
        r = await (requete.http || axios.request)({
            method: o.methode || 'GET', url: o.url, params: o.params, data: o.corps,
            headers: { 'User-Agent': AGENT, Accept: 'application/json', ...(o.entetes || {}) },
            timeout: o.delai || 15000, validateStatus: () => true,
        });
    } catch (e) { throw new ErreurSuivi('DISTANT', `${nomService} est injoignable depuis le hub.`); }
    return regles.analyser(r, o, nomService);
}

module.exports = { ...regles, AGENT, requete, partages: regles.services(requete) };
