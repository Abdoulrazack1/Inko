// Un flux OPDS 2.0 (https://specs.opds.io/opds-2.0), rendu sous la même forme
// qu'un flux 1.x : opds.js ne voit pas la différence.
//
// Du JSON écrit par un site inconnu : chaque champ peut manquer, ou ne pas être
// du type attendu. Ce qui ne se lit pas est laissé de côté.
'use strict';

const liste = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);
const objet = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
/** Un texte, ou un texte par langue : { "fr": "…", "en": "…" }. */
const mot = (v) => (typeof v === 'string' ? v : String(objet(v).fr || objet(v).en || Object.values(objet(v)).find((x) => typeof x === 'string') || ''));
const nom = (v) => (typeof v === 'string' ? v : mot(objet(v).name));

function lireFlux2(texte, adresse, { fichiersDe, propre }) {
    let d;
    try { d = JSON.parse(texte); } catch (e) { return null; }
    if (!Array.isArray(d.publications) && !Array.isArray(d.navigation) && !Array.isArray(d.groups)) return null;
    const lien = (href) => { try { const u = new URL(href, adresse); return /^https?:$/.test(u.protocol) ? u.href : null; } catch (e) { return null; } };
    // Un lien peut porter plusieurs rôles : un par ligne, c'est plus simple à chercher.
    const liens = (v) => liste(v).map(objet).filter((l) => typeof l.href === 'string').flatMap((l) => liste(l.rel || '').map((rel) => ({
        rel: String(rel), type: String(l.type || ''), titre: mot(l.title), taille: objet(l.properties).size || l.size, brut: l.href, largeur: +l.width || 0,
        url: lien(l.href.replace(/\{[^{}]*\}/g, '')),
    }))).filter((l) => l.url);

    const duFlux = liens(d.links), groupes = liste(d.groups).map(objet);
    const livres = [...liste(d.publications), ...groupes.flatMap((g) => liste(g.publications))].map((p) => {
        const m = objet(objet(p).metadata), titre = propre(mot(m.title)), fichiers = fichiersDe(liens(objet(p).links));
        if (!titre || !fichiers.length) return null;
        const images = liens(liste(objet(p).images).map((i) => ({ ...objet(i), rel: 'image' }))).sort((a, b) => a.largeur - b.largeur);
        return {
            lien: fichiers[0].url, fichiers, titre: titre.slice(0, 250),
            image: (images.find((i) => i.largeur >= 400) || images.at(-1) || { url: null }).url,
            auteurs: liste(m.author).map((a) => propre(nom(a))).filter(Boolean).slice(0, 4),
            resume: propre(require('cheerio').load(mot(m.description)).text()).slice(0, 4000),
            sujets: liste(m.subject).map((x) => propre(nom(x))).filter(Boolean).slice(0, 10),
            langues: liste(m.language).map((x) => String(x).slice(0, 2).toLowerCase()).filter((x) => /^[a-z]{2}$/.test(x)),
            annee: +(/\d{4}/.exec(String(m.published || '')) || [])[0] || null,
        };
    }).filter(Boolean);
    const rayons = [...liens(d.navigation), ...groupes.flatMap((g) => [
        ...liens(g.navigation), ...liens(g.links).filter((l) => l.rel === 'self').map((l) => ({ ...l, titre: mot(objet(g.metadata).title) })),
    ])].filter((l) => l.titre).map((l) => ({ nom: propre(l.titre).slice(0, 80), url: l.url, rel: l.rel }));
    const rel = (motif) => ([...duFlux, ...rayons].find((l) => motif.test(l.rel)) || { url: null }).url;
    return {
        livres, rayons, suivant: rel(/^next$/), total: +objet(d.metadata).numberOfItems || 0,
        recherche: duFlux.find((l) => l.rel === 'search') || null, adresse,
        nouveautes: rel(/opds-spec\.org\/sort\/new$/), populaires: rel(/opds-spec\.org\/(sort\/popular|featured)$/),
    };
}

module.exports = { lireFlux2 };
