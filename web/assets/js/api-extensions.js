// api-extensions.js — ce que la page Sources demande pour relier des serveurs et installer des extensions
//
// Une partie de `API.sources`, à part : aucune autre page ne s'en sert (ING-04).
(function () {
    'use strict';
    const { appel } = API.sources;
    Object.assign(API.sources, {
        // SRC-12 : Komga, Kavita, Suwayomi (administrateur)
        serveurs:         ()  => appel('GET', '/instance/serveurs').then((r) => r.serveurs || []),
        serveurEssayer:   (s) => appel('POST', '/instance/serveurs/essai', s),
        serveurAjouter:   (s) => appel('POST', '/instance/serveurs', s),
        serveurRetirer:   (id) => appel('DELETE', '/instance/serveurs/' + encodeURIComponent(id)),
        // SRC-13 : les extensions Mihon, par Suwayomi (administrateur)
        moteurMihon:       ()               => appel('GET', '/instance/moteur-mihon'),
        moteurMihonAction: (action)         => appel('POST', '/instance/moteur-mihon', { action }),
        extensionsDe:      (id, frais)      => appel('GET', '/instance/serveurs/' + encodeURIComponent(id) + '/extensions' + (frais ? '?frais=1' : ''), null, { timeout: 200000 }),
        extensionsAgir:    (id, ids, action, langues) => appel('POST', '/instance/serveurs/' + encodeURIComponent(id) + '/extensions', { ids, action, langues }, { timeout: 200000, sansFile: true }),
        extensionsDepot:   (id, url, retirer) => appel('POST', '/instance/serveurs/' + encodeURIComponent(id) + '/depots', { url, retirer: !!retirer }, { timeout: 200000, sansFile: true }),
        // SRC-14 : les extensions de romans de LNReader (administrateur)
        romans:            ()               => appel('GET', '/instance/romans'),
        romansExtensions:  (frais)          => appel('GET', '/instance/romans/extensions' + (frais ? '?frais=1' : ''), null, { timeout: 60000 }),
        romansCatalogue:   (actif)          => appel('PUT', '/instance/romans/catalogue', { actif }, { timeout: 60000, sansFile: true }),
        romansAgir:        (id, action)     => appel('POST', '/instance/romans/extensions', { id, action }, { timeout: 60000, sansFile: true }),
    });
})();
