// ============================================================
// lib/tls-local.js — parler chiffré sur le réseau de la maison (CNF-10)
// ------------------------------------------------------------
// Aucune autorité ne signe un certificat pour `192.168.1.34`. Le hub fabrique
// donc le sien, et le QR d'appairage en porte l'empreinte : le téléphone, qui
// l'a lue DEVANT l'écran, sait ensuite reconnaître son hub sans croire personne
// d'autre. C'est plus strict qu'un certificat du commerce, pas moins.
//
// Trois choix :
//
//   · L'EMPREINTE EST CELLE DE LA CLÉ, pas du certificat. Le certificat porte
//     les adresses du hub et une fin de validité : il est refait quand elles
//     changent. La clé, elle, ne change jamais, et les téléphones restent liés.
//
//   · LE MÊME PORT. Un premier octet à 0x16 ouvre une session TLS, tout le
//     reste est du HTTP. Rien à ouvrir en plus dans un pare-feu, dans Docker ni
//     sur la box, et l'adresse reste celle qu'on connaît, avec un « s ».
//
//   · RIEN N'EST FERMÉ. Les navigateurs de la maison et les liseuses gardent
//     leur adresse en http ; le chiffrement s'ajoute, il n'exclut personne.
//
// Node sait vérifier un certificat, pas en écrire un. Celui-ci tient en une
// dizaine de champs : le petit écrivain DER ci-dessous évite une dépendance.
'use strict';

const crypto = require('crypto');
const net = require('net');
const os = require('os');

const CLE = 'tls_local';
const JOURS = 800;            // au-delà de 825, Safari refuse même un certificat accepté à la main
const JOUR = 86400e3;

// ── Écrire du DER ───────────────────────────────────────────
/** @param {number} etiquette @param {...Buffer} corps */
function der(etiquette, ...corps) {
    const c = Buffer.concat(corps);
    if (c.length < 128) return Buffer.concat([Buffer.from([etiquette, c.length]), c]);
    const l = [];
    for (let n = c.length; n; n >>>= 8) l.unshift(n & 255);
    return Buffer.concat([Buffer.from([etiquette, 128 | l.length, ...l]), c]);
}
const suite = (...x) => der(0x30, ...x);
/** @param {string} points */
function oid(points) {
    const [a, b, ...reste] = points.split('.').map(Number);
    const o = [a * 40 + b];
    for (const v of reste) {
        const m = [v & 127];
        for (let n = v >>> 7; n; n >>>= 7) m.unshift((n & 127) | 128);
        o.push(...m);
    }
    return der(0x06, Buffer.from(o));
}
const VRAI = der(0x01, Buffer.from([255]));
/** Les dates d'avant 2050 s'écrivent sur deux chiffres : c'est la norme (RFC 5280). */
function date(ms) {
    const s = new Date(ms).toISOString().replace(/[-:T]/g, '').slice(0, 14) + 'Z';
    return s < '2050' ? der(0x17, Buffer.from(s.slice(2))) : der(0x18, Buffer.from(s));
}
/** @param {string} o @param {Buffer} valeur @param {boolean} [critique] */
const extension = (o, valeur, critique) => suite(oid(o), ...(critique ? [VRAI] : []), der(0x04, valeur));
const ECDSA_SHA256 = suite(oid('1.2.840.10045.4.3.2'));

/** Une IPv4 en quatre octets, une IPv6 en seize ; null si ce n'est ni l'une ni l'autre. */
function octets(ip) {
    if (net.isIPv4(ip)) return Buffer.from(ip.split('.').map(Number));
    if (!net.isIPv6(ip) || ip.includes('.')) return null;
    const [g, d] = ip.split('%')[0].split('::').map((p) => (p ? p.split(':') : []));
    const mots = d ? [...g, ...Array(8 - g.length - d.length).fill('0'), ...d] : g;
    return Buffer.from(mots.map((m) => m.padStart(4, '0')).join(''), 'hex');
}

/**
 * Un certificat signé par sa propre clé.
 * @param {{cle: crypto.KeyObject, noms: string[], adresses: string[], jours?: number}} o
 * @returns {string} PEM
 */
function certifier({ cle, noms, adresses, jours = JOURS }) {
    const publique = crypto.createPublicKey(cle).export({ type: 'spki', format: 'der' });
    const nom = suite(der(0x31, suite(oid('2.5.4.3'), der(0x0c, Buffer.from('Inko')))));
    const serie = crypto.randomBytes(16);
    serie[0] = (serie[0] & 0x7f) | 0x40;                      // positif, et jamais commencé par un zéro
    const san = suite(
        ...noms.map((n) => der(0x82, Buffer.from(n, 'latin1'))),
        ...adresses.map(octets).filter((o) => o !== null).map((o) => der(0x87, o)));
    const corps = suite(
        der(0xa0, der(0x02, Buffer.from([2]))),               // version 3
        der(0x02, serie), ECDSA_SHA256, nom,
        suite(date(Date.now() - JOUR), date(Date.now() + jours * JOUR)),   // un jour de marge pour une horloge en retard
        nom, publique,
        der(0xa3, suite(
            extension('2.5.29.19', suite(), true),            // ce n'est pas une autorité
            extension('2.5.29.15', der(0x03, Buffer.from([7, 0x80])), true),   // il signe, rien d'autre
            extension('2.5.29.37', suite(oid('1.3.6.1.5.5.7.3.1'))),           // un serveur
            extension('2.5.29.17', san))));
    const signature = crypto.sign('sha256', corps, cle);
    const tout = suite(corps, ECDSA_SHA256, der(0x03, Buffer.from([0]), signature));
    return '-----BEGIN CERTIFICATE-----\n' + tout.toString('base64').replace(/.{64}/g, '$&\n').trimEnd() + '\n-----END CERTIFICATE-----\n';
}

/** L'empreinte que le téléphone retient : SHA-256 de la clé publique, en base64 d'adresse (43 signes, le QR reste lisible). */
const empreinte = (cle) => crypto.createHash('sha256')
    .update(crypto.createPublicKey(cle).export({ type: 'spki', format: 'der' })).digest('base64url');

/** Tout ce par quoi on peut joindre cette machine. */
function chezMoi() {
    const adresses = ['127.0.0.1', '::1'];
    for (const liste of Object.values(os.networkInterfaces() || {})) {
        for (const i of liste || []) if (!i.internal && !i.address.startsWith('fe80')) adresses.push(i.address);
    }
    const machine = os.hostname().toLowerCase().replace(/\.local$/, '');
    const noms = ['localhost', ...(/^[a-z0-9.-]{1,63}$/.test(machine) ? [machine, machine + '.local'] : [])];
    return { noms, adresses: [...new Set(adresses)].sort() };
}

/**
 * La clé du hub, tirée une fois et gardée chiffrée à côté de son identité :
 * elles vivent et disparaissent ensemble, et un conteneur recréé garde les deux.
 */
async function cleDuHub() {
    const { pool } = require('../config/db');
    const { encrypt, decrypt } = require('./crypto');
    const lire = async () => {
        const [[l]] = await pool.query('SELECT v FROM app_settings WHERE k = ?', [CLE]);
        const pem = l && decrypt(l.v);
        return pem ? crypto.createPrivateKey(pem) : null;
    };
    const deja = await lire();
    if (deja) return deja;
    const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const pem = String(privateKey.export({ type: 'pkcs8', format: 'pem' }));
    // Une ligne illisible (secret du hub changé) est remplacée ; une ligne posée
    // entre-temps par un autre processus est gardée, et relue.
    await pool.query('DELETE FROM app_settings WHERE k = ?', [CLE]);
    await pool.query('INSERT IGNORE INTO app_settings (k, v) VALUES (?, ?)', [CLE, encrypt(pem)]);
    return lire();
}

let actuelle = null;      // l'empreinte servie, null tant que rien n'est chiffré

/**
 * Le serveur HTTP donné accepte aussi le HTTPS, sur le même port.
 * @param {import('http').Server} serveur
 * @param {crypto.KeyObject} [cle] pour les essais ; sinon la clé du hub
 */
async function brancher(serveur, cle) {
    if (process.env.INKO_HTTPS_LOCAL === '0') return null;
    const secret = cle || await cleDuHub();
    if (!secret) return null;
    const key = secret.export({ type: 'pkcs8', format: 'pem' });
    let vu = '', jusque = 0;
    const contexte = () => {
        const moi = chezMoi();
        vu = JSON.stringify(moi);
        jusque = Date.now() + (JOURS - 30) * JOUR;
        return { key, cert: certifier({ cle: secret, ...moi }), minVersion: /** @type {const} */ ('TLSv1.2') };
    };
    const chiffre = require('https').createServer({ ...contexte(), handshakeTimeout: 10000 });
    // Mêmes réponses, même application : seule l'entrée diffère. Les délais
    // réglés sur le serveur en clair valent aussi ici.
    chiffre.on('request', (req, res) => serveur.emit('request', req, res));
    for (const d of /** @type {const} */ (['headersTimeout', 'requestTimeout', 'keepAliveTimeout', 'timeout'])) chiffre[d] = serveur[d];
    // Un navigateur qui refuse le certificat, un balayage de ports : on raccroche.
    chiffre.on('tlsClientError', (e, prise) => prise.destroy());

    // Il n'écoute jamais lui-même. Sans cet appel, Node ne surveillerait ni ses
    // requêtes trop lentes ni ses connexions à fermer.
    chiffre.emit('listening');
    for (const geste of /** @type {const} */ (['closeIdleConnections', 'closeAllConnections'])) {
        const avant = serveur[geste].bind(serveur);
        serveur[geste] = () => { chiffre[geste](); avant(); };
    }

    const enClair = serveur.listeners('connection');
    serveur.removeAllListeners('connection');
    serveur.on('connection', (prise) => {
        const abandonner = () => prise.destroy();
        prise.on('error', abandonner);
        prise.setTimeout(serveur.headersTimeout || 60000, abandonner);   // relié, mais muet
        prise.once('data', (debut) => {
            prise.pause();
            prise.setTimeout(0);
            prise.removeListener('timeout', abandonner);
            prise.removeListener('error', abandonner);
            prise.unshift(debut);
            // TLS reprend lui-même ce qui vient d'être remis, au tour suivant :
            // relancer la prise ici lui ferait perdre la première poignée de main.
            if (debut[0] === 0x16) { chiffre.emit('connection', prise); return; }
            for (const f of enClair) f.call(serveur, prise);
            prise.resume();
        });
    });

    // Le bail a changé, une carte réseau est apparue, la fin approche : le
    // certificat est refait, avec la même clé.
    setInterval(() => {
        if (JSON.stringify(chezMoi()) !== vu || Date.now() > jusque) chiffre.setSecureContext(contexte());
    }, 60000).unref();

    actuelle = empreinte(secret);
    return actuelle;
}

module.exports = { brancher, certifier, empreinte, octets, CLE, active: () => actuelle };
