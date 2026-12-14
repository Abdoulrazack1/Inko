// ============================================================
// server/lib/signature-extensions.js — empreintes signées (EXT-15)
// ------------------------------------------------------------
// `hashes.json` protège contre une source CORROMPUE : le serveur refuse un
// fichier dont l'empreinte SHA-256 ne correspond pas. Il ne protège pas
// contre un dépôt COMPROMIS : le même dépôt publie le code et les empreintes,
// celui qui peut changer l'un change l'autre.
//
// D'où une signature Ed25519 détachée, `hashes.json.sig`, posée par le
// mainteneur avec une clé privée qui ne quitte pas sa machine (ni le dépôt,
// ni la CI). Le serveur la vérifie avec la clé PUBLIQUE livrée avec
// l'application : `cle-extensions.pem`, à côté de ce fichier. Un attaquant qui
// pousse dans le dépôt après coup ne change pas la clé des applications déjà
// installées, et ne sait pas signer.
//
// Tant qu'aucune clé publique n'est livrée, la vérification est en sommeil et
// tout se passe comme avant (empreintes seules). Dès qu'elle l'est, une
// signature absente ou fausse vaut refus : les empreintes sont alors traitées
// comme inconnues, et getLatestSource() refuse d'installer (SEC-07).
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const CHEMIN_CLE = path.join(__dirname, 'cle-extensions.pem');

let _cle; // undefined = pas encore lue ; null = aucune clé livrée
function clePublique() {
    if (_cle !== undefined) return _cle;
    try {
        const k = crypto.createPublicKey(fs.readFileSync(CHEMIN_CLE, 'utf8'));
        if (k.asymmetricKeyType !== 'ed25519') throw new Error(`clé ${k.asymmetricKeyType}, Ed25519 attendue`);
        _cle = k;
    } catch (e) {
        if (e.code !== 'ENOENT') console.error('[ext] clé publique des extensions illisible :', e.message);
        _cle = null;
    }
    return _cle;
}

/** La vérification est-elle active (une clé publique est livrée) ? */
const active = () => !!clePublique();

/**
 * Vrai si `signature` (base64) signe exactement les octets de `texte` pour
 * la clé publique livrée. Faux pour toute signature absente, mal formée ou
 * fausse — jamais d'exception.
 */
function verifier(texte, signature, cle = clePublique()) {
    if (!cle || typeof signature !== 'string' || !signature.trim()) return false;
    try {
        const sig = Buffer.from(signature.trim(), 'base64');
        if (sig.length !== 64) return false;
        return crypto.verify(null, Buffer.from(texte, 'utf8'), cle, sig);
    } catch (e) { return false; }
}

/** Signature base64 de `texte` (côté mainteneur : scripts-ci/extensions/signer-extensions.js). */
function signer(texte, clePrivee) {
    return crypto.sign(null, Buffer.from(texte, 'utf8'), clePrivee).toString('base64');
}

module.exports = {
    active, verifier, signer, CHEMIN_CLE,
    // Tests : une clé en mémoire, jamais un fichier dans le dépôt (un test
    // interrompu laisserait l'application exiger des signatures).
    _utiliserCle: (k) => { _cle = k; },
    _reinitialiser: () => { _cle = undefined; },
};
