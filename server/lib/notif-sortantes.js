// ============================================================
// lib/notif-sortantes.js — les nouveautés vers ntfy, Gotify ou un webhook (FEA-30)
// ------------------------------------------------------------
// Un hub auto-hébergé a souvent déjà son propre canal de notification. Ce
// module y relaie les notifications d'Inko, en plus du Web Push et de FCM,
// par le même point d'appel (lib/push.js → sendPush).
//
//   NOTIF_SORTANTE_URL     adresse http(s) : https://ntfy.sh/mon-sujet,
//                          https://gotify.exemple/message, ou un webhook ;
//   NOTIF_SORTANTE_FORMAT  json (défaut) | ntfy | gotify ;
//   NOTIF_SORTANTE_JETON   jeton du service (ntfy : Bearer ; Gotify : clé
//                          d'application), facultatif.
//
// Seules les notifications des ADMINISTRATEURS partent : c'est un canal
// d'instance, réglé par son propriétaire. Sur un hub à plusieurs comptes, ce
// que lisent les autres n'a rien à faire dans le canal de l'administrateur.
// Comme le reste des notifications : un échec ne fait jamais échouer
// l'action qui l'a déclenchée, et ne bloque pas plus de dix secondes.
// ============================================================
'use strict';

const FORMATS = ['json', 'ntfy', 'gotify'];

function configuration() {
    const url = process.env.NOTIF_SORTANTE_URL;
    if (!url || !/^https?:\/\//i.test(url)) return null;
    const format = FORMATS.includes(process.env.NOTIF_SORTANTE_FORMAT) ? process.env.NOTIF_SORTANTE_FORMAT : 'json';
    return { url, format, jeton: process.env.NOTIF_SORTANTE_JETON || '' };
}

/** La requête à envoyer, pour un format donné (pure : testable sans réseau). */
function requete(c, /** @type {any} */ { title, body, link, type } = {}) {
    const titre = String(title || 'Inko').slice(0, 200);
    const corps = String(body || '').slice(0, 2000);
    if (c.format === 'ntfy') {
        const entetes = { 'Content-Type': 'text/plain; charset=utf-8', Title: `=?UTF-8?B?${Buffer.from(titre).toString('base64')}?=`, Tags: 'books' };
        if (c.jeton) entetes.Authorization = 'Bearer ' + c.jeton;
        // Un lien absolu seulement : un chemin du hub ne s'ouvrirait nulle part.
        if (/^https?:\/\//.test(link || '')) entetes.Click = link;
        return { method: 'POST', headers: entetes, body: corps || titre };
    }
    if (c.format === 'gotify') {
        const entetes = { 'Content-Type': 'application/json' };
        if (c.jeton) entetes['X-Gotify-Key'] = c.jeton;
        return { method: 'POST', headers: entetes, body: JSON.stringify({ title: titre, message: corps || titre, priority: 5 }) };
    }
    const entetes = { 'Content-Type': 'application/json' };
    if (c.jeton) entetes.Authorization = 'Bearer ' + c.jeton;
    return { method: 'POST', headers: entetes, body: JSON.stringify({ title: titre, body: corps, link: link || null, type: type || 'info', source: 'inko' }) };
}

/** Relaie une notification si le canal est configuré et le compte administrateur. */
async function relayer(pool, userId, payload) {
    const c = configuration();
    if (!c || !userId) return { envoye: false, raison: 'non configuré' };
    try {
        const [[u]] = await pool.query('SELECT role FROM users WHERE id = ?', [userId]);
        if (!u || u.role !== 'admin') return { envoye: false, raison: 'compte non administrateur' };
    } catch (e) { return { envoye: false, raison: 'base' }; }
    const ctrl = new AbortController();
    const minuteur = setTimeout(() => ctrl.abort(), 10000);
    try {
        const r = await fetch(c.url, { ...requete(c, payload), signal: ctrl.signal });
        if (!r.ok) console.warn(`[notif] canal sortant : ${c.format} a répondu ${r.status}`);
        return { envoye: r.ok, statut: r.status };
    } catch (e) {
        console.warn('[notif] canal sortant injoignable :', e.name === 'AbortError' ? 'délai dépassé' : (e.code || e.message));
        return { envoye: false, raison: 'injoignable' };
    } finally { clearTimeout(minuteur); }
}

module.exports = { relayer, requete, configuration };
