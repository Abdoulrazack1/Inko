// ============================================================
// lib/clubs.js — lire la même série au même rythme (SOC-09)
// ------------------------------------------------------------
// Un club, c'est une série, des étapes (un arc, un tome, douze chapitres),
// une date par étape, et de quoi en parler sans rien se raconter : la
// discussion d'une étape ne s'ouvre qu'à qui l'a finie.
//
// Où en est chacun : le plus grand numéro de chapitre lu dans la série du
// club, ou dans une série du même titre de sa bibliothèque (tout le monde
// n'a pas la même source). Qui lit sur papier le dit lui-même.
//
// Entrer dans un club se fait en acceptant l'invitation : les autres membres
// voient alors sa position dans CETTE série, et rien d'autre. Le réglage
// « activité du foyer » (SOC-06) ne s'en mêle pas : ici, on a dit oui.
//
// Qui l'organise : le plus ancien membre. Il part, ou ferme son compte ? Le
// suivant prend la suite, et la discussion reste.
// ============================================================
'use strict';

const MAX_MEMBRES = 30, MAX_ETAPES = 200, MAX_CLUBS = 30, MESSAGES = 500;

const erreur = (statut, texte) => ({ statut, erreur: texte });
const introuvable = () => erreur(404, 'Club introuvable');
const nombre = (v) => (v === null || v === '' || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100) / 100);
const mots = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const notifierVraiment = (...a) => require('./notify').createNotification(...a);

/** Des étapes propres, dans l'ordre et sans chevauchement, ou une phrase d'erreur. */
function etapesValides(brutes) {
    if (!Array.isArray(brutes) || !brutes.length) return 'Il faut au moins une étape.';
    if (brutes.length > MAX_ETAPES) return `${MAX_ETAPES} étapes au plus.`;
    const out = [];
    for (const e of brutes) {
        const du = nombre(e?.du), au = nombre(e?.au), pour = e?.pour || null;
        if (du === null || au === null || du < 0 || au < du) return 'Une étape va d’un chapitre à un autre, dans l’ordre.';
        if (pour !== null && !require('../controllers/compte/dates-lecture').jourValide(pour)) return 'Une date d’étape est illisible.';
        const avant = out[out.length - 1];
        if (avant && du <= avant.au) return 'Les étapes se suivent sans se chevaucher.';
        out.push({ nom: mots(e.nom, 80) || null, du, au, pour });
    }
    return out;
}

// Une série du même titre dans la bibliothèque du membre compte aussi.
const POSITION = `GREATEST(COALESCE(m.position, 0), COALESCE((
    SELECT MAX(r.chapter_number) FROM read_chapters r WHERE r.user_id = m.user_id AND (r.manga_id = c.manga_id OR r.manga_id IN (
        SELECT f.manga_id FROM favorites f WHERE f.user_id = m.user_id AND f.title = c.titre))), 0))`;

/** Les membres de plusieurs clubs, le plus ancien d'abord : Map(club → [...]). */
async function membresDe(pool, ids) {
    const par = new Map(ids.map((id) => [id, []]));
    if (!ids.length) return par;
    const [rows] = await pool.query(
        `SELECT m.id AS rang, m.club_id, m.user_id, m.accepte, u.username, ${POSITION} AS chapitre
           FROM club_membres m JOIN clubs c ON c.id = m.club_id JOIN users u ON u.id = m.user_id
          WHERE m.club_id IN (?) AND COALESCE(u.banned, 0) = 0 ORDER BY m.id`, [ids]);
    for (const r of rows) par.get(r.club_id).push({ id: r.user_id, nom: r.username, accepte: !!r.accepte, chapitre: r.accepte ? Number(r.chapitre) || 0 : null });
    for (const l of par.values()) { const chef = l.find((m) => m.accepte); if (chef) chef.organise = true; }
    return par;
}

async function etapesDe(pool, ids) {
    const par = new Map(ids.map((id) => [id, []]));
    if (!ids.length) return par;
    const [rows] = await pool.query(
        `SELECT club_id, nom, du, au, DATE_FORMAT(pour, '%Y-%m-%d') AS pour FROM club_etapes WHERE club_id IN (?) ORDER BY du`, [ids]);
    for (const { club_id, nom, du, au, pour } of rows) par.get(club_id).push({ nom, du: Number(du), au: Number(au), pour });
    return par;
}
/** Les messages d'une étape vont de la fin de la précédente à la sienne : un nouveau découpage n'en perd aucun entre deux. */
function bornes(etapes, e) {
    const avant = etapes[etapes.indexOf(e) - 1];
    return [avant ? avant.au : -1, e.au];
}

const fiche = (c, membres, etapes, moi) => ({
    id: c.id, nom: c.nom, mangaId: c.manga_id, source: c.source, titre: c.titre,
    cover: /^https?:\/\//.test(c.cover || '') ? c.cover : null,
    role: membres.find((m) => m.id === moi)?.organise ? 'organise' : membres.find((m) => m.id === moi)?.accepte ? 'membre' : 'invite',
    // Un invité sait qui lit, pas où ils en sont : on ne le voit pas non plus.
    membres: membres.map((m) => ({ ...m, moi: m.id === moi })),
    etapes,
});

/** Mes clubs et mes invitations. */
async function lister(pool, moi) {
    const [clubs] = await pool.query(
        'SELECT c.* FROM clubs c JOIN club_membres m ON m.club_id = c.id AND m.user_id = ? ORDER BY c.id DESC', [moi]);
    const ids = clubs.map((c) => c.id);
    const [membres, etapes] = await Promise.all([membresDe(pool, ids), etapesDe(pool, ids)]);
    return clubs.map((c) => vueDe(fiche(c, membres.get(c.id), etapes.get(c.id), moi)));
}
const vueDe = (f) => (f.role === 'invite' ? { ...f, membres: f.membres.map((m) => ({ ...m, chapitre: null })) } : f);

/** Combien de clubs et d'invitations : l'accueil ne charge le reste que s'il y en a. */
async function combien(pool, moi) {
    const [[r]] = await pool.query('SELECT COUNT(*) AS n FROM club_membres WHERE user_id = ?', [moi]);
    return Number(r.n) || 0;
}

/** Un club vu par `moi`, ou null s'il n'en est pas. « Pas à toi » et « n'existe pas » se répondent pareil. */
async function voir(pool, moi, id) {
    const n = Number(id);
    if (!Number.isSafeInteger(n) || n <= 0) return null;
    const [[c]] = await pool.query('SELECT c.* FROM clubs c JOIN club_membres m ON m.club_id = c.id AND m.user_id = ? WHERE c.id = ?', [moi, n]);
    if (!c) return null;
    const [membres, etapes] = await Promise.all([membresDe(pool, [n]), etapesDe(pool, [n])]);
    const f = fiche(c, membres.get(n), etapes.get(n), moi);
    const [compte] = await pool.query('SELECT chapitre, COUNT(*) AS n FROM club_messages WHERE club_id = ? GROUP BY chapitre', [n]);
    f.etapes = f.etapes.map((e, i, toutes) => {
        const [apres, jusque] = bornes(toutes, e);
        return { ...e, messages: compte.filter((x) => x.chapitre > apres && x.chapitre <= jusque).reduce((s, x) => s + Number(x.n), 0) };
    });
    return vueDe(f);
}

async function ecrireEtapes(cx, club, etapes) {
    await cx.query('DELETE FROM club_etapes WHERE club_id = ?', [club]);
    await cx.query('INSERT INTO club_etapes (club_id, du, au, nom, pour) VALUES ?', [etapes.map((e) => [club, e.du, e.au, e.nom, e.pour])]);
}

async function invitesValides(pool, moi, ids) {
    const voulus = [...new Set((ids || []).map(Number))].filter((i) => i !== moi);
    if (voulus.some((i) => !Number.isSafeInteger(i) || i <= 0)) return erreur(400, 'Invitation invalide.');
    if (voulus.length >= MAX_MEMBRES) return erreur(400, `${MAX_MEMBRES} personnes au plus.`);
    if (voulus.length) {
        const [connus] = await pool.query('SELECT id FROM users WHERE id IN (?) AND COALESCE(banned, 0) = 0', [voulus]);
        if (connus.length !== voulus.length) return erreur(404, 'Ce membre n’existe pas sur ce hub.');
    }
    return voulus;
}

async function prevenirInvites(qui, moi, club, notifier) {
    for (const id of qui) {
        await notifier(id, {
            type: 'club_invitation', groupKey: `club:${club.id}`, actor: moi.username, image: club.cover,
            title: `${moi.username} t’invite à lire « ${club.titre} » à plusieurs`,
            body: 'Un rythme commun, et une discussion qui s’ouvre à la fin de chaque étape.',
            link: `/clubs.html?id=${club.id}`,
        });
    }
}

/** Crée un club et invite. Rend { club } ou { statut, erreur }. */
async function creer(pool, moi, corps, notifier = notifierVraiment) {
    const etapes = etapesValides(corps.etapes);
    if (typeof etapes === 'string') return erreur(400, etapes);
    const invites = await invitesValides(pool, moi.id, corps.membres);
    if (!Array.isArray(invites)) return invites;
    if (await combien(pool, moi.id) >= MAX_CLUBS) return erreur(400, `${MAX_CLUBS} clubs au plus : quittes-en un d’abord.`);
    const titre = mots(corps.titre, 255) || 'Sans titre';
    const cx = await pool.getConnection();
    let id;
    try {
        await cx.beginTransaction();
        // Un club dont plus personne ne fait partie (comptes fermés) n'a plus de lecteur.
        await cx.query('DELETE FROM clubs WHERE NOT EXISTS (SELECT 1 FROM club_membres m WHERE m.club_id = clubs.id AND m.accepte = 1)');
        const [r] = await cx.query('INSERT INTO clubs (nom, manga_id, source, titre, cover) VALUES (?, ?, ?, ?, ?)',
            [mots(corps.nom, 80) || null, corps.mangaId, corps.source || null, titre, corps.cover || null]);
        id = r.insertId;
        await cx.query('INSERT INTO club_membres (club_id, user_id, accepte) VALUES ?', [[[id, moi.id, 1], ...invites.map((u) => [id, u, 0])]]);
        await ecrireEtapes(cx, id, etapes);
        await cx.commit();
    } catch (e) { await cx.rollback(); throw e; } finally { cx.release(); }
    await prevenirInvites(invites, moi, { id, titre, cover: corps.cover }, notifier);
    return { club: await voir(pool, moi.id, id) };
}

/** Le nom, les étapes et les invités : à qui organise. Ce qui n'est pas donné ne bouge pas. */
async function modifier(pool, moi, id, corps, notifier = notifierVraiment) {
    const c = await voir(pool, moi.id, id);
    if (!c) return introuvable();
    if (c.role !== 'organise') return erreur(403, 'Seule la personne qui organise le club peut le changer.');
    const etapes = corps.etapes === undefined ? null : etapesValides(corps.etapes);
    if (typeof etapes === 'string') return erreur(400, etapes);
    const voulus = corps.membres === undefined ? null : await invitesValides(pool, moi.id, corps.membres);
    if (voulus && !Array.isArray(voulus)) return voulus;
    const avant = c.membres.map((m) => m.id);
    const nouveaux = (voulus || []).filter((u) => !avant.includes(u));
    const cx = await pool.getConnection();
    try {
        await cx.beginTransaction();
        if (corps.nom !== undefined) await cx.query('UPDATE clubs SET nom = ? WHERE id = ?', [mots(corps.nom, 80) || null, c.id]);
        if (etapes) await ecrireEtapes(cx, c.id, etapes);
        if (voulus) {
            await cx.query('DELETE FROM club_membres WHERE club_id = ? AND user_id NOT IN (?)', [c.id, [moi.id, ...voulus]]);
            if (nouveaux.length) await cx.query('INSERT IGNORE INTO club_membres (club_id, user_id, accepte) VALUES ?', [nouveaux.map((u) => [c.id, u, 0])]);
        }
        await cx.commit();
    } catch (e) { await cx.rollback(); throw e; } finally { cx.release(); }
    // Un nouveau découpage n'annonce pas à nouveau ce qui est déjà derrière tout le monde.
    if (etapes) await noterFinies(pool, c.id, (await membresDe(pool, [c.id])).get(c.id));
    await prevenirInvites(nouveaux, moi, c, notifier);
    return { club: await voir(pool, moi.id, c.id) };
}

/** Répondre à l'invitation. Refuser l'efface, sans prévenir personne. */
async function repondre(pool, moi, id, accepte) {
    const c = await voir(pool, moi.id, id);
    if (!c || c.role !== 'invite') return introuvable();
    if (!accepte) { await pool.query('DELETE FROM club_membres WHERE club_id = ? AND user_id = ?', [c.id, moi.id]); return { club: null }; }
    await pool.query('UPDATE club_membres SET accepte = 1 WHERE club_id = ? AND user_id = ?', [c.id, moi.id]);
    return { club: await voir(pool, moi.id, c.id) };
}

/** Partir. Le dernier parti ferme le club. */
async function quitter(pool, moi, id) {
    const c = await voir(pool, moi.id, id);
    if (!c) return introuvable();
    await pool.query('DELETE FROM club_membres WHERE club_id = ? AND user_id = ?', [c.id, moi.id]);
    if (!c.membres.some((m) => m.accepte && m.id !== moi.id)) await pool.query('DELETE FROM clubs WHERE id = ?', [c.id]);
    return { ok: true };
}

async function supprimer(pool, moi, id) {
    const c = await voir(pool, moi.id, id);
    if (!c) return introuvable();
    if (c.role !== 'organise') return erreur(403, 'Seule la personne qui organise le club peut le supprimer.');
    await pool.query('DELETE FROM clubs WHERE id = ?', [c.id]);
    return { ok: true };
}

/** « J'en suis au chapitre 24 » : sur papier, ou ailleurs qu'ici. */
async function situer(pool, moi, id, chapitre, notifier = notifierVraiment) {
    const c = await voir(pool, moi.id, id);
    if (!c || c.role === 'invite') return introuvable();
    await pool.query('UPDATE club_membres SET position = ? WHERE club_id = ? AND user_id = ?', [nombre(chapitre), c.id, moi.id]);
    await annoncerFin(pool, [c], notifier);
    return { club: await voir(pool, moi.id, c.id) };
}

/** L'étape d'un club qui se termine au chapitre `au`, si `moi` en fait partie. */
async function etape(pool, moi, id, au) {
    const c = await voir(pool, moi, id);
    const e = c && c.role !== 'invite' && c.etapes.find((x) => x.au === nombre(au));
    return e ? { c, e, finie: c.membres.find((m) => m.moi).chapitre >= e.au } : null;
}

/** La discussion d'une étape : close tant qu'on ne l'a pas finie, sauf à le demander. */
async function messages(pool, moi, id, au, quandMeme = false) {
    const x = await etape(pool, moi.id, id, au);
    if (!x) return introuvable();
    if (!x.finie && !quandMeme) return { ouverte: false, total: x.e.messages, messages: [] };
    const [rows] = await pool.query(
        `SELECT m.id, m.user_id, m.texte, m.cree_le, u.username FROM club_messages m JOIN users u ON u.id = m.user_id
          WHERE m.club_id = ? AND m.chapitre > ? AND m.chapitre <= ? ORDER BY m.id DESC LIMIT ?`, [x.c.id, ...bornes(x.c.etapes, x.e), MESSAGES]);
    return {
        ouverte: true, total: x.e.messages,
        messages: rows.reverse().map((m) => ({ id: m.id, auteur: m.username, moi: m.user_id === moi.id, texte: m.texte, le: m.cree_le })),
    };
}

/**
 * Écrire dans la discussion d'une étape. Le message garde le chapitre où
 * elle finit, pas son rang : redécouper le club ne le déplace pas en avant.
 */
async function ecrire(pool, moi, id, au, texte, notifier = notifierVraiment) {
    const x = await etape(pool, moi.id, id, au);
    if (!x) return introuvable();
    const t = String(texte || '').trim().slice(0, 2000);
    if (!t) return erreur(400, 'Le message est vide.');
    const [r] = await pool.query('INSERT INTO club_messages (club_id, user_id, chapitre, texte) VALUES (?, ?, ?, ?)', [x.c.id, moi.id, x.e.au, t]);
    const nom = nomEtape(x.e);
    for (const m of x.c.membres) {
        if (!m.accepte || m.id === moi.id) continue;
        // Jamais le texte : qui n'a pas fini l'étape recevrait la fin de l'arc sur son écran verrouillé.
        const fini = m.chapitre >= x.e.au;
        await notifier(m.id, {
            type: 'club_message', groupKey: `club:${x.c.id}:${x.e.au}`, actor: moi.username, image: x.c.cover,
            title: `${x.c.nom || x.c.titre} : ${nom}`,
            body: fini ? `${moi.username} a écrit dans la discussion.` : `${moi.username} a écrit. À lire quand tu auras fini cette étape.`,
            link: `/clubs.html?id=${x.c.id}&etape=${x.e.au}`,
        });
    }
    return { id: r.insertId, ...(await messages(pool, moi, id, au, true)) };
}
const nomEtape = (e) => e.nom || (e.du === e.au ? `chapitre ${e.au}` : `chapitres ${e.du} à ${e.au}`);

/** Effacer un message : le sien, ou n'importe lequel quand on organise. */
async function effacer(pool, moi, id, message) {
    const c = await voir(pool, moi.id, id);
    if (!c || c.role === 'invite') return introuvable();
    const [r] = await pool.query(`DELETE FROM club_messages WHERE id = ? AND club_id = ?${c.role === 'organise' ? '' : ' AND user_id = ?'}`, [Number(message) || 0, c.id, moi.id]);
    return r.affectedRows ? { ok: true } : erreur(404, 'Message introuvable');
}

/** Marque finies les étapes que tous les membres ont dépassées ; rend celles qui viennent de l'être. */
async function noterFinies(pool, club, membres) {
    const actifs = membres.filter((m) => m.accepte);
    if (actifs.length < 2) return [];
    const jusque = Math.min(...actifs.map((m) => m.chapitre));
    const [finies] = await pool.query('SELECT du, au, nom FROM club_etapes WHERE club_id = ? AND au <= ? AND finie_le IS NULL ORDER BY du', [club, jusque]);
    if (!finies.length) return [];
    // `finie_le IS NULL` redemandé : deux lectures simultanées n'annoncent qu'une fois.
    const [r] = await pool.query('UPDATE club_etapes SET finie_le = NOW() WHERE club_id = ? AND au <= ? AND finie_le IS NULL', [club, jusque]);
    return r.affectedRows ? finies : [];
}

/** Tout le club a fini une étape : on le dit une fois à chacun. */
async function annoncerFin(pool, clubs, notifier) {
    const membres = await membresDe(pool, clubs.map((c) => c.id));
    for (const c of clubs) {
        const finies = await noterFinies(pool, c.id, membres.get(c.id));
        if (!finies.length) continue;
        const e = finies[finies.length - 1], au = Number(e.au);
        for (const m of membres.get(c.id)) {
            if (!m.accepte) continue;
            await notifier(m.id, {
                type: 'club_etape', groupKey: `club:${c.id}:fin`, image: c.cover, title: `${c.nom || c.titre} : tout le monde y est`,
                body: `Vous avez tous fini « ${nomEtape({ nom: e.nom, du: Number(e.du), au })} ». C’est le moment d’en parler.`,
                link: `/clubs.html?id=${c.id}&etape=${au}`,
            });
        }
    }
}

/** Un chapitre vient d'être lu. Le plus souvent, la série n'a pas de club et on s'arrête là. */
async function apresLecture(pool, uid, mangaId, notifier = notifierVraiment) {
    const [clubs] = await pool.query(
        `SELECT c.id, c.nom, c.titre, c.cover FROM clubs c JOIN club_membres m ON m.club_id = c.id AND m.user_id = ? AND m.accepte = 1
          WHERE c.manga_id = ? OR c.titre = (SELECT f.title FROM favorites f WHERE f.user_id = ? AND f.manga_id = ? LIMIT 1)`, [uid, mangaId, uid, mangaId]);
    if (clubs.length) await annoncerFin(pool, clubs, notifier);
}

module.exports = { lister, combien, voir, creer, modifier, repondre, quitter, supprimer, situer, messages, ecrire, effacer, apresLecture, etapesValides, MAX_MEMBRES, MAX_ETAPES, MAX_CLUBS };
