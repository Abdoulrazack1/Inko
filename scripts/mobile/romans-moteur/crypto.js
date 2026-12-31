// AES-GCM n'existe dans un WebView qu'en version asynchrone, et deux extensions
// sur 389 s'en servent : elles le disent au lieu de se tromper.
'use strict';
const absent = () => { throw new Error('Cette extension chiffre ses échanges. Elle ne marche que sur un PC.'); };
module.exports = { createCipheriv: absent, createDecipheriv: absent };
