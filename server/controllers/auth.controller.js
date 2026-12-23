// controllers/auth.controller.js
const bcrypt = require('bcryptjs');
const politique = require('../lib/password-policy');   // audit AMEL-70
const crypto = require('crypto');
const axios  = require('axios');
const fs     = require('fs');
const path   = require('path');
const { pool } = require('../config/db');
const jwt    = require('jsonwebtoken');
const SECRET = require('../lib/secret');
const { sign, revokeTokens } = require('../middleware/auth');
const journal = require('../lib/journal-connexions');   // CPT-16
const inscriptions = require('../lib/inscriptions');      // CPT-05
const { enTransaction } = require('../lib/transaction');

// Client ID Google : priorité à la variable d'environnement, sinon fichier de
// config modifiable depuis l'app (Paramètres → Connexion Google) — pas besoin
// de redémarrer le serveur ni d'éditer un fichier à la main.
const GOOGLE_CFG_PATH = path.join(__dirname, '..', 'config', 'google.json');
function getGoogleClientId() {
    if (process.env.GOOGLE_CLIENT_ID) return process.env.GOOGLE_CLIENT_ID.trim();
    try {
        const j = JSON.parse(fs.readFileSync(GOOGLE_CFG_PATH, 'utf8'));
        return (j.clientId || '').trim();
    } catch (e) { return ''; }
}
function setGoogleClientIdFile(clientId) {
    fs.mkdirSync(path.dirname(GOOGLE_CFG_PATH), { recursive: true });
    fs.writeFileSync(GOOGLE_CFG_PATH, JSON.stringify({ clientId: (clientId || '').trim() }, null, 2));
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
// Cookie Secure conditionné à NODE_ENV, comme la CSP/HSTS (audit S10) :
// en production (hub derrière HTTPS — Cloudflare Tunnel, Caddy…) le cookie
// ne doit jamais transiter en clair. En local/desktop (http://127.0.0.1),
// Secure empêcherait de le poser — COOKIE_SECURE=0 permet aussi de forcer
// le mode non-Secure pour un hub LAN en http pur.
// L'auth repose de toute façon aussi sur le token Bearer (localStorage).
//
// Rejoué sur la configuration Docker : depuis le réseau en http, le cookie
// « Secure » était refusé par le navigateur et la session ne tenait pas.
// « Secure » suit donc le protocole RÉEL de la requête (`req.secure`, fiable
// derrière un relais avec TRUST_PROXY) ; COOKIE_SECURE=1 ou 0 force l'un ou
// l'autre.
function cookieOpts(req) {
    const force = process.env.COOKIE_SECURE;
    const secure = force === '1' ? true
        : force === '0' ? false
        : process.env.NODE_ENV === 'production' && !!(req && req.secure);
    return { httpOnly: true, sameSite: 'lax', secure, maxAge: 30 * 24 * 3600 * 1000, path: '/' };
}
// Audit SEC-11 : les cookies ne sont PAS isolés par port. Sur une machine de
// développement, tous les projets servis depuis localhost partagent le même
// jar : un cookie générique nommé « token » posé par un autre projet écrasait
// celui d'Inko (et réciproquement). Nom préfixé, comme le font les projets
// voisins. `token` reste lu en repli pour ne pas déconnecter les sessions
// existantes à la mise à jour — à retirer dans une version ultérieure.
const COOKIE_NAME = 'inko_token';
const LEGACY_COOKIE_NAME = 'token';

function publicUser(u) {
    return { id: u.id, username: u.username, email: u.email, avatar: u.avatar || u.username[0].toUpperCase(), photo: require('../lib/photo-profil').chemin(u), role: u.role || 'user', createdAt: u.created_at };
}

// ── Mode local (façon Mihon/Tachiyomi) ─────────────────────────
// Plus d'écran de connexion : l'app s'authentifie toute seule sur le compte
// « propriétaire ». Le choix est persisté dans config/local-owner.json ; au
// premier lancement on prend le compte avec la plus grosse bibliothèque
// (= les données existantes ne sont JAMAIS perdues), sinon on en crée un.
// Le propriétaire est promu admin (gestion des extensions en local).

// SOC-01 : un compte NEUF naît privé ; ce qui se montre se choisit ensuite dans le
// profil. Les comptes existants gardent leur réglage : les rendre privés d'office
// casserait les listes et profils déjà partagés.
async function profilPrive(uid) {
    try { await pool.query('INSERT IGNORE INTO user_settings (user_id, data) VALUES (?, ?)', [uid, JSON.stringify({ privacy: { privateProfile: true } })]); }
    catch (e) { console.warn('[auth] profil privé par défaut non posé :', e.message); }
}

function localModeEnabled() {
    // Activé par défaut : Inko est une app personnelle. Mettre LOCAL_MODE=0
    // pour ré-exposer une instance multi-comptes (les endpoints login/register
    // existent toujours côté serveur).
    return process.env.LOCAL_MODE !== '0';
}
async function resolveOwner() {
    // 1. Choix persisté DANS la base (app_settings) : chaque base — MySQL
    //    externe ou MariaDB embarquée — connaît son propre propriétaire.
    //    (Un fichier local partagé désignait le mauvais compte après une
    //    bascule externe ↔ embarquée : bibliothèque « vide » au réveil.)
    try {
        const [[row]] = await pool.query("SELECT v FROM app_settings WHERE k = 'local_owner_id'");
        if (row?.v) {
            const [[u]] = await pool.query('SELECT * FROM users WHERE id = ?', [parseInt(row.v, 10)]);
            if (u) return u;
        }
    } catch (e) { /* table pas encore migrée : heuristique */ }
    // 2. Le compte avec la plus grosse bibliothèque = le vrai compte de l'utilisateur
    const [[best]] = await pool.query(
        `SELECT u.* FROM users u
         LEFT JOIN favorites f ON f.user_id = u.id
         GROUP BY u.id ORDER BY COUNT(f.manga_id) DESC, u.id ASC LIMIT 1`);
    let owner = best;
    // 3. Base vierge : on crée le compte propriétaire
    if (!owner) {
        const randomHash = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10);
        const [r] = await pool.query(
            'INSERT INTO users (username, email, password_hash, avatar) VALUES (?, ?, ?, ?)',
            ['Lecteur', 'owner@inko.local', randomHash, 'L']);
        await profilPrive(r.insertId);
        [[owner]] = await pool.query('SELECT * FROM users WHERE id = ?', [r.insertId]);
    }
    try {
        await pool.query(
            "INSERT INTO app_settings (k, v) VALUES ('local_owner_id', ?) ON DUPLICATE KEY UPDATE v = VALUES(v)",
            [String(owner.id)]);
    } catch (e) { /* non bloquant */ }
    return owner;
}
async function localAuth(req, res, next) {
    try {
        if (!localModeEnabled()) return res.status(403).json({ error: 'Mode local désactivé' });
        const owner = await resolveOwner();
        if (owner.role !== 'admin') {
            await pool.query("UPDATE users SET role = 'admin' WHERE id = ?", [owner.id]);
            owner.role = 'admin';
        }
        // ── DB-01 : ne pas signer un jeton par page affichée ──
        // Le client appelle cette route à CHAQUE chargement de page (vérifié
        // sur accueil, profil, bibliothèque, stats). Chaque appel signait un
        // jeton, donc insérait une session : 4 578 lignes pour un seul compte,
        // et un pic à 626 en une heure. Le volume suivait le nombre de pages
        // vues, pas celui des connexions.
        //
        // Si l'appelant présente déjà un jeton dont la session est vivante et
        // appartient au propriétaire, on le lui rend tel quel. Rien n'est
        // inséré, et il n'est pas déconnecté au passage. C'est la seule des
        // trois pièces du correctif qui empêche la table de regrossir : la
        // migration et la purge ne font que rattraper l'existant.
        const existant = jetonPresente(req);
        if (existant) {
            const vivant = await sessionVivante(existant, owner);
            if (vivant) {
                return res.json({ user: publicUser(owner), token: existant, localMode: true, reutilise: true });
            }
        }

        const token = await sign(owner, req);
        await journal.noter(owner.id, req, { methode: 'local' });
        res.cookie(COOKIE_NAME, token, cookieOpts(req));
        res.json({ user: publicUser(owner), token, localMode: true });
    } catch (e) { next(e); }
}

// Le jeton tel que le client le présente — cookie ou en-tête `Authorization`.
// Les deux existent : le cookie sert la navigation, le Bearer les appels
// depuis `localStorage` (et, demain, l'app mobile).
function jetonPresente(req) {
    const brut = req.headers?.authorization || '';
    if (brut.startsWith('Bearer ')) return brut.slice(7).trim() || null;
    return req.cookies?.[COOKIE_NAME] || req.cookies?.[LEGACY_COOKIE_NAME] || null;
}

// Le jeton est-il encore bon POUR CE COMPTE ? On vérifie la signature, puis la
// session en base — un jeton signé mais dont la session a été révoquée ne doit
// évidemment pas être reconduit.
async function sessionVivante(token, owner) {
    let payload;
    try {
        payload = jwt.verify(token, SECRET);
    } catch (e) { return false; }                      // expiré, altéré, ou signé d'un autre secret
    if (!payload || payload.uid !== owner.id) return false;
    if ((payload.tv || 0) !== (owner.token_version || 0)) return false;   // révocation en masse
    // Un jeton d'avant la migration 16 n'a pas de `jti` : pas de session à
    // vérifier, donc rien à réutiliser — on en signe un neuf, qui en aura une.
    if (!payload.jti) return false;
    try {
        const [[sess]] = await pool.query(
            `SELECT id FROM sessions
              WHERE id = ? AND user_id = ?
                AND revoked_at IS NULL
                AND (expires_at IS NULL OR expires_at > NOW())`,
            [payload.jti, owner.id]);
        return !!sess;
    } catch (e) { return false; }
}

// OPS-09 : sur une instance neuve, personne n'était administrateur — et aucun
// écran ne permettait d'en nommer un. Le premier compte créé alors qu'aucun
// administrateur n'existe le devient.
const promouvoirSiPremier = (id) => pool.query(
    `UPDATE users SET role = 'admin' WHERE id = ?
       AND NOT EXISTS (SELECT 1 FROM (SELECT id FROM users WHERE role = 'admin') AS a)`, [id]);

async function register(req, res, next) {
    try {
        const { username, email, password } = req.body || {};
        // API-14 : un nombre ou un tableau à la place d'un texte levait
        // « .trim is not a function » (500). Refus net, avant tout.
        if ([username, email, password].some(v => v != null && typeof v !== 'string'))
            return res.status(400).json({ error: 'Saisie invalide', code: 'SAISIE_INVALIDE' });
        // OPS-01 : sur un hub exposé, n'importe qui pouvait créer un compte.
        // CPT-05 : ouvertes, sur invitation ou fermées — sauf pour le tout
        // premier compte, sans lequel personne ne pourrait jamais entrer.
        const modeInscription = await inscriptions.mode();
        if (modeInscription !== 'ouvertes') {
            const [[n]] = await pool.query('SELECT COUNT(*) AS n FROM users');
            if (n.n > 0) {
                if (modeInscription === 'fermees') return res.status(403).json({ error: 'Les inscriptions sont fermées sur ce hub. Demande un compte à la personne qui l’administre.', code: 'INSCRIPTIONS_FERMEES' });
                if (!(await inscriptions.valide((req.body || {}).invitation))) return res.status(403).json({ error: 'Il faut une invitation valide pour créer un compte sur ce hub. Demande un lien à la personne qui l’administre.', code: 'INVITATION_REQUISE' });
            }
        }
        if (!username || username.trim().length < 2)
            return res.status(400).json({ error: "Nom d'utilisateur trop court (2 caractères min)" });
        // Audit S3 (défense en profondeur) : pseudo = lettres/chiffres/espaces
        // et ponctuation inoffensive uniquement. Un pseudo contenant < > " '
        // servait de vecteur XSS stocké via le bouton « Répondre ».
        if (username.trim().length > 32 || !/^[\p{L}\p{N} ._-]+$/u.test(username.trim()))
            return res.status(400).json({ error: "Nom d'utilisateur invalide (lettres, chiffres, espaces, . _ - uniquement, 32 caractères max)" });
        if (!EMAIL_RE.test(email || ''))
            return res.status(400).json({ error: 'Email invalide' });
        // Audit AMEL-70 : 6 caracteres et rien d'autre laissaient passer
        // « azerty » et « 123456 » — les deux mots de passe les plus utilises
        // au monde, soit deux essais pour entrer.
        const pol = politique.verifier(password, { username, email });
        if (!pol.ok) return res.status(400).json({ error: pol.error });

        const [[exists]] = await pool.query('SELECT id FROM users WHERE email = ?', [email.toLowerCase()]);
        if (exists) return res.status(409).json({ error: 'Un compte existe déjà avec cet email' });

        // Audit BUG-01 : le pseudo doit être unique — il sert de clé au profil
        // public (/api/users/profile/:username). Contrôle explicite pour un
        // message clair, la contrainte UNIQUE restant le garde-fou (course).
        const [[nameTaken]] = await pool.query('SELECT id FROM users WHERE username = ?', [username.trim()]);
        if (nameTaken) return res.status(409).json({ error: 'Ce nom d\'utilisateur est déjà pris' });

        const hash = await bcrypt.hash(password, 10);
        // CPT-05 : l'invitation est réservée juste avant la création, et rendue
        // si la création échoue — un lien ne sert qu'une fois, même à deux.
        let invitation = null;
        if (modeInscription === 'invitation' && (req.body || {}).invitation) {
            invitation = await inscriptions.consommer(req.body.invitation);
            const [[n]] = await pool.query('SELECT COUNT(*) AS n FROM users');
            if (!invitation && n.n > 0) return res.status(403).json({ error: 'Cette invitation a déjà servi ou a expiré.', code: 'INVITATION_REQUISE' });
        }
        let result;
        try {
            [result] = await pool.query(
                'INSERT INTO users (username, email, password_hash, avatar) VALUES (?, ?, ?, ?)',
                [username.trim(), email.toLowerCase(), hash, username.trim()[0].toUpperCase()]
            );
        } catch (e) {
            if (invitation) await inscriptions.rendre(invitation);
            if (e.code === 'ER_DUP_ENTRY') {
                return res.status(409).json({
                    error: /uq_username/.test(e.message)
                        ? 'Ce nom d\'utilisateur est déjà pris'
                        : 'Un compte existe déjà avec cet email',
                });
            }
            throw e;
        }
        if (invitation) await inscriptions.attribuer(invitation, result.insertId);
        await profilPrive(result.insertId);
        await promouvoirSiPremier(result.insertId);
        const [[user]] = await pool.query('SELECT * FROM users WHERE id = ?', [result.insertId]);

        const token = await sign(user, req);
        await journal.noter(user.id, req, { methode: 'inscription' });
        res.cookie(COOKIE_NAME, token, cookieOpts(req));
        res.json({ user: publicUser(user), token });
    } catch (e) { next(e); }
}

async function login(req, res, next) {
    try {
        const { email, password } = req.body || {};
        if (!EMAIL_RE.test(email || ''))
            return res.status(400).json({ error: 'Email invalide' });
        if (!password) return res.status(400).json({ error: 'Mot de passe requis' });

        const [[user]] = await pool.query('SELECT * FROM users WHERE email = ?', [email.toLowerCase()]);
        if (!user) return res.status(401).json({ error: 'Identifiants incorrects' });

        const ok = await bcrypt.compare(password, user.password_hash);
        if (!ok) {
            // CPT-16 : l'échec est noté chez le compte visé, pour qu'il le voie.
            await journal.noter(user.id, req, { methode: 'mot-de-passe', reussie: false });
            return res.status(401).json({ error: 'Identifiants incorrects' });
        }
        // OPS-09 : un compte suspendu recevait encore un jeton à la connexion
        // (inutilisable ensuite, mais la porte devait rester fermée d'emblée).
        if (user.banned) return res.status(403).json({ error: 'Compte suspendu', code: 'BANNED' });
        // CPT-12 : le mot de passe ne suffit plus quand la double authentification est active.
        const refus = await require('../lib/double-auth').aLaConnexion(pool, user, req.body.code);
        if (refus) {
            if (refus.corps.code === 'TOTP_INVALIDE') await journal.noter(user.id, req, { methode: 'code-2fa', reussie: false });
            return res.status(refus.statut).json(refus.corps);
        }

        const token = await sign(user, req);
        await journal.noter(user.id, req, { methode: 'mot-de-passe' });
        res.cookie(COOKIE_NAME, token, cookieOpts(req));
        await require('./profils.controller').verrouillerSiEnfant(req, res, user.id);   // CPT-11
        res.json({ user: publicUser(user), token });
    } catch (e) { next(e); }
}

// Indique au front quels fournisseurs SSO sont configurés
async function providers(_req, res) {
    const id = getGoogleClientId();
    const clesAcces = await require('./cles-acces.controller').enService();   // CPT-13
    const O = require('../lib/oidc'), oidc = O.config();   // CPT-17
    // En mode local, le compte porte un mot de passe tiré au sort que personne
    // ne connaît : l'écran ne propose de le changer que s'il sert.
    res.json({ google: !!id, googleClientId: id || null, motDePasse: !localModeEnabled(), clesAcces, oidc: oidc ? { nom: O.nomDe(oidc) } : null });
}

// Configuration du Client ID Google depuis l'app (Paramètres). Authentifié.
function getGoogleConfig(_req, res) {
    const id = getGoogleClientId();
    res.json({
        clientId: id || '',
        configured: !!id,
        viaEnv: !!process.env.GOOGLE_CLIENT_ID,
        origin: `http://127.0.0.1:${process.env.PORT || 8088}`,
    });
}
function setGoogleConfig(req, res, next) {
    try {
        if (process.env.GOOGLE_CLIENT_ID)
            return res.status(409).json({ error: 'Client ID défini par variable d’environnement (GOOGLE_CLIENT_ID) — modifie le .env.' });
        const { clientId } = req.body || {};
        const v = (clientId || '').trim();
        if (v && !/\.apps\.googleusercontent\.com$/.test(v))
            return res.status(400).json({ error: 'Client ID invalide (doit finir par .apps.googleusercontent.com)' });
        setGoogleClientIdFile(v);
        res.json({ ok: true, configured: !!v });
    } catch (e) { next(e); }
}

// Connexion / inscription via Google (Google Identity Services).
// Le front envoie le « credential » (ID token) ; on le vérifie côté Google.
async function googleAuth(req, res, next) {
    try {
        const GOOGLE_CLIENT_ID = getGoogleClientId();
        if (!GOOGLE_CLIENT_ID)
            return res.status(503).json({ error: 'Connexion Google non configurée (ajoute ton Client ID dans Paramètres → Connexion Google).' });
        const { credential } = req.body || {};
        if (!credential) return res.status(400).json({ error: 'Jeton Google manquant' });

        // Vérification du token auprès de Google
        let info;
        try {
            const r = await axios.get('https://oauth2.googleapis.com/tokeninfo', { params: { id_token: credential }, timeout: 10000 });
            info = r.data;
        } catch (e) {
            return res.status(401).json({ error: 'Jeton Google invalide' });
        }
        if (info.aud !== GOOGLE_CLIENT_ID)
            return res.status(401).json({ error: 'Jeton Google destiné à une autre application' });
        const email = (info.email || '').toLowerCase();
        if (!email || (info.email_verified !== 'true' && info.email_verified !== true))
            return res.status(401).json({ error: 'Email Google non vérifié' });

        // Trouve ou crée le compte
        let [[user]] = await pool.query('SELECT * FROM users WHERE email = ?', [email]);
        if (!user) {
            const username = (info.name || info.given_name || email.split('@')[0]).trim().slice(0, 50);
            // Mot de passe inutilisable (compte SSO) : hash d'une valeur aléatoire
            const randomHash = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10);
            const avatar = (info.name || username)[0].toUpperCase();
            const [r] = await pool.query(
                'INSERT INTO users (username, email, password_hash, avatar) VALUES (?, ?, ?, ?)',
                [username || 'Lecteur', email, randomHash, avatar]
            );
            await profilPrive(r.insertId);
            [[user]] = await pool.query('SELECT * FROM users WHERE id = ?', [r.insertId]);
        }
        // CPT-12 : même règle qu'avec le mot de passe.
        const refus = await require('../lib/double-auth').aLaConnexion(pool, user, req.body.code);
        if (refus) return res.status(refus.statut).json(refus.corps);
        const token = await sign(user, req);
        await journal.noter(user.id, req, { methode: 'google' });
        res.cookie(COOKIE_NAME, token, cookieOpts(req));
        await require('./profils.controller').verrouillerSiEnfant(req, res, user.id);   // CPT-11
        res.json({ user: publicUser(user), token });
    } catch (e) { next(e); }
}

async function me(req, res) {
    res.json({ user: publicUser(req.user) });
}

async function logout(req, res) {
    // SEC-17 : se déconnecter n'effaçait que le cookie. Le jeton restait
    // accepté trente jours, par exemple s'il avait été copié. La session est
    // désormais fermée côté serveur.
    try {
        // Sans jeton, ou avec un jeton falsifié, `verify` lève : rien à fermer.
        const p = jwt.verify(jetonPresente(req), SECRET);
        if (p.jti) {
            await pool.query('UPDATE sessions SET revoked_at = NOW() WHERE id = ? AND user_id = ? AND revoked_at IS NULL', [p.jti, p.uid]);
        }
    } catch (e) { /* jeton déjà invalide : rien à fermer */ }
    res.clearCookie(COOKIE_NAME, { path: '/' });
        res.clearCookie(LEGACY_COOKIE_NAME, { path: '/' });   // audit SEC-11 : purge l'ancien nom
    res.json({ ok: true });
}

async function requestReset(req, res, next) {
    try {
        const { email } = req.body || {};
        if (!EMAIL_RE.test(email || ''))
            return res.status(400).json({ error: 'Email invalide' });

        const mailer = require('../lib/mailer');

        // Audit S8 : en production SANS SMTP configuré, on répondait {ok:true}
        // sans jamais rien envoyer — l'utilisateur attendait un email fantôme.
        // On répond désormais honnêtement, AVANT toute consultation du compte
        // (donc sans révéler son existence). Le recours reste la CLI
        // `npm run reset-password` côté serveur.
        // SEC-14 : sans serveur de messagerie, le jeton était rendu DANS LA
        // RÉPONSE à quiconque le demandait, dès que NODE_ENV n'était pas
        // « production » — c'est-à-dire sur l'application installée. Depuis un
        // autre appareil du réseau : trois requêtes et le compte propriétaire,
        // administrateur, changeait de mot de passe. Rejoué.
        // Le jeton n'est plus rendu qu'à la machine elle-même, par une page de
        // l'application ; ailleurs, la réponse est celle de la production.
        const { estLocale } = require('../lib/reseau');
        const { origineAdmiseEnLocal } = require('../middleware/security');
        // Et seulement en mode local, où l'ordinateur appartient au seul
        // propriétaire : sur une instance à plusieurs comptes, un programme de
        // la machine pourrait réinitialiser le compte de n'importe qui.
        const surPlace = localModeEnabled() && estLocale(req) && origineAdmiseEnLocal(req.headers && req.headers.origin);
        if (!mailer.isConfigured() && (process.env.NODE_ENV === 'production' || !surPlace)) {
            return res.status(503).json({
                error: 'La réinitialisation par email n\'est pas configurée sur ce serveur. Contacte l\'administrateur (commande : npm run reset-password).',
            });
        }

        const [[user]] = await pool.query('SELECT id FROM users WHERE email = ?', [email.toLowerCase()]);
        // On retourne toujours OK pour ne pas révéler l'existence d'un compte
        if (!user) return res.json({ ok: true });

        const token = crypto.randomBytes(32).toString('hex');
        const expires = new Date(Date.now() + 60 * 60 * 1000); // 1h
        await pool.query(
            'INSERT INTO password_resets (email, token, expires_at) VALUES (?, ?, ?)',
            [email.toLowerCase(), token, expires]
        );

        // SMTP configuré (hub) : envoi réel de l'email (audit S8).
        if (mailer.isConfigured()) {
            try {
                await mailer.sendPasswordReset(email.toLowerCase(), token);
            } catch (e) {
                console.error('[mailer] envoi échoué :', e.message);
                return res.status(502).json({ error: 'L\'envoi de l\'email a échoué. Réessaie plus tard ou contacte l\'administrateur.' });
            }
            return res.json({ ok: true });
        }

        // Dev/desktop sans serveur mail : le token est renvoyé directement
        // pour permettre le reset local. Jamais atteint en production
        // (bloqué plus haut si SMTP absent).
        res.json({ ok: true, token });
    } catch (e) { next(e); }
}

async function resetPassword(req, res, next) {
    try {
        const { email, token, newPassword } = req.body || {};
        if (!EMAIL_RE.test(email || '')) return res.status(400).json({ error: 'Email invalide' });
        if (!token) return res.status(400).json({ error: 'Token manquant' });
        const polReset = politique.verifier(newPassword);
        if (!polReset.ok) return res.status(400).json({ error: polReset.error });

        // Le lien est CONSOMMÉ d'abord, en une seule écriture : lu puis marqué
        // en deux temps, il a servi six fois sur six envois simultanés (rejoué).
        // DAT-09 : tout ou rien. Une coupure au milieu brûlait le lien sans
        // changer le mot de passe, ou le changeait sans déconnecter l'intrus.
        const fait = await enTransaction(async (cx) => {
            const [pris] = await cx.query(
                'UPDATE password_resets SET used = 1 WHERE email = ? AND token = ? AND used = 0 AND expires_at > NOW()',
                [email.toLowerCase(), token]
            );
            if (!pris.affectedRows) return false;
            const hash = await bcrypt.hash(newPassword, 10);
            await cx.query('UPDATE users SET password_hash = ? WHERE email = ?', [hash, email.toLowerCase()]);
            // Audit SEC-05 : c'est LE cas d'usage de la révocation — réinitialiser
            // son mot de passe doit déconnecter l'intrus, pas seulement changer le
            // secret. Sans cela, un jeton volé restait valide 30 jours.
            const [[u]] = await cx.query('SELECT id FROM users WHERE email = ?', [email.toLowerCase()]);
            if (u) await revokeTokens(u.id, cx);
            // Audit SEC-12 : invalide aussi les autres jetons de reset en attente.
            await cx.query('UPDATE password_resets SET used = 1 WHERE email = ?', [email.toLowerCase()]);
            return true;
        });
        if (!fait) return res.status(400).json({ error: 'Lien expiré ou invalide' });

        res.json({ ok: true });
    } catch (e) { next(e); }
}

// ── Changer le mot de passe (connecté) ──
async function changePassword(req, res, next) {
    try {
        const { currentPassword, newPassword } = req.body || {};
        if (!currentPassword || !newPassword)
            return res.status(400).json({ error: 'Champs requis' });
        const polChange = politique.verifier(newPassword,
            { username: req.user.username, email: req.user.email });
        if (!polChange.ok) return res.status(400).json({ error: polChange.error });

        const [[user]] = await pool.query('SELECT * FROM users WHERE id = ?', [req.user.id]);
        if (!user) return res.status(404).json({ error: 'Utilisateur introuvable' });

        const ok = await bcrypt.compare(currentPassword, user.password_hash);
        // 403 et non 401 : la session, elle, est valable. Sur un 401 le client
        // la jette — une faute de frappe déconnectait l'utilisateur.
        if (!ok) return res.status(403).json({ error: 'Mot de passe actuel incorrect' });

        const hash = await bcrypt.hash(newPassword, 10);
        // Audit SEC-05 : révoque les jetons émis avant le changement, puis
        // ré-authentifie la session courante pour ne pas déconnecter
        // l'utilisateur qui vient légitimement de changer son mot de passe.
        const tv = await enTransaction(async (cx) => {
            await cx.query('UPDATE users SET password_hash = ? WHERE id = ?', [hash, req.user.id]);
            return revokeTokens(req.user.id, cx);
        });
        const fresh = await sign({ id: req.user.id, email: req.user.email, token_version: tv }, req);
        res.cookie(COOKIE_NAME, fresh, cookieOpts(req));
        res.json({ ok: true, token: fresh });
    } catch (e) { next(e); }
}

// ── CPT-14 : photo de profil importée ──
// PUT /me/photo { image: "data:image/webp;base64,…" } — déjà recadrée par le navigateur.
async function definirPhoto(req, res, next) {
    try {
        const p = require('../lib/photo-profil').lire(req.body.image);
        if (p.erreur) return res.status(400).json({ error: p.erreur, code: 'PHOTO_INVALIDE' });
        await pool.query('UPDATE users SET photo = ?, photo_type = ?, photo_v = ? WHERE id = ?', [p.octets, p.type, p.v, req.user.id]);
        res.json({ user: publicUser({ ...req.user, photo_v: p.v }) });
    } catch (e) { next(e); }
}
// DELETE /me/photo — retour à la lettre ou à l'emoji.
async function retirerPhoto(req, res, next) {
    try {
        await pool.query('UPDATE users SET photo = NULL, photo_type = NULL, photo_v = NULL WHERE id = ?', [req.user.id]);
        res.json({ user: publicUser({ ...req.user, photo_v: null }) });
    } catch (e) { next(e); }
}
// GET /users/:id/photo — mêmes règles que le profil public : la photo d'un
// profil privé ne se montre qu'à son propriétaire.
async function lirePhoto(req, res, next) {
    try {
        const id = parseInt(req.params.id, 10);
        if (!Number.isSafeInteger(id) || id <= 0) return res.status(404).json({ error: 'Photo introuvable' });
        const [[u]] = await pool.query(
            `SELECT u.id, u.photo, u.photo_type, u.photo_v, s.data AS reglages FROM users u
             LEFT JOIN user_settings s ON s.user_id = u.id WHERE u.id = ? AND u.photo IS NOT NULL`, [id]);
        if (!u) return res.status(404).json({ error: 'Photo introuvable' });
        let prive = false;
        try { const st = typeof u.reglages === 'string' ? JSON.parse(u.reglages) : u.reglages; prive = !!st?.privacy?.privateProfile; } catch (e) { prive = false; }
        if (prive && req.user?.id !== u.id) return res.status(404).json({ error: 'Photo introuvable' });
        res.set('Content-Type', u.photo_type);
        res.set('X-Content-Type-Options', 'nosniff');
        // Une photo privée ne doit pas rester dans un cache partagé.
        res.set('Cache-Control', prive ? 'private, max-age=3600' : (req.query.v === u.photo_v ? 'public, max-age=31536000, immutable' : 'no-cache'));
        res.send(u.photo);
    } catch (e) { next(e); }
}

// ── Mettre à jour le profil (username / avatar) ──
async function updateProfile(req, res, next) {
    try {
        const { username, avatar } = req.body || {};
        if ((username != null && typeof username !== 'string') || (avatar != null && typeof avatar !== 'string'))
            return res.status(400).json({ error: 'Saisie invalide', code: 'SAISIE_INVALIDE' });   // API-14
        const sets = [], vals = [];
        if (username !== undefined) {
            if (!username || username.trim().length < 2)
                return res.status(400).json({ error: "Nom d'utilisateur trop court" });
            // Même règle qu'à l'inscription (audit S3) : pas de < > " ' etc.
            if (username.trim().length > 32 || !/^[\p{L}\p{N} ._-]+$/u.test(username.trim()))
                return res.status(400).json({ error: "Nom d'utilisateur invalide (lettres, chiffres, espaces, . _ - uniquement, 32 caractères max)" });
            // Audit BUG-01 : unicité du pseudo (clé du profil public)
            const [[nameTaken]] = await pool.query(
                'SELECT id FROM users WHERE username = ? AND id <> ?', [username.trim(), req.user.id]);
            if (nameTaken) return res.status(409).json({ error: 'Ce nom d\'utilisateur est déjà pris' });
            sets.push('username = ?'); vals.push(username.trim());
        }
        if (avatar !== undefined) {
            // Avatar : emoji OU 1–2 lettres. On préserve tel quel (colonne VARCHAR(10)).
            const a = String(avatar).trim().slice(0, 10);
            sets.push('avatar = ?'); vals.push(a || null);
        }
        if (sets.length) {
            vals.push(req.user.id);
            try {
                await pool.query(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, vals);
            } catch (e) {
                if (e.code === 'ER_DUP_ENTRY') {
                    return res.status(409).json({ error: 'Ce nom d\'utilisateur est déjà pris' });
                }
                throw e;
            }
        }
        const [[user]] = await pool.query('SELECT * FROM users WHERE id = ?', [req.user.id]);
        res.json({ user: publicUser(user) });
    } catch (e) { next(e); }
}

// ── Supprimer le compte ──
async function deleteAccount(req, res, next) {
    try {
        const { password } = req.body || {};
        const [[user]] = await pool.query('SELECT * FROM users WHERE id = ?', [req.user.id]);
        if (!user) return res.status(404).json({ error: 'Utilisateur introuvable' });

        // Audit BUG-18 : ce garde-fou visait le compte de démonstration d'une
        // instance publique — mais en mode local, `demo@inko.app` EST le compte
        // propriétaire résolu par resolveOwner(). L'utilisateur principal de
        // l'app desktop ne pouvait donc pas supprimer son compte, dans le bloc
        // même qui invoque le droit à l'effacement (RGPD art. 17).
        // La protection ne s'applique plus qu'aux instances multi-comptes.
        const isDemoAccount = user.email === 'demo@inko.app' || user.email === 'demo@mangahub.app';
        if (isDemoAccount && process.env.LOCAL_MODE === '0')
            return res.status(403).json({ error: 'Le compte démo ne peut pas être supprimé sur cette instance' });

        if (!password) return res.status(400).json({ error: 'Mot de passe requis pour confirmer' });
        // FON-04 : le compte propriétaire du mode local est créé avec un mot de
        // passe tiré au sort, que personne ne connaît : il ne pouvait JAMAIS
        // être supprimé. Sur l'ordinateur lui-même, taper « SUPPRIMER » suffit.
        const { estLocale } = require('../lib/reseau');
        const { origineAdmiseEnLocal } = require('../middleware/security');
        const surPlace = localModeEnabled() && estLocale(req) && origineAdmiseEnLocal(req.headers && req.headers.origin);
        const ok = (surPlace && password === 'SUPPRIMER') || await bcrypt.compare(password, user.password_hash);
        if (!ok) return res.status(403).json({ error: surPlace ? 'Tape SUPPRIMER, ou ton mot de passe, pour confirmer' : 'Mot de passe incorrect' });

        // OPS-09 : le dernier administrateur pouvait disparaître, laissant une
        // instance que plus personne ne peut gérer.
        if (user.role === 'admin') {
            const [[r]] = await pool.query("SELECT SUM(role = 'admin') AS admins, COUNT(*) AS comptes FROM users WHERE id <> ?", [user.id]);
            if (Number(r.comptes) > 0 && Number(r.admins) === 0) {
                return res.status(409).json({ error: 'Tu es le dernier administrateur : nomme d’abord un autre administrateur.', code: 'DERNIER_ADMIN' });
            }
        }

        // Purge complète (RGPD art. 17, audit P2) : la cascade FK nettoie les
        // tables liées, mais pas les resets (clé email) ni les fichiers disque.
        await pool.query('DELETE FROM users WHERE id = ?', [req.user.id]); // CASCADE nettoie le reste
        await pool.query('DELETE FROM password_resets WHERE email = ?', [user.email]).catch(() => {});
        try {
            const fs = require('fs'), path = require('path');
            fs.rmSync(path.join(require('../lib/dossiers').dossierImports(), String(req.user.id)), { recursive: true, force: true });
        } catch (e) { /* pas d'uploads */ }
        res.clearCookie(COOKIE_NAME, { path: '/' });
        res.clearCookie(LEGACY_COOKIE_NAME, { path: '/' });   // audit SEC-11 : purge l'ancien nom
        res.json({ ok: true });
    } catch (e) { next(e); }
}

// ── Sessions actives (audit AMEL-69) ────────────────────────
// `token_version` ne savait revoquer que TOUT : changer son mot de passe
// deconnectait l'intrus ET tous ses propres appareils. On ne pouvait ni voir
// ou l'on etait connecte, ni fermer une seule session — sur un jeton qui vit
// 30 jours, c'est long.
async function listSessions(req, res, next) {
    try {
        const [rows] = await pool.query(
            `SELECT id, user_agent, ip, created_at, last_seen_at
             FROM sessions WHERE user_id = ? ORDER BY last_seen_at DESC`,
            [req.user.id]);
        res.json(rows.map(r => ({
            id: r.id,
            current: r.id === req.sessionId,
            device: decrireAppareil(r.user_agent),
            userAgent: r.user_agent,
            // L'IP n'est montree qu'a son proprietaire, et sert a reconnaitre
            // « ce n'est pas chez moi » — c'est tout l'interet de la liste.
            ip: r.ip,
            createdAt: r.created_at,
            lastSeenAt: r.last_seen_at,
        })));
    } catch (e) { next(e); }
}

// CPT-16 : le journal des connexions, réussies ou non.
async function journalConnexions(req, res, next) {
    try {
        const rows = await journal.lister(req.user.id);
        res.json(rows.map(r => ({
            methode: r.methode, reussie: !!r.reussie,
            device: decrireAppareil(r.user_agent), ip: r.ip, at: r.created_at,
        })));
    } catch (e) { next(e); }
}

// Un user-agent brut est illisible. On en tire ce qui permet de RECONNAITRE
// un appareil : le navigateur et le systeme, rien de plus.
function decrireAppareil(ua) {
    const s = String(ua || '');
    if (!s) return 'Appareil inconnu';
    if (/Inko-Desktop|Tauri|wry/i.test(s)) return 'Application desktop';
    const nav = /Edg\//.test(s) ? 'Edge'
        : /OPR\//.test(s) ? 'Opera'
            : /Firefox\//.test(s) ? 'Firefox'
                : /Chrome\//.test(s) ? 'Chrome'
                    : /Safari\//.test(s) ? 'Safari' : 'Navigateur';
    const os = /Windows/i.test(s) ? 'Windows'
        : /Android/i.test(s) ? 'Android'
            : /iPhone|iPad|iOS/i.test(s) ? 'iOS'
                : /Mac OS X|Macintosh/i.test(s) ? 'macOS'
                    : /Linux/i.test(s) ? 'Linux' : '';
    return os ? `${nav} sur ${os}` : nav;
}

// Ferme UNE session. Fermer la sienne revient a se deconnecter : on l'autorise
// (c'est previsible depuis la liste) mais on efface aussi le cookie, sans quoi
// l'onglet resterait avec un jeton mort et des 401 en boucle.
async function revokeSession(req, res, next) {
    try {
        const [r] = await pool.query(
            'DELETE FROM sessions WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
        if (!r.affectedRows) return res.status(404).json({ error: 'Session introuvable' });
        const soiMeme = req.params.id === req.sessionId;
        if (soiMeme) { res.clearCookie('inko_token'); res.clearCookie('token'); }
        res.json({ ok: true, self: soiMeme });
    } catch (e) { next(e); }
}

// Ferme toutes les AUTRES : le geste attendu apres « je me suis connecte sur
// un ordinateur qui n'est pas a moi ». Se deconnecter soi-meme au passage
// serait une punition, pas une protection.
async function revokeOtherSessions(req, res, next) {
    try {
        const [r] = req.sessionId
            ? await pool.query('DELETE FROM sessions WHERE user_id = ? AND id <> ?', [req.user.id, req.sessionId])
            : await pool.query('DELETE FROM sessions WHERE user_id = ?', [req.user.id]);
        res.json({ ok: true, closed: r.affectedRows });
    } catch (e) { next(e); }
}

// Force de mot de passe, evaluee par le MEME code que la validation : un
// indicateur qui n'utilise pas la regle du serveur finit par la contredire.
function passwordStrength(req, res) {
    const { password, username, email } = req.body || {};
    const v = politique.verifier(password || '', { username, email });
    res.json({ ok: v.ok, score: v.ok ? v.score : 0, error: v.error || null, min: politique.MIN });
}

module.exports = {
    journalConnexions,
    listSessions, revokeSession, revokeOtherSessions, passwordStrength,
    register, login, me, logout, requestReset, resetPassword,
    changePassword, updateProfile, deleteAccount, definirPhoto, retirerPhoto, lirePhoto,
    providers, googleAuth, getGoogleConfig, setGoogleConfig,
    localAuth,
    decrireAppareil,
    // CPT-17 : un compte créé par le fournisseur d'identité naît comme les autres
    profilPrive, promouvoirSiPremier,
    // CPT-08 : réutilisés par les profils de l'appareil
    cookieOpts, publicUser, localModeEnabled, jetonPresente, COOKIE_NAME, LEGACY_COOKIE_NAME,
};
