// Copie sur un WebDAV : Nextcloud, ownCloud, NAS (FEA-05).
// Le mot de passe part en Basic : https exigé, sauf vers la machine ou le
// réseau local.
'use strict';
const { erreur, adresse, appeler } = require('./commun');

const normaliser = (brut) => adresse(brut).href;

/** Ce que l'on garde du formulaire. */
const reglage = ({ url, utilisateur }) => ({ url: normaliser(url), utilisateur: String(utilisateur || '').trim() });

const requete = (c, method, nom = '', plus = {}) => appeler({
    method, url: new URL(encodeURIComponent(nom), normaliser(c.url)).href,
    ...(c.utilisateur ? { auth: { username: c.utilisateur, password: c.motDePasse } } : {}),
    ...plus,
});

function exiger(r, permis, geste) {
    if (permis.includes(r.status)) return r;
    if (r.status === 401 || r.status === 403) throw erreur('Identifiant ou mot de passe refusé par le serveur.', 502);
    if (r.status === 404 || r.status === 409) throw erreur('Dossier introuvable à cette adresse.', 502);
    if (r.status === 507) throw erreur('Plus de place sur le serveur distant.', 502);
    if (r.status >= 300 && r.status < 400) throw erreur('L’adresse redirige ailleurs : donne l’adresse WebDAV finale.', 502);
    throw erreur(`${geste} refusé par le serveur (code ${r.status}).`, 502);
}

/** Le dossier d'abord : 405 = il existe déjà. */
const preparer = async (c) => { exiger(await requete(c, 'MKCOL'), [201, 405, 301], 'La création du dossier est'); };
const envoyer = async (c, nom, octets) => { exiger(await requete(c, 'PUT', nom, { data: octets, headers: { 'Content-Type': 'application/octet-stream' } }), [200, 201, 204], 'L’envoi est'); };
const supprimer = (c, nom) => requete(c, 'DELETE', nom);
const lire = async (c, nom) => Buffer.from(exiger(await requete(c, 'GET', nom, { responseType: 'arraybuffer' }), [200], 'Le téléchargement est').data);

async function lister(c) {
    const r = exiger(await requete(c, 'PROPFIND', '', { responseType: 'text', headers: { Depth: '1' } }), [207], 'La lecture du dossier est');
    const noms = [];
    for (const m of String(r.data).matchAll(/<(?:[\w-]+:)?href[^>]*>([^<]+)<\//gi)) {
        try { noms.push(decodeURIComponent(m[1].trim().split('/').pop())); } catch (e) { /* nom illisible : pas à nous */ }
    }
    return noms;
}

module.exports = { reglage, preparer, envoyer, supprimer, lire, lister, normaliser };
