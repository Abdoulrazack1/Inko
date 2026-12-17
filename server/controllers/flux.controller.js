// ============================================================
// flux.controller.js — MAJ-06 : flux RSS des nouveautés, agenda ICS des sorties
// ------------------------------------------------------------
// Un lecteur de flux (Feedly, NetNewsWire, Thunderbird) ou un agenda (Google
// Agenda, Calendrier, Outlook) s'abonne à une ADRESSE et la relit seul : il
// ne sait ni se connecter, ni envoyer un en-tête. L'adresse porte donc un
// jeton, comme les flux privés d'un agenda partagé :
//   · un jeton à part, créé depuis Paramètres, montré UNE fois, gardé en
//     empreinte ;
//   · il n'ouvre que ces deux flux, en lecture ;
//   · le révoquer (ou en créer un autre) coupe aussitôt l'ancienne adresse.
//
// Le flux RSS reprend les notifications « nouveau chapitre » déjà écrites par
// la vérification de fond : rien n'est interrogé chez les sources à la
// lecture. L'agenda place la prochaine sortie probable des séries suivies à
// rythme régulier (dernière parution + rythme mesuré), en journée entière.
// ============================================================
'use strict';
const crypto = require('crypto');
const { pool } = require('../config/db');

const PREFIXE = 'inkf_';
const empreinte = (jeton) => crypto.createHash('sha256').update(String(jeton)).digest('hex');
const xml = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const JOUR = 86400000;

/** Base absolue des liens : celle par laquelle le flux a été demandé. */
const baseDe = (req) => `${req.protocol}://${req.get('host')}`;
const adresses = (req, jeton) => ({
    rss: `${baseDe(req)}/api/flux/${jeton}/nouveautes.rss`,
    ics: `${baseDe(req)}/api/flux/${jeton}/sorties.ics`,
});

// ── Gestion, depuis l'application (session ordinaire) ──

// GET /me/flux
async function etat(req, res, next) {
    try {
        const [[row]] = await pool.query('SELECT created_at, last_used_at FROM flux_prives WHERE user_id = ?', [req.user.id]);
        res.json({ actif: !!row, creeLe: row ? row.created_at : null, utiliseLe: row ? row.last_used_at : null });
    } catch (e) { next(e); }
}

// POST /me/flux — crée ou remplace le jeton ; les adresses sont rendues UNE fois.
async function creer(req, res, next) {
    try {
        const jeton = PREFIXE + crypto.randomBytes(24).toString('base64url');
        await pool.query(
            `INSERT INTO flux_prives (user_id, token_hash) VALUES (?, ?)
             ON DUPLICATE KEY UPDATE token_hash = VALUES(token_hash), created_at = CURRENT_TIMESTAMP, last_used_at = NULL`,
            [req.user.id, empreinte(jeton)]);
        res.status(201).json({ actif: true, ...adresses(req, jeton) });
    } catch (e) { next(e); }
}

// DELETE /me/flux
async function revoquer(req, res, next) {
    try {
        await pool.query('DELETE FROM flux_prives WHERE user_id = ?', [req.user.id]);
        res.json({ ok: true });
    } catch (e) { next(e); }
}

// ── Les flux (jeton dans l'adresse) ──

async function authFlux(req, res, next) {
    const jeton = String(req.params.jeton || '');
    if (!jeton.startsWith(PREFIXE) || jeton.length > 80) return res.status(404).type('text/plain; charset=utf-8').send('Flux introuvable');
    try {
        const [[row]] = await pool.query(
            `SELECT u.id, u.username, u.banned FROM flux_prives f JOIN users u ON u.id = f.user_id WHERE f.token_hash = ?`,
            [empreinte(jeton)]);
        // 404 et non 401 : un lecteur de flux qui reçoit 401 redemande un mot
        // de passe qu'il n'y a pas ; une adresse révoquée n'existe plus.
        if (!row || row.banned) return res.status(404).type('text/plain; charset=utf-8').send('Flux introuvable ou révoqué');
        req.user = { id: row.id, username: row.username };
        pool.query('UPDATE flux_prives SET last_used_at = CURRENT_TIMESTAMP WHERE user_id = ?', [row.id]).catch(() => {});
        res.set('Cache-Control', 'private, max-age=900');
        res.set('X-Robots-Tag', 'noindex');
        next();
    } catch (e) { next(e); }
}

/** Lien absolu depuis un lien d'application (« serie.html?… » ou « /serie.html?… »). */
function absolu(base, lien) {
    const l = String(lien || '');
    if (/^https?:\/\//i.test(l)) return l;
    return base + '/' + l.replace(/^\/+/, '');
}

/** Le flux RSS 2.0. Pure, testée. */
function rss({ base, utilisateur, notifs }) {
    const items = notifs.map(n => {
        const d = new Date(n.created_at);
        const date = Number.isNaN(d.getTime()) ? new Date(0) : d;
        const lien = absolu(base, n.link || 'nouveautes.html');
        return `    <item>
      <title>${xml(n.title || 'Nouveau chapitre')}</title>
      <link>${xml(lien)}</link>
      <guid isPermaLink="false">inko-notif-${xml(n.id)}</guid>
      <pubDate>${date.toUTCString()}</pubDate>${n.body ? `
      <description>${xml(n.body)}</description>` : ''}
    </item>`;
    }).join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>${xml(`Nouveautés Inko de ${utilisateur}`)}</title>
    <link>${xml(base + '/nouveautes.html')}</link>
    <description>Nouveaux chapitres des séries suivies.</description>
    <language>fr</language>
${items}
  </channel>
</rss>
`;
}

/** Prochaine sortie probable d'une série à rythme régulier, ou null. Pure, testée. */
function prochaineSortie(f, maintenant = Date.now()) {
    if (!f.latest_at || !['hebdo', 'mensuel'].includes(f.rythme)) return null;
    const jours = Number(f.rythme_jours);
    if (!Number.isFinite(jours) || jours < 1 || jours > 60) return null;
    const derniere = new Date(f.latest_at).getTime();
    if (!Number.isFinite(derniere)) return null;
    let t = derniere + jours * JOUR;
    // Une sortie manquée glisse au rythme suivant, sans remonter au-delà
    // d'une semaine dans le passé : l'agenda montre ce qui vient.
    while (t < maintenant - 7 * JOUR) t += jours * JOUR;
    if (t > maintenant + 62 * JOUR) return null;
    return new Date(t);
}

const icsTexte = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const icsJour = (d) => `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
/** Plie une ligne ICS à 75 octets (RFC 5545 §3.1). */
function plier(ligne) {
    const b = Buffer.from(ligne, 'utf8');
    if (b.length <= 75) return ligne;
    const morceaux = [];
    let i = 0, premier = true;
    while (i < b.length) {
        let n = premier ? 75 : 74;
        // Ne pas couper un caractère UTF-8 en deux.
        while (i + n < b.length && (b[i + n] & 0xC0) === 0x80) n--;
        morceaux.push((premier ? '' : ' ') + b.slice(i, i + n).toString('utf8'));
        i += n; premier = false;
    }
    return morceaux.join('\r\n');
}

/** L'agenda ICS. Pure, testée. */
function ics({ base, utilisateur, favoris, maintenant = Date.now() }) {
    const stamp = new Date(maintenant).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const evts = [];
    for (const f of favoris) {
        const d = prochaineSortie(f, maintenant);
        if (!d) continue;
        const fin = new Date(d.getTime() + JOUR);
        const lien = `${base}/serie.html?id=${encodeURIComponent(f.manga_id)}&source=${encodeURIComponent(f.source || '')}`;
        evts.push(['BEGIN:VEVENT',
            `UID:inko-${icsTexte(f.source || 'source')}-${icsTexte(f.manga_id)}-${icsJour(d)}`,
            `DTSTAMP:${stamp}`,
            `DTSTART;VALUE=DATE:${icsJour(d)}`,
            `DTEND;VALUE=DATE:${icsJour(fin)}`,
            `SUMMARY:${icsTexte(`${f.title || f.manga_id} : sortie probable`)}`,
            `DESCRIPTION:${icsTexte(`Rythme ${f.rythme === 'hebdo' ? 'hebdomadaire' : 'mensuel'} (tous les ${f.rythme_jours} jours). Estimation d'après les dernières parutions.`)}`,
            `URL:${lien}`,
            'TRANSP:TRANSPARENT',
            'END:VEVENT'].map(plier).join('\r\n'));
    }
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Inko//Sorties//FR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
        plier(`X-WR-CALNAME:${icsTexte(`Sorties Inko de ${utilisateur}`)}`), ...evts, 'END:VCALENDAR', ''].join('\r\n');
}

// GET /flux/:jeton/nouveautes.rss
async function servirRss(req, res, next) {
    try {
        const [notifs] = await pool.query(
            `SELECT id, title, body, link, created_at FROM notifications
              WHERE user_id = ? AND type = 'chapter' ORDER BY created_at DESC, id DESC LIMIT 50`, [req.user.id]);
        res.type('application/rss+xml; charset=utf-8').send(rss({ base: baseDe(req), utilisateur: req.user.username, notifs }));
    } catch (e) { next(e); }
}

// GET /flux/:jeton/sorties.ics
async function servirIcs(req, res, next) {
    try {
        const [favoris] = await pool.query(
            `SELECT manga_id, source, title, latest_at, rythme, rythme_jours FROM favorites
              WHERE user_id = ? AND rythme IN ('hebdo', 'mensuel') AND latest_at IS NOT NULL`, [req.user.id]);
        res.type('text/calendar; charset=utf-8').send(ics({ base: baseDe(req), utilisateur: req.user.username, favoris }));
    } catch (e) { next(e); }
}

module.exports = { etat, creer, revoquer, authFlux, servirRss, servirIcs, rss, ics, prochaineSortie, plier, absolu, PREFIXE };
