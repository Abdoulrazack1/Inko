// lib/audio-fichier.js — les livres audio, côté hub (FMT-08)
// ------------------------------------------------------------
// L'analyse d'un M4B ou d'un MP3 est écrite une fois, dans le navigateur
// (web/assets/js/audio-livre.js). Elle demande des octets sans savoir d'où ils
// viennent : ici on les lit sur le disque, là-bas dans le fichier choisi.
//
// Une balise <audio> n'envoie pas d'en-tête Authorization, et l'application du
// téléphone n'a pas de cookie du hub. L'écoute passe donc par une adresse à
// jeton : elle ne vaut que pour un fichier, douze heures, et rien d'autre.
'use strict';
const fs = require('fs');
const jwt = require('jsonwebtoken');
const SECRET = require('./secret');
const duSite = require('./du-site');
const { analyser, fiche, genreDe } = duSite('assets/js/audio-livre.js');

const TYPES = { '.m4b': 'm4b', '.m4a': 'm4b', '.mp3': 'mp3' };
const MIME = { m4b: 'audio/mp4', mp3: 'audio/mpeg' };
const AUDIENCE = 'inko:ecoute';
const DUREE = '12h';

const estAudio = (type) => Object.hasOwn(MIME, type);

/** L'analyse d'un fichier du disque. Lève si ce n'est pas un livre audio. */
function lire(abs, options) {
    const fd = fs.openSync(abs, 'r');
    try {
        const taille = fs.fstatSync(fd).size;
        const g = analyser(taille, options);
        let r = g.next();
        while (!r.done) {
            const [pos, n] = r.value;
            const b = Buffer.alloc(Math.max(0, Math.min(n, taille - pos)));
            r = g.next(b.subarray(0, b.length ? fs.readSync(fd, b, 0, b.length, pos) : 0));
        }
        return r.value;
    } finally { fs.closeSync(fd); }
}

const jeton = (user, id) => jwt.sign({ f: id, u: user.id, tv: user.token_version || 0 }, SECRET, { audience: AUDIENCE, expiresIn: DUREE });
/** { f, u, tv } si le jeton vaut encore, sinon null. */
function lireJeton(t) {
    try { return jwt.verify(String(t || ''), SECRET, { audience: AUDIENCE, algorithms: ['HS256'] }); } catch (e) { return null; }
}

module.exports = { TYPES, MIME, estAudio, genreDe, lire, fiche, jeton, lireJeton };
