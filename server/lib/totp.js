// ============================================================
// lib/totp.js — double authentification : codes à six chiffres et codes de secours (CPT-12)
// ------------------------------------------------------------
// Un hub exposé en ligne n'a que le mot de passe entre lui et la
// bibliothèque de chacun. Le TOTP (RFC 6238) ajoute ce que la personne a
// en main : une application d'authentification (Aegis, 2FAS, Google
// Authenticator, celle du gestionnaire de mots de passe…). Aucun service
// tiers : le code se calcule ici et sur le téléphone, à partir d'un secret
// partagé une fois par QR code.
//
//   · le secret est chiffré en base (lib/crypto.js) ;
//   · un code déjà accepté ne sert pas deux fois (`totp_pas`) ;
//   · on tolère un pas de 30 s d'écart d'horloge, de part et d'autre ;
//   · dix codes de secours, à usage unique, rangés par empreinte : le hub
//     ne peut pas les relire, seulement les reconnaître.
// ============================================================
'use strict';
const crypto = require('crypto');

const PAS = 30, CHIFFRES = 6, FENETRE = 1, NB_SECOURS = 10;
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32(buf) {
    let bits = 0, val = 0, out = '';
    for (const o of buf) {
        val = (val << 8) | o; bits += 8;
        while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; }
    }
    if (bits > 0) out += B32[(val << (5 - bits)) & 31];
    return out;
}
function deBase32(s) {
    const t = String(s || '').toUpperCase().replace(/[\s=-]/g, '');
    let bits = 0, val = 0;
    const out = [];
    for (const c of t) {
        const i = B32.indexOf(c);
        if (i < 0) throw new Error('secret base32 invalide');
        val = (val << 5) | i; bits += 5;
        if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; }
    }
    return Buffer.from(out);
}

const secretNeuf = () => base32(crypto.randomBytes(20));   // 160 bits, la taille de SHA-1

/** Le code d'un pas donné (HOTP, RFC 4226). */
function codePas(secret, pas) {
    const msg = Buffer.alloc(8);
    msg.writeBigUInt64BE(BigInt(pas));
    const h = crypto.createHmac('sha1', deBase32(secret)).update(msg).digest();
    const d = h[h.length - 1] & 0xf;
    const n = ((h[d] & 0x7f) << 24) | (h[d + 1] << 16) | (h[d + 2] << 8) | h[d + 3];
    return String(n % 10 ** CHIFFRES).padStart(CHIFFRES, '0');
}
const pasDe = (ms = Date.now()) => Math.floor(ms / 1000 / PAS);
const code = (secret, ms = Date.now()) => codePas(secret, pasDe(ms));

/**
 * Le pas accepté, ou null. `dernier` : le dernier pas déjà utilisé — un code
 * vu une fois (ou plus ancien) est refusé, même encore valable.
 */
function verifier(secret, saisi, { ms = Date.now(), dernier = null } = {}) {
    const c = String(saisi || '').replace(/\s/g, '');
    if (!/^\d{6}$/.test(c) || !secret) return null;
    const p = pasDe(ms);
    for (let d = -FENETRE; d <= FENETRE; d++) {
        const essai = p + d;
        if (dernier != null && essai <= Number(dernier)) continue;
        const attendu = codePas(secret, essai);
        if (crypto.timingSafeEqual(Buffer.from(attendu), Buffer.from(c))) return essai;
    }
    return null;
}

/** L'adresse que lit l'application d'authentification (QR code). */
function uri(secret, compte, emetteur = 'Inko') {
    const e = encodeURIComponent(emetteur), c = encodeURIComponent(compte);
    return `otpauth://totp/${e}:${c}?secret=${secret}&issuer=${e}&algorithm=SHA1&digits=${CHIFFRES}&period=${PAS}`;
}

// ── Codes de secours ──
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';   // sans 0/o, 1/l/i
const normaliser = (c) => String(c || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const empreinte = (c) => crypto.createHash('sha256').update('inko-secours:' + normaliser(c)).digest('hex');
function codesSecours(n = NB_SECOURS) {
    const codes = [];
    for (let i = 0; i < n; i++) {
        // crypto.randomInt tire sans biais (pas de modulo sur un octet).
        const s = Array.from({ length: 10 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');
        codes.push(`${s.slice(0, 5)}-${s.slice(5)}`);
    }
    return { codes, empreintes: codes.map(empreinte) };
}
/** Rend la liste d'empreintes sans celle utilisée, ou null si le code n'en est pas un. */
function utiliserSecours(empreintes, saisi) {
    const n = normaliser(saisi);
    if (n.length !== 10) return null;
    const e = empreinte(n);
    const l = Array.isArray(empreintes) ? empreintes : [];
    const i = l.findIndex((x) => typeof x === 'string' && x.length === e.length && crypto.timingSafeEqual(Buffer.from(x), Buffer.from(e)));
    return i < 0 ? null : l.filter((_, k) => k !== i);
}

module.exports = { base32, deBase32, secretNeuf, codePas, code, pasDe, verifier, uri, codesSecours, utiliserSecours, empreinte, PAS, NB_SECOURS };
