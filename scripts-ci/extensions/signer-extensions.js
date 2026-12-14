#!/usr/bin/env node
// ============================================================
// scripts-ci/extensions/signer-extensions.js — signer les empreintes des extensions (EXT-15)
// ------------------------------------------------------------
// Trois usages :
//
//   node scripts-ci/extensions/signer-extensions.js --generer <dossier hors du dépôt>
//       Tire une paire de clés Ed25519. La clé PRIVÉE est écrite dans le
//       dossier donné (à garder hors du dépôt : gestionnaire de mots de passe,
//       clé USB…) ; la clé PUBLIQUE dans server/lib/cle-extensions.pem, à
//       committer. Refuse d'écraser une clé existante.
//
//   EXT_CLE_PRIVEE_FICHIER=<chemin> node scripts-ci/extensions/signer-extensions.js
//       Signe extensions-community/hashes.json → hashes.json.sig. À lancer
//       après gen-ext-hashes.js, chaque fois qu'une extension change.
//       (EXT_CLE_PRIVEE peut aussi porter la clé PEM elle-même.)
//
//   EXT_CLE_PRIVEE_FICHIER=<chemin> node scripts-ci/extensions/signer-extensions.js --fichier SHA256SUMS
//       Signe un autre fichier → <fichier>.sig. Sert aux mises à jour de
//       l'app de bureau (DSK-02) : télécharger le SHA256SUMS de la release,
//       le signer, téléverser SHA256SUMS.sig à côté.
//
//   node scripts-ci/extensions/signer-extensions.js --check
//       En CI : si une clé publique est livrée, la signature doit
//       correspondre aux empreintes actuelles. Sans clé, rien à vérifier.
//
// La clé privée ne va JAMAIS dans la CI : une CI qui sait signer est une CI
// dont la compromission suffit — c'est précisément le cas que la signature
// doit couvrir.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sig = require('../../server/lib/signature-extensions');

const RACINE = path.join(__dirname, '..', '..');
const HASHES = path.join(RACINE, 'extensions-community', 'hashes.json');
const SIG = HASHES + '.sig';
const args = process.argv.slice(2);

function generer(dossier) {
    if (!dossier) { console.error('Usage : --generer <dossier hors du dépôt>'); process.exit(2); }
    const abs = path.resolve(dossier);
    if (abs.startsWith(path.resolve(RACINE) + path.sep)) {
        console.error('✖ La clé privée ne doit pas être écrite dans le dépôt.'); process.exit(2);
    }
    const prive = path.join(abs, 'inko-extensions-privee.pem');
    for (const f of [prive, sig.CHEMIN_CLE]) if (fs.existsSync(f)) { console.error(`✖ ${f} existe déjà : rien n'est écrasé.`); process.exit(2); }
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    fs.mkdirSync(abs, { recursive: true });
    fs.writeFileSync(prive, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
    fs.writeFileSync(sig.CHEMIN_CLE, publicKey.export({ type: 'spki', format: 'pem' }));
    console.log(`✔ clé privée : ${prive}  (à garder, hors du dépôt)`);
    console.log(`✔ clé publique : ${path.relative(RACINE, sig.CHEMIN_CLE)}  (à committer)`);
}

function signer(cible = HASHES) {
    const pem = process.env.EXT_CLE_PRIVEE
        || (process.env.EXT_CLE_PRIVEE_FICHIER && fs.readFileSync(process.env.EXT_CLE_PRIVEE_FICHIER, 'utf8'));
    if (!pem) { console.error('✖ EXT_CLE_PRIVEE_FICHIER (ou EXT_CLE_PRIVEE) requis.'); process.exit(2); }
    const cle = crypto.createPrivateKey(pem);
    const texte = fs.readFileSync(cible, 'utf8');
    const s = sig.signer(texte, cle);
    // Garde-fou : la clé privée doit correspondre à la clé publique livrée.
    if (sig.active() && !sig.verifier(texte, s)) {
        console.error('✖ Cette clé privée ne correspond pas à server/lib/cle-extensions.pem.'); process.exit(1);
    }
    fs.writeFileSync(cible + '.sig', s + '\n');
    console.log(`✔ ${path.relative(process.cwd(), cible + '.sig')} écrit`);
}

function verifier() {
    if (!sig.active()) { console.log('· aucune clé publique livrée : signature non exigée'); return; }
    let s = null;
    try { s = fs.readFileSync(SIG, 'utf8'); } catch (e) { /* absente */ }
    if (!sig.verifier(fs.readFileSync(HASHES, 'utf8'), s)) {
        console.error('✖ extensions-community/hashes.json.sig absente ou périmée.');
        console.error('  Une application installée refuserait toute mise à jour d’extension.');
        console.error('  → EXT_CLE_PRIVEE_FICHIER=… node scripts-ci/extensions/signer-extensions.js');
        process.exit(1);
    }
    console.log('✔ empreintes des extensions signées');
}

if (args[0] === '--generer') generer(args[1]);
else if (args[0] === '--check') verifier();
else if (args[0] === '--fichier') {
    if (!args[1]) { console.error('Usage : --fichier <chemin>'); process.exit(2); }
    signer(path.resolve(args[1]));
}
else signer();
