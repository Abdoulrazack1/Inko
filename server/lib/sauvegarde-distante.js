// ============================================================
// sauvegarde-distante.js — une copie chiffrée ailleurs (FEA-05, SAU-04)
// ------------------------------------------------------------
// BACKUP_COPIE_DIR couvre les dossiers montés ; ici, aucun montage ni client de
// synchronisation : l'adresse, le compte, et c'est tout. Sur un WebDAV
// (Nextcloud…) ou un stockage S3. Réglable depuis Paramètres (administrateur),
// ou par BACKUP_WEBDAV_URL / _USER / _PASSWORD, ou par BACKUP_S3_URL / _BUCKET /
// _KEY / _SECRET / _REGION / _PREFIX.
//
// LA PHRASE EST CHOISIE PAR L'UTILISATEUR. Dans l'app installée, la clé des
// sauvegardes locales est tirée au sort et vit sur le disque… que cette copie
// doit remplacer s'il meurt. Chiffrer avec elle donnerait des copies
// illisibles le jour où on en a besoin.
//
// Le transport (copies/webdav.js, copies/s3.js) sait déposer, lister, relire et
// effacer ; la rotation, le chiffrement et l'état affiché sont ici, communs.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');
const coffre = require('./crypto');
const { erreur } = require('./copies/commun');

const TRANSPORTS = { webdav: require('./copies/webdav'), s3: require('./copies/s3') };
const DOSSIER = require('./dossiers').dossierSauvegardes();   // survit à la recréation d'un conteneur
const FICHIER = path.join(DOSSIER, 'webdav.json');
const NOM = /^inko-(backup|avant)-[A-Za-z0-9-]+\.json\.enc$/;
const PHRASE_MIN = 12;
let dernier = null;

const parVariable = () => (process.env.BACKUP_S3_URL ? 'BACKUP_S3_URL' : process.env.BACKUP_WEBDAV_URL ? 'BACKUP_WEBDAV_URL' : '');
const refuserSiVariable = () => { if (parVariable()) throw erreur(`Réglé par la variable ${parVariable()} du serveur.`, 409); };

function config() {
    const e = process.env, phrase = e.BACKUP_PASSPHRASE || '';
    if (e.BACKUP_S3_URL) {
        const voulu = { url: e.BACKUP_S3_URL, utilisateur: e.BACKUP_S3_KEY, compartiment: e.BACKUP_S3_BUCKET, region: e.BACKUP_S3_REGION, dossier: e.BACKUP_S3_PREFIX };
        let propre = voulu, defaut = '';
        try { propre = TRANSPORTS.s3.reglage(voulu); } catch (err) { defaut = err.message; }
        return { type: 's3', ...propre, motDePasse: e.BACKUP_S3_SECRET || '', phrase, parEnv: true, defaut };
    }
    if (e.BACKUP_WEBDAV_URL) return { type: 'webdav', url: e.BACKUP_WEBDAV_URL, utilisateur: e.BACKUP_WEBDAV_USER || '', motDePasse: e.BACKUP_WEBDAV_PASSWORD || '', phrase, parEnv: true };
    try {
        const { motDePasse, phrase: sienne, ...j } = JSON.parse(fs.readFileSync(FICHIER, 'utf8'));
        if (!j.url) return null;
        // Un réglage d'avant SAU-04 n'a pas de type : c'est un WebDAV.
        return { ...j, type: TRANSPORTS[j.type] ? j.type : 'webdav', utilisateur: j.utilisateur || '', motDePasse: coffre.decrypt(motDePasse) || '', phrase: coffre.decrypt(sienne) || '', parEnv: false };
    } catch (err) { return null; }
}

const transport = (c) => TRANSPORTS[c.type];
const pret = (c) => { if (c.defaut) throw erreur(c.defaut); return transport(c); };

function enregistrer({ type = 'webdav', motDePasse, phrase, ...champs }) {
    refuserSiVariable();
    if (!TRANSPORTS[type]) throw erreur('Type de copie inconnu.');
    const avant = config();
    const propre = TRANSPORTS[type].reglage(champs);
    // Champ laissé vide = inchangé, mais seulement vers le MÊME compte : sinon
    // changer l'adresse enverrait le mot de passe enregistré à un autre serveur.
    const meme = avant && avant.type === type && avant.url === propre.url && avant.utilisateur === propre.utilisateur;
    const passe = motDePasse ? String(motDePasse) : (meme ? avant.motDePasse : '');
    const cle = phrase ? String(phrase) : (avant ? avant.phrase : '');
    if (propre.utilisateur && !passe) throw erreur(type === 's3' ? 'Clé secrète requise.' : 'Mot de passe requis.');
    if (cle.length < PHRASE_MIN) throw erreur(`Phrase secrète trop courte : ${PHRASE_MIN} caractères au moins.`);
    fs.mkdirSync(DOSSIER, { recursive: true });
    fs.writeFileSync(FICHIER, JSON.stringify({ type, ...propre, motDePasse: coffre.encrypt(passe), phrase: coffre.encrypt(cle) }), { mode: 0o600 });
    dernier = null;
}

function oublier() {
    refuserSiVariable();
    fs.rmSync(FICHIER, { force: true });
    dernier = null;
}

// Jamais un fichier qui n'est pas à nous.
const nosCopies = async (c) => [...new Set((await transport(c).lister(c)).filter((n) => NOM.test(n)))];

/** Même rotation que le dossier local, calculée sur la date portée par le nom. */
function enTrop(noms, garder, garderAvant) {
    const jour = (n) => (/\d{4}-\d{2}-\d{2}.*$/.exec(n) || [''])[0];
    const vieux = (prefixe, n) => noms.filter(x => x.startsWith(prefixe)).sort((a, b) => jour(a).localeCompare(jour(b))).slice(0, -n);
    return [...vieux('inko-backup-', garder), ...vieux('inko-avant-', garderAvant)];
}

/** Envoie une sauvegarde. Ne lève jamais : l'échec est retenu et affiché. */
async function copier(nom, json, { chiffrer, garder, garderAvant }) {
    const c = config();
    if (!c) return null;
    const le = new Date().toISOString();
    try {
        if (c.phrase.length < PHRASE_MIN) throw erreur(c.parEnv ? `BACKUP_PASSPHRASE requise (${PHRASE_MIN} caractères au moins).` : 'Réglage illisible : enregistre-le de nouveau.');
        const fichier = nom.replace(/\.json$/, '.json.enc');
        const t = pret(c);
        await t.preparer(c);
        await t.envoyer(c, fichier, chiffrer(json, c.phrase));
        const noms = await nosCopies(c);
        if (!noms.includes(fichier)) throw erreur('Le fichier envoyé n’apparaît pas dans le dossier distant.', 502);
        for (const n of enTrop(noms, garder, garderAvant)) await t.supprimer(c, n);
        dernier = { le, ok: true, fichier };
    } catch (e) {
        dernier = { le, ok: false, erreur: e.status ? e.message : `Serveur injoignable (${e.code || 'réseau'}).` };
        console.error('[backup] copie distante impossible :', dernier.erreur);
    }
    return dernier;
}

/** Rapatrie la quotidienne distante la plus récente ; la restauration reste un geste à part. */
async function recuperer() {
    const c = config();
    if (!c) throw erreur('Aucun serveur réglé.', 404);
    let noms, octets;
    try {
        pret(c);
        noms = (await nosCopies(c)).filter(n => n.startsWith('inko-backup-')).sort();
        if (!noms.length) throw erreur('Aucune sauvegarde Inko dans ce dossier.', 404);
        octets = await transport(c).lire(c, noms.at(-1));
    } catch (e) { throw e.status ? e : erreur(`Serveur injoignable (${e.code || 'réseau'}).`, 502); }
    if (octets.subarray(0, 8).toString('ascii') !== 'INKOENC1') throw erreur('Le fichier distant n’est pas une sauvegarde chiffrée Inko.', 502);
    // Nom à part : ne jamais écraser la sauvegarde locale du même jour.
    const local = noms.at(-1).replace(/\.json\.enc$/, '-distante.json.enc');
    fs.mkdirSync(DOSSIER, { recursive: true });
    fs.writeFileSync(path.join(DOSSIER, local), octets, { mode: 0o600 });
    return local;
}

/** Ni le mot de passe, ni la clé secrète, ni la phrase. */
function etat() {
    const c = config();
    if (!c) return { active: false, dernier: null };
    const { motDePasse: _m, phrase: _p, defaut, ...montre } = c;
    return { active: true, ...montre, dernier: defaut ? { ok: false, erreur: defaut } : dernier };
}

module.exports = { copier, recuperer, enregistrer, oublier, etat, phrase: () => config()?.phrase || '', _internes: { enTrop, FICHIER } };
