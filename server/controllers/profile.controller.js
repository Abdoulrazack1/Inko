// controllers/profile.controller.js — profil public /u/:username
const { pool } = require('../config/db');
const { formateurJour, serieEnCours } = require('../lib/jours');

function computeBadges(t, streak) {
    const b = [];
    if (t.chapters >= 1)    b.push({ id: 'first',      name: 'Première page',      icon: '📖' });
    if (t.chapters >= 100)  b.push({ id: 'reader100',  name: '100 chapitres',      icon: '📚' });
    if (t.chapters >= 1000) b.push({ id: 'reader1000', name: '1000 chapitres',     icon: '🏆' });
    if (t.series >= 10)     b.push({ id: 'explorer',   name: 'Exploration',        icon: '🧭' });
    if (t.favorites >= 20)  b.push({ id: 'collector',  name: 'Collectionneur',     icon: '⭐' });
    if (t.ratings >= 10)    b.push({ id: 'critic',     name: 'Critique',           icon: '✍️' });
    if (streak >= 7)        b.push({ id: 'streak7',    name: "7 jours d'affilée",  icon: '🔥' });
    if (streak >= 30)       b.push({ id: 'streak30',   name: "30 jours d'affilée", icon: '🌋' });
    return b;
}

async function publicProfile(req, res, next) {
    try {
        const [[u]] = await pool.query(
            'SELECT id, username, avatar, photo_v, bio, created_at FROM users WHERE username = ?',
            [req.params.username]
        );
        if (!u) return res.status(404).json({ error: 'Profil introuvable' });

        // Confidentialité : réglage user_settings.privacy.privateProfile
        const [[srow]] = await pool.query('SELECT data FROM user_settings WHERE user_id = ?', [u.id]);
        const settings = srow ? (typeof srow.data === 'string' ? JSON.parse(srow.data) : srow.data) : {};
        const isPrivate = !!(settings && settings.privacy && settings.privacy.privateProfile);
        const viewerId = req.user?.id || req.userId;
        // Audit AMEL-62 : impossible de vérifier son propre profil public — on
        // le voyait toujours en tant que propriétaire. `?as=public` fait
        // calculer EXACTEMENT ce qu'un inconnu reçoit, par le même code : un
        // aperçu reconstitué à la main finirait par mentir.
        const apercuPublic = req.query.as === 'public';
        const isOwner  = viewerId === u.id && !apercuPublic;

        // Audit AMEL-61 : la confidentialité était tout ou rien. On peut
        // vouloir montrer ses listes sans exposer son rythme de lecture, ou
        // l'inverse. Chaque section a son réglage ; `privateProfile` reste le
        // interrupteur général et prime sur tout — les comptes déjà privés le
        // restent sans rien changer.
        const conf = (settings && settings.privacy) || {};
        const visible = (cle, defaut) => (conf[cle] === undefined ? defaut : conf[cle] !== false);
        const sections = {
            // Défauts = comportement actuel : stats et listes étaient publiques.
            stats: visible('showStats', true),
            lists: visible('showLists', true),
            // Nouveauté : exposer sa bibliothèque n'a jamais été possible, donc
            // le défaut est NON. Une amélioration ne doit pas publier
            // rétroactivement des données que personne n'a accepté de montrer.
            library: conf.showLibrary === true,
            pins: visible('showPins', true),
        };

        const base = {
            username:    u.username,
            avatar:      u.avatar || u.username[0].toUpperCase(),
            photo:       require('../lib/photo-profil').chemin(u),   // CPT-14
            bio:         u.bio || null,
            memberSince: u.created_at,
            private:     isPrivate,
            isOwner,
            sections,
            preview:     apercuPublic,
        };
        if (isPrivate && !isOwner) {
            // Audit B2 : « profil privé » doit masquer TOUT le profil, pas
            // seulement stats et badges — avant, avatar, bio et date
            // d'inscription fuyaient malgré le réglage. Seul le username
            // (déjà connu du visiteur : il est dans l'URL) est renvoyé.
            return res.json({
                username: u.username,
                avatar:   null,
                photo:    null,
                bio:      null,
                memberSince: null,
                private:  true,
                isOwner:  false,
                hidden:   true,
                stats:    null,
                badges:   [],
                // Audit AMEL-62 : sans ce drapeau, le proprietaire qui verifie
                // son profil prive tombait sur un cadenas sans bandeau ni lien
                // de retour — impossible de savoir qu'on etait en apercu.
                preview:  apercuPublic,
            });
        }

        const [[t]] = await pool.query(
            `SELECT (SELECT COUNT(*) FROM read_chapters WHERE user_id = ?)            AS chapters,
                    (SELECT COUNT(DISTINCT manga_id) FROM read_chapters WHERE user_id = ?) AS series,
                    (SELECT COUNT(*) FROM favorites WHERE user_id = ?)               AS favorites,
                    (SELECT COUNT(*) FROM ratings WHERE user_id = ?)                 AS ratings`,
            [u.id, u.id, u.id, u.id]
        );
        // Jours d'affilée : le même calcul que les statistiques.
        const [lus] = await pool.query('SELECT read_at FROM read_chapters WHERE user_id = ?', [u.id]);
        const jourDe = formateurJour();
        const streak = serieEnCours(lus.map(l => jourDe(l.read_at)));

        // Audit BUG-09 : `lists.is_public` existait, le bouton « publique » de
        // l'interface le positionnait bien en base… et AUCUNE route ne l'exposait
        // (/api/lists/public → 404, le profil public ne renvoyait pas les listes).
        // L'utilisateur pouvait marquer une liste publique sans que rien ne la
        // rende publique. Elles apparaissent désormais sur le profil.
        const [lists] = await pool.query(
            `SELECT l.id, l.name, l.description, l.created_at, l.rules
             FROM lists l WHERE l.user_id = ? AND l.is_public = 1
             ORDER BY l.created_at DESC LIMIT 50`, [u.id]);
        // UXD-84 : ce que la liste contient vraiment. Une liste intelligente n'a
        // pas de lignes : elle s'annonçait « 0 série » tout en en montrant vingt.
        if (sections.lists) {
            const { contenuDeListe, lireRegles } = require('./compte/listes');
            for (const l of lists) l.contenu = await contenuDeListe(l.id, u.id, lireRegles(l.rules));
        }

        // Audit AMEL-63 : `userdata.pins` existait dans les reglages et restait
        // vide — aucune surface ne le lisait ni ne l'ecrivait. Les epingles sont
        // la seule chose qu'un profil peut MONTRER par choix plutot que par
        // agregation : « voici ce que je recommande », pas « voici mes
        // compteurs ». La cle stockee est `mangaId::source`.
        let pins = [];
        if (sections.pins) {
            // UserData ecrit TOUT son blob sous `settings.userdata` — lire
            // `settings.pins` renvoyait toujours vide. La racine reste acceptee
            // en second recours : un reglage pose a la main y atterrirait.
            const source = Array.isArray(settings?.userdata?.pins) ? settings.userdata.pins
                : (Array.isArray(settings?.pins) ? settings.pins : []);
            const brut = source.slice(0, 12);
            if (brut.length) {
                // Format REEL des cles, defini par UserData.keyOf :
                // `<source>:<mangaId>`. Un identifiant d'oeuvre peut contenir
                // des « : » (rare mais possible), donc on ne coupe QU'AU
                // PREMIER separateur.
                const ids = brut.map(k => {
                    const t = String(k);
                    const i = t.indexOf(':');
                    return i === -1 ? t : t.slice(i + 1);
                });
                const [rows] = await pool.query(
                    'SELECT manga_id, source, title, cover FROM favorites WHERE user_id = ? AND manga_id IN (?)',
                    [u.id, ids]);
                const parId = new Map(rows.map(r => [r.manga_id, r]));
                // On garde l'ORDRE choisi par l'utilisateur, pas celui de la
                // base : une vitrine ordonnee au hasard n'est plus une vitrine.
                pins = ids.map(id => parId.get(id)).filter(Boolean).map(r => ({
                    mangaId: r.manga_id, source: r.source || 'mangadex',
                    title: r.title || r.manga_id, cover: r.cover || null,
                }));
            }
        }

        // Une bibliotheque publique n'expose que ce qui est deja affichable
        // ailleurs (titre, couverture, statut) — jamais la progression ni les
        // notes personnelles.
        let library = null;
        if (sections.library) {
            const [rows] = await pool.query(
                `SELECT manga_id, source, title, cover, status FROM favorites
                 WHERE user_id = ? AND status IS NOT NULL
                 ORDER BY status_updated_at DESC LIMIT 60`, [u.id]);
            library = rows.map(r => ({
                mangaId: r.manga_id, source: r.source || 'mangadex',
                title: r.title || r.manga_id, cover: r.cover || null, status: r.status,
            }));
        }

        res.json({
            ...base,
            stats:  sections.stats
                ? { chapters: t.chapters, series: t.series, favorites: t.favorites, ratings: t.ratings, streak }
                : null,
            badges: sections.stats ? computeBadges(t, streak) : [],
            lists:  sections.lists ? lists.map(l => ({
                id: l.id, name: l.name, description: l.description,
                items: l.contenu.length, createdAt: l.created_at,
                covers: l.contenu.map(m => m.cover).filter(Boolean).slice(0, 3),
            })) : [],
            pins,
            library,
        });
    } catch (e) { next(e); }
}

// GET /api/lists/:id — contenu d'une liste PUBLIQUE (audit BUG-09).
// Sans authentification : c'est précisément ce que « publique » veut dire.
// Une liste privée renvoie 404 — pas 403, pour ne pas révéler son existence.
async function publicList(req, res, next) {
    try {
        const id = parseInt(req.params.id, 10);
        if (!Number.isFinite(id)) return res.status(404).json({ error: 'Liste introuvable' });

        const [[l]] = await pool.query(
            `SELECT l.id, l.name, l.description, l.created_at, l.user_id, l.rules, u.username AS owner
             FROM lists l JOIN users u ON u.id = l.user_id
             WHERE l.id = ? AND l.is_public = 1`, [id]);
        if (!l) return res.status(404).json({ error: 'Liste introuvable' });

        // Respecte le réglage « profil privé » du propriétaire : rendre une
        // liste publique ne doit pas contourner la confidentialité du compte.
        const [[srow]] = await pool.query(
            `SELECT s.data FROM user_settings s JOIN lists l2 ON l2.user_id = s.user_id
             WHERE l2.id = ?`, [id]);
        if (srow) {
            const st = typeof srow.data === 'string' ? JSON.parse(srow.data) : srow.data;
            if (st?.privacy?.privateProfile) return res.status(404).json({ error: 'Liste introuvable' });
        }

        // Une liste intelligente n'a pas de lignes : partagée, elle s'affichait vide.
        const { contenuDeListe, lireRegles } = require('./compte/listes');
        const items = await contenuDeListe(id, l.user_id, lireRegles(l.rules));

        // PAGE-18 : qui la suit, et si c'est moi (la page propose alors
        // « Ne plus suivre »). Sans session, rien de personnel.
        const [[{ n: abonnes }]] = await pool.query('SELECT COUNT(*) AS n FROM listes_suivies WHERE list_id = ?', [id]);
        let suivie = null;
        if (req.user) {
            const [[s]] = await pool.query('SELECT 1 AS x FROM listes_suivies WHERE user_id = ? AND list_id = ?', [req.user.id, id]);
            suivie = !!s;
        }
        res.json({
            id: l.id, name: l.name, description: l.description,
            owner: l.owner, createdAt: l.created_at,
            items,
            abonnes: Number(abonnes), suivie, aMoi: !!req.user && req.user.id === l.user_id,
        });
    } catch (e) { next(e); }
}

module.exports = { publicProfile, publicList };
