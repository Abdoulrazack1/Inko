// lib/opds-flux.js — un rayon du catalogue, écrit pour une liseuse (INT-01)
// ------------------------------------------------------------
// Le même rayon se dit de deux façons :
//   · OPDS 1.2, un flux Atom, que lisent KOReader, Panels, Moon+, Librera… ;
//   · OPDS 2.0, du JSON, pour les lecteurs plus récents (Thorium, Cantook).
// `lib/opds-catalogue.js` décide de ce que contient un rayon ; ici, on ne
// fait que l'écrire. Fonctions pures : aucune base, aucune source.
//
// Les planches se lisent au fil de l'eau grâce à l'extension « Page Streaming »
// (http://vaemendis.net/opds-pse) : la liseuse demande la page 0, puis la 1…
//
// Un rayon : { id, titre, chemin, requete, maj, parent, total, page, parPage,
//              facettes: [{ titre, choix: [{ titre, requete, actif, nombre }] }], entrees }
// Une entrée est un dossier { dossier: chemin, requete, titre, resume, image, rel, nombre }
// ou une lecture { id, titre, auteur, langue, resume, maj, paru, image, serie, numero,
//                  pages, fichiers: [{ chemin, requete, type, taille }],
//                  planches: { chemin, requete, nombre, lue, lueLe }, suite: chemin }.
'use strict';

const ATOM = 'application/atom+xml;profile=opds-catalog;kind=';
const JSON2 = 'application/opds+json';
const ACQUISITION = 'http://opds-spec.org/acquisition';

const xml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]))
    // eslint-disable-next-line no-control-regex -- interdits dans un XML : une seule rendrait le rayon illisible
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const iso = (d) => { const t = d ? new Date(d) : new Date(0); return Number.isNaN(t.getTime()) ? new Date(0).toISOString() : t.toISOString(); };

/** Une adresse du catalogue. Les valeurs vides de `requete` sont omises. */
function lien(base, chemin, requete) {
    const q = new URLSearchParams(Object.entries(requete || {}).filter(([, v]) => v != null && v !== '').map(([k, v]) => [k, String(v)])).toString();
    return base + chemin + (q ? '?' + q : '');
}
const pages = (r) => (r.total != null && r.parPage ? Math.max(1, Math.ceil(r.total / r.parPage)) : 1);
/** Les pages voisines : [rel, numéro]. */
function voisines(r, precedent) {
    const n = pages(r), p = r.page || 1;
    if (n < 2) return [];
    return [['first', 1], ...(p > 1 ? [[precedent, p - 1]] : []), ...(p < n ? [['next', p + 1]] : []), ['last', n]];
}
const estLecture = (e) => !e.dossier;

// ── OPDS 1.2 ──

function entreeAtom(e, base, maj) {
    const L = [];
    if (e.dossier) {
        L.push(`<link rel="${xml(e.rel || 'subsection')}" href="${xml(lien(base, e.dossier, e.requete))}" type="${ATOM}${e.lectures ? 'acquisition' : 'navigation'}"/>`);
    } else {
        for (const f of e.fichiers || []) L.push(`<link rel="${ACQUISITION}" href="${xml(lien(base, f.chemin, f.requete))}" type="${xml(f.type)}"${f.taille ? ` length="${Number(f.taille)}"` : ''}/>`);
        if (e.planches) {
            const p = e.planches, adresse = lien(base, p.chemin, p.requete);
            L.push(`<link rel="http://vaemendis.net/opds-pse/stream" type="image/jpeg" href="${xml(adresse + (adresse.includes('?') ? '&' : '?') + 'page={pageNumber}&largeur={maxWidth}')}" pse:count="${Number(p.nombre)}"${p.lue ? ` pse:lastRead="${Number(p.lue)}"` : ''}${p.lue && p.lueLe ? ` pse:lastReadDate="${iso(p.lueLe)}"` : ''}/>`);
        }
        if (e.suite) L.push(`<link rel="related" href="${xml(lien(base, e.suite))}" type="${ATOM}navigation"/>`);
    }
    if (e.image) for (const rel of ['http://opds-spec.org/image', 'http://opds-spec.org/image/thumbnail']) L.push(`<link rel="${rel}" href="${xml(lien(base, e.image))}"${e.imageType ? ` type="${xml(e.imageType)}"` : ''}/>`);
    return `  <entry>
    <id>${xml(e.id)}</id>
    <title>${xml(e.titre)}</title>
    <updated>${iso(e.maj || maj)}</updated>${e.auteur ? `
    <author><name>${xml(e.auteur)}</name></author>` : ''}${e.langue ? `
    <dc:language>${xml(e.langue)}</dc:language>` : ''}${e.paru ? `
    <dc:issued>${iso(e.paru).slice(0, 10)}</dc:issued>` : ''}${e.format ? `
    <dc:format>${xml(e.format)}</dc:format>` : ''}${e.resume ? `
    <content type="text">${xml(e.resume)}</content>` : ''}
    ${L.join('\n    ')}
  </entry>`;
}

function atom(r, base) {
    const genre = r.entrees.some(estLecture) ? 'acquisition' : 'navigation';
    const ici = (requete) => xml(lien(base, r.chemin, { ...r.requete, ...requete }));
    const p = r.page > 1 ? r.page : null;
    const liens = [
        `<link rel="self" href="${ici({ page: p })}" type="${ATOM}${genre}"/>`,
        `<link rel="start" href="${base}/" type="${ATOM}navigation"/>`,
        `<link rel="search" href="${base}/recherche.xml" type="application/opensearchdescription+xml"/>`,
        ...(r.parent ? [`<link rel="up" href="${xml(lien(base, r.parent.chemin))}" title="${xml(r.parent.titre)}" type="${ATOM}navigation"/>`] : []),
        ...voisines(r, 'previous').map(([rel, n]) => `<link rel="${rel}" href="${ici({ page: n > 1 ? n : null })}" type="${ATOM}${genre}"/>`),
        ...(r.facettes || []).flatMap((f) => f.choix.map((c) => `<link rel="http://opds-spec.org/facet" href="${ici({ ...c.requete, page: null })}" title="${xml(c.titre)}" opds:facetGroup="${xml(f.titre)}"${c.actif ? ' opds:activeFacet="true"' : ''}${c.nombre != null ? ` thr:count="${Number(c.nombre)}"` : ''} type="${ATOM}${genre}"/>`)),
    ];
    return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/terms/" xmlns:opds="http://opds-spec.org/2010/catalog" xmlns:thr="http://purl.org/syndication/thread/1.0" xmlns:opensearch="http://a9.com/-/spec/opensearch/1.1/" xmlns:pse="http://vaemendis.net/opds-pse/ns">
  <id>${xml(r.id)}</id>
  <title>${xml(r.titre)}</title>
  <updated>${iso(r.maj)}</updated>
  <author><name>Inko</name></author>
  ${liens.join('\n  ')}${r.total != null && r.parPage ? `
  <opensearch:totalResults>${Number(r.total)}</opensearch:totalResults>
  <opensearch:itemsPerPage>${Number(r.parPage)}</opensearch:itemsPerPage>
  <opensearch:startIndex>${((r.page || 1) - 1) * r.parPage + 1}</opensearch:startIndex>` : ''}
${r.entrees.map((e) => entreeAtom(e, base, r.maj)).join('\n')}
</feed>
`;
}

// ── OPDS 2.0 ── Les rayons sont sous « /v2 », les fichiers restent où ils sont.

/** Retire ce qui est vide : la norme demande de ne pas écrire de valeur blanche. */
const garni = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && v !== '' && !(Array.isArray(v) && !v.length)));

function publication(e, base) {
    return garni({
        metadata: garni({
            '@type': 'http://schema.org/Book', title: e.titre, identifier: e.id, author: e.auteur, language: e.langue,
            modified: e.maj && iso(e.maj), published: e.paru && iso(e.paru).slice(0, 10), description: e.resume, numberOfPages: e.pages,
            belongsTo: e.serie ? { series: garni({ name: e.serie, position: Number.isFinite(e.numero) ? e.numero : null }) } : null,
        }),
        links: [
            ...(e.fichiers || []).map((f) => garni({ rel: 'http://opds-spec.org/acquisition/open-access', href: lien(base, f.chemin, f.requete), type: f.type, size: f.taille || null })),
            ...(e.planches ? [{ rel: 'http://opds-spec.org/acquisition/open-access', href: lien(base, e.planches.manifeste, e.planches.requete), type: 'application/divina+json' }] : []),
            ...(e.suite ? [{ rel: 'related', href: lien(base + '/v2', e.suite), type: JSON2 }] : []),
        ],
        images: e.image ? [{ href: lien(base, e.image), type: e.imageType || 'image/jpeg' }] : null,
    });
}

function json(r, base) {
    const v2 = base + '/v2';
    const ici = (requete) => lien(v2, r.chemin, { ...r.requete, ...requete });
    const dossiers = r.entrees.filter((e) => e.dossier), lectures = r.entrees.filter(estLecture);
    return {
        metadata: garni({ title: r.titre, modified: iso(r.maj), numberOfItems: r.parPage ? r.total : null, itemsPerPage: r.parPage, currentPage: r.parPage ? r.page || 1 : null }),
        links: [
            { rel: 'self', href: ici({ page: r.page > 1 ? r.page : null }), type: JSON2 },
            { rel: 'start', href: v2, type: JSON2 },
            { rel: 'search', href: v2 + '/rayon/recherche{?query}', type: JSON2, templated: true },
            ...(r.parent ? [{ rel: 'up', href: lien(v2, r.parent.chemin), type: JSON2, title: r.parent.titre }] : []),
            ...voisines(r, 'previous').map(([rel, n]) => ({ rel, href: ici({ page: n > 1 ? n : null }), type: JSON2 })),
        ],
        ...(r.facettes && r.facettes.length ? { facets: r.facettes.map((f) => ({
            metadata: { title: f.titre },
            links: f.choix.map((c) => garni({ title: c.titre, href: ici({ ...c.requete, page: null }), type: JSON2, rel: c.actif ? 'self' : null, properties: c.nombre != null ? { numberOfItems: c.nombre } : null })),
        })) } : {}),
        // La norme veut au moins une des deux listes, même vide.
        ...(dossiers.length || !lectures.length ? { navigation: dossiers.map((e) => garni({ title: e.titre, href: lien(v2, e.dossier, e.requete), type: JSON2, rel: e.rel || 'subsection', properties: e.nombre != null ? { numberOfItems: e.nombre } : null })) } : {}),
        ...(lectures.length ? { publications: lectures.map((e) => publication(e, base)) } : {}),
    };
}

/** Le manifeste d'un chapitre en planches (Readium « Divina »), pour la lecture au fil de l'eau en 2.0. */
function manifeste(e, base) {
    const p = e.planches;
    return {
        '@context': 'https://readium.org/webpub-manifest/context.jsonld',
        metadata: { ...publication(e, base).metadata, conformsTo: 'https://readium.org/webpub-manifest/profiles/divina' },
        links: [{ rel: 'self', href: lien(base, p.manifeste, p.requete), type: 'application/divina+json' }],
        readingOrder: Array.from({ length: p.nombre }, (_, i) => ({ href: lien(base, p.chemin, { ...p.requete, page: i }), type: 'image/jpeg' })),
        ...(e.image ? { resources: [{ rel: 'cover', href: lien(base, e.image), type: 'image/jpeg' }] } : {}),
    };
}

/** Dit à la liseuse comment chercher (OpenSearch), pour OPDS 1.2. */
const recherche = (base) => `<?xml version="1.0" encoding="UTF-8"?>
<OpenSearchDescription xmlns="http://a9.com/-/spec/opensearch/1.1/">
  <ShortName>Inko</ShortName>
  <Description>Chercher dans ta bibliothèque et tes fichiers</Description>
  <InputEncoding>UTF-8</InputEncoding>
  <OutputEncoding>UTF-8</OutputEncoding>
  <Url type="${ATOM}acquisition" template="${base}/rayon/recherche?query={searchTerms}"/>
</OpenSearchDescription>
`;

module.exports = { atom, json, manifeste, recherche, lien, xml, iso, ATOM, JSON2 };
