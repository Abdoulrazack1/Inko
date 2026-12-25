// ============================================================
// opds-lecture.controller.js — INT-01 : lire sa bibliothèque sur une liseuse
// ------------------------------------------------------------
// Une liseuse réglée sur `/api/opds` (OPDS 1.2) ou `/api/opds/v2` (OPDS 2.0)
// parcourt la bibliothèque, ouvre une série, et lit un chapitre :
//   · planche par planche (« Page Streaming » en 1.2, manifeste Divina en 2.0) ;
//   · en entier, dans un CBZ fabriqué au fil du téléchargement ;
//   · pour un roman, dans un EPUB.
//
// L'identification est celle de opds.controller.js : un jeton à part, qui
// n'ouvre que ces routes. Les limites du compte (profil enfant, sources
// permises) s'appliquent comme dans l'application (lib/opds-catalogue.js).
// ============================================================
'use strict';
const Image = require('./image.controller');
const Manga = require('./manga.controller');
const C = require('../lib/opds-catalogue');
const F = require('../lib/opds-flux');
const progression = require('../lib/opds-progression');
const { zipVers } = require('../lib/zip-ecriture');
const { epubDeTexte } = require('../lib/epub-ecriture');
const { nomLisible } = require('./opds.controller');

const D_AVANCE = 3;   // planches demandées d'avance en fabriquant un CBZ
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif' };
const base = (req) => req.baseUrl + '/opds';   // /api ou /api/v1 : la version que la liseuse a demandée
const estV2 = (req) => /^\/opds\/v2(\/|$)/.test(req.path);

/** Une liseuse montre le texte de l'erreur, quand elle montre quelque chose : une phrase, pas du JSON. */
const route = (fn) => async (req, res, next) => {
    try { await fn(req, res); }
    catch (e) {
        if (!e.opds) return next(e);
        if (res.headersSent) return res.destroy();
        res.status(e.status).set('Cache-Control', 'no-store').type('text/plain; charset=utf-8').send(e.message);
    }
};

function servir(req, res, rayon) {
    res.set('Cache-Control', 'private, no-store');
    if (estV2(req)) return res.type(F.JSON2).send(JSON.stringify(F.json(rayon, base(req))));
    const genre = rayon.entrees.some((e) => !e.dossier) ? 'acquisition' : 'navigation';
    res.type(`${F.ATOM}${genre}; charset=utf-8`).send(F.atom(rayon, base(req)));
}

const racine = route(async (req, res) => servir(req, res, await C.racine(req.user)));
const rayon = route(async (req, res) => {
    if (!Object.hasOwn(C.RAYONS, req.params.rayon)) throw new C.ErreurOpds(404, 'Ce rayon n’existe pas.');
    servir(req, res, await C.RAYONS[req.params.rayon](req.user, req.query));
});
const liste = route(async (req, res) => servir(req, res, await C.liste(req.user, req.params.id, req.query)));
const serie = route(async (req, res) => servir(req, res, await C.serie(req.user, req.params.source, req.params.id, req.query)));
const chapitre = route(async (req, res) => servir(req, res, await C.chapitre(req.user, req.params.source, req.params.serie, req.params.id)));
const descriptionRecherche = (req, res) => res.type('application/opensearchdescription+xml').send(F.recherche(base(req)));

const manifeste = route(async (req, res) => {
    const { source, serie: s, id } = req.params;
    const r = await C.chapitre(req.user, source, s, id);
    if (!r.entrees[0].planches) throw new C.ErreurOpds(404, 'Ce chapitre est un texte.');
    res.set('Cache-Control', 'private, no-store');
    res.type('application/divina+json').send(JSON.stringify(F.manifeste(r.entrees[0], base(req))));
});

/** Envoie la planche `n` (à partir de 0) d'un chapitre ; rend le nombre de planches. */
async function envoyerPlanche(req, res, { source, serie: s, id, n }) {
    await C.verifierSerie(req.user, source, s);
    let urls = await C.pagesDe(req.user, source, id);
    if (n < 0 || n >= urls.length) throw new C.ErreurOpds(404, 'Cette page n’existe pas.');
    let img = await Image.obtenir(urls[n]);
    if (!img) {
        // Certaines sources donnent des adresses qui expirent : une liste fraîche, une seule fois.
        urls = await C.pagesDe(req.user, source, id, { frais: true });
        img = urls[n] ? await Image.obtenir(urls[n]) : null;
    }
    if (!img) throw new C.ErreurOpds(502, 'La source ne donne pas cette page.');
    res.set('Cache-Control', 'private, max-age=86400').type(img.type).send(img.buf);
    return urls.length;
}

// GET /opds/page/… ?page=N — une planche, comptée à partir de 0 (OPDS-PSE)
const page = route(async (req, res) => {
    const { source, serie: s, id } = req.params, n = /^\d{1,5}$/.test(String(req.query.page)) ? Number(req.query.page) : -1;
    const total = await envoyerPlanche(req, res, { source, serie: s, id, n });
    if (!req.suivre || req.method !== 'GET') return;
    // Après la réponse : tourner la page ne doit rien attendre.
    const l = await C.lireChapitre(req.user, source, s, id).catch(() => null), numero = l && parseFloat(l.chapitre.chapter);
    if (l) progression.noter({ user: req.user, source: l.src.id, serie: s, chapitre: id, numero: Number.isFinite(numero) ? numero : null, page: n, total });
});

const attache = (res, type, titre, format) => {
    const nom = nomLisible(titre, format);
    res.set('Content-Type', type).set('Cache-Control', 'private, no-store')
        .set('Content-Disposition', `attachment; filename="${nom.normalize('NFD').replace(/[^\x20-\x7e]+/g, '').replace(/["\\]/g, '')}"; filename*=UTF-8''${encodeURIComponent(nom).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())}`);
};

/** La fiche qu'un lecteur de BD cherche dans un CBZ. */
const comicInfo = ({ serie: s, chapitre: c, src }, nb) => `<?xml version="1.0" encoding="utf-8"?>
<ComicInfo xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <Title>${F.xml(c.title || C.nomChapitre(src, c))}</Title>
  <Series>${F.xml(s.titre)}</Series>${Number.isFinite(parseFloat(c.chapter)) ? `
  <Number>${parseFloat(c.chapter)}</Number>` : ''}${/^\d+$/.test(String(c.volume || '')) ? `
  <Volume>${c.volume}</Volume>` : ''}${s.auteur ? `
  <Writer>${F.xml(s.auteur)}</Writer>` : ''}${c.lang ? `
  <LanguageISO>${F.xml(c.lang)}</LanguageISO>` : ''}
  <PageCount>${nb}</PageCount>
</ComicInfo>
`;

const cbz = route(async (req, res) => {
    const { source, serie: s, id } = req.params;
    const l = await C.lireChapitre(req.user, source, s, id);
    const urls = await C.pagesDe(req.user, source, id);
    const prendre = async (i) => {
        const img = await Image.obtenir(urls[i]);
        if (img) return img;
        const frais = await C.pagesDe(req.user, source, id, { frais: true });
        return (frais[i] && await Image.obtenir(frais[i])) || null;
    };
    // La première planche avant le premier octet : une source muette doit
    // donner une erreur, pas une archive vide.
    const file = [prendre(0)];
    if (!await file[0]) throw new C.ErreurOpds(502, 'La source ne donne pas les pages de ce chapitre.');
    attache(res, C.MIME.cbz, `${l.serie.titre} · ${C.nomChapitre(l.src, l.chapitre)}`, 'cbz');
    if (req.method === 'HEAD') return res.end();
    const zip = zipVers(res), chiffres = Math.max(3, String(urls.length).length);
    try {
        for (let i = 0; i < urls.length; i++) {
            for (let j = file.length; j < Math.min(urls.length, i + 1 + D_AVANCE); j++) { file[j] = prendre(j); file[j].catch(() => {}); }
            const img = await file[i];
            file[i] = null;
            if (!img) throw new Error(`planche ${i + 1} introuvable`);
            await zip.ajouter(`${String(i + 1).padStart(chiffres, '0')}.${EXT[img.type] || 'jpg'}`, img.buf);
        }
        await zip.ajouter('ComicInfo.xml', comicInfo(l, urls.length), { comprimer: true });
        await zip.finir();
    } catch (e) {
        // L'archive est déjà partie : couper la connexion est la seule façon de
        // dire à la liseuse que son fichier est incomplet.
        if (!res.destroyed) console.warn('[opds] CBZ interrompu :', e.message);
        res.destroy();
    }
});

const epub = route(async (req, res) => {
    const { source, serie: s, id } = req.params;
    const l = await C.lireChapitre(req.user, source, s, id), o = await C.origine(req.user, l.src, id);
    if (!C.estTexte(o.src)) throw new C.ErreurOpds(404, 'Ce chapitre est fait de planches.');
    let texte;
    try { texte = await Manga.texteDe(o.src, o.id); } catch (e) { throw new C.ErreurOpds(502, 'La source ne donne pas le texte de ce chapitre.'); }
    const adresse = await C.couvertureDe(req.user, source, s).catch(() => null);
    const titre = `${l.serie.titre} · ${C.nomChapitre(l.src, l.chapitre)}`;
    const octets = await epubDeTexte({
        id: `urn:inko:chapitre:${o.src.id}:${o.id}`, titre, serie: l.serie.titre, numero: l.chapitre.chapter, auteur: l.serie.auteur,
        langue: l.chapitre.lang || (l.src.lang !== 'multi' ? l.src.lang : 'fr'), html: texte && texte.content,
        couverture: adresse ? await Image.obtenir(adresse) : null, obtenirImage: (u) => Image.obtenir(u),
    }).catch(() => { throw new C.ErreurOpds(502, 'Le texte de ce chapitre est vide.'); });
    attache(res, C.MIME.epub, titre, 'epub');
    res.send(octets);
});

async function envoyerCouverture(req, res, source, s) {
    const adresse = await C.couvertureDe(req.user, source, s);
    const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(adresse || '');
    const img = m ? { type: m[1], buf: Buffer.from(m[2], 'base64') } : adresse ? await Image.obtenir(adresse) : null;
    if (!img) return res.status(404).end();
    res.set('Cache-Control', 'private, max-age=86400').type(img.type).send(img.buf);
}
const couverture = route((req, res) => envoyerCouverture(req, res, req.params.source, req.params.serie));

module.exports = { envoyerPlanche, envoyerCouverture, racine, rayon, liste, serie, chapitre, descriptionRecherche, manifeste, page, cbz, epub, couverture };
