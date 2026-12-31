// Une extension LNReader, dans le téléphone (M46).
//
// Le même adaptateur que sur le PC (server/lib/romans), empaqueté pour un fil
// de WebView par build-mobile-www.js. Ce fil vit dans un cadre sans origine,
// sous une politique sans réseau : il demande chaque page à l'app, qui vérifie
// le site (web/assets/js/romans-telephone.js).
'use strict';
require('./prelude');
const charger = require('../../../server/lib/romans/adaptateur');
const { recevoir } = require('./axios');
const { poser } = require('./fs');

const erreurDe = (e) => ({ message: String((e && e.message) || e).slice(0, 500), code: e && e.code, status: e && e.status });
let source = null;

self.onmessage = async (e) => {
    if (e.origin !== '') return;   // seul le cadre qui a créé ce fil lui parle, et il n'a pas d'origine
    const m = e.data;
    if (m.type === 'reponse') { recevoir(m); return; }
    if (m.type === 'charger') {
        try { poser(m.code); source = charger('extension.js', m.infos); self.postMessage({ type: 'pret' }); }
        catch (e) { self.postMessage({ type: 'echec', erreur: erreurDe(e) }); }
        return;
    }
    if (m.type !== 'appel') return;
    try {
        const valeur = await source[m.methode](...m.args);
        self.postMessage({ type: 'rendu', id: m.id, valeur: JSON.parse(JSON.stringify(valeur)) });
    } catch (e) { self.postMessage({ type: 'rendu', id: m.id, erreur: erreurDe(e) }); }
};
