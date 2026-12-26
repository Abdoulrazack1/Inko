// ============================================================
// lib/recherche-sens.js — chercher par l'histoire, pas par le titre (DEC-11)
// ------------------------------------------------------------
// « Une histoire de cuisine dans un monde de fantasy » : aucune source ne sait
// répondre. Le hub garde les résumés des œuvres les plus suivies, transformés
// en nombres par un moteur relié (moteurs/sens.js), et compare. La recherche
// elle-même n'appelle plus aucune source.
//
// Rien n'est relevé sans un geste de l'administrateur. Les œuvres adultes n'y
// entrent pas : cette liste sert à tous les comptes.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { dossierDonnees } = require('./dossiers');
const Moteurs = require('./moteurs');

const PAR_SOURCE = 3000, PAR_PAGE = 100, LOT = 16, PAUSE = 600;
const RESUME_MIN = 60, RESUME_MAX = 900, ECHECS_MAX = 3;
const RENDUS = 48, REPOS_MS = 10 * 60_000;
const FORMAT = 1;

const dossier = () => dossierDonnees('catalogues', 'INKO_CATALOGUES_DIR');
const fiches = () => path.join(dossier(), 'sens.json');
const vecteurs = (lot) => path.join(dossier(), `sens-${lot}.bin`);
const erreur = (message, status) => Object.assign(new Error(message), { status });

// ── Garder ──────────────────────────────────────────────────
let charge = null, repos = null;
function oublier() { charge = null; clearTimeout(repos); }
function lire() {
    clearTimeout(repos);
    repos = setTimeout(oublier, REPOS_MS);
    repos.unref();
    if (charge) return charge;
    charge = { modele: null, dimensions: 0, date: null, oeuvres: [], v: new Int8Array(0) };
    try {
        const j = JSON.parse(fs.readFileSync(fiches(), 'utf8'));
        const b = j.format === FORMAT && /^[0-9a-f]{12}$/.test(j.lot) ? fs.readFileSync(vecteurs(j.lot)) : null;
        if (b && b.length === j.oeuvres.length * j.dimensions) charge = { ...j, v: new Int8Array(b.buffer, b.byteOffset, b.length) };
    } catch (e) { if (e.code !== 'ENOENT') console.warn('[sens] liste illisible, ignorée :', e.message); }
    return charge;
}
/** Les deux fichiers vont ensemble : le nom des vecteurs est dans celui des fiches, écrit en dernier. */
function ecrire({ modele, dimensions, oeuvres, v }) {
    fs.mkdirSync(dossier(), { recursive: true });
    const lot = crypto.randomBytes(6).toString('hex');
    fs.writeFileSync(vecteurs(lot), v);
    fs.writeFileSync(fiches() + '.tmp', JSON.stringify({ format: FORMAT, lot, modele, dimensions, date: new Date().toISOString(), oeuvres }));
    fs.renameSync(fiches() + '.tmp', fiches());
    menage(lot);
    oublier();
}
function menage(garde) {
    for (const f of fs.readdirSync(dossier())) if (/^sens-[0-9a-f]{12}\.bin$/.test(f) && f !== `sens-${garde}.bin`) fs.rmSync(path.join(dossier(), f), { force: true });
}

/** Longueur 1, puis un octet par nombre : cinq mille œuvres tiennent dans 5 Mo. */
function reduire(x) {
    const n = Math.sqrt(x.reduce((s, a) => s + a * a, 0)) || 1;
    return Int8Array.from(x, (a) => Math.max(-127, Math.min(127, Math.round((a / n) * 127))));
}

// ── Relever ─────────────────────────────────────────────────
const net = (t) => String(t || '').replace(/<[^>]*>|\[[^\]]*\]\([^)]*\)|https?:\/\/\S+/g, ' ').replace(/\s+/g, ' ').trim();
const texteDe = (m) => `${m.title}. ${(m.tags || []).filter((t) => typeof t === 'string').slice(0, 12).join(', ')}. ${net(m.description).slice(0, RESUME_MAX)}`;
/** Ce qu'il faut pour dessiner une carte et appliquer les filtres d'un compte. */
const fiche = (source, m) => ({
    source, id: String(m.id), title: m.title, titleAlt: m.titleAlt || '', cover: m.coverThumb || m.cover || '', status: m.status || null, year: m.year || null,
    contentRating: m.contentRating || null, tags: (m.tags || []).filter((t) => typeof t === 'string').slice(0, 12), langs: (m.langs || []).slice(0, 40),
    description: net(m.description).slice(0, 300),
});
const adulte = (m) => ['erotica', 'pornographic'].includes(m.contentRating) || (m.tags || []).some((t) => /^(hentai|smut|adult|doujinshi)$/i.test(String(t)));

/** @type {null | { fait: number, source: string, arret: boolean, promesse?: Promise<void> }} */
let travail = null, dernierEchec = null;

/**
 * Relève les œuvres et calcule leurs vecteurs. Une fiche dont le résumé n'a pas
 * changé garde les siens : la deuxième fois est courte.
 */
async function preparer({ sources, pause = PAUSE, parSource = PAR_SOURCE }) {
    const etat = travail, { modele, dimensions } = Moteurs.infosDe('sens');
    const avant = lire(), memeModele = avant.modele === modele && avant.dimensions === dimensions;
    /** @type {Map<string, { f: any, v: Int8Array }>} */
    const tout = new Map();
    if (memeModele) avant.oeuvres.forEach((f, i) => tout.set(f.source + '|' + f.id, { f, v: avant.v.slice(i * dimensions, (i + 1) * dimensions) }));
    const garder = () => {
        const l = [...tout.values()], v = new Int8Array(l.length * dimensions);
        l.forEach((x, i) => v.set(x.v, i * dimensions));
        ecrire({ modele, dimensions, oeuvres: l.map((x) => x.f), v });
    };
    for (const s of sources) {
        etat.source = s.name;
        let echecs = 0, neufs = 0;
        for (let de = 0; de < parSource && !etat.arret;) {
            let page;
            try { page = (await s.popular({ limit: PAR_PAGE, offset: de })).results || []; echecs = 0; }
            catch (e) { if (++echecs >= ECHECS_MAX) break; await dormir(pause * 4); continue; }
            const bons = page.filter((m) => m && m.id && m.title && !adulte(m) && net(m.description).length >= RESUME_MIN);
            // Une source qui ne donne pas de résumé dans ses listes n'a rien à offrir ici.
            if (!page.length || (de === 0 && bons.length < page.length * .3)) break;
            const aFaire = [];
            for (const m of bons) {
                const cle = s.id + '|' + m.id, h = crypto.createHash('sha1').update(texteDe(m)).digest('base64').slice(0, 12);
                const deja = tout.get(cle);
                if (deja && deja.f.h === h) { deja.f = { ...fiche(s.id, m), h }; etat.fait++; } else aFaire.push({ cle, h, m });
            }
            for (let i = 0; i < aFaire.length && !etat.arret; i += LOT) {
                const lot = aFaire.slice(i, i + LOT), v = await Moteurs.nombres(lot.map((x) => texteDe(x.m)), false);
                lot.forEach((x, k) => tout.set(x.cle, { f: { ...fiche(s.id, x.m), h: x.h }, v: reduire(v[k]) }));
                etat.fait += lot.length; neufs += lot.length;
            }
            // Un arrêt du hub ne fait pas tout recommencer.
            if (neufs >= 500) { garder(); neufs = 0; }
            de += page.length;
            await dormir(pause);
        }
        if (etat.arret) break;
    }
    if (tout.size) garder();
    else if (!etat.arret) throw erreur('Aucune source installée ne donne de résumés à comparer.', 502);
}
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

/** Un seul relevé à la fois ; il continue sans la page. */
function lancer(options) {
    if (travail) return travail.promesse;
    dernierEchec = null;
    travail = /** @type {any} */ ({ fait: 0, source: '', arret: false });
    const p = preparer(options).catch((e) => {
        console.warn('[sens] relevé interrompu :', e.message);
        dernierEchec = e.status ? e.message : 'Le relevé s’est arrêté. Relance-le : ce qui est fait est gardé.';
    }).finally(() => { travail = null; });
    /** @type {any} */ (travail).promesse = p;
    return p;
}

// ── Chercher ────────────────────────────────────────────────
/** Les œuvres les plus proches d'une phrase. */
function proches(q, n = RENDUS) {
    const { oeuvres, v, dimensions } = lire();
    const notes = oeuvres.map((_, i) => {
        let s = 0;
        for (let k = 0, j = i * dimensions; k < dimensions; k++, j++) s += q[k] * v[j];
        return [s, i];
    }).sort((a, b) => b[0] - a[0]);
    const seuil = notes.length ? notes[0][0] * .6 : 0;
    return notes.filter(([s]) => s > 0 && s >= seuil).slice(0, n).map(([, i]) => oeuvres[i]);
}

// ── Routes ──────────────────────────────────────────────────
const accorde = () => { const i = Moteurs.infosDe('sens'), l = lire(); return i && l.oeuvres.length && l.modele === i.modele && l.dimensions === i.dimensions; };
function etat(_req, res) {
    const i = Moteurs.infosDe('sens'), l = lire();
    res.json({ moteur: !!i, oeuvres: accorde() ? l.oeuvres.length : 0, date: accorde() ? l.date : null, ailleurs: i ? i.ailleurs : null,
        enCours: travail && { fait: travail.fait, source: travail.source }, echec: dernierEchec });
}
async function chercher(req, res, next) {
    try {
        if (!accorde()) return res.status(404).json({ error: 'La recherche par l’histoire n’est pas prête sur ce hub.' });
        const [v] = await Moteurs.nombres([req.body.q.trim()], true);
        const la = new Map(require('../extensions/loader').getAll().map((s) => [s.id, s.name]));
        // Une source retirée depuis ne s'ouvrirait plus.
        res.json({ groups: proches(reduire(v)).filter((f) => la.has(f.source)).map(({ source, h: _h, ...m }) => ({ source, sourceName: la.get(source), items: [m] })) });
    } catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); next(e); }
}
function regler(req, res) {
    if (req.body.arreter) { if (travail) travail.arret = true; return res.json({ ok: true }); }
    if (!Moteurs.infosDe('sens')) return res.status(404).json({ error: 'Relie d’abord un moteur.' });
    lancer({ sources: require('../extensions/loader').getAll().filter((s) => (s.capabilities || []).includes('popular') && !s.nsfw && s.contenu !== 'adulte') });
    res.status(202).json({ ok: true });
}

module.exports = { etat, chercher, regler, lancer, _internes: { oublier, reduire, proches, net, lire } };
