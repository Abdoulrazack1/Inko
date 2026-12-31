// Un catalogue de livres OPDS comme source (SRC-12) : Calibre-Web, COPS, ou une
// bibliothèque publique qui publie le sien. Format : https://specs.opds.io/opds-1.2
//
// Un flux OPDS n'est pas une base : il liste des livres, avec le lien de leur
// fichier. Le livre est donc rapporté une fois, gardé dans un cache, et lu
// chapitre par chapitre. Un livre sans EPUB n'a pas de chapitres : ses fichiers
// (PDF, CBZ, Kindle…) se téléchargent ou s'ajoutent à « Mes fichiers ».
// Les catalogues OPDS 2.0, en JSON, se lisent aussi (opds2.js).
//
// Un lien de flux peut contenir une clé (Kavita la met dans l'adresse) : les
// identifiants et les images d'Inko n'en portent que l'empreinte, et la
// correspondance reste dans un fichier du hub.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cheerio = require('cheerio');
const epub = require('../epub-lecture');

// Ce qu'Inko sait importer. Un type absent d'ici est ignoré : c'est le cas des
// livres verrouillés, qu'un catalogue annonce sous le type de leur verrou.
const TYPES = {
    'application/epub+zip': 'epub', 'application/pdf': 'pdf',
    'application/vnd.comicbook+zip': 'cbz', 'application/x-cbz': 'cbz',
    'application/x-mobipocket-ebook': 'mobi', 'application/vnd.amazon.ebook': 'azw3', 'application/vnd.amazon.mobi8-ebook': 'azw3', 'application/x-mobi8-ebook': 'azw3',
    'application/fb2': 'fb2', 'application/x-fictionbook+xml': 'fb2', 'text/fb2+xml': 'fb2',
    'audio/mp4': 'm4b', 'audio/x-m4b': 'm4b', 'audio/mpeg': 'mp3',
};
const typeNu = (t) => String(t || '').split(';')[0].trim().toLowerCase();
const EPUB = 'application/epub+zip', MAX_FLUX = 8 * 1024 * 1024, MAX_LIVRE = 120 * 1024 * 1024, MAX_FICHIER = 300 * 1024 * 1024;
const FRAIS = 10 * 60_000, PAGES_MAX = 60, MAX_INDEX = 5000, MAX_FICHIERS = 30, MAX_RAYONS = 28;
const empreinte = (x) => crypto.createHash('sha256').update(x).digest('hex').slice(0, 24);
const propre = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const entetes = (s) => (s.utilisateur ? { Authorization: 'Basic ' + Buffer.from(`${s.utilisateur}:${s.secret}`).toString('base64') } : {});

// ── Aller chercher ──────────────────────────────────────────
/** Un autre site que le serveur : adresses publiques seulement, et sans identifiants. */
async function ailleurs(c, adresse, max) {
    const { flux } = await require('../import-adresse').ouvrir(adresse).catch((e) => { throw c.erreur(e.expose ? e.message : 'Site injoignable.', 502); });
    const morceaux = []; let lu = 0;
    for await (const m of flux) {
        lu += m.length;
        if (lu > max) { flux.destroy(); throw c.erreur('Fichier trop volumineux.', 502); }
        morceaux.push(m);
    }
    return Buffer.concat(morceaux);
}
/**
 * Gallica ne rend ses livres qu'avec le filtre que portent ses propres rayons,
 * mais son modèle de recherche et ses liens « page suivante » l'oublient : la
 * réponse est alors vide, ou refusée. Vérifié sur le site le 25 décembre 2026.
 */
function completer(adresse) {
    const u = new URL(adresse);
    if (u.hostname !== 'gallica.bnf.fr') return u;
    u.protocol = 'https:';
    const q = u.searchParams.get('query');
    if (!q || !/\/opds$/.test(u.pathname)) return u;
    if (!/"epub/.test(q)) u.searchParams.set('query', `${q} and dc.formatspecific all "epub"`);
    if (!u.searchParams.has('filter')) u.searchParams.set('filter', 'provenance all "bnf.fr"');
    return u;
}
async function prendre(c, adresse, /** @type {any} */ { max = MAX_FLUX, accept = 'application/atom+xml, application/opds+json;q=0.9, application/xml;q=0.8, */*;q=0.5', delai } = {}) {
    let u = completer(adresse);
    const chez = new URL(c.serveur.url).origin;
    for (let saut = 0; saut < 5; saut++) {
        if (u.origin !== chez) return { octets: await ailleurs(c, u.href, max), adresse: u.href };
        const r = await c.demander(u.pathname + u.search, { type: 'arraybuffer', headers: { Accept: accept }, max, delai });
        if (r.status >= 300 && r.status < 400 && r.headers.location) { u = new URL(r.headers.location, u); continue; }
        return { octets: Buffer.from(c.exiger(r).data), adresse: u.href };
    }
    throw c.erreur('Trop de redirections.', 502);
}

/**
 * Les fichiers d'un livre, un par adresse ; le premier EPUB en tête, car c'est lui
 * qu'on lit. `liens` : { rel, type, titre, url, taille }.
 */
function fichiersDe(liens) {
    // « /buy », « /borrow », « /sample » et « /subscribe » ne donnent pas le livre.
    const bons = liens.filter((x) => /^(http:\/\/opds-spec\.org\/)?acquisition(\/open-access)?$|^download$/.test(x.rel) && Object.hasOwn(TYPES, typeNu(x.type)));
    const r = [...new Map(bons.map((x) => [x.url, { cle: empreinte(x.url), format: TYPES[typeNu(x.type)], url: x.url, titre: propre(x.titre).slice(0, 80), taille: +x.taille || 0 }])).values()];
    return r.sort((a, b) => +(b.format === 'epub') - +(a.format === 'epub')).slice(0, 12);
}

// ── Lire un flux ────────────────────────────────────────────
function lireFlux(octets, adresse) {
    const texte = octets.toString('utf8').replace(/^\uFEFF/, '');
    if (/^\s*\{/.test(texte)) return require('./opds2').lireFlux2(texte, adresse, { fichiersDe, propre });
    const $ = cheerio.load(texte, { xml: true });
    const nom = (n) => String(n.name || '').split(':').pop();
    const racine = $.root().children().toArray().find((n) => nom(n) === 'feed');
    if (!racine) return null;
    const enfants = (n, quoi) => $(n).children().toArray().filter((e) => nom(e) === quoi);
    const valeur = (n, quoi) => propre($(enfants(n, quoi)[0]).text());
    const lien = (href) => { try { const u = new URL(href, adresse); return /^https?:$/.test(u.protocol) ? u.href : null; } catch (e) { return null; } };
    const liens = (n) => enfants(n, 'link').map((l) => ({ rel: l.attribs.rel || '', type: l.attribs.type || '', titre: l.attribs.title || '', taille: l.attribs.length, brut: l.attribs.href || '', url: lien(l.attribs.href) })).filter((l) => l.url);
    const duFlux = liens(racine);
    const livres = [], rayons = [];
    for (const e of enfants(racine, 'entry')) {
        const l = liens(e);
        const fichiers = fichiersDe(l), [fichier] = fichiers;
        const flux = l.find((x) => /application\/atom\+xml/.test(x.type) && !/type=entry/.test(x.type) && !/^(alternate|self|related)$/.test(x.rel));
        const titre = valeur(e, 'title');
        if (fichier && titre) {
            const image = l.find((x) => x.rel === 'http://opds-spec.org/image') || l.find((x) => /opds-spec\.org\/(image\/)?thumbnail|stanza\/cover/.test(x.rel));
            const resume = enfants(e, 'summary')[0] || enfants(e, 'content')[0];
            livres.push({
                lien: fichier.url, fichiers, titre: titre.slice(0, 250), image: image ? image.url : null,
                auteurs: enfants(e, 'author').map((a) => valeur(a, 'name')).filter(Boolean).slice(0, 4),
                // Le résumé peut être du HTML, écrit tel quel ou échappé.
                resume: propre(resume ? cheerio.load($(resume).text()).text() : '').slice(0, 4000),
                sujets: enfants(e, 'category').map((x) => propre(x.attribs.label || x.attribs.term)).filter(Boolean).slice(0, 10),
                langues: enfants(e, 'language').map((x) => propre($(x).text()).slice(0, 2).toLowerCase()).filter((x) => /^[a-z]{2}$/.test(x)),
                annee: +(/\d{4}/.exec(valeur(e, 'issued') || '') || [])[0] || null,
            });
        } else if (flux && titre && !fichier) rayons.push({ nom: titre.slice(0, 80), url: flux.url, rel: flux.rel });
    }
    const rel = (motif) => (duFlux.find((l) => motif.test(l.rel) && /atom/.test(l.type)) || rayons.find((r) => motif.test(r.rel)) || {}).url || null;
    return {
        livres, rayons, suivant: (duFlux.find((l) => l.rel === 'next') || {}).url || null, total: +valeur(racine, 'totalResults') || 0,
        recherche: duFlux.find((l) => l.rel === 'search') || null, adresse,
        nouveautes: rel(/opds-spec\.org\/sort\/new$/), populaires: rel(/opds-spec\.org\/(sort\/popular|featured)$/),
    };
}
async function flux(c, adresse) {
    const r = await prendre(c, adresse);
    const f = lireFlux(r.octets, r.adresse);
    if (!f) throw c.erreur('Cette adresse ne mène pas à un catalogue OPDS.', 502);
    return f;
}

async function essayer(c) {
    const f = await flux(c, c.serveur.url);
    if (!f.livres.length && !f.rayons.length) throw c.erreur('Ce catalogue ne propose aucun livre à lire ou à télécharger.', 502);
    return { garde: { rayons: f.rayons.slice(0, MAX_RAYONS).map((r) => ({ cle: empreinte(r.url), nom: r.nom, url: r.url })) } };
}

// ── La correspondance empreinte → livre ─────────────────────
const index = new Map();   // serveur → Map(empreinte → { lien, image, fiche? })
const fichierIndex = (s) => path.join(require('../dossiers').dossierDonnees('reglages', 'INKO_REGLAGES_DIR'), `livres-${s.id}.json`);
function livresDe(s) {
    if (!index.has(s.id)) {
        let m = [];
        try { m = JSON.parse(fs.readFileSync(fichierIndex(s), 'utf8')); } catch (e) { /* premier usage */ }
        index.set(s.id, new Map(Array.isArray(m) ? m : []));
    }
    return index.get(s.id);
}
const aEcrire = new Map();
function garderIndex(s) {
    clearTimeout(aEcrire.get(s.id));
    const t = setTimeout(() => {
        aEcrire.delete(s.id);
        const m = livresDe(s);
        // Un livre ouvert reste ; ceux qu'on n'a fait que voir s'effacent, les plus anciens d'abord.
        for (const [cle, l] of m) { if (m.size <= MAX_INDEX) break; if (!l.ouvert) m.delete(cle); }
        try { fs.writeFileSync(fichierIndex(s) + '.tmp', JSON.stringify([...m]), { mode: 0o600 }); fs.renameSync(fichierIndex(s) + '.tmp', fichierIndex(s)); }
        catch (e) { console.warn(`[opds] ${s.id} : ${e.message}`); }
    }, 500);
    t.unref();
    aEcrire.set(s.id, t);
}

// ── Le fichier du livre ─────────────────────────────────────
// Avec les autres données d'Inko : le dossier temporaire du système est ouvert à tous ses comptes.
const dossierLivres = () => require('../dossiers').dossierDonnees('livres', 'INKO_LIVRES_DIR');
const enRoute = new Map(), ouverts = new Map();
/** Un livre noté avant les autres formats n'a que son lien, celui d'un EPUB. */
const fichiersNotes = (l) => l.fichiers || [{ cle: empreinte(l.lien), format: 'epub', url: l.lien, titre: '', taille: 0 }];
const aUnEpub = (l) => fichiersNotes(l)[0].format === 'epub';
async function livre(c, cle) {
    const cache = c.serveur.id + '-' + cle;
    if (ouverts.has(cache)) return ouverts.get(cache);
    const l = livresDe(c.serveur).get(cle);
    if (!l) throw c.erreur(`Livre introuvable sur ${c.serveur.nom}.`, 404);
    if (!aUnEpub(l)) throw c.erreur('Ce livre n’existe pas en EPUB : télécharge son fichier.', 404);
    const f = path.join(dossierLivres(), cache + '.epub');
    if (!fs.existsSync(f)) {
        if (!enRoute.has(cache)) {
            enRoute.set(cache, (async () => {
                const { octets } = await prendre(c, l.lien, { max: MAX_LIVRE, accept: EPUB, delai: 120_000 });
                if (octets.readUInt16BE(0) !== 0x504B) throw c.erreur(`${c.serveur.nom} n’a pas rendu de livre EPUB.`, 502);
                fs.mkdirSync(dossierLivres(), { recursive: true });
                fs.writeFileSync(f + '.tmp', octets);
                fs.renameSync(f + '.tmp', f);
                const autres = fs.readdirSync(dossierLivres()).filter((x) => x.endsWith('.epub')).map((x) => ({ x, t: fs.statSync(path.join(dossierLivres(), x)).mtimeMs })).sort((a, b) => b.t - a.t);
                for (const { x } of autres.slice(MAX_FICHIERS)) fs.rmSync(path.join(dossierLivres(), x), { force: true });
            })().finally(() => enRoute.delete(cache)));
        }
        await enRoute.get(cache);
    }
    let lu;
    try { lu = epub.ouvrir(f); } catch (e) { fs.rmSync(f, { force: true }); throw c.erreur(e.message + '.', 502); }
    if (ouverts.size >= 4) ouverts.delete(ouverts.keys().next().value);
    ouverts.set(cache, lu);
    return lu;
}
function oublier(s) {
    clearTimeout(aEcrire.get(s.id));
    index.delete(s.id);
    fs.rmSync(fichierIndex(s), { force: true });
    for (const k of ouverts.keys()) if (k.startsWith(s.id)) ouverts.delete(k);
    try { for (const f of fs.readdirSync(dossierLivres())) if (f.startsWith(s.id + '-')) fs.rmSync(path.join(dossierLivres(), f), { force: true }); } catch (e) { /* rien en cache */ }
}

/** Les images : une couverture du catalogue, ou une image prise dans le livre. */
async function image(c, chemin) {
    const u = new URL(chemin, 'http://x'), cle = u.searchParams.get('livre') || '', f = u.searchParams.get('f');
    const l = livresDe(c.serveur).get(cle);
    if (!l) throw c.erreur('image introuvable', 404);
    if (!f && l.image) return (await prendre(c, l.image, { max: 20 * 1024 * 1024, accept: 'image/*', delai: 60_000 })).octets;
    const lu = await livre(c, cle);
    const octets = (f || lu.fiche.couverture) && lu.image(f || lu.fiche.couverture);
    if (!octets) throw c.erreur('image introuvable', 404);
    return octets;
}

// ── La source ───────────────────────────────────────────────
function sources(c) {
    const { serveur: s } = c;
    let rayon = '', racine = null;
    const accueil = () => {
        if (!racine || racine.exp < Date.now()) { const p = flux(c, s.url); racine = { p, exp: Date.now() + FRAIS }; p.catch(() => { racine = null; }); }
        return racine.p;
    };
    const carte = (cle, l) => {
        const cover = l.image || l.ouvert ? c.image(`/couverture?livre=${cle}`) : null;
        return {
            id: c.idSerie(cle), title: l.titre, titleAlt: '', author: l.auteurs.join(', '), description: l.resume, status: 'completed', year: l.annee,
            demographic: null, tags: l.sujets, cover, coverLarge: cover, coverThumb: cover, langs: l.langues,
            contentRating: l.sujets.some((x) => /[ée]roti|pornogra/i.test(x)) ? 'erotica' : undefined,
        };
    };
    function noter(livres) {
        const m = livresDe(s);
        let neufs = false;
        const r = livres.map((l) => {
            const cle = empreinte(l.lien);
            const connu = m.get(cle);
            if (!connu) { m.set(cle, l); neufs = true; }
            else if (JSON.stringify(connu.fichiers) !== JSON.stringify(l.fichiers)) { connu.fichiers = l.fichiers; neufs = true; }
            return { cle, l };
        });
        if (neufs) garderIndex(s);
        return r;
    }

    /** Un rayon mène parfois à d'autres rayons : on descend jusqu'aux premiers livres. */
    async function premiersLivres(adresse) {
        const vus = new Set(), file = [adresse];
        for (let n = 0; n < 8 && file.length; n++) {
            const u = file.shift();
            if (vus.has(u)) continue;
            vus.add(u);
            const f = u === s.url ? await accueil() : await flux(c, u).catch((e) => { if (u === adresse) throw e; return null; });
            if (!f) continue;
            if (f.livres.length) return u;
            file.unshift(...[f.populaires, f.nouveautes].filter(Boolean), ...f.rayons.slice(0, 4).map((r) => r.url));
        }
        return null;
    }

    // Un catalogue pagine à sa taille, Inko demande des tranches fixes.
    const listes = new Map();
    function tranche(depart, /** @type {any} */ { limit, offset, adult } = {}, garder = null) {
        let l = listes.get(depart + (garder ? ' ' + garder.cle : ''));
        if (!l || l.exp < Date.now()) {
            l = { livres: [], suivant: depart, total: 0, pages: 0, exp: Date.now() + FRAIS, file: Promise.resolve() };
            if (listes.size > 30) listes.delete(listes.keys().next().value);
            listes.set(depart + (garder ? ' ' + garder.cle : ''), l);
        }
        const debut = Math.max(0, +offset || 0), fin = debut + Math.min(100, Math.max(1, +limit || 24));
        const tour = l.file.then(async () => {
            while (l.livres.length < fin && l.suivant && l.pages < (garder ? 10 : PAGES_MAX)) {
                const f = await flux(c, l.suivant);
                const deja = new Set(l.livres.map((x) => x.cle));
                const neufs = noter(f.livres).filter((x) => !deja.has(x.cle));
                l.livres.push(...(garder ? neufs.filter((x) => garder.test(x.l)) : neufs));
                l.pages++;
                l.total = garder ? 0 : f.total;
                l.suivant = f.suivant && f.suivant !== l.suivant && neufs.length ? f.suivant : null;
            }
            const results = l.livres.slice(debut, fin).map((x) => carte(x.cle, x.l)).filter((m) => ['1', 'all', 'only', true].includes(adult) || m.contentRating !== 'erotica');
            return { total: l.suivant ? Math.max(l.total, l.livres.length + 1) : l.livres.length, results };
        });
        l.file = tour.catch(() => {});
        return tour;
    }

    async function lister(o, nouveau) {
        const choisi = (s.rayons || []).find((r) => r.cle === rayon);
        const f = choisi ? null : await accueil();
        const depart = await premiersLivres(choisi ? choisi.url : (nouveau ? f.nouveautes : f.populaires) || s.url);
        return depart ? tranche(depart, o) : { total: 0, results: [] };
    }

    /** L'adresse de recherche, d'après le modèle que le catalogue publie. */
    async function adresseRecherche(q) {
        const f = await accueil();
        if (!f.recherche) return null;
        let modele = f.recherche.brut, base = f.adresse;
        if (!/\{searchTerms\}|\{[?&][^{}]*\bquery\b/.test(modele)) {
            const r = await prendre(c, f.recherche.url);
            const $ = cheerio.load(r.octets.toString('utf8'), { xml: true });
            const urls = $('*').toArray().filter((n) => String(n.name).split(':').pop() === 'Url' && /atom\+xml/.test(n.attribs.type || '') && /\{searchTerms\}/.test(n.attribs.template || ''));
            const u = urls.find((n) => /acquisition/.test(n.attribs.type)) || urls[0];
            if (!u) return null;
            modele = u.attribs.template; base = r.adresse;
        }
        // OPDS 2.0 écrit « search{?query,title} » : la forme des modèles d'adresse (RFC 6570).
        modele = modele.replace(/\{([?&])([^{}]*)\}/g, (_, signe, noms) => (noms.split(',').includes('query') ? `${signe}query=${encodeURIComponent(q)}` : ''));
        return new URL(modele.replace('{searchTerms}', encodeURIComponent(q)).replace(/\{startPage\??\}/, '1').replace(/\{[^{}]*\}/g, ''), base).href;
    }
    const plat = (x) => String(x).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

    const source = {
        id: s.id, name: s.nom, lang: 'multi', type: 'book', description: 'Un catalogue de livres.', sorts: ['popularity', 'latest'],
        capabilities: ['popular', 'latest', 'search', 'manga', 'chapters', 'text', 'files'],
        settings: (s.rayons || []).length ? [{
            key: 'rayon', type: 'select', label: 'Rayon mis en avant', default: '', help: 'Ce que montre le catalogue sans recherche.',
            options: [{ value: '', label: 'Choisi par le catalogue' }, ...s.rayons.map((r) => ({ value: r.cle, label: r.nom }))],
        }] : [],
        configure(v) { rayon = String((v && v.rayon) || ''); },
        popular: (o) => lister(o, false),
        latest: (o) => lister(o, true),
        async search(/** @type {any} */ { q, filters = {}, ...o } = {}) {
            const mots = propre(q), opts = { ...o, adult: filters.adult };
            if (!mots) return lister(opts, filters.sort === 'latest');
            const u = await adresseRecherche(mots);
            if (u) return tranche(u, opts);
            // Pas de recherche dans ce catalogue : on cherche dans ses premières pages.
            const depart = await premiersLivres(s.url), voulus = plat(mots).split(' ');
            return depart ? tranche(depart, opts, { cle: plat(mots), test: (l) => { const t = plat(l.titre + ' ' + l.auteurs.join(' ')); return voulus.every((m) => t.includes(m)); } }) : { total: 0, results: [] };
        },
        async getManga(id) {
            const cle = c.lireSerie(id), l = livresDe(s).get(cle);
            if (!l) throw c.erreur(`Livre introuvable sur ${s.nom}.`, 404);
            if (!l.ouvert) {
                // Le catalogue n'a pas tout dit : le livre complète sa propre fiche.
                const lu = aUnEpub(l) && (!l.image || !l.resume) ? await livre(c, cle).catch(() => null) : null;
                if (lu) Object.assign(l, { resume: l.resume || lu.fiche.description, auteurs: l.auteurs.length ? l.auteurs : lu.fiche.auteurs, annee: l.annee || lu.fiche.annee, langues: l.langues.length ? l.langues : lu.fiche.langues.map((x) => x.slice(0, 2).toLowerCase()) });
                l.ouvert = true;
                garderIndex(s);
            }
            return carte(cle, l);
        },
        /** Sans adresse : celle d'un catalogue peut porter une clé. */
        async getFiles(id) {
            const l = livresDe(s).get(c.lireSerie(id));
            if (!l) throw c.erreur(`Livre introuvable sur ${s.nom}.`, 404);
            return { files: fichiersNotes(l).map((f) => ({ id: f.cle, format: f.format, label: f.titre, size: f.taille || undefined, lang: l.langues[0] || '', droits: 'catalogue' })) };
        },
        async openFile(id, fichier) {
            const l = livresDe(s).get(c.lireSerie(id)), f = l && fichiersNotes(l).find((x) => x.cle === fichier);
            if (!f) throw Object.assign(c.erreur(`Fichier introuvable sur ${s.nom}.`, 404), { expose: true });
            try { return (await prendre(c, f.url, { max: MAX_FICHIER, accept: '*/*', delai: 300_000 })).octets; }
            catch (e) { throw e.status ? Object.assign(e, { expose: true }) : e; }
        },
        async getChapters(id) {
            const cle = c.lireSerie(id), note = livresDe(s).get(cle);
            if (note && !aUnEpub(note)) return { total: 0, results: [], enFichiers: true };
            const lu = await livre(c, cle);
            const results = lu.chapitres().map((x, i) => ({ id: `${id}:${i + 1}`, chapter: i + 1, volume: null, title: x.titre, lang: (lu.fiche.langues[0] || '').slice(0, 2).toLowerCase(), pages: 0, publishedAt: null }));
            return { total: results.length, results };
        },
        async getPages() { throw c.erreur('Un livre se lit en texte.'); },
        async getText(chapterId) {
            const m = /^(.+):(\d{1,4})$/.exec(String(chapterId));
            const cle = c.lireSerie(m ? m[1] : ''), lu = await livre(c, cle);
            const r = lu.chapitre(+m[2] - 1, (f) => c.image(`/image?livre=${cle}&f=${encodeURIComponent(f)}`));
            if (!r) throw c.erreur('Chapitre introuvable.', 404);
            return { title: r.titre, content: r.html || '<p>Cette partie du livre est vide.</p>' };
        },
    };
    return [source];
}

module.exports = { nom: 'Catalogue OPDS', cleRequise: false, adresseEntiere: true, entetes, essayer, sources, image, oublier, _internes: { lireFlux, completer } };
