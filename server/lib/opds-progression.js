// lib/opds-progression.js — les pages tournées sur une liseuse avancent la lecture (INT-01)
// ------------------------------------------------------------
// OPDS ne sait pas dire « j'en suis à la page 12 » : la liseuse demande une
// image, c'est tout. Mais beaucoup en demandent d'avance, et certaines
// chargent le chapitre entier dès l'ouverture. Prendre la dernière image
// demandée marquerait « lu » un chapitre à peine ouvert.
//
// Les demandes qui se suivent de près forment donc une rafale, et seule la
// PREMIÈRE compte : c'est la page que l'on regarde, les autres sont de
// l'avance. On écrit quand la rafale est passée.
//
// Et la lecture n'avance que vers l'avant : rouvrir le chapitre 1 sur la
// liseuse ne fait pas perdre le chapitre 300.
'use strict';
const { pool } = require('../config/db');
const { enregistrerPosition, marquerLu } = require('../controllers/compte/progression');

const PAUSE = parseInt(process.env.OPDS_RAFALE_MS || '2000', 10);
const APPAREIL = { id: 'opds', nom: 'Liseuse' };
const rafales = new Map();   // « compte|chapitre » → { premiere, minuterie, … }

async function ecrire({ user, source, serie, chapitre, numero, premiere, total, appareil = APPAREIL }) {
    const page = premiere + 1;
    const [[p]] = await pool.query('SELECT chapter_id, chapter_number, page FROM progress WHERE user_id = ? AND manga_id = ?', [user.id, serie]);
    const ou = p && p.chapter_number != null ? parseFloat(p.chapter_number) : null;
    const enArriere = p && (p.chapter_id === chapitre ? (p.page || 1) >= page : ou != null && numero != null && ou > numero);
    const req = { user, body: {}, headers: {}, appareil };
    if (!enArriere) await enregistrerPosition(req, serie, { chapterId: chapitre, chapter: numero, page, totalPages: total, source });
    if (page >= total) await marquerLu(req, { mangaId: serie, chapterId: chapitre, chapter: numero });
}

/** Une planche vient d'être demandée. N'attend rien : la liseuse a déjà son image. */
function noter(o) {
    const cle = `${o.user.id}|${o.chapitre}`;
    let r = rafales.get(cle);
    if (!r) { r = { ...o, premiere: o.page }; rafales.set(cle, r); }
    clearTimeout(r.minuterie);
    r.minuterie = setTimeout(() => {
        rafales.delete(cle);
        ecrire(r).catch((e) => console.warn('[opds] progression non enregistrée :', e.code || e.message));
    }, PAUSE);
    r.minuterie.unref();
}

module.exports = { noter, ecrire };
