// ============================================================
// lib/journal-ailleurs.js — le journal suit dans Obsidian et Readwise (STA-07)
// ------------------------------------------------------------
// L'export Markdown fait une photo du journal. Ici, il se tient à jour : une
// note écrite dans Inko arrive toute seule dans un dossier du hub (un coffre
// Obsidian, Logseq, ou n'importe quel dossier de fichiers .md) ou dans Readwise.
//
// LE DOSSIER. Un fichier par série, dans « Inko ». Inko n'écrit qu'entre ses
// deux repères (%% … %%, invisibles à la lecture dans Obsidian) : ce qu'on
// ajoute au-dessus ou au-dessous reste. Un fichier qui porte le même nom sans
// venir de nous n'est jamais touché, et rien n'est jamais effacé.
//
// READWISE. Seul le nouveau part : ce qui a changé depuis le dernier envoi.
// Une note retirée d'Inko reste là-bas, où elle peut avoir été annotée.
//
// Le dossier est un chemin du disque du hub : réservé à la personne qui gère
// le hub, depuis sa machine. Le jeton Readwise est chiffré en base et ne
// ressort jamais.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const { pool } = require('../config/db');
const coffre = require('./crypto');
const vignette = require('./vignette');
const perso = require('./fiche-perso');
const { validerChemin } = require('./dossier-surveille');

const READWISE = 'https://readwise.io/api/v2/';
const SOUS_DOSSIER = 'Inko';
const DEBUT = '%% inko : cette partie est tenue à jour, écris au-dessus ou au-dessous %%';
const FIN = '%% inko : fin %%';
const LOT = 100;                       // passages par envoi à Readwise
const ATTENTE_MS = Math.max(0, parseInt(process.env.JOURNAL_AILLEURS_ATTENTE_MS || '30000', 10) || 0);   // le temps de finir sa note
const PERIODE_MS = 60 * 60 * 1000;     // reprendre ce qui a échoué
const erreur = (message, status = 400) => Object.assign(new Error(message), { status, expose: true });

// ── Une note → du texte ─────────────────────────────────────
/** « extrait » puis annotation : la forme d'un passage surligné (surlignages.js). */
function passage(corps) {
    const m = /^«\s*([\s\S]+?)\s*»([\s\S]*)$/.exec(String(corps || '').trim());
    return m ? { extrait: m[1].replace(/\s+/g, ' ').trim(), annotation: m[2].trim() } : { extrait: '', annotation: String(corps || '').trim() };
}
const chapitreDe = (n) => (n.chapter_num != null ? `Chapitre ${Number(n.chapter_num)}` : 'Sur la série');
const cite = (texte) => texte.split('\n').map((l) => `> ${l}`).join('\n');
const jourDe = (d) => new Date(d).toISOString().slice(0, 10);

/** Un nom de fichier que Windows, macOS, Linux et un lien Obsidian acceptent tous. */
function nomDeFichier(titre) {
    const s = String(titre || '').normalize('NFC').replace(/[\\/:*?"<>|#^[\]\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 120).trim();
    return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(s) || !s ? `Série ${s}`.trim() : s;
}

/** La partie tenue par Inko : un titre par chapitre, une ancre par note. */
function partie(notes) {
    const lignes = [DEBUT];
    let chapitre = null;
    for (const n of notes) {
        const nom = chapitreDe(n);
        if (nom !== chapitre) { lignes.push('', `## ${nom}`); chapitre = nom; }
        const { extrait, annotation } = passage(n.body);
        lignes.push('');
        if (extrait) lignes.push(cite(extrait), '');
        if (annotation) lignes.push(annotation, '');
        if (n.image) lignes.push(`![](images/note-${n.id}.${n.image.ext})`, '');
        lignes.push(`*${jourDe(n.created_at)}${n.page != null && n.page > 0 ? `, page ${n.page}` : ''}* ^inko-${n.id}`);
    }
    return [...lignes, '', FIN].join('\n');
}
const yaml = (v) => JSON.stringify(String(v == null ? '' : v));
/** Le fichier neuf : ses propriétés, le titre, puis la partie d'Inko. */
function fichierNeuf(serie, corps) {
    return ['---', `title: ${yaml(serie.titre)}`, ...(serie.auteur ? [`author: ${yaml(serie.auteur)}`] : []), `source: ${yaml(serie.source || '')}`, `inko: ${yaml(serie.id)}`, 'tags: [inko]', '---', '', `# ${serie.titre}`, '', corps, ''].join('\n');
}
/** Remplace la partie d'Inko dans un fichier existant ; `null` si ses repères ont été retirés. */
function remplacer(texte, corps) {
    const i = texte.indexOf(DEBUT), j = texte.indexOf(FIN, i + 1);
    return i < 0 || j < 0 ? null : texte.slice(0, i) + corps + texte.slice(j + FIN.length);
}
const serieDuFichier = (texte) => { const m = /^---\r?\n[\s\S]*?^inko: (".*")\r?$/m.exec(texte.slice(0, 4000)); try { return m ? JSON.parse(m[1]) : null; } catch (e) { return null; } };

// ── Lire le journal ─────────────────────────────────────────
async function lireNotes(userId, depuis) {
    const [l] = await pool.query(
        `SELECT n.id, n.manga_id, n.source, n.manga_title, n.cover, n.chapter_num, n.page, n.body, n.kind, n.created_at, n.updated_at,
                n.image IS NOT NULL AS avec_image, f.title AS titre_fiche, f.perso
           FROM reading_notes n LEFT JOIN favorites f ON f.user_id = n.user_id AND f.manga_id = n.manga_id
          WHERE n.user_id = ?${depuis ? ' AND n.updated_at >= ?' : ''}
          ORDER BY n.manga_id, n.chapter_num IS NULL, n.chapter_num, n.page, n.created_at, n.id`, depuis ? [userId, depuis] : [userId]);
    const vues = new Set();
    return l.filter((n) => !vues.has(n.id) && vues.add(n.id))   // deux fiches pour une même œuvre ne doublent pas la note
        .map((n) => { const p = perso.lire(n.perso) || {}; return { ...n, titre_fiche: p.title || n.titre_fiche, auteur: p.author || '' }; });
}

// ── Vers le dossier ─────────────────────────────────────────
const ecrire = (chemin, contenu) => { const tmp = `${chemin}.inko-tmp`; fs.writeFileSync(tmp, contenu); fs.renameSync(tmp, chemin); };

async function versDossier(userId, reglage) {
    const racine = path.join(validerChemin(reglage.chemin), SOUS_DOSSIER);
    fs.mkdirSync(path.join(racine, 'images'), { recursive: true });
    const series = new Map();
    for (const n of await lireNotes(userId)) {
        if (!series.has(n.manga_id)) series.set(n.manga_id, { id: n.manga_id, source: n.source, auteur: n.auteur, titre: n.titre_fiche || n.manga_title || n.manga_id, notes: [] });
        series.get(n.manga_id).notes.push(n);
    }
    // À qui est chaque fichier déjà là : le nom peut avoir changé, pas la série.
    const existants = new Map();
    for (const f of fs.readdirSync(racine).filter((x) => x.endsWith('.md'))) {
        const texte = fs.readFileSync(path.join(racine, f), 'utf8'), id = serieDuFichier(texte);
        if (id) existants.set(id, { nom: f, texte });
    }
    let laisses = 0;
    for (const s of series.values()) {
        for (const n of s.notes.filter((x) => x.avec_image)) {
            const [[r]] = await pool.query('SELECT image FROM reading_notes WHERE id = ?', [n.id]);
            const m = /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(vignette.valider(r && r.image) || '');
            if (!m) continue;
            n.image = { ext: m[1] === 'jpeg' ? 'jpg' : m[1] };
            const cible = path.join(racine, 'images', `note-${n.id}.${n.image.ext}`), octets = Buffer.from(m[2], 'base64');
            if (!fs.existsSync(cible) || !fs.readFileSync(cible).equals(octets)) ecrire(cible, octets);
        }
        const corps = partie(s.notes), deja = existants.get(s.id);
        if (deja) {
            const neuf = remplacer(deja.texte, corps);
            if (neuf == null) laisses++;                       // les repères ont été retirés : ce fichier est à la personne
            else if (neuf !== deja.texte) ecrire(path.join(racine, deja.nom), neuf);
            continue;
        }
        const base = nomDeFichier(s.titre);
        let nom = `${base}.md`;
        for (let i = 2; fs.existsSync(path.join(racine, nom)); i++) nom = `${base} (${i}).md`;
        ecrire(path.join(racine, nom), fichierNeuf(s, corps));
    }
    return { n: [...series.values()].reduce((t, s) => t + s.notes.length, 0), laisses };
}

// ── Vers Readwise ───────────────────────────────────────────
async function appeler(jeton, methode, chemin, data) {
    let r;
    try {
        r = await axios.request({ method: methode, url: READWISE + chemin, data, timeout: 30_000, maxRedirects: 0, validateStatus: () => true, headers: { Authorization: `Token ${jeton}`, 'User-Agent': 'Inko' } });
    } catch (e) { throw erreur('Readwise ne répond pas. Inko réessaiera.', 502); }
    if (r.status === 401 || r.status === 403) throw erreur('Readwise ne reconnaît pas ce jeton.', 400);
    if (r.status === 429) throw erreur('Readwise demande d’attendre un peu. Inko réessaiera.', 503);
    if (r.status < 200 || r.status >= 300) throw erreur(`Readwise a répondu par une erreur (${r.status}).`, 502);
    return r.data;
}
/** Une note sous la forme que Readwise attend ; `null` si elle n'a pas de texte. */
function pourReadwise(n, adresse) {
    const { extrait, annotation } = passage(n.body), texte = extrait || annotation;
    if (!texte) return null;
    const lieu = n.chapter_num != null ? `Chapitre ${Number(n.chapter_num)}` : '';
    return {
        text: texte.slice(0, 8191),
        title: String(n.titre_fiche || n.manga_title || n.manga_id).slice(0, 511),
        ...(n.auteur ? { author: String(n.auteur).slice(0, 1024) } : {}),
        ...(/^https:\/\//.test(n.cover || '') ? { image_url: n.cover.slice(0, 2047) } : {}),
        source_type: 'inko', category: 'books',
        ...(extrait && annotation ? { note: annotation.slice(0, 8191) } : lieu ? { note: lieu } : {}),
        // L'ordre du livre : le chapitre, puis la page.
        location_type: 'order', location: Math.round(Number(n.chapter_num || 0) * 10000) + Math.min(9999, Math.max(0, n.page || 0)),
        highlighted_at: new Date(n.created_at).toISOString(),
        // Une adresse par note : la renvoyer corrige le passage au lieu d'en ajouter un.
        ...(adresse ? { highlight_url: `${adresse}/notes.html#note-${n.id}` } : {}),
    };
}
async function versReadwise(userId, reglage, curseur) {
    // Le repère se prend avant la lecture : une note écrite pendant l'envoi partira au suivant.
    const [[{ maintenant }]] = await pool.query('SELECT CURRENT_TIMESTAMP AS maintenant');
    const notes = (await lireNotes(userId, curseur)).map((n) => pourReadwise(n, reglage.adresse)).filter(Boolean);
    for (let i = 0; i < notes.length; i += LOT) await appeler(reglage.jeton, 'POST', 'highlights/', { highlights: notes.slice(i, i + LOT) });
    return { n: notes.length, curseur: maintenant };
}

// ── En base ─────────────────────────────────────────────────
const TYPES = ['dossier', 'readwise'];
function lire(l) {
    let reglage = null;
    try { reglage = JSON.parse(coffre.decrypt(l.reglage)); } catch (e) { /* clé du hub changée : à relier de nouveau */ }
    return { ...l, reglage, erreur: reglage ? l.erreur : 'À refaire : la clé de ce hub a changé.' };
}
const enClair = (d) => ({ chemin: d.type === 'dossier' && d.reglage ? path.join(d.reglage.chemin, SOUS_DOSSIER) : undefined, erreur: d.erreur || null, envoyeLe: d.envoye_at, notes: d.notes });
async function destinations(userId, type) {
    const [l] = await pool.query(`SELECT * FROM journal_destinations WHERE user_id = ?${type ? ' AND type = ?' : ''}`, type ? [userId, type] : [userId]);
    return l.map(lire);
}

const enCours = new Map();
/** Un envoi à la fois par destination ; un échec est gardé et affiché. */
function envoyer(d) {
    const cle = `${d.user_id}:${d.type}`;
    if (enCours.has(cle)) return enCours.get(cle);
    const p = (async () => {
        try {
            if (!d.reglage) throw erreur('À refaire : la clé de ce hub a changé.', 409);
            const r = d.type === 'dossier' ? await versDossier(d.user_id, d.reglage) : await versReadwise(d.user_id, d.reglage, d.curseur);
            const total = d.type === 'dossier' ? r.n : (d.notes || 0) + r.n;
            await pool.query('UPDATE journal_destinations SET erreur = ?, envoye_at = CURRENT_TIMESTAMP, notes = ?, curseur = COALESCE(?, curseur) WHERE user_id = ? AND type = ?',
                [r.laisses ? `${r.laisses} fichier(s) laissé(s) tels quels : les repères d’Inko n’y sont plus.` : null, total, r.curseur || null, d.user_id, d.type]);
            return r;
        } catch (e) {
            const motif = e.expose || e.status ? e.message : e.code === 'ENOSPC' ? 'Plus de place sur le disque du hub.' : /^E(ACCES|PERM|ROFS)$/.test(e.code) ? 'Le hub n’a pas le droit d’écrire dans ce dossier.' : 'L’envoi a échoué.';
            await pool.query('UPDATE journal_destinations SET erreur = ? WHERE user_id = ? AND type = ?', [motif.slice(0, 250), d.user_id, d.type]).catch(() => {});
            if (!e.expose && !e.status && !e.code) console.error('[journal]', e);
            throw e.expose ? e : erreur(motif, e.status || 500);
        }
    })().finally(() => enCours.delete(cle));
    enCours.set(cle, p);
    return p;
}

// ── Suivre le journal ───────────────────────────────────────
const minuteurs = new Map();
/** Une note a changé : on attend un peu, puis on envoie. */
function prevenir(userId) {
    clearTimeout(minuteurs.get(userId));
    const m = setTimeout(async () => {
        minuteurs.delete(userId);
        try { for (const d of await destinations(userId)) await envoyer(d).catch((e) => console.warn(`[journal] ${d.type} :`, e.message)); }
        catch (e) { /* table pas encore créée */ }
    }, ATTENTE_MS);
    m.unref?.();
    minuteurs.set(userId, m);
}
/** Ce qui a échoué, ou n'est jamais parti. */
async function reprendre() {
    try {
        const [l] = await pool.query('SELECT * FROM journal_destinations WHERE erreur IS NOT NULL OR envoye_at IS NULL');
        for (const d of l.map(lire)) if (d.reglage) await envoyer(d).catch(() => { /* gardé dans la ligne */ });
    } catch (e) { /* base absente : au prochain passage */ }
}
function demarrer() {
    setTimeout(reprendre, 60 * 1000).unref();
    setInterval(reprendre, PERIODE_MS).unref();
}

// ── Routes ──────────────────────────────────────────────────
const servir = (f) => async (req, res, next) => {
    try { res.json(await f(req)); } catch (e) { if (e.expose || e.status) res.status(e.status || 400).json({ error: e.message }); else next(e); }
};
async function etat(userId) {
    const l = await destinations(userId), de = (t) => { const d = l.find((x) => x.type === t); return d ? enClair(d) : null; };
    return { dossier: de('dossier'), readwise: de('readwise') };
}
async function poser(userId, type, reglage) {
    await pool.query(`INSERT INTO journal_destinations (user_id, type, reglage) VALUES (?, ?, ?)
        ON DUPLICATE KEY UPDATE reglage = VALUES(reglage), erreur = NULL, envoye_at = NULL, curseur = NULL, notes = 0`, [userId, type, coffre.encrypt(JSON.stringify(reglage))]);
    const [d] = await destinations(userId, type);
    // Relié pour de bon seulement si le premier envoi passe.
    try { await envoyer(d); }
    catch (e) { await pool.query('DELETE FROM journal_destinations WHERE user_id = ? AND type = ?', [userId, type]); throw e; }
    return etat(userId);
}
// Le même refus que les routes du dossier, dit d'avance pour ne pas proposer ce qui échouerait.
const voir = servir(async (req) => ({ ...(await etat(req.user.id)), possible: req.user.role === 'admin' && !req.deviceId }));
const relierDossier = servir(async (req) => {
    let chemin = validerChemin(req.body.chemin);
    if (path.basename(chemin) === SOUS_DOSSIER && fs.existsSync(path.join(chemin, 'images'))) chemin = path.dirname(chemin);   // le dossier d'Inko lui-même, montré la fois d'avant
    return poser(req.user.id, 'dossier', { chemin });
});
const relierReadwise = servir(async (req) => {
    const jeton = String(req.body.jeton || '').trim();
    if (!/^[\x21-\x7e]{8,200}$/.test(jeton)) throw erreur('Ce jeton n’est pas complet : recopie-le depuis readwise.io/access_token.');
    await appeler(jeton, 'GET', 'auth/');
    let adresse = '';
    try { const u = new URL(req.body.adresse); if (/^https?:$/.test(u.protocol)) adresse = u.origin; } catch (e) { /* sans adresse, une note corrigée fait un second passage */ }
    return poser(req.user.id, 'readwise', { jeton, adresse });
});
const maintenant = servir(async (req) => {
    const [d] = TYPES.includes(req.params.type) ? await destinations(req.user.id, req.params.type) : [];
    if (!d) throw erreur('Rien n’est relié ici.', 404);
    const r = await envoyer(d);
    return { ...(await etat(req.user.id)), envoyees: r.n };
});
const delier = servir(async (req) => {
    await pool.query('DELETE FROM journal_destinations WHERE user_id = ? AND type = ?', [req.user.id, req.params.type]);
    return etat(req.user.id);
});

module.exports = { prevenir, demarrer, reprendre, voir, relierDossier, relierReadwise, maintenant, delier,
    _internes: { passage, nomDeFichier, partie, fichierNeuf, remplacer, serieDuFichier, pourReadwise, DEBUT, FIN } };
