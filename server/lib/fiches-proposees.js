// ============================================================
// lib/fiches-proposees.js — retrouver la fiche d'un livre importé (FMT-09)
// ------------------------------------------------------------
// Un fichier porte rarement son auteur, son résumé et sa couverture. AniList,
// MangaUpdates et Open Library les connaissent, sans compte ni clé. Le hub ne
// leur envoie que le titre, et seulement quand la personne appuie sur
// « Trouver la fiche ».
//
// Rien n'est appliqué ici : on rend des propositions, la personne choisit.
// C'est pourquoi un titre seulement ressemblant est admis, contrairement à
// lib/edition.js, où personne ne relit.
//
// Les demandes elles-mêmes sont dans web/assets/js/fiches-services.js : le
// téléphone sans PC pose les mêmes.
// ============================================================
'use strict';
const C = require('./suivi/commun');
const CP = require('./controle-parental');
const duSite = require('./du-site');
const BoundedCache = require('./bounded-cache');

const cache = new BoundedCache({ max: 300, ttl: 24 * 3600 * 1000 });
const { chercher: demander, ranger, brut, norme, SERVICES } = duSite('assets/js/fiches-services.js');

async function chercher(titre, { livre = false } = {}, requete = C.requete) {
    const cle = `${livre ? 'livre' : 'bd'} ${norme(titre)}`;
    const connu = cache.get(cle);
    if (connu) return connu;
    const reponse = await demander(titre, livre, requete);
    if (!reponse.muets.length) cache.set(cle, reponse);      // une panne se redemande
    return reponse;
}

const permise = (regle, f) => CP.oeuvrePermise(regle, { contentRating: f.adulte ? 'adult' : '', tags: f.genres || [] });
const muet = (res, texte) => res.status(502).json({ error: texte, code: 'FICHES_INDISPONIBLES' });

// GET /api/fiche/propositions?titre=…&livre=1 — { propositions, muets }
async function servir(req, res) {
    const titre = String(req.query.titre || '').trim().slice(0, 200);
    if (!norme(titre)) return res.status(400).json({ error: 'titre requis' });
    const r = await chercher(titre, { livre: req.query.livre === '1' });
    if (r.muets.length === Object.keys(SERVICES).length) return muet(res, 'Aucun des trois services ne répond pour le moment.');
    const regle = await CP.de(req.user.id);
    res.json({ propositions: r.propositions.filter((f) => permise(regle, f)), muets: r.muets });
}

// GET /api/fiche/propositions/detail?service=…&id=… — ce que la recherche ne disait pas (auteurs, résumé)
async function servirDetail(req, res) {
    const s = Object.hasOwn(SERVICES, String(req.query.service)) ? SERVICES[req.query.service] : null;
    if (!s || !s.detail) return res.status(400).json({ error: 'service inconnu' });
    try {
        const f = await s.detail(String(req.query.id || ''), C.requete);
        if (!f || !permise(await CP.de(req.user.id), f)) return res.status(404).json({ error: 'Fiche introuvable' });
        res.json({ fiche: f });
    } catch (e) { muet(res, `${s.nom} ne répond pas pour le moment.`); }
}

module.exports = { chercher, ranger, brut, servir, servirDetail, SERVICES, _cache: cache };
