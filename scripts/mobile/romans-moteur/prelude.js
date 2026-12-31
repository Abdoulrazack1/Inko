// Ce que le code du PC trouve dans Node, pour un fil de WebView (M46).
// Lu avant tout le reste du paquet : cheerio s'en sert dès son chargement.
'use strict';

// compat.js complète un vieux WebView ; il parle à `window`, qu'un fil n'a pas.
self.window = self;
require('../../../web/assets/js/compat.js');
delete self.window;

self.process = { env: {} };
if (!self.structuredClone) self.structuredClone = (x) => JSON.parse(JSON.stringify(x));

const texte = (o) => { let s = ''; for (let i = 0; i < o.length; i += 8192) s += String.fromCharCode.apply(null, o.subarray(i, i + 8192)); return s; };
const binaire = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));

/** Le peu de `Buffer` dont se servent l'adaptateur et les extensions. */
class Buffer extends Uint8Array {
    static from(x, encodage) {
        let o = x;
        if (typeof x === 'string') {
            const e = String(encodage || 'utf8').toLowerCase();
            if (e === 'base64' || e === 'base64url') o = binaire(atob(x.replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/]/g, '')));
            else if (e === 'hex') o = (x.match(/../g) || []).map((h) => parseInt(h, 16));
            else o = e === 'latin1' || e === 'binary' ? binaire(x) : new TextEncoder().encode(x);
        }
        const v = o instanceof ArrayBuffer ? new Uint8Array(o) : o, b = new Buffer(v.length);
        b.set(v);
        return b;
    }
    static isBuffer(x) { return x instanceof Buffer; }
    static concat(l) { const b = new Buffer(l.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of l) { b.set(x, i); i += x.length; } return b; }
    toString(encodage) {
        const e = String(encodage || 'utf8').toLowerCase();
        if (e === 'hex') return Array.from(this, (o) => (o < 16 ? '0' : '') + o.toString(16)).join('');
        if (e === 'latin1' || e === 'binary') return texte(this);
        if (e === 'base64') return btoa(texte(this));
        if (e === 'base64url') return btoa(texte(this)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        return new TextDecoder().decode(this);
    }
}
self.Buffer = Buffer;
