// lib/import-adresse.js — importer un livre depuis son adresse (PAGE-13)
//
// Le navigateur ne peut pas lire un fichier d'un autre site ; le hub va le
// chercher et le rend tel quel, puis la page l'importe comme un fichier choisi
// sur le disque : mêmes contrôles, même file, même quota.
//
// Ce n'est pas un relais ouvert : compte exigé, aucune adresse interne (vérifiée
// à CHAQUE connexion, redirections comprises, donc aussi contre un nom qui
// change d'adresse entre deux lectures), et rien ne sort qui ne soit un ZIP,
// un PDF, un MOBI ou un FB2. Ni cookie ni identifiant n'est envoyé.
'use strict';
const http = require('http');
const https = require('https');
const dns = require('dns');
const net = require('net');
const path = require('path');

const PAS_UN_LIVRE = 'Cette adresse ne mène pas à un livre ni à un manga qu’Inko sache lire.';
const MAX = 300 * 1024 * 1024, SAUTS = 4, SILENCE = 20000;
const refus = (message, status = 400) => Object.assign(new Error(message), { status, expose: true });

function controlerAdresse(brut, interdite) {
    let u;
    try { u = new URL(String(brut || '').trim()); } catch (e) { throw refus('Adresse illisible.'); }
    if (!/^https?:$/.test(u.protocol)) throw refus('Seules les adresses http et https sont lues.');
    if (u.username || u.password) throw refus('L’adresse contient un mot de passe : retire-le.');
    const hote = u.hostname.replace(/^\[|\]$/g, '');
    // Une IP écrite en clair ne passe pas par `lookup` : elle se vérifie ici.
    if (net.isIP(hote) ? interdite(hote) : /^localhost$|\.local$|\.internal$/i.test(hote)) throw refus('Cette adresse est interne au réseau.');
    return u;
}

/** Résolution de nom qui refuse toute adresse interne, au moment de se connecter. */
const resolveur = (interdite, resoudre) => (hote, options, rappel) => {
    resoudre(hote, { ...options, all: true }, (err, adresses) => {
        if (err) return rappel(err);
        if (!adresses.length || adresses.some((a) => interdite(a.address))) return rappel(refus('Cette adresse est interne au réseau.'));
        return options.all ? rappel(null, adresses) : rappel(null, adresses[0].address, adresses[0].family);
    });
};

function nomDe(u, entete) {
    const m = /filename\*=UTF-8''([^;]+)|filename="?([^";]+)"?/i.exec(entete || '');
    let nom = m ? (m[1] || m[2]) : u.pathname.split('/').pop();
    try { nom = decodeURIComponent(nom); } catch (e) { /* nom mal encodé : gardé tel quel */ }
    return path.basename(String(nom).replace(/\\/g, '/')).replace(/[\x00-\x1f<>:"|?*]/g, '').slice(0, 180) || 'livre';
}

const ENTETE = 256;   // assez pour reconnaître tous les formats
/** 'zip' | 'pdf' | 'mobi' | 'fb2' | 'm4b' | 'mp3' | null, d'après les premiers octets. */
function genre(b) {
    if (b[0] === 0x50 && b[1] === 0x4B && [3, 5, 7].includes(b[2])) return 'zip';
    const t = b.subarray(0, ENTETE).toString('latin1');
    if (t.startsWith('%PDF')) return 'pdf';
    if (t.slice(60, 68) === 'BOOKMOBI') return 'mobi';
    const son = require('./audio-fichier').genreDe(b);   // FMT-08
    if (son) return son;
    return /^(\u00EF\u00BB\u00BF)?\s*<\?xml[^>]*>\s*<FictionBook[\s>]/.test(t) ? 'fb2' : null;
}
const FINS = { pdf: /\.pdf$/i, mobi: /\.(mobi|azw3?|prc)$/i, fb2: /\.fb2$/i, zip: /\.(epub|cbz|zip|fbz)$/i, m4b: /\.m4[ab]$/i, mp3: /\.mp3$/i };

function ouvrir(brut, { interdite = require('../controllers/image.controller')._internes.ipIsPrivate, resoudre = dns.lookup, sauts = SAUTS } = {}) {
    return new Promise((ok, non) => {
        let u;
        try { u = controlerAdresse(brut, interdite); } catch (e) { return non(e); }
        const req = (u.protocol === 'https:' ? https : http).get(u, {
            lookup: resolveur(interdite, resoudre), timeout: SILENCE,
            headers: { 'User-Agent': 'Inko', Accept: 'application/epub+zip, application/pdf, application/zip, application/x-mobipocket-ebook, audio/mp4, audio/mpeg, */*' },
        }, (r) => {
            if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
                r.destroy();
                if (!sauts) return non(refus('Trop de redirections.', 502));
                let vers;
                try { vers = new URL(r.headers.location, u).href; } catch (e) { return non(refus('Redirection illisible.', 502)); }
                return ok(ouvrir(vers, { interdite, resoudre, sauts: sauts - 1 }));
            }
            if (r.statusCode !== 200) { r.destroy(); return non(refus(r.statusCode === 404 ? 'Aucun fichier à cette adresse.' : `Le site a refusé (${r.statusCode}).`, 502)); }
            if (Number(r.headers['content-length']) > MAX) { r.destroy(); return non(refus('Fichier trop volumineux (300 Mo au plus).', 413)); }
            return ok({ flux: r, u, req });
        });
        req.on('timeout', () => req.destroy(refus('Le site ne répond pas.', 504)));
        req.on('error', (e) => non(e.status ? e : refus('Site injoignable.', 502)));
        return undefined;
    });
}

async function servir(req, res, next) {
    let source;
    try { source = await ouvrir(req.body && req.body.adresse); } catch (e) {
        return e.expose ? res.status(e.status).json({ error: e.message }) : next(e);
    }
    return envoyer(res, source);
}

/**
 * Rend un fichier au fil de l'eau, une fois son contenu reconnu.
 * `flux` porte ses `headers` ; `nomVoulu` remplace le nom que donnerait l'adresse.
 */
function envoyer(res, /** @type {{ flux: any, u?: URL, nomVoulu?: string }} */ { flux, u, nomVoulu }) {
    const entetes = flux.headers || {};
    res.on('close', () => flux.destroy());
    let recu = 0, debut = Buffer.alloc(0), lance = false, fini = false;
    const echec = (e) => {
        if (fini) return;
        fini = true;
        flux.destroy();
        if (res.headersSent) res.destroy(); else res.status(e.status || 502).json({ error: e.expose ? e.message : 'Le téléchargement s’est interrompu.' });
    };
    /** Le début du fichier est là : on sait ce que c'est, ou on refuse. */
    const commencer = () => {
        const g = genre(debut);
        if (!g) { echec(refus(PAS_UN_LIVRE, 415)); return false; }
        lance = true;
        let nom = nomVoulu || nomDe(u, entetes['content-disposition']);
        if (!FINS[g].test(nom)) nom += g !== 'zip' ? '.' + g : /epub/i.test(entetes['content-type'] || '') ? '.epub' : '.cbz';
        res.set({ 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Nom-Fichier': encodeURIComponent(nom) });
        if (entetes['content-length'] && !entetes['content-encoding']) res.set('Content-Length', entetes['content-length']);
        return true;
    };
    flux.on('error', echec);
    flux.on('data', (morceau) => {
        if (fini) return undefined;
        recu += morceau.length;
        if (recu > MAX) return echec(refus('Fichier trop volumineux (300 Mo au plus).', 413));
        if (!lance) {
            debut = Buffer.concat([debut, morceau]);
            if (debut.length < ENTETE) return undefined;
            if (!commencer()) return undefined;
            morceau = debut;
        }
        if (!res.write(morceau)) { flux.pause(); res.once('drain', () => flux.resume()); }
        return undefined;
    });
    flux.on('end', () => {
        if (fini || res.destroyed) return;
        if (lance) res.end();
        else if (commencer()) res.end(debut);      // plus court que l'en-tête attendu
    });
    return undefined;
}

module.exports = { servir, ouvrir, envoyer, controlerAdresse, nomDe, genre };
