#!/usr/bin/env node
// ============================================================
// lien-obtainium.js — ajouter Inko à Obtainium en un geste (PLT-03)
// ------------------------------------------------------------
//   node scripts/mobile/lien-obtainium.js
//
// Obtainium lit les versions publiées sur GitHub. Ajouté à la main, il tombe
// sur la dernière version du BUREAU (`v2.9.0`, un .exe) : l'ordinateur et le
// téléphone ont chacun leur étiquette dans le même dépôt. Ce lien porte donc
// les bons filtres. La ligne imprimée est celle du README ; un test compare.
// ============================================================
'use strict';

const DEPOT = 'https://github.com/Abdoulrazack1/Inko';

// Les noms viennent d'android-release.yml : titre « Inko Mobile 1.4.1 »,
// étiquette « mobile-v1.4.1 », fichier « Inko-1.4.1.apk ». Aucun « + » : décodé
// deux fois en chemin, il deviendrait une espace.
const FILTRES = {
    filterReleaseTitlesByRegEx: '^Inko Mobile ',
    apkFilterRegEx: '^Inko-[0-9.]*\\.apk$',
    versionExtractionRegEx: '[0-9]*\\.[0-9]*\\.[0-9]*',
    matchGroupToUse: '0',
    includePrereleases: false,
    fallbackToOlderReleases: true,
};

function application() {
    return {
        id: 'app.inko.mobile', url: DEPOT, author: 'Abdoulrazack1', name: 'Inko',
        additionalSettings: JSON.stringify(FILTRES),
    };
}

/** GitHub efface les liens `obtainium://` : on passe par la page de renvoi d'Obtainium. */
const lien = () => 'https://apps.obtainium.imranr.dev/redirect?r=obtainium://app/' + encodeURIComponent(JSON.stringify(application()));

module.exports = { FILTRES, application, lien };
if (require.main === module) console.log(lien());
