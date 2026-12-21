#!/usr/bin/env node
// ============================================================
// scripts/extensions/publier-depot.js — préparer un dépôt d'extensions tiers (SRC-02)
// ------------------------------------------------------------
//   node scripts/extensions/publier-depot.js --generer <dossier hors du dépôt>
//       Tire une paire de clés Ed25519 ; la clé PRIVÉE va dans ce dossier,
//       et ne doit jamais être publiée.
//
//   node scripts/extensions/publier-depot.js <dossier du dépôt> --nom "Mon dépôt" --cle <clé-privée.pem>
//       Le dossier contient une extension par sous-dossier (<id>/index.js).
//       Écrit index.json, hashes.json et hashes.json.sig à côté. Il suffit
//       ensuite de servir le dossier en https, tel quel.
//
// Dans Inko : Sources › Dépôts › Ajouter, avec l'adresse du dossier publié.
// L'empreinte de la clé affichée par ce script doit être celle qu'Inko montre.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { lireCle } = require('../../server/lib/depots-extensions');
const { signer } = require('../../server/lib/signature-extensions');

const args = process.argv.slice(2);
const opt = (nom) => { const i = args.indexOf(nom); return i >= 0 ? args[i + 1] : null; };
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

function generer(dossier) {
    const f = path.join(dossier, 'depot-cle-privee.pem');
    const { privateKey } = crypto.generateKeyPairSync('ed25519');
    fs.mkdirSync(dossier, { recursive: true });
    // « wx » : la création échoue si le fichier existe, sans fenêtre entre la
    // vérification et l'écriture.
    try { fs.writeFileSync(f, privateKey.export({ format: 'pem', type: 'pkcs8' }), { mode: 0o600, flag: 'wx' }); }
    catch (e) {
        if (e.code !== 'EEXIST') throw e;
        console.error(`✖ ${f} existe déjà : rien n’est écrasé.`); process.exit(1);
    }
    console.log(`✔ clé privée écrite dans ${f} (à garder hors de tout dépôt public)`);
}

function publier(dossier) {
    const nom = (opt('--nom') || '').trim();
    const fCle = opt('--cle');
    if (!nom || !fCle) { console.error('Usage : publier-depot.js <dossier> --nom "Mon dépôt" --cle <clé-privée.pem>'); process.exit(2); }
    const privee = crypto.createPrivateKey(fs.readFileSync(fCle, 'utf8'));
    const publique = crypto.createPublicKey(privee).export({ format: 'der', type: 'spki' }).toString('base64');
    const extensions = {}, hashes = {};
    for (const d of fs.readdirSync(dossier, { withFileTypes: true })) {
        const f = path.join(dossier, d.name, 'index.js');
        if (!d.isDirectory() || !fs.existsSync(f)) continue;
        const m = require(path.resolve(f));
        if (m.id !== d.name) { console.error(`✖ ${d.name}/index.js déclare l’id « ${m.id} » : le dossier doit porter le même nom.`); process.exit(1); }
        // SRC-01 : les sites que l'extension joindra. Inko l'isole et ne
        // la laisse joindre que ceux-là ; sans `hotes`, elle ne joint rien.
        const hotes = require('../../server/lib/isolement').hotesValides(m.hotes);
        if (!hotes.length) console.warn(`⚠ ${m.id} ne déclare aucun site (« hotes ») : isolée, elle ne pourra rien joindre.`);
        extensions[m.id] = { version: String(m.version), nom: m.name || m.id, type: m.type === 'novel' ? 'novel' : 'manga', hotes };
        hashes[m.id] = sha256(fs.readFileSync(f));
    }
    if (!Object.keys(extensions).length) { console.error('✖ aucune extension (<id>/index.js) dans ce dossier.'); process.exit(1); }
    const texte = JSON.stringify(hashes, null, 2) + '\n';
    fs.writeFileSync(path.join(dossier, 'index.json'), JSON.stringify({ nom, cle: publique, extensions }, null, 2) + '\n');
    fs.writeFileSync(path.join(dossier, 'hashes.json'), texte);
    fs.writeFileSync(path.join(dossier, 'hashes.json.sig'), signer(texte, privee) + '\n');
    console.log(`✔ ${Object.keys(extensions).length} extension(s) publiée(s) dans « ${nom} »`);
    console.log(`  Empreinte de la clé : ${lireCle(publique).empreinte}`);
}

if (args[0] === '--generer') generer(args[1] || '.');
else if (args[0] && !args[0].startsWith('--')) publier(args[0]);
else { console.error('Usage : publier-depot.js --generer <dossier> | publier-depot.js <dossier> --nom … --cle …'); process.exit(2); }
