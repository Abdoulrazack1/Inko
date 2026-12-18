// controllers/notif.controller.js — notifications in-app + abonnements Web Push
const { pool } = require('../config/db');
const { publicKey } = require('../lib/push');
const { RETENTION_JOURS } = require('../lib/notify');
const horaires = require('../lib/notif-horaires');
const frequences = require('../lib/frequences-categories');

// Services de notification des navigateurs (Chrome/Edge, Firefox, Windows, Safari).
const SERVICES_PUSH = ['googleapis.com', 'mozilla.com', 'mozaws.net', 'notify.windows.com', 'push.apple.com'];
function pushAutorise(endpoint) {
    let u;
    try { u = new URL(String(endpoint)); } catch (e) { return false; }
    if (u.protocol !== 'https:') return false;
    const hote = u.hostname.toLowerCase();
    const admis = SERVICES_PUSH.concat((process.env.PUSH_HOTES || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean));
    return admis.some(d => hote === d || hote.endsWith('.' + d));
}

// Clé publique VAPID (nécessaire au navigateur pour s'abonner)
function vapid(_req, res) {
    res.json({ publicKey: publicKey() });
}

// Ce que montre la cloche : ni reportée (pas encore revenue), ni archivée.
const VISIBLE = 'differee_au IS NULL AND archivee_au IS NULL';

async function list(req, res, next) {
    try {
        const limit  = Math.min(Math.max(parseInt(req.query.limit || '30', 10) || 30, 1), 100);   // API-14
        // Pagination (audit N3) : offset + total pour un « charger plus » —
        // avant, tout au-delà des 100 plus récentes était inaccessible.
        const offset = Math.max(0, parseInt(req.query.offset || '0', 10) || 0);
        // MAJ-07 : les archivées ont leur propre liste, hors de la cloche.
        const archives = req.query.archives === '1';
        const ou = `user_id = ? AND differee_au IS NULL AND archivee_au IS ${archives ? 'NOT ' : ''}NULL`;
        const [rows] = await pool.query(
            `SELECT id, type, title, body, link, actor, image, is_read, created_at, group_count, archivee_au
             FROM notifications WHERE ${ou} ORDER BY ${archives ? 'archivee_au' : 'created_at'} DESC LIMIT ? OFFSET ?`,
            [req.user.id, limit, offset]
        );
        const [[c]] = await pool.query(
            `SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0 AND ${VISIBLE}`, [req.user.id]
        );
        const [[tot]] = await pool.query(
            `SELECT COUNT(*) AS n FROM notifications WHERE ${ou}`, [req.user.id]
        );
        res.json({
            unread: c.n,
            total:  tot.n,
            items: rows.map(r => ({
                id: r.id, type: r.type, title: r.title, body: r.body,
                link: r.link, actor: r.actor, image: r.image, read: !!r.is_read, at: r.created_at,
                // Audit AMEL-53 : le nombre de parutions regroupées sous cette
                // ligne — l'UI en fait une pastille plutôt qu'une ligne de plus.
                count: r.group_count || 1,
                archivedAt: r.archivee_au || null,
            })),
        });
    } catch (e) { next(e); }
}

async function unreadCount(req, res, next) {
    try {
        const [[c]] = await pool.query(
            `SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0 AND ${VISIBLE}`, [req.user.id]
        );
        res.json({ unread: c.n });
    } catch (e) { next(e); }
}

async function markRead(req, res, next) {
    try {
        await pool.query('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND id = ?',
            [req.user.id, parseInt(req.params.id, 10)]);
        res.json({ ok: true });
    } catch (e) { next(e); }
}

async function markAllRead(req, res, next) {
    try {
        await pool.query(`UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0 AND ${VISIBLE}`, [req.user.id]);
        res.json({ ok: true });
    } catch (e) { next(e); }
}

// MAJ-07 : reporter. La notification quitte la cloche et y revient, non lue,
// à l'heure dite — par le même chemin que les heures calmes (differee_au).
const REPORTS = [1, 3, 24, 168];
async function reporter(req, res, next) {
    try {
        const heures = Number(req.body.heures);
        if (!REPORTS.includes(heures)) return res.status(400).json({ error: 'Durée : 1, 3, 24 ou 168 heures' });
        const quand = new Date(Date.now() + heures * 3600e3);
        const [r] = await pool.query(
            'UPDATE notifications SET differee_au = ?, is_read = 0, archivee_au = NULL WHERE user_id = ? AND id = ? AND differee_au IS NULL',
            [quand, req.user.id, parseInt(req.params.id, 10)]);
        if (!r.affectedRows) return res.status(404).json({ error: 'Notification introuvable' });
        res.json({ ok: true, jusqua: quand.toISOString() });
    } catch (e) { next(e); }
}

// MAJ-07 : archiver. Une notification qu'on veut garder échappe à « Effacer
// les lues » et à la purge des 30 jours ; elle est lue, et hors de la cloche.
async function archiver(req, res, next) {
    try {
        const oui = req.body.archive === true;
        const [r] = await pool.query(
            `UPDATE notifications SET archivee_au = ${oui ? 'NOW()' : 'NULL'}${oui ? ', is_read = 1' : ''} WHERE user_id = ? AND id = ? AND differee_au IS NULL`,
            [req.user.id, parseInt(req.params.id, 10)]);
        if (!r.affectedRows) return res.status(404).json({ error: 'Notification introuvable' });
        res.json({ ok: true, archive: oui });
    } catch (e) { next(e); }
}

// PAGE-10 : vider sa cloche. Le dernier chapitre connu vit dans les favoris :
// effacer une annonce ne la fait pas revenir au scan suivant.
async function effacer(req, res, next) {
    try {
        const portee = String(req.query.portee || '');
        if (portee !== 'lues' && portee !== 'toutes') return res.status(400).json({ error: 'portee : lues ou toutes' });
        const [r] = await pool.query(`DELETE FROM notifications WHERE user_id = ? AND ${VISIBLE}${portee === 'lues' ? ' AND is_read = 1' : ''}`, [req.user.id]);
        res.json({ ok: true, count: r.affectedRows || 0 });
    } catch (e) { next(e); }
}

// Enregistre un abonnement Web Push (service worker)
async function subscribe(req, res, next) {
    try {
        const { endpoint, keys } = req.body || {};
        if (!endpoint) return res.status(400).json({ error: 'endpoint requis' });
        // SEC-34 : n'importe quelle adresse était acceptée, et le serveur s'y
        // connectait à chaque nouveau chapitre — y compris une adresse de la
        // machine ou du réseau interne (rejoué). Seuls les services de
        // notification des navigateurs sont admis (PUSH_HOTES pour en ajouter).
        if (!pushAutorise(endpoint)) return res.status(400).json({ error: 'Adresse de notification refusée : elle doit appartenir à un service de notification de navigateur.', code: 'PUSH_REFUSE' });
        await pool.query(
            `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), p256dh = VALUES(p256dh), auth = VALUES(auth)`,
            [req.user.id, endpoint, keys?.p256dh || null, keys?.auth || null]
        );
        res.json({ ok: true });
    } catch (e) { next(e); }
}

// ── Réglages de notification (audit AMEL-54) ────────────────
// Le scan était global : toutes les séries suivies, toutes les 4 h, pour tout
// le monde. Une série qu'on suit sans vouloir en être averti n'existait pas,
// et il n'y avait aucun moyen d'espacer ou de couper les alertes sans se
// désabonner du push (ce qui laissait la cloche in-app continuer).
const FREQUENCES = [0, 4, 12, 24, 72];

async function getPrefs(req, res, next) {
    try {
        const [[u]] = await pool.query(
            'SELECT notif_every_hours, last_notif_scan, notif_calme, notif_resume, notif_categories FROM users WHERE id = ?', [req.user.id]);
        const [[c]] = await pool.query(
            'SELECT COUNT(*) AS suivies, COALESCE(SUM(notify > 0), 0) AS surveillees FROM favorites WHERE user_id = ?',
            [req.user.id]);
        res.json({
            everyHours: u?.notif_every_hours ?? 4,
            lastScan: u?.last_notif_scan || null,
            choices: FREQUENCES,
            calme: u?.notif_calme || null,            // MAJ-02 : « 22-7 »
            resume: u?.notif_resume ?? null,          // heure du résumé quotidien
            categories: frequences.lire(u?.notif_categories),   // MAJ-04
            watched: Number(c.surveillees) || 0,
            followed: Number(c.suivies) || 0,
            retentionDays: RETENTION_JOURS,
        });
    } catch (e) { next(e); }
}

async function setPrefs(req, res, next) {
    try {
        const c = req.body || {}, maj = {}, refus = (error) => res.status(400).json({ error });
        if (c.everyHours !== undefined) {
            maj.notif_every_hours = parseInt(c.everyHours, 10);
            if (!FREQUENCES.includes(maj.notif_every_hours)) return refus('Fréquence invalide (0, 4, 12, 24 ou 72 heures)');
        }
        if (c.calme !== undefined) {
            maj.notif_calme = c.calme ? horaires.plageValide(String(c.calme)) : null;
            if (c.calme && !maj.notif_calme) return refus('Heures calmes invalides (exemple : 22-7)');
        }
        if (c.resume !== undefined) {
            maj.notif_resume = c.resume === null ? null : Number(c.resume);
            if (c.resume !== null && !(Number.isInteger(maj.notif_resume) && maj.notif_resume >= 0 && maj.notif_resume <= 23)) return refus('Heure de résumé invalide (0 à 23)');
        }
        if (c.categories !== undefined) maj.notif_categories = frequences.ecrire(c.categories);
        if (!Object.keys(maj).length) return refus('Rien à régler');
        const fuseau = horaires.fuseauValide(c.fuseau);
        if (c.fuseau && fuseau) maj.notif_fuseau = fuseau;
        await pool.query('UPDATE users SET ? WHERE id = ?', [maj, req.user.id]);
        res.json({ ok: true, ...(maj.notif_every_hours !== undefined ? { everyHours: maj.notif_every_hours } : {}) });
    } catch (e) { next(e); }
}

// Surveiller / ne plus surveiller UNE série. Ne touche pas au favori : ne plus
// vouloir d'alerte n'est pas cesser de suivre.
async function setWatch(req, res, next) {
    try {
        // MAJ-03 : immédiate (1), groupée dans le résumé du jour (2), en sourdine (0).
        const v = req.body?.notify, niveau = v === 'groupee' ? 2 : (v !== false && v !== 0 ? 1 : 0);
        const [r] = await pool.query(
            'UPDATE favorites SET notify = ? WHERE user_id = ? AND manga_id = ?',
            [niveau, req.user.id, req.params.mangaId]);
        if (!r.affectedRows) return res.status(404).json({ error: 'Série absente de ta bibliothèque' });
        res.json({ ok: true, notify: niveau > 0, groupee: niveau === 2 });
    } catch (e) { next(e); }
}

module.exports = { list, unreadCount, markRead, markAllRead, effacer, reporter, archiver, subscribe, vapid, getPrefs, setPrefs, setWatch };
