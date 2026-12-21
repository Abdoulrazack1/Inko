// middleware/auth.js — vérifie le JWT (cookie ou Authorization: Bearer)
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { pool } = require('../config/db');

const SECRET = require('../lib/secret');   // secret centralisé (audit S12)
const sessions = require('../lib/sessions');  // échéance et purge (audit DB-01)

// Audit SEC-11 : cookie préfixé `inko_token` (les cookies ne sont pas isolés
// par port — un projet voisin sur localhost écrasait un cookie nommé `token`).
// L'ancien nom reste accepté en lecture pour ne pas déconnecter les sessions
// en cours lors de la mise à jour.
function readToken(req) {
    if (req.cookies?.inko_token) return req.cookies.inko_token;
    if (req.cookies?.token) return req.cookies.token;
    const h = req.headers.authorization;
    if (h && h.startsWith('Bearer ')) return h.slice(7);
    return null;
}

async function authRequired(req, res, next) {
    const token = readToken(req);
    if (!token) return res.status(401).json({ error: 'Non authentifié' });
    // INT-03 : un jeton d'API personnel ne passe que par l'en-tête.
    if (String(token).startsWith(PREFIXE_JETON_API) && String(req.headers.authorization || '').startsWith('Bearer ')) {
        return authJetonApi(req, res, next, token);
    }
    // SEC-32 : sans en-tête Authorization, seul le cookie authentifie — et un
    // cookie part aussi avec un formulaire envoyé par une autre page. Une
    // écriture doit alors prouver qu'elle vient de l'application.
    const bearer = String(req.headers.authorization || '').startsWith('Bearer ');
    if (!bearer && !/^(GET|HEAD|OPTIONS)$/.test(req.method || 'GET')
        && !require('./security').ecritureDeLApplication(req)) {
        return res.status(403).json({ error: 'Requête refusée : elle ne vient pas de l’application.', code: 'ORIGINE_REFUSEE' });
    }
    try {
        const payload = jwt.verify(token, SECRET);
        const [[user]] = await pool.query(
            'SELECT id, username, email, avatar, photo_v, role, banned, token_version, created_at FROM users WHERE id = ?',
            [payload.uid]
        );
        if (!user) return res.status(401).json({ error: 'Utilisateur inexistant' });
        if (user.banned) return res.status(403).json({ error: 'Compte suspendu', code: 'BANNED' });
        // Audit SEC-05 : les JWT vivent 30 jours et n'étaient JAMAIS révocables.
        // Changer ou réinitialiser son mot de passe ne chassait donc pas
        // l'intrus — exactement ce qu'un « mot de passe oublié » doit faire.
        // token_version est incrémentée à chaque changement de secret : tout
        // jeton émis avant devient invalide.
        const tv = user.token_version || 0;
        if ((payload.tv || 0) !== tv) {
            return res.status(401).json({ error: 'Session expirée — reconnecte-toi', code: 'TOKEN_REVOKED' });
        }
        // Audit AMEL-69 : revocation session par session. Un jeton sans `jti`
        // vient d'AVANT cette migration — on le laisse passer plutot que de
        // deconnecter tout le monde a la mise a jour, il sera remplace a la
        // prochaine connexion. Un jeton AVEC `jti` doit avoir sa ligne :
        // absente = session fermee, donc refus.
        if (payload.jti) {
            // DB-01 : la ligne ne suffit plus. Depuis la migration 18 une
            // session peut être révoquée SANS être supprimée (`revoked_at`,
            // nécessaire pour révoquer un appareil perdu depuis un autre), et
            // porte une échéance. Ne regarder que l'existence de la ligne
            // laisserait donc passer une session explicitement fermée.
            // L'appareil est joint : un téléphone révoqué ne doit pas pouvoir
            // continuer parce qu'une session lui aurait survécu. `revoquer`
            // ferme bien les deux, mais faire dépendre la sécurité d'un seul
            // chemin d'écriture, c'est attendre le jour où un autre chemin
            // apparaît.
            const [[sess]] = await pool.query(
                `SELECT s.id, s.device_id FROM sessions s
                  LEFT JOIN devices d ON d.id = s.device_id
                  WHERE s.id = ? AND s.user_id = ?
                    AND s.revoked_at IS NULL
                    AND (s.expires_at IS NULL OR s.expires_at > NOW())
                    AND (s.device_id IS NULL OR d.revoked_at IS NULL)`,
                [payload.jti, user.id]);
            if (!sess) {
                // VIII.47 : trois causes distinctes se cachaient derrière un
                // seul message, alors qu'elles appellent des gestes DIFFÉRENTS.
                //   · appareil révoqué depuis le PC  → ré-appairer le téléphone
                //   · session fermée                 → se reconnecter
                //   · session expirée                → se reconnecter, mais rien
                //                                      n'a été fermé : le dire
                //                                      évite de chercher qui
                //                                      aurait coupé l'accès.
                // Envoyer un téléphone révoqué vers l'écran de connexion est un
                // cul-de-sac : le compte est bon, c'est l'APPAREIL qui a été
                // retiré, et aucun mot de passe n'y changera rien.
                //
                // Cette seconde lecture n'a lieu que sur le chemin d'ÉCHEC —
                // le cas nominal reste à une requête.
                let code = 'SESSION_REVOKED';
                let message = 'Session fermée — reconnecte-toi';
                try {
                    const [[detail]] = await pool.query(
                        `SELECT s.device_id, s.revoked_at AS s_rev, s.expires_at,
                                d.revoked_at AS d_rev, d.nom AS d_nom
                           FROM sessions s
                           LEFT JOIN devices d ON d.id = s.device_id
                          WHERE s.id = ? AND s.user_id = ?`,
                        [payload.jti, user.id]);
                    if (detail && detail.device_id && detail.d_rev) {
                        // La révocation d'un appareil ferme aussi sa session ;
                        // c'est donc bien l'appareil qui est la CAUSE, et le
                        // geste utile est de le ré-appairer.
                        code = 'APPAREIL_REVOQUE';
                        message = 'Cet appareil a été déconnecté depuis le PC.';
                    } else if (detail && !detail.s_rev && detail.expires_at
                               && new Date(detail.expires_at) <= new Date()) {
                        code = 'SESSION_EXPIREE';
                        message = 'Ta session a expiré — reconnecte-toi';
                    }
                } catch (e) {
                    // Le refus prime sur la précision du motif : on ne laisse
                    // jamais passer une requête parce que le diagnostic a raté.
                }
                return res.status(401).json({ error: message, code });
            }
            // « Vu la derniere fois » : ecrit au plus une fois par minute.
            // A chaque requete, ce serait une ecriture par appel d'API pour une
            // information qui ne se lit qu'a la minute pres.
            const t = Date.now();
            if (t - (dernierTouch.get(payload.jti) || 0) > 60000) {
                dernierTouch.set(payload.jti, t);
                pool.query('UPDATE sessions SET last_seen_at = NOW() WHERE id = ?', [payload.jti]).catch(() => {});
            }
            req.sessionId = payload.jti;

            // ── VIII.5.1 : un appareil appairé n'est JAMAIS admin ──
            // `localAuth` promeut son propriétaire en admin, et cette
            // promotion suivait le compte jusque dans le jeton du téléphone :
            // vérifié de bout en bout, l'appareil appairé recevait `role:
            // admin`. Passer `role: 'user'` à `sign()` ne changeait rien — le
            // rôle est lu ICI, dans la base, pas dans le jeton.
            //
            // Un téléphone perdu dans la rue ne doit pas donner les écrans
            // d'administration du hub. Il lit et écrit SA bibliothèque, rien
            // de plus.
            if (sess.device_id) {
                req.deviceId = sess.device_id;
                user.role = 'user';
            }
        }
        req.user = user;
        next();
    } catch (e) {
        // ROB-05 : la vérification du jeton ET la lecture en base partageaient
        // ce `catch`. Base indisponible = « jeton invalide » (401), et le
        // client effaçait la session : une panne de MySQL déconnectait tout le
        // monde. Rejoué. Seul un jeton refusé répond 401 désormais.
        if (e && /^(JsonWebTokenError|TokenExpiredError|NotBeforeError)$/.test(e.name)) {
            return res.status(401).json({ error: 'Token invalide ou expiré' });
        }
        return res.status(503).json({ error: 'Le serveur ne joint pas sa base de données. Réessaie dans un instant.', code: 'BASE_INDISPONIBLE' });
    }
}

// ── INT-03 : jetons d'API personnels ─────────────────────
// Un script, un raccourci, une domotique lisent la bibliothèque sans le mot
// de passe du compte. Le jeton porte une PORTÉE (lecture seule, ou lecture
// et écriture), une échéance choisie, et se révoque à l'unité. Seule son
// empreinte SHA-256 est gardée, comme le jeton des liseuses.
//
// Ce qu'un jeton ne fait JAMAIS, quelle que soit sa portée :
//   · être administrateur — le rôle est forcé à « user » ;
//   · toucher au compte lui-même : mot de passe, sessions, suppression,
//     appareils, accès des liseuses, et les jetons eux-mêmes (un jeton qui
//     en fabrique d'autres survivrait à sa propre révocation).
const PREFIXE_JETON_API = 'inko_pat_';
const empreinteJeton = (j) => crypto.createHash('sha256').update(String(j)).digest('hex');
const INTERDIT_PAR_JETON = /^\/api\/(auth|devices|me\/opds|me\/api-tokens)(\/|\?|$)/;
const dernierUsageJeton = new Map();

async function authJetonApi(req, res, next, jeton) {
    try {
        const [[row]] = await pool.query(
            `SELECT t.id AS tid, t.portee, u.id, u.username, u.email, u.avatar, u.photo_v, u.banned, u.token_version, u.created_at
               FROM api_tokens t JOIN users u ON u.id = t.user_id
              WHERE t.token_hash = ? AND (t.expires_at IS NULL OR t.expires_at > NOW())`,
            [empreinteJeton(jeton)]);
        if (!row) return res.status(401).json({ error: 'Jeton d’API invalide, expiré ou révoqué', code: 'JETON_API_INVALIDE' });
        if (row.banned) return res.status(403).json({ error: 'Compte suspendu', code: 'BANNED' });
        if (INTERDIT_PAR_JETON.test(req.originalUrl || req.url || '')) {
            return res.status(403).json({ error: 'Un jeton d’API ne peut pas gérer le compte. Connecte-toi à l’application.', code: 'JETON_API_INTERDIT' });
        }
        if (row.portee !== 'ecriture' && !/^(GET|HEAD|OPTIONS)$/.test(req.method || 'GET')) {
            return res.status(403).json({ error: 'Ce jeton est en lecture seule.', code: 'PORTEE_LECTURE' });
        }
        const t = Date.now();
        if (t - (dernierUsageJeton.get(row.tid) || 0) > 60000) {
            dernierUsageJeton.set(row.tid, t);
            pool.query('UPDATE api_tokens SET last_used_at = NOW() WHERE id = ?', [row.tid]).catch(() => {});
        }
        req.jetonApi = { id: row.tid, portee: row.portee };
        req.user = {
            id: row.id, username: row.username, email: row.email, avatar: row.avatar,
            role: 'user', banned: row.banned, token_version: row.token_version, created_at: row.created_at,
        };
        next();
    } catch (e) {
        return res.status(503).json({ error: 'Le serveur ne joint pas sa base de données. Réessaie dans un instant.', code: 'BASE_INDISPONIBLE' });
    }
}

// FON-06 : cette fonction ne posait que `req.userId`, alors que les contrôleurs
// lisent `req.user` (rôle, identifiant). Tout lecteur connecté était donc pris
// pour un visiteur : il ne voyait ni les commentaires « réservés à l'instance »
// — la portée par défaut — ni les siens. Rejoué sur une instance à trois
// comptes. On applique désormais EXACTEMENT la vérification d'`authRequired`
// (révocation, appareil, bannissement), mais un refus ne bloque pas : il fait
// de la requête celle d'un visiteur.
function authOptional(req, _res, next) {
    if (!readToken(req)) return next();
    let suivi = false;
    const commeVisiteur = () => { if (suivi) return; suivi = true; req.user = undefined; next(); };
    const refus = { status() { return { json: commeVisiteur, end: commeVisiteur }; }, set() { return refus; } };
    authRequired(req, refus, () => {
        if (suivi) return;
        suivi = true;
        req.userId = req.user && req.user.id;
        next();
    }).catch(commeVisiteur);
}

// Cache d'anti-martelage pour `last_seen_at` (audit AMEL-69).
const dernierTouch = new Map();

// `req` optionnel : fourni, la session est enregistree et devient revocable
// individuellement. Omis, on retombe sur l'ancien comportement (jeton sans
// `jti`) — utile pour les jetons de service et la retro-compatibilite.
// `opts.deviceId` : appairage mobile (audit VIII.5.1). Le jeton porte alors
// l'appareil, et la session le référence — révoquer l'appareil ferme la
// session IMMÉDIATEMENT, ce qui est tout l'objet du geste « j'ai perdu mon
// téléphone ». Sans ce lien, la révocation attendrait l'expiration du jeton,
// soit 30 jours.
async function sign(user, req, opts = {}) {
    const payload = {
        // `tv` = token_version : comparée à la valeur en base par authRequired
        // pour permettre la révocation en masse (audit SEC-05).
        uid: user.id, email: user.email, tv: user.token_version || 0,
    };
    if (opts.deviceId) payload.dev = opts.deviceId;
    if (req) {
        payload.jti = crypto.randomUUID();
        // ATTENDU, pas fire-and-forget : une session qui n'est pas encore
        // ecrite n'apparait pas dans la liste, donc ne peut pas etre revoquee.
        // Or le moment ou l'on veut fermer les autres sessions est justement
        // celui qui suit une connexion. Un echec d'ecriture ne doit pas
        // empecher de se connecter : on retombe alors sur un jeton sans `jti`,
        // valide mais non revocable a l'unite — degradation, pas blocage.
        try {
            // DB-01 : `expires_at` accompagne la ligne depuis la migration 18.
            // Sans elle, la session survivait à son propre jeton et rien ne
            // pouvait la purger — la table ne faisait que croître.
            await pool.query(
                'INSERT INTO sessions (id, user_id, user_agent, ip, expires_at, device_id) VALUES (?, ?, ?, ?, ?, ?)',
                [payload.jti, user.id,
                    String(req.headers?.['user-agent'] || '').slice(0, 255) || null,
                    String(req.ip || req.socket?.remoteAddress || '').slice(0, 45) || null,
                    sessions.echeance(),
                    opts.deviceId || null]
            );
            // DAT-10 : au-delà de 10 sessions de navigateur, les plus anciennes partent.
            if (!opts.deviceId) await sessions.borner(user.id);
        } catch (e) { delete payload.jti; }
    }
    return jwt.sign(payload, SECRET, { expiresIn: process.env.JWT_EXPIRES || '30d' });
}

// Invalide TOUS les jetons émis pour ce compte (changement/réinitialisation de
// mot de passe, suppression de compte). Retourne la nouvelle version.
// `cx` : la connexion d'une transaction en cours. Sans elle, une coupure entre
// le nouveau mot de passe et cette révocation laissait l'intrus connecté.
async function revokeTokens(userId, cx = pool) {
    // Les lignes de session deviennent caduques avec le changement de version :
    // les garder afficherait des sessions mortes dans la liste.
    await cx.query('DELETE FROM sessions WHERE user_id = ?', [userId]);
    // INT-03 : changer de mot de passe ferme aussi les jetons d'API.
    await cx.query('DELETE FROM api_tokens WHERE user_id = ?', [userId]);
    await cx.query('UPDATE users SET token_version = token_version + 1 WHERE id = ?', [userId]);
    const [[row]] = await cx.query('SELECT token_version FROM users WHERE id = ?', [userId]);
    return row ? row.token_version : 0;
}

// ── SEC-01 : le mode local ne sort pas de la machine ─────────
//
// `POST /api/auth/local` résout le compte propriétaire, LE PROMEUT ADMIN, signe
// un jeton et pose le cookie — sans authentification, sans limitation de débit,
// sans aucun filtre. Or le serveur écoute sur toutes les interfaces.
//
// Vérifié pendant l'audit, depuis l'adresse réseau de la machine et non la
// boucle locale :
//
//   $ curl -X POST http://192.168.1.34:8088/api/auth/local -d '{}'
//   {"user":{"username":"Kaito","role":"admin",…},"token":"eyJhbGciOi…"}
//
// Toute personne sur le même Wi-Fi devenait donc administrateur de la
// bibliothèque. Le mode « façon Mihon, sans écran de connexion » est un choix
// produit légitime ; ce qui manquait est le garde qui le rend sûr.
//
// Ce filtre le pose : la connexion automatique n'est possible que depuis la
// machine elle-même. Un appareil du réseau devra passer par un appairage
// explicite (à venir) ou par l'écran de connexion, qui existe toujours.
//
// `INKO_LOCAL_ANY_HOST=1` rouvre le comportement précédent — pour un hub
// volontairement partagé, en connaissance de cause. Ce n'est plus le défaut.
// La définition de « local » vit dans `lib/reseau.js` : le limiteur de relais
// (BUG-13) s'appuie sur la MÊME, et deux copies auraient fini par diverger.
const { estLocale } = require('../lib/reseau');
const { origineAdmiseEnLocal } = require('./security');

function localOnly(req, res, next) {
    if (process.env.INKO_LOCAL_ANY_HOST === '1') return next();
    // « Depuis la machine » ne suffit pas (audit SEC-01) : une page web
    // quelconque ouverte dans un navigateur de CETTE machine vient aussi de la
    // boucle locale. On vérifie donc qui parle : un navigateur annonce
    // toujours l'origine d'une requête POST venue d'ailleurs.
    const origine = req.headers && req.headers.origin;
    if (estLocale(req) && origineAdmiseEnLocal(origine)) return next();
    return res.status(403).json({
        error: 'La connexion automatique n’est possible que depuis cet ordinateur.',
        code: 'LOCAL_ONLY',
    });
}

module.exports = { authRequired, authOptional, sign, revokeTokens, localOnly, PREFIXE_JETON_API, empreinteJeton };
