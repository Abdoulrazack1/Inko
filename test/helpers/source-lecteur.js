// La source du lecteur d'images, quel que soit son découpage en fichiers
// (ARC-02). `L.xxx`, l'accès à l'état depuis un module, est rendu comme `xxx` :
// un test qui cherche une règle n'a pas à savoir dans quel fichier elle vit.
'use strict';
const fs = require('fs');
const path = require('path');
const JS = path.join(__dirname, '..', '..', 'web', 'assets', 'js');

/** Les modules, dans l'ordre où chapitre.html les charge, puis chapitre.js. */
function fichiersLecteur() {
    const page = fs.readFileSync(path.join(JS, '..', '..', 'chapitre.html'), 'utf8');
    const charges = [...page.matchAll(/assets\/js\/((?:lecteur-[\w-]+|chapitre)\.js)/g)].map(m => m[1]);
    return charges.filter(f => f === 'chapitre.js' || fs.readFileSync(path.join(JS, f), 'utf8').includes('window.MHLecteur.'));
}

function sourceLecteur() {
    return fichiersLecteur().map(f => fs.readFileSync(path.join(JS, f), 'utf8').replace(/\r\n/g, '\n'))
        .join('\n').replace(/\bL\.(?=[a-zA-Z])/g, '');
}

module.exports = { sourceLecteur, fichiersLecteur };
