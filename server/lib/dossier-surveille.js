// lib/dossier-surveille.js — dossiers surveillés sur le disque du hub (FMT-02)
// ------------------------------------------------------------
// L'administrateur pointe un dossier du hub. Inko l'indexe : chaque CBZ, EPUB,
// PDF, M4B ou MP3 y devient un fichier de « Mes fichiers », sans copie — le fichier
// reste où il est. La série et le tome viennent de ComicInfo.xml (CBZ), de la
// fiche OPF (EPUB), sinon du chemin : « Série/Tome 03.cbz ».
//
// Mise à jour : un passage toutes les 15 minutes, et à la demande. Un passage
// ne relit que ce qui a changé (taille ou date) ; un fichier disparu quitte la
// liste. On a préféré ce balayage à `fs.watch` : il marche pareil sur un
// disque réseau, une clé USB ou un NAS, où les événements du système se
// perdent.
'use strict';
const fs = require('fs');
const path = require('path');
const { pool } = require('../config/db');
const zip = require('./zip-lecture');
const audio = require('./audio-fichier');   // FMT-08

const LISIBLES = { '.cbz': 'cbz', '.zip': 'cbz', '.epub': 'epub', '.pdf': 'pdf', ...audio.TYPES };
const NON_LUS = new Set(['.cbr', '.cb7', '.cbt', '.rar', '.7z', '.mobi', '.azw', '.azw3', '.prc', '.fb2', '.fbz']);   // convertis par le navigateur seulement (FMT-01, FMT-06)
const MAX_FICHIERS = 20000;
const PROFONDEUR = 8;
const PERIODE_MS = 15 * 60 * 1000;
const enCours = new Map();   // dossierId → Promise

// ── Ce que dit le chemin ─────────────────────────────────────
const RE_TOME = /(?:^|[\s._\-([])(?:t|tome|vol|volume|v)\.?\s*0*(\d{1,4}(?:\.\d+)?)(?=$|[\s._\-)\]])/i;
const RE_NUMERO = /(?:^|[\s._\-([])(?:#|n°|ch|chap|chapitre|chapter|c)\.?\s*0*(\d{1,4}(?:\.\d+)?)(?=$|[\s._\-)\]])/i;
const RE_FIN = /(?:^|[\s._\-])0*(\d{1,4})(?:\s*\(.*\))?$/;
const propre = (s) => String(s || '').replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * « Lanfeust/Lanfeust de Troy T03.cbz » → { serie: 'Lanfeust', tome: '3', titre: 'Lanfeust de Troy T03' }.
 * La série est le dossier parent ; à la racine, le nom sans son numéro.
 */
function analyserChemin(relatif) {
    const parties = String(relatif).split(/[\\/]/).filter(Boolean);
    const base = parties[parties.length - 1].replace(/\.[^.]+$/, '');
    const parent = parties.length > 1 ? parties[parties.length - 2] : '';
    const r = { titre: propre(base) };
    let m = base.match(RE_TOME);
    if (m) r.tome = m[1];
    else if ((m = base.match(RE_NUMERO))) r.numero = m[1];
    else if ((m = base.match(RE_FIN)) && (parent || base.replace(RE_FIN, '').trim())) r.tome = m[1];
    if (parent && !/^(tomes?|volumes?|chapitres?|chapters?)$/i.test(parent)) r.serie = propre(parent);
    else if (r.tome || r.numero) {
        const s = propre(base.replace(RE_TOME, ' ').replace(RE_NUMERO, ' ').replace(RE_FIN, '').replace(/[\s\-–—]+$/, ''));
        if (s) r.serie = s;
    }
    return r;
}

// ── Ce que dit le fichier ────────────────────────────────────
const balise = (xml, nom) => {
    const m = String(xml).match(new RegExp(`<(?:[\\w-]+:)?${nom}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${nom}>`, 'i'));
    return m ? decoder(m[1]).trim() : '';
};
const balises = (xml, nom) => [...String(xml).matchAll(new RegExp(`<(?:[\\w-]+:)?${nom}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${nom}>`, 'gi'))]
    .map((m) => decoder(m[1]).trim()).filter(Boolean);
// Les balises sont retirées en coupant sur « < » : aucun chevron ouvrant ne
// reste, sans expression régulière qu'une balise imbriquée pourrait déjouer.
const sansBalises = (t) => t.split('<').map((p, i) => (i === 0 ? p : p.slice(p.indexOf('>') + 1 || p.length))).join('');
function decoder(s) {
    return sansBalises(String(s).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1'))
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
        .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&')
        // Des métadonnées en texte : aucun chevron ne survit, même décodé d'une entité.
        .replace(/[<>]/g, '');
}
const liste = (...v) => [...new Set(v.flatMap((x) => String(x || '').split(/[,;]/)).map((x) => x.trim()).filter(Boolean))].slice(0, 30);
const nombre = (v) => { const s = String(v || '').trim().replace(/^0+(?=\d)/, '').replace(/\.0+$/, ''); return /^\d+(\.\d+)?$/.test(s) ? s : ''; };

function comicInfo(xml) {
    const m = {
        titre: balise(xml, 'Title'), serie: balise(xml, 'Series'), numero: nombre(balise(xml, 'Number')), tome: nombre(balise(xml, 'Volume')),
        resume: balise(xml, 'Summary'), langue: balise(xml, 'LanguageISO'), editeur: balise(xml, 'Publisher'),
        auteurs: liste(balise(xml, 'Writer'), balise(xml, 'Penciller')), genres: liste(balise(xml, 'Genre')),
    };
    const a = parseInt(balise(xml, 'Year'), 10);
    if (a > 0 && a < 3000) m.annee = a;
    return m;
}

function opf(xml) {
    const serie = (String(xml).match(/<meta[^>]+name="calibre:series"[^>]+content="([^"]*)"/i) || [])[1] || '';
    const index = (String(xml).match(/<meta[^>]+name="calibre:series_index"[^>]+content="([^"]*)"/i) || [])[1] || '';
    return {
        titre: balise(xml, 'title'), auteurs: liste(...balises(xml, 'creator')), genres: liste(...balises(xml, 'subject')),
        resume: balise(xml, 'description'), langue: balise(xml, 'language'), editeur: balise(xml, 'publisher'),
        serie: decoder(serie), tome: nombre(index),
    };
}

/** Les métadonnées déclarées dans l'archive, ou {}. Jamais d'exception. */
function metaArchive(abs, type, rel = '') {
    try {
        if (type === 'pdf') return {};
        if (audio.estAudio(type)) {
            const a = audio.lire(abs);
            return { ...audio.fiche(a, rel.split(path.sep).join('/')), ...(a.pochette ? { pochette: true } : {}) };
        }
        const e = zip.entrees(abs);
        if (type === 'cbz') {
            const ci = e.find((x) => /(^|\/)comicinfo\.xml$/i.test(x.nom));
            const b = ci && zip.lire(abs, ci);
            return b ? comicInfo(b.toString('utf8')) : {};
        }
        const cont = e.find((x) => x.nom === 'META-INF/container.xml');
        const c = cont && zip.lire(abs, cont);
        const racine = c && (c.toString('utf8').match(/full-path="([^"]+)"/) || [])[1];
        const f = racine && e.find((x) => x.nom === racine);
        const b = f && zip.lire(abs, f);
        return b ? opf(b.toString('utf8')) : {};
    } catch (err) { return {}; }
}

function sniff(abs) {
    let fd;
    try {
        fd = fs.openSync(abs, 'r');
        const b = Buffer.alloc(12);
        fs.readSync(fd, b, 0, 12, 0);
        if (b[0] === 0x50 && b[1] === 0x4B) return 'zip';
        if (b.toString('latin1', 0, 4) === '%PDF') return 'pdf';
        return audio.genreDe(b) || 'autre';
    } catch (e) { return 'autre'; } finally { if (fd !== undefined) fs.closeSync(fd); }
}

// ── Le chemin du dossier ─────────────────────────────────────
/** Le chemin réel d'un dossier acceptable, ou une erreur expliquée. */
function validerChemin(saisi) {
    const brut = String(saisi || '').trim();
    if (!brut || brut.length > 1024) throw Object.assign(new Error('Indique le chemin complet d’un dossier du hub.'), { status: 400 });
    if (!path.isAbsolute(brut)) throw Object.assign(new Error('Le chemin doit être complet, par exemple /home/moi/BD ou D:\\BD.'), { status: 400 });
    let reel;
    try { reel = fs.realpathSync(brut); } catch (e) { throw Object.assign(new Error('Ce dossier n’existe pas sur le hub.'), { status: 400 }); }
    if (!fs.statSync(reel).isDirectory()) throw Object.assign(new Error('Ce chemin n’est pas un dossier.'), { status: 400 });
    if (path.parse(reel).root === reel) throw Object.assign(new Error('Choisis un dossier, pas la racine du disque.'), { status: 400 });
    try { fs.accessSync(reel, fs.constants.R_OK); } catch (e) { throw Object.assign(new Error('Le hub n’a pas le droit de lire ce dossier.'), { status: 400 }); }
    return reel;
}

/** Le fichier d'une ligne, vérifié : il ne sort pas de son dossier, même par un lien. */
function cheminFichier(dossier, relatif) {
    const abs = path.resolve(dossier, relatif);
    if (!abs.startsWith(dossier + path.sep)) return null;
    let reel;
    try { reel = fs.realpathSync(abs); } catch (e) { return null; }
    let racine;
    try { racine = fs.realpathSync(dossier); } catch (e) { return null; }
    return reel.startsWith(racine + path.sep) ? reel : null;
}

// ── Le balayage ──────────────────────────────────────────────
function parcourir(racine) {
    const fichiers = [];
    let nonLus = 0, tronque = false;
    const pile = [[racine, 0]];
    while (pile.length) {
        const [dir, prof] = pile.pop();
        let noms;
        try { noms = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { continue; }
        for (const d of noms) {
            if (d.name.startsWith('.') || d.name === '__MACOSX' || d.name === '@eaDir' || d.name === '#recycle') continue;
            const abs = path.join(dir, d.name);
            if (d.isDirectory()) { if (prof < PROFONDEUR) pile.push([abs, prof + 1]); continue; }
            if (!d.isFile()) continue;   // pas de lien symbolique : il pourrait mener hors du dossier
            const ext = path.extname(d.name).toLowerCase();
            if (LISIBLES[ext]) {
                if (fichiers.length >= MAX_FICHIERS) { tronque = true; continue; }
                fichiers.push(path.relative(racine, abs));
            } else if (NON_LUS.has(ext)) nonLus++;
        }
    }
    return { fichiers, nonLus, tronque };
}

/**
 * Un passage sur un dossier. Rend { ajoutes, modifies, retires, total, nonLus }.
 * Deux passages sur le même dossier ne se chevauchent pas.
 */
function analyser(dossierId) {
    if (enCours.has(dossierId)) return enCours.get(dossierId);
    const p = (async () => {
        const [[d]] = await pool.query('SELECT * FROM dossiers_surveilles WHERE id = ?', [dossierId]);
        if (!d) return null;
        const { validerMeta } = metaOutils();
        const bilan = { ajoutes: 0, modifies: 0, retires: 0, total: 0, nonLus: 0, tronque: false };
        let racine;
        try { racine = fs.realpathSync(d.chemin); }
        catch (e) {
            // Un disque débranché : on garde la liste, on dit pourquoi elle ne bouge plus.
            await pool.query('UPDATE dossiers_surveilles SET erreur = ?, dernier_passage = NOW() WHERE id = ?', ['Dossier introuvable : disque débranché ou dossier déplacé ?', d.id]);
            return { ...bilan, erreur: 'introuvable' };
        }
        const { fichiers, nonLus, tronque } = parcourir(racine);
        Object.assign(bilan, { nonLus, tronque });
        const [lignes] = await pool.query('SELECT id, chemin, size, mtime, meta FROM local_imports WHERE dossier_id = ?', [d.id]);
        const connues = new Map(lignes.map((l) => {
            let notes = '';
            try { notes = (JSON.parse(l.meta || '{}') || {}).notes || ''; } catch (e) { notes = ''; }
            return [l.chemin, { ...l, notes }];
        }));
        const vus = new Set();
        for (const rel of fichiers) {
            vus.add(rel);
            const abs = path.join(racine, rel);
            let st;
            try { st = fs.statSync(abs); } catch (e) { continue; }
            const mtime = Math.floor(st.mtimeMs);
            const l = connues.get(rel);
            if (l && Number(l.size) === st.size && Number(l.mtime) === mtime) continue;
            const type = LISIBLES[path.extname(rel).toLowerCase()];
            const reel = sniff(abs);
            if (reel !== (type === 'pdf' || audio.estAudio(type) ? type : 'zip')) continue;   // extension mensongère : ignoré
            // Un MP3 « Dune/03.mp3 » est une partie du livre, pas le tome 3 d'une série.
            const duChemin = type === 'mp3' ? {} : analyserChemin(rel);
            const duFichier = metaArchive(abs, type, rel);
            const meta = validerMeta(JSON.stringify({
                ...Object.fromEntries(Object.entries(duChemin).filter(([k]) => k !== 'titre')),
                ...Object.fromEntries(Object.entries(duFichier).filter(([, v]) => v && (!Array.isArray(v) || v.length))),
                fichier: rel.split(path.sep).join('/').slice(-255), octets: st.size,
                ...(l && l.notes ? { notes: l.notes } : {}),   // les notes de la personne survivent à un fichier remplacé
            }));
            const partie = meta && meta.piste ? `${meta.serie} — ${duFichier.titre}` : '';   // FMT-08
            const titre = (partie || duFichier.titre || (meta && meta.serie && (meta.tome || meta.numero)
                ? `${meta.serie} — ${meta.tome ? 'Tome ' + meta.tome : 'n° ' + meta.numero}` : duChemin.titre) || 'Sans titre').slice(0, 512);
            if (l) {
                await pool.query('UPDATE local_imports SET title = ?, type = ?, size = ?, mtime = ?, meta = ? WHERE id = ?',
                    [titre, type, st.size, mtime, meta ? JSON.stringify(meta) : null, l.id]);
                bilan.modifies++;
            } else {
                await pool.query(
                    `INSERT INTO local_imports (user_id, title, type, filename, size, meta, dossier_id, chemin, mtime)
                     VALUES (?, ?, ?, '', ?, ?, ?, ?, ?)`,
                    [d.user_id, titre, type, st.size, meta ? JSON.stringify(meta) : null, d.id, rel, mtime]);
                bilan.ajoutes++;
            }
        }
        const partis = lignes.filter((l) => !vus.has(l.chemin)).map((l) => l.id);
        for (let i = 0; i < partis.length; i += 500) {
            const [r] = await pool.query('DELETE FROM local_imports WHERE id IN (?) AND dossier_id = ?', [partis.slice(i, i + 500), d.id]);
            bilan.retires += r.affectedRows;
        }
        bilan.total = fichiers.length;
        await pool.query('UPDATE dossiers_surveilles SET erreur = ?, dernier_passage = NOW(), nb_fichiers = ?, nb_non_lus = ? WHERE id = ?',
            [tronque ? `Seuls les ${MAX_FICHIERS} premiers fichiers sont suivis.` : null, fichiers.length, nonLus, d.id]);
        return bilan;
    })().finally(() => enCours.delete(dossierId));
    enCours.set(dossierId, p);
    return p;
}

function metaOutils() { return { validerMeta: require('../controllers/local.controller')._validerMeta }; }

async function tour() {
    let ids = [];
    try { [ids] = await pool.query('SELECT id FROM dossiers_surveilles'); } catch (e) { return; }   // migration pas encore passée
    for (const { id } of ids) {
        try { await analyser(id); } catch (e) { console.warn('[dossiers] passage :', e.code || e.message); }
    }
}

function demarrer() {
    setTimeout(() => tour(), 60 * 1000).unref();
    setInterval(() => tour(), PERIODE_MS).unref();
}

module.exports = { analyserChemin, comicInfo, opf, metaArchive, validerChemin, cheminFichier, parcourir, analyser, tour, demarrer, PERIODE_MS };
