// CNF-09 : sur un vrai Windows, l'état de chaque lecteur est-il lisible sans
// droits particuliers ? Une réponse vide voudrait dire que la carte des
// Paramètres se tairait partout.
'use strict';
const { windows } = require('../../server/lib/chiffrement-disque');

windows(['C:']).then((r) => {
    console.log('lecteurs :', JSON.stringify(r));
    if (!['oui', 'non', 'encours', 'suspendu'].includes(r['C:'])) { console.error('::error::Windows n’a rien dit du lecteur C:'); process.exit(1); }
});
