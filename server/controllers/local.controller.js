// ============================================================
// local.controller.js — Import de fichiers locaux (EPUB, CBZ, PDF, livres audio)
// ------------------------------------------------------------
// Téléversement via multipart (multer), stockage sur disque dans
// server/uploads/<userId>/, métadonnées en base (local_imports).
// Les fichiers ne sont PAS servis statiquement : accès via endpoint
// authentifié + vérification de propriété.
// ============================================================
const path   = require('path');
const fs     = require('fs');
const multer = require('multer');
const { pool } = require('../config/db');
const audio = require('../lib/audio-fichier');   // FMT-08

const UPLOAD_ROOT = require('../lib/dossiers').dossierImports();   // DAT-24 : hors du dossier d'installation
// .cbr retiré (audit N9) : le lecteur intégré ne lit pas le RAR — refuser à
// l'upload avec un message clair plutôt que de laisser découvrir à la lecture.
const ALLOWED = { '.cbz': 'cbz', '.epub': 'epub', '.zip': 'cbz', '.pdf': 'pdf', ...audio.TYPES };
const MAX_FICHIER = 300 * 1024 * 1024;
const MAX_AUDIO = 1024 * 1024 * 1024;   // vingt heures en 96 kbit/s : 860 Mo

const storage = multer.diskStorage({
    destination(req, _file, cb) {
        const dir = path.join(UPLOAD_ROOT, String(req.user.id));
        fs.mkdir(dir, { recursive: true }, (err) => cb(err, dir));
    },
    filename(_req, file, cb) {
        const ext = (path.extname(file.originalname) || '').toLowerCase();
        cb(null, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`);
    },
});

const upload = multer({
    storage,
    limits: { fileSize: MAX_AUDIO },             // les autres formats sont revus à 300 Mo après réception
    fileFilter(_req, file, cb) {
        const ext = (path.extname(file.originalname) || '').toLowerCase();
        if (ALLOWED[ext]) return cb(null, true);
        if (ext === '.cbr') return cb(new Error('CBR (archive RAR) non supporté : convertis-le en CBZ (ZIP)'));
        cb(new Error('Format non supporté : EPUB, PDF, CBZ, M4B ou MP3 uniquement'));
    },
}).single('file');

// Audit §5 : plafond CUMULÉ par utilisateur (300 Mo max par fichier ne
// bornait pas le volume total — un compte pouvait remplir le disque du hub).
const QUOTA_MB = parseInt(process.env.LOCAL_IMPORT_QUOTA_MB || '2048', 10);   // 2 Go par défaut

// Audit SEC-14 : le type était décidé sur la SEULE extension du nom de fichier.
// Un fichier renommé en .cbz passait quel que soit son contenu. On lit les
// octets d'en-tête, qui ne mentent pas :
//   ZIP (CBZ et EPUB sont des ZIP) : 50 4B 03 04 / 05 06 / 07 08
//   PDF                            : 25 50 44 46  ("%PDF")
//   M4B, M4A                       : « ftyp » au cinquième octet ; MP3 : « ID3 » ou une trame
// Le contrôle reste tolérant sur les variantes de ZIP (vide, segmenté).
function sniffType(filePath) {
    let fd;
    try {
        fd = fs.openSync(filePath, 'r');
        const buf = Buffer.alloc(12);
        fs.readSync(fd, buf, 0, 12, 0);
        if (buf[0] === 0x50 && buf[1] === 0x4B &&
            ((buf[2] === 0x03 && buf[3] === 0x04) ||
             (buf[2] === 0x05 && buf[3] === 0x06) ||
             (buf[2] === 0x07 && buf[3] === 0x08))) return 'zip';
        if (buf.toString('latin1', 0, 4) === '%PDF') return 'pdf';
        if (buf[0] === 0x52 && buf[1] === 0x61 && buf[2] === 0x72 && buf[3] === 0x21) return 'rar';
        return audio.genreDe(buf) || 'inconnu';
    } catch (e) { return 'illisible'; }
    finally { if (fd !== undefined) { try { fs.closeSync(fd); } catch (e) { /* déjà fermé */ } } }
}

const validerVignette = require('../lib/vignette').valider;   // AMEL-25

// FMT-03 : ce que le fichier dit de lui-même (ComicInfo.xml, OPF d'un EPUB),
// lu par le client. Donnée fournie par l'utilisateur : on ne garde que les
// champs connus, en texte brut, bornés — le reste est jeté sans erreur.
// `fichier` et `octets` : nom et taille d'origine, pour reconnaître un fichier déjà importé (FMT-04).
const META_TEXTES = { titre: 300, serie: 300, numero: 12, tome: 12, resume: 2000, langue: 12, editeur: 200, notes: 4000, fichier: 300, piste: 12 };
const META_LISTES = { auteurs: 20, narrateurs: 20, genres: 30 };
function validerMeta(v) {
    if (typeof v !== 'string' || !v || v.length > 20000) return null;
    let o;
    try { o = JSON.parse(v); } catch (e) { return null; }
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
    const r = {};
    const texte = (x, max) => (typeof x === 'string' || typeof x === 'number') ? String(x).replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, max) : '';
    for (const [k, max] of Object.entries(META_TEXTES)) { const t = texte(o[k], max); if (t) r[k] = t; }
    for (const [k, max] of Object.entries(META_LISTES)) {
        if (!Array.isArray(o[k])) continue;
        const l = [...new Set(o[k].map((x) => texte(x, 120)).filter(Boolean))].slice(0, max);
        if (l.length) r[k] = l;
    }
    if (Number.isInteger(o.annee) && o.annee >= 1500 && o.annee <= 2100) r.annee = o.annee;
    if (Number.isSafeInteger(o.octets) && o.octets > 0) r.octets = o.octets;
    // FMT-08 : un livre audio. `piste` range les MP3 d'un même livre ; `pochette` dit que le fichier porte une image.
    if (Number.isInteger(o.duree) && o.duree > 0 && o.duree < 4e6) r.duree = o.duree;
    if (o.pochette === true) r.pochette = true;
    return Object.keys(r).length ? r : null;
}
function lireMeta(v) {
    if (!v) return null;
    try { return JSON.parse(v); } catch (e) { return null; }
}

// Le chemin du fichier reçu est construit par NOTRE `storage` (dossier de
// l'utilisateur + nom horodaté, extension tirée d'une liste fermée) : il ne
// peut pas sortir de UPLOAD_ROOT. On le vérifie quand même avant d'y toucher —
// une régression future de `storage` ne doit pas ouvrir un accès disque.
function cheminTeleverse(p) {
    const abs = path.resolve(p);
    if (!abs.startsWith(UPLOAD_ROOT + path.sep)) throw new Error('chemin hors du dossier des imports');
    return abs;
}

// POST /api/library/import/local — téléverse un fichier
function importLocal(req, res, next) {
    upload(req, res, async (err) => {
        if (err) return res.status(400).json({ error: err.message });
        if (!req.file) return res.status(400).json({ error: 'Aucun fichier reçu' });
        let fichier;
        try { fichier = cheminTeleverse(req.file.path); }
        catch (e) { return res.status(400).json({ error: 'Fichier reçu invalide' }); }

        // Vérification du contenu réel avant tout enregistrement (audit SEC-14)
        const extRaw = (path.extname(req.file.originalname) || '').toLowerCase();
        const declared = ALLOWED[extRaw] || 'cbz';
        const actual = sniffType(fichier);
        const expected = declared === 'pdf' || audio.estAudio(declared) ? declared : 'zip';   // cbz et epub sont des ZIP
        if (actual !== expected) {
            // Effacé AVANT de répondre, comme au refus pour quota : un appel
            // qui suit ne doit pas trouver le fichier refusé.
            try { fs.unlinkSync(fichier); } catch (e) { /* déjà parti */ }
            const detail = actual === 'rar'
                ? 'ce fichier est une archive RAR (CBR), pas un ZIP — convertis-le en CBZ'
                : `contenu détecté : ${actual}`;
            return res.status(400).json({
                error: `Le contenu du fichier ne correspond pas à son extension (${extRaw}) — ${detail}.`,
            });
        }

        if (!audio.estAudio(declared) && req.file.size > MAX_FICHIER) {
            try { fs.unlinkSync(fichier); } catch (e) { /* déjà parti */ }
            return res.status(413).json({ error: 'Fichier trop volumineux : 300 Mo au plus, 1 Go pour un livre audio.' });
        }

        try {
            const [[used]] = await pool.query(
                'SELECT COALESCE(SUM(size), 0) AS total FROM local_imports WHERE user_id = ? AND dossier_id IS NULL',   // FMT-02 : un dossier surveillé ne prend pas de place
                [req.user.id]
            );
            // CPT-15 : un administrateur peut fixer un quota propre à ce compte.
            const quota = await require('../lib/quotas-comptes').quotaImports(req.user.id, QUOTA_MB);
            if (Number(used.total) + req.file.size > quota) {
                // Retiré AVANT de répondre : un client qui relit la place juste
                // après le refus ne doit pas y trouver le fichier refusé.
                try { fs.unlinkSync(fichier); } catch (e) { /* déjà parti */ }
                const usedMb = Math.round(Number(used.total) / 1048576);
                return res.status(413).json({
                    error: `Quota de stockage atteint (${usedMb} Mo utilisés sur ${Math.round(quota / 1048576)} Mo). Supprime d'anciens imports pour libérer de la place.`,
                });
            }
            const ext  = (path.extname(req.file.originalname) || '').toLowerCase();
            const type = ALLOWED[ext] || 'cbz';
            const title = (req.body.title || path.basename(req.file.originalname, ext) || 'Sans titre')
                .replace(/[._]+/g, ' ').trim().slice(0, 512);
            // Audit AMEL-25 : vignette extraite du fichier PAR LE CLIENT (il
            // décompresse déjà pour lire, le serveur n'a pas à le refaire).
            // On ne fait donc que valider ce qui arrive — c'est une donnée
            // fournie par l'utilisateur, elle finira dans un attribut `src` :
            //   · uniquement une data-URI d'image, jamais une URL distante
            //     (sinon on offrirait un traceur logé dans la bibliothèque) ;
            //   · bornée en taille, pour qu'un envoi malveillant ne remplisse
            //     pas la base à coups de MEDIUMTEXT.
            const cover = validerVignette(req.body.cover);
            const meta = validerMeta(req.body.meta);
            const [r] = await pool.query(
                'INSERT INTO local_imports (user_id, title, type, filename, size, cover, meta) VALUES (?, ?, ?, ?, ?, ?, ?)',
                [req.user.id, title, type, req.file.filename, req.file.size, cover, meta ? JSON.stringify(meta) : null]
            );
            res.json({ id: r.insertId, title, type, size: req.file.size, cover, meta });
        } catch (e) {
            fs.unlink(fichier, () => {});   // rollback du fichier si l'insert échoue
            next(e);
        }
    });
}

// GET /api/library/local — liste les imports de l'utilisateur
async function listLocal(req, res, next) {
    try {
        const [rows] = await pool.query(
            'SELECT id, title, type, size, cover, meta, created_at, dossier_id FROM local_imports WHERE user_id = ? ORDER BY created_at DESC',
            [req.user.id]
        );
        const imageDedans = (type, meta) => (audio.estAudio(type) ? Boolean(meta && meta.pochette) : type !== 'pdf');
        const items = rows.map(r => ({ ...r, meta: lireMeta(r.meta) })).map(({ meta, ...r }) => ({
            id: r.id, title: r.title, type: r.type, size: r.size,
            // FMT-02 : sans vignette choisie, la première planche, lue dans l'archive par le hub.
            cover: r.cover || (r.dossier_id && imageDedans(r.type, meta) ? `/api/library/local/${r.id}/couverture` : null),
            meta, createdAt: r.created_at,
            ...(r.dossier_id ? { dossier: r.dossier_id } : {}),
        }));
        // Audit AMEL-105 : le quota n'existait que dans le message de REFUS.
        // L'utilisateur téléversait donc un fichier de 300 Mo pour apprendre à
        // la fin qu'il n'y avait plus de place. L'état est renvoyé avec la
        // liste — aucun appel supplémentaire, la page l'affiche avant l'import.
        const utilise = items.reduce((n, it) => n + (it.dossier ? 0 : (+it.size || 0)), 0);
        res.json({
            items,
            quota: {
                utilise,
                total: await require('../lib/quotas-comptes').quotaImports(req.user.id, QUOTA_MB),
                maxFichier: MAX_FICHIER,
                maxAudio: MAX_AUDIO,
            },
        });
    } catch (e) { next(e); }
}

/** La ligne d'un fichier d'un compte, avec son chemin sur le disque (vérifié). Sert aussi à l'OPDS et à KOReader. */
async function cheminLocal(userId, id) {
    const [[row]] = await pool.query(
        `SELECT l.id, l.title, l.type, l.filename, l.chemin, l.dossier_id, l.meta, l.koreader_md5, d.chemin AS dossier
           FROM local_imports l LEFT JOIN dossiers_surveilles d ON d.id = l.dossier_id
          WHERE l.id = ? AND l.user_id = ?`,
        [parseInt(id, 10), userId]);
    if (!row) return null;
    row.abs = row.dossier_id
        ? (row.dossier ? require('../lib/dossier-surveille').cheminFichier(row.dossier, row.chemin) : null)
        : path.join(UPLOAD_ROOT, String(userId), path.basename(row.filename));
    return row;
}
const ligneFichier = (req) => cheminLocal(req.user.id, req.params.id);

// GET /api/library/local/:id/couverture — la première planche d'une archive (FMT-02)
async function couvertureLocale(req, res, next) {
    try {
        const row = await ligneFichier(req);
        if (!row || !row.abs || row.type === 'pdf') return res.status(404).end();
        if (audio.estAudio(row.type)) return envoyerPochette(res, row.abs);
        const zip = require('../lib/zip-lecture');
        let img = null, e = null;
        try { e = zip.premiereImage(zip.entrees(row.abs)); img = e && zip.lire(row.abs, e, 8 * 1024 * 1024); } catch (err) { img = null; }
        if (!img) return res.status(404).end();
        const ext = e.nom.split('.').pop().toLowerCase();
        res.set('Content-Type', { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif' }[ext] || 'application/octet-stream');
        res.set('Cache-Control', 'private, max-age=86400');
        res.set('X-Content-Type-Options', 'nosniff');
        res.end(img);
    } catch (err) { next(err); }
}

// ── Livres audio (FMT-08) ────────────────────────────────────
/** La couverture rangée dans un M4B ou un MP3, à sa vraie taille. */
function envoyerPochette(res, abs) {
    let p = null;
    try { p = audio.lire(abs, { image: true }).pochette; } catch (e) { p = null; }
    if (!p || !p.octets) return res.status(404).end();
    res.set({ 'Content-Type': p.mime, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
    return res.end(Buffer.from(p.octets));
}

// GET /api/library/local/:id/audio — durée, chapitres, et où écouter
async function audioLocal(req, res, next) {
    try {
        const row = await ligneFichier(req);
        if (!row || !audio.estAudio(row.type)) return res.status(404).json({ error: 'Livre audio introuvable' });
        if (!row.abs || !fs.existsSync(row.abs)) return res.status(404).json({ error: 'Fichier manquant sur le disque' });
        let a;
        // Un fichier que l'analyse ne comprend pas s'écoute quand même, sans chapitres.
        try { a = audio.lire(row.abs); } catch (e) { a = { duree: 0, chapitres: [] }; }
        const flux = `/library/local/flux/${audio.jeton(req.user, row.id)}`;
        res.json({
            id: row.id, title: row.title, type: row.type, meta: lireMeta(row.meta),
            duree: a.duree || 0, chapitres: a.chapitres || [], flux, pochette: a.pochette ? `${flux}/couverture` : null,
        });
    } catch (e) { next(e); }
}

/** Le fichier qu'un jeton d'écoute désigne, si le compte y a toujours droit. */
async function fichierDuJeton(t) {
    const j = audio.lireJeton(t);
    if (!j) return null;
    const [[u]] = await pool.query('SELECT banned, token_version FROM users WHERE id = ?', [j.u]);
    if (!u || u.banned || (u.token_version || 0) !== j.tv) return null;
    const row = await cheminLocal(j.u, j.f);
    return row && row.abs && audio.estAudio(row.type) && fs.existsSync(row.abs) ? row : null;
}

// GET /api/library/local/flux/:jeton — le son, par morceaux (Range) : sauter
// au chapitre 12 ne fait pas venir les onze premiers.
async function fluxAudio(req, res, next) {
    try {
        const row = await fichierDuJeton(req.params.jeton);
        if (!row) return res.status(404).json({ error: 'Cette adresse d’écoute n’est plus valable.' });
        res.set({ 'Content-Type': audio.MIME[row.type], 'Cache-Control': 'private, max-age=43200', 'X-Content-Type-Options': 'nosniff' });
        return res.sendFile(row.abs, { cacheControl: false, dotfiles: 'allow' }, (e) => { if (e && !res.headersSent) next(e); });
    } catch (e) { return next(e); }
}
async function fluxCouverture(req, res, next) {
    try {
        const row = await fichierDuJeton(req.params.jeton);
        return row ? envoyerPochette(res, row.abs) : res.status(404).end();
    } catch (e) { return next(e); }
}

// GET /api/library/local/:id/file — sert le fichier (propriétaire uniquement)
async function getLocalFile(req, res, next) {
    try {
        const row = await ligneFichier(req);
        if (!row) return res.status(404).json({ error: 'Fichier introuvable' });
        const fp = row.abs;
        if (!fp || !fs.existsSync(fp)) return res.status(404).json({ error: 'Fichier manquant sur le disque' });
        res.set('Content-Type', 'application/octet-stream');
        res.set('Cache-Control', 'private, max-age=86400');
        fs.createReadStream(fp).pipe(res);
    } catch (e) { next(e); }
}

// DELETE /api/library/local/:id — supprime l'import (DB + disque)
async function deleteLocal(req, res, next) {
    try {
        const [[row]] = await pool.query(
            'SELECT filename, dossier_id FROM local_imports WHERE id = ? AND user_id = ?',
            [parseInt(req.params.id, 10), req.user.id]
        );
        if (!row) return res.status(404).json({ error: 'Introuvable' });
        // FMT-02 : le fichier reviendrait au prochain passage. Inko ne touche pas aux fichiers du dossier.
        if (row.dossier_id) return res.status(409).json({ error: 'Ce fichier vient d’un dossier surveillé : retire-le du dossier sur le disque, ou retire le dossier dans Paramètres.', code: 'DOSSIER_SURVEILLE' });
        await pool.query('DELETE FROM local_imports WHERE id = ? AND user_id = ?',
            [parseInt(req.params.id, 10), req.user.id]);
        fs.unlink(path.join(UPLOAD_ROOT, String(req.user.id), row.filename), () => {});
        res.json({ ok: true });
    } catch (e) { next(e); }
}

// PUT /api/library/local/:id — la fiche d'un fichier importé (FMT-05) :
// titre, couverture, série, auteurs, genres, résumé et notes personnelles.
// Corps : { title?, meta?, cover? } ; `cover: null` retire la couverture.
async function modifierLocal(req, res, next) {
    try {
        const id = parseInt(req.params.id, 10);
        const [[row]] = await pool.query('SELECT id, title, type, size, cover, meta, created_at FROM local_imports WHERE id = ? AND user_id = ?', [id, req.user.id]);
        if (!row) return res.status(404).json({ error: 'Introuvable' });
        const b = req.body || {};
        const champs = [], valeurs = [];
        if (b.title !== undefined) {
            const t = typeof b.title === 'string' ? b.title.replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, 512) : '';
            if (!t) return res.status(400).json({ error: 'Le titre ne peut pas être vide.' });
            champs.push('title = ?'); valeurs.push(t); row.title = t;
        }
        if (b.meta !== undefined) {
            const m = b.meta === null ? null : validerMeta(JSON.stringify(b.meta));
            champs.push('meta = ?'); valeurs.push(m ? JSON.stringify(m) : null); row.meta = m ? JSON.stringify(m) : null;
        }
        if (b.cover !== undefined) {
            const c = b.cover === null ? null : validerVignette(b.cover);
            if (b.cover !== null && !c) return res.status(400).json({ error: 'Cette image ne peut pas servir de couverture (format ou taille).' });
            champs.push('cover = ?'); valeurs.push(c); row.cover = c;
        }
        if (champs.length) await pool.query(`UPDATE local_imports SET ${champs.join(', ')} WHERE id = ? AND user_id = ?`, [...valeurs, id, req.user.id]);
        res.json({ id: row.id, title: row.title, type: row.type, size: row.size, cover: row.cover || null, meta: lireMeta(row.meta), createdAt: row.created_at });
    } catch (e) { next(e); }
}

module.exports = { audioLocal, fluxAudio, fluxCouverture, cheminLocal, importLocal, listLocal, getLocalFile, couvertureLocale, deleteLocal, modifierLocal, _validerMeta: validerMeta };
