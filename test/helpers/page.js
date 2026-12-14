// test/helpers/page.js — ouvre une vraie page d'Inko dans jsdom, avec TOUS ses
// scripts, face à un serveur simulé (TST-01).
//
// `dom.js` charge un module seul. Ici on charge la page comme le navigateur le
// fait : le HTML, puis chaque <script src> dans l'ordre. Un test écrit avec ce
// fichier clique sur le bouton et regarde ce qui se passe ; il ne lit jamais
// le code source.
'use strict';
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');

const ROOT = path.join(__dirname, '..', '..', 'web');

/**
 * @param {string} nom  ex. 'bibliotheque.html'
 * @param {{ routes?: Record<string, any>, local?: Record<string, any>, requete?: string }} options
 *   routes : 'GET /me/favorites' → valeur rendue, ou fonction (corps, chemin) => valeur.
 *            Une fonction peut rendre { statut, corps } ; une exception = réseau coupé.
 *            Une route non prévue répond 404.
 */
async function ouvrirPage(nom, { routes = {}, local = {}, requete = '' } = {}) {
    const html = fs.readFileSync(path.join(ROOT, nom), 'utf8');
    const dom = new JSDOM(html, {
        url: `http://localhost:8088/${nom}${requete}`, pretendToBeVisual: true, runScripts: 'outside-only',
        virtualConsole: new VirtualConsole(),   // les traces attendues (404…) ne polluent pas le rapport
    });
    const w = dom.window;
    const appels = [];
    const journal = { appels, routes };
    w.fetch = async (url, opts = {}) => {
        const chemin = String(url).replace(/^https?:\/\/[^/]+/, '').replace(/^\/api/, '');
        const methode = opts.method || 'GET';
        const corps = opts.body ? JSON.parse(opts.body) : undefined;
        appels.push({ methode, chemin, corps });
        const cle = Object.keys(routes).find((k) => k === `${methode} ${chemin}`)
            || Object.keys(routes).find((k) => k.endsWith('*') && `${methode} ${chemin}`.startsWith(k.slice(0, -1)))
            || (routes['*'] ? '*' : null);
        let statut = 404, data = { error: 'inconnu' };
        if (cle) {
            const r = typeof routes[cle] === 'function' ? await routes[cle](corps, chemin) : routes[cle];
            if (r && r.statut) { statut = r.statut; data = r.corps || { error: 'erreur' }; } else { statut = 200; data = r; }
        }
        return new w.Response(statut, data);
    };
    w.Response = function (statut, data) {
        return { ok: statut >= 200 && statut < 300, status: statut, headers: { get: (h) => (/content-type/i.test(h) ? 'application/json' : null) },
            json: async () => JSON.parse(JSON.stringify(data)), text: async () => JSON.stringify(data) };
    };
    w.matchMedia = (q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
    w.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
    w.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
    w.scrollTo = () => {};
    w.Element.prototype.scrollIntoView = () => {};
    w.Element.prototype.scrollTo = () => {};
    w.localStorage.setItem('mh_eula_v2', JSON.stringify({ acceptedAt: Date.now(), version: 1 }));
    for (const [k, v] of Object.entries(local)) w.localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));

    // Un module demandé plus tard (MH.charger) est une balise <script> ajoutée :
    // jsdom ne l'exécute pas dans ce mode, on le fait à sa place.
    const ajouter = w.Node.prototype.appendChild;
    w.Node.prototype.appendChild = function (n) {
        const r = ajouter.call(this, n);
        const src = n.tagName === 'SCRIPT' && n.getAttribute('src');
        if (src && /^assets\//.test(src)) setTimeout(() => { w.eval(fs.readFileSync(path.join(ROOT, src.split('?')[0]), 'utf8')); n.dispatchEvent(new w.Event('load')); }, 0);
        return r;
    };

    for (const s of [...w.document.querySelectorAll('script[src]')]) {
        const f = path.join(ROOT, s.getAttribute('src').split('?')[0]);
        w.eval(fs.readFileSync(f, 'utf8'));
    }
    // Les pages se branchent sur DOMContentLoaded : on attend qu'il soit passé.
    if (w.document.readyState !== 'complete') await new Promise((r) => w.addEventListener('load', r, { once: true }));
    await new Promise((r) => setTimeout(r, 0));

    const $ = (sel) => w.document.querySelector(sel);
    /** Attend qu'une condition devienne vraie ; échoue avec un message clair. */
    const attendre = async (f, quoi, ms = 3000) => {
        const fin = Date.now() + ms;
        for (;;) {
            let r; try { r = f(); } catch (e) { r = false; }
            if (r) return r;
            if (Date.now() > fin) throw new Error('attendu en vain : ' + quoi);
            await new Promise((x) => setTimeout(x, 10));
        }
    };
    const texte = (sel) => ($(sel)?.textContent || '').replace(/\s+/g, ' ').trim();
    return { w, $, attendre, texte, ...journal, fermer: () => w.close() };
}

module.exports = { ouvrirPage };
