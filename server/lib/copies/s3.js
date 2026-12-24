// ============================================================
// Copie sur un stockage S3 (SAU-04) : Amazon, Scaleway, OVH, Backblaze B2,
// Cloudflare R2, Wasabi, ou un MinIO / Garage à la maison.
// ------------------------------------------------------------
// Quatre requêtes suffisent (déposer, lister, relire, effacer). Le SDK d'Amazon
// en apporterait des dizaines de mégaoctets : la signature « AWS Signature
// Version 4 » s'écrit ici, et ses essais rejouent les exemples de sa
// documentation. La clé secrète ne voyage jamais : elle ne sert qu'à signer.
//
// Le compartiment est dans le chemin (https://hôte/compartiment/fichier) : tous
// ces services l'acceptent, et un serveur chez soi n'a pas à avoir un nom par
// compartiment.
// ============================================================
'use strict';
const crypto = require('crypto');
const { erreur, adresse, appeler } = require('./commun');

const COMPARTIMENT = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;
const VIDE = crypto.createHash('sha256').update('').digest('hex');
const empreinte = (x) => crypto.createHash('sha256').update(x).digest('hex');
const hmac = (cle, x) => crypto.createHmac('sha256', cle).update(x).digest();
/** RFC 3986 : encodeURIComponent laisse passer cinq signes qu'Amazon veut encodés. */
const encoder = (x) => encodeURIComponent(x).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

/** La région est dans le nom de l'hôte chez presque tous les services. */
function regionDe(hote) {
    if (hote.endsWith('.r2.cloudflarestorage.com')) return 'auto';
    const m = /^s3[.-]([a-z0-9-]+)\.(?:amazonaws|scw|io\.cloud\.ovh|backblazeb2|wasabisys)\./.exec(hote);
    return m && m[1] !== 'dualstack' ? m[1] : 'us-east-1';
}

/** Ce que l'on garde du formulaire, ou une erreur qui dit quoi corriger. */
function reglage({ url, utilisateur, compartiment, region, dossier }) {
    const u = adresse(url);
    if (u.pathname !== '/') throw erreur('Donne l’adresse du service seule ; le compartiment et le dossier ont leurs champs.');
    const nom = String(compartiment || '').trim();
    if (!COMPARTIMENT.test(nom)) throw erreur('Nom de compartiment invalide : minuscules, chiffres, points et tirets, 3 caractères au moins.');
    const cle = String(utilisateur || '').trim();
    if (!cle) throw erreur('Identifiant de clé requis.');
    const ou = String(dossier || '').trim().split('/').filter(Boolean);
    if (ou.some((x) => x === '.' || x === '..')) throw erreur('Dossier invalide.');
    const reg = String(region || '').trim().toLowerCase();
    if (reg && !/^[a-z0-9-]{2,40}$/.test(reg)) throw erreur('Région invalide : par exemple eu-west-3 ou fr-par.');
    return { url: u.href, utilisateur: cle, compartiment: nom, region: reg || regionDe(u.hostname), dossier: ou.join('/') };
}

/**
 * Les en-têtes d'une requête signée (AWS Signature Version 4).
 * @param {{method: string, url: URL, corps: string, cle: string, secret: string, region: string, quand: Date, headers?: Object<string,string>}} o corps = empreinte SHA-256 du contenu
 */
function signer({ method, url, corps, cle, secret, region, quand, headers = {} }) {
    const instant = quand.toISOString().replace(/[-:]|\.\d{3}/g, '');
    const jour = instant.slice(0, 8);
    const tous = { ...headers, host: url.host, 'x-amz-content-sha256': corps, 'x-amz-date': instant };
    const noms = Object.keys(tous).map((n) => n.toLowerCase()).sort();
    const valeurs = Object.fromEntries(Object.entries(tous).map(([n, v]) => [n.toLowerCase(), String(v).trim()]));
    const requete = [...url.searchParams].map(([n, v]) => [encoder(n), encoder(v)])
        .sort(([a, x], [b, y]) => (a === b ? (x < y ? -1 : 1) : a < b ? -1 : 1)).map((p) => p.join('=')).join('&');
    const canonique = [method, url.pathname, requete, ...noms.map((n) => `${n}:${valeurs[n]}`), '', noms.join(';'), corps].join('\n');
    const portee = `${jour}/${region}/s3/aws4_request`;
    const aSigner = ['AWS4-HMAC-SHA256', instant, portee, empreinte(canonique)].join('\n');
    const k = hmac(hmac(hmac(hmac('AWS4' + secret, jour), region), 's3'), 'aws4_request');
    const signature = crypto.createHmac('sha256', k).update(aSigner).digest('hex');
    const { host, ...reste } = tous;   // posé par la requête elle-même
    return { ...reste, Authorization: `AWS4-HMAC-SHA256 Credential=${cle}/${portee}, SignedHeaders=${noms.join(';')}, Signature=${signature}` };
}

function requete(c, method, cle = '', /** @type {any} */ { parametres = {}, data, responseType = 'arraybuffer', headers } = {}) {
    const u = new URL(c.url);
    u.pathname = '/' + [c.compartiment, ...(cle ? cle.split('/') : [])].map(encoder).join('/');
    // Encodés comme ils sont signés : URLSearchParams écrirait « + » pour une espace.
    u.search = Object.entries(parametres).map(([n, v]) => `${encoder(n)}=${encoder(v)}`).join('&');
    const signes = signer({ method, url: u, corps: data ? empreinte(data) : VIDE, cle: c.utilisateur, secret: c.motDePasse, region: c.region, quand: new Date() });
    return appeler({ method, url: u.href, data, responseType, headers: { ...headers, ...signes } });
}

const texte = (d) => (Buffer.isBuffer(d) || d instanceof ArrayBuffer ? Buffer.from(d).toString('utf8') : String(d || ''));
const lireXml = (x) => x.replace(/&(lt|gt|quot|apos|amp);/g, (_, n) => ({ lt: '<', gt: '>', quot: '"', apos: '\'', amp: '&' })[n]);

function exiger(r, permis, geste) {
    if (permis.includes(r.status)) return r;
    const corps = texte(r.data).slice(0, 4000);
    const code = /<Code>([^<]+)</.exec(corps)?.[1] || '';
    const region = /<Region>([a-z0-9-]+)</.exec(corps)?.[1];
    if (region || code === 'AuthorizationHeaderMalformed' || code === 'PermanentRedirect') {
        throw erreur(region ? `Mauvaise région : ce compartiment est dans « ${region} ».` : 'Mauvaise région ou mauvaise adresse pour ce compartiment.', 502);
    }
    if (code === 'RequestTimeTooSkewed') throw erreur('L’heure de cet ordinateur est décalée : le service refuse la signature.', 502);
    if (code === 'NoSuchBucket' || (r.status === 404 && code !== 'NoSuchKey')) throw erreur('Compartiment introuvable à cette adresse.', 502);
    if (code === 'QuotaExceeded' || code === 'XMinioStorageFull' || r.status === 507) throw erreur('Plus de place sur le serveur distant.', 502);
    if (code === 'AccessDenied') throw erreur('Cette clé n’a pas le droit d’écrire, de lire et de lister dans ce compartiment.', 502);
    if (r.status === 401 || r.status === 403) throw erreur('Clé refusée : vérifie l’identifiant et la clé secrète.', 502);
    if (r.status >= 300 && r.status < 400) throw erreur('Mauvaise région ou mauvaise adresse pour ce compartiment.', 502);
    throw erreur(`${geste} refusé par le serveur (code ${r.status}${/^\w{1,60}$/.test(code) ? ', ' + code : ''}).`, 502);
}

const chemin = (c, nom) => (c.dossier ? c.dossier + '/' : '') + nom;

/** Rien à préparer : un dossier S3 n'est que le début du nom des fichiers. */
const preparer = async () => {};
const envoyer = async (c, nom, octets) => { exiger(await requete(c, 'PUT', chemin(c, nom), { data: octets, headers: { 'Content-Type': 'application/octet-stream' } }), [200, 201, 204], 'L’envoi est'); };
const supprimer = (c, nom) => requete(c, 'DELETE', chemin(c, nom));
const lire = async (c, nom) => Buffer.from(exiger(await requete(c, 'GET', chemin(c, nom)), [200], 'Le téléchargement est').data);

async function lister(c) {
    const noms = [], debut = chemin(c, '');
    let suite = '';
    for (let page = 0; page < 20; page++) {
        const r = exiger(await requete(c, 'GET', '', { parametres: { 'list-type': '2', prefix: debut + 'inko-', ...(suite ? { 'continuation-token': suite } : {}) } }), [200], 'La lecture du compartiment est');
        const xml = texte(r.data);
        for (const m of xml.matchAll(/<Key>([^<]+)<\/Key>/g)) noms.push(lireXml(m[1]).slice(debut.length));
        suite = lireXml(/<NextContinuationToken>([^<]+)</.exec(xml)?.[1] || '');
        if (!suite) break;
    }
    return noms;
}

module.exports = { reglage, preparer, envoyer, supprimer, lire, lister, _internes: { signer, regionDe } };
