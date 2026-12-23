// test/integration.db.test.js — tests d'intégration des contrôleurs (audit §4)
// ------------------------------------------------------------
// Exerce les contrôleurs les plus manipulés (auth, user, notes, profile)
// contre une base MySQL RÉELLE mais jetable (`inko_test`, recréée à chaque
// exécution). Si MySQL est injoignable (CI sans service DB), les tests
// sont sautés proprement — la suite unitaire reste verte partout.
// node --test lance ce fichier dans son propre process : DB_NAME est posé
// AVANT tout require de config/db (le pool lit l'env au require).
process.env.DB_NAME = 'inko_test';
process.env.NODE_ENV = 'test';
// DAT-14 : l'import fait une sauvegarde préalable — jamais dans le vrai dossier.
process.env.BACKUP_DIR = process.env.BACKUP_DIR || require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'inko-sauv-test-'));

const { test, before, after } = require('node:test');
// Le scan se termine par la réparation des couvertures, qui interroge de vrais
// sites : ce test durait de 19 s à un blocage complet de la CI.
require('../lib/reparation-couvertures').lancerPasse = async () => {};
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

let available = false;
let pool, Auth, User, Notes, Profile;

// Fabrique de req/res Express minimaux
function rr({ body = {}, params = {}, query = {}, user = null } = {}) {
    const req = { body, params, query, user, cookies: {}, headers: {} };
    const res = {
        statusCode: 200, body: null,
        status(c) { this.statusCode = c; return this; },
        json(o)   { this.body = o; return this; },
        cookie()  { return this; },
        clearCookie() { return this; },
    };
    return { req, res };
}
const nextThrow = (e) => { if (e) throw e; };

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        const admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1',
            port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root',
            password: process.env.DB_PASSWORD || '',
            multipleStatements: true,
            connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test');
        // schema.sql ne choisit plus la base : il portait `CREATE DATABASE inko;
        // USE inko;` en dur, et ce test le réécrivait au vol pour le détourner
        // vers `inko_test`. Deux remplacements de chaîne qui devaient rester
        // synchronisés avec un fichier SQL — c'est ce couplage qui a cassé le
        // jour où ces lignes ont disparu. La base est désormais créée et
        // sélectionnée ici, comme le fait db/init.js en vrai.
        await admin.query('CREATE DATABASE inko_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        await admin.end();

        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();   // migrations versionnées (audit §4)
        Auth    = require('../controllers/auth.controller');
        User    = require('../controllers/user.controller');
        Notes   = require('../controllers/notes.controller');
        Profile = require('../controllers/profile.controller');
        available = true;
    } catch (e) {
        // Audit QUAL-01 : ces suites étaient « vertes par abstention » — elles
        // se sautaient en silence et la CI ne déclarait aucun service MySQL,
        // donc elles n'ont jamais tourné. En CI (REQUIRE_DB_TESTS=1) une base
        // injoignable est désormais un ÉCHEC, pas un saut : sans cela, la
        // régression peut revenir sans que rien ne l'indique.
        if (process.env.REQUIRE_DB_TESTS === '1') {
            throw new Error(
                'MySQL est requis pour les tests d\'intégration (REQUIRE_DB_TESTS=1) : ' + e.message);
        }
        console.warn('[integration] MySQL indisponible — tests sautés :', e.message);
    }
});

after(async () => {
    if (pool) { try { await pool.end(); } catch (e) { /* déjà fermée */ } }
});

// Petit helper : crée un compte et renvoie l'objet user
async function createUser(username, email) {
    // « motdepasse1 » est desormais refuse par la politique (audit AMEL-70) —
    // c'est precisement ce qu'on lui demande de faire.
    const { req, res } = rr({ body: { username, email, password: 'phrase de test longue' } });
    await Auth.register(req, res, nextThrow);
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    return res.body.user;
}

test('auth.register : crée un compte et rejette les doublons d\'email', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('Kaito Test', 'kaito@test.local');
    assert.ok(u.id > 0);
    assert.equal(u.username, 'Kaito Test');

    const { req, res } = rr({ body: { username: 'Autre', email: 'kaito@test.local', password: 'phrase de test longue' } });
    await Auth.register(req, res, nextThrow);
    assert.equal(res.statusCode, 409);
});

test('auth.register : rejette un pseudo à caractères dangereux (audit S3)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const { req, res } = rr({ body: { username: '</textarea><img src=x>', email: 'xss@test.local', password: 'phrase de test longue' } });
    await Auth.register(req, res, nextThrow);
    assert.equal(res.statusCode, 400);
    assert.match(res.body.error, /invalide/i);
});

test('auth.login : accepte le bon mot de passe, refuse le mauvais', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const ok = rr({ body: { email: 'kaito@test.local', password: 'phrase de test longue' } });
    await Auth.login(ok.req, ok.res, nextThrow);
    assert.equal(ok.res.statusCode, 200);
    assert.ok(ok.res.body.token);

    const ko = rr({ body: { email: 'kaito@test.local', password: 'mauvais' } });
    await Auth.login(ko.req, ko.res, nextThrow);
    assert.equal(ko.res.statusCode, 401);
});

test('auth.changePassword : une faute de frappe ne vaut pas une session morte (FON-05)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const inscrit = rr({ body: { username: 'Change', email: 'change@test.local', password: 'phrase de test longue' } });
    await Auth.register(inscrit.req, inscrit.res, nextThrow);
    const u = inscrit.res.body.user;
    const changer = async (currentPassword) => {
        const { req, res } = rr({ user: u, body: { currentPassword, newPassword: 'une autre phrase de test' } });
        await Auth.changePassword(req, res, nextThrow);
        return res;
    };
    // 401 ferait jeter la session au client (api.js).
    assert.equal((await changer('faute de frappe')).statusCode, 403);
    const ok = await changer('phrase de test longue');
    assert.equal(ok.statusCode, 200);
    assert.ok(ok.body.token, 'un jeton neuf : l’ancien est révoqué');

    const entrer = async (password) => {
        const { req, res } = rr({ body: { email: 'change@test.local', password } });
        await Auth.login(req, res, nextThrow);
        return res.statusCode;
    };
    assert.equal(await entrer('phrase de test longue'), 401);
    assert.equal(await entrer('une autre phrase de test'), 200);
});

test('user.setProgress : persiste et restitue totalPages (audit HIST2)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('Lecteur P', 'prog@test.local');
    const set = rr({ user: u, params: { mangaId: 'serie-x' },
                     body: { chapterId: 'ch-12', chapter: 12, page: 7, totalPages: 35, source: 'weebcentral' } });
    await User.setProgress(set.req, set.res, nextThrow);
    assert.equal(set.res.statusCode, 200);

    const get = rr({ user: u });
    await User.getAllProgress(get.req, get.res, nextThrow);
    const p = get.res.body['serie-x'];
    assert.equal(p.page, 7);
    assert.equal(p.totalPages, 35);
    assert.equal(Number(p.chapter), 12);
});

test('notes.updateNote : mood null EFFACE l\'humeur (audit B1)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('Noteur', 'notes@test.local');
    const c = rr({ user: u, body: { mangaId: 'serie-n', body: 'très bon chapitre', mood: 'love' } });
    await Notes.createNote(c.req, c.res, nextThrow);
    assert.equal(c.res.body.note.mood, 'love');
    const id = c.res.body.note.id;

    const up = rr({ user: u, params: { id }, body: { body: 'très bon chapitre', mood: null } });
    await Notes.updateNote(up.req, up.res, nextThrow);
    assert.equal(up.res.statusCode, 200);
    assert.equal(up.res.body.note.mood, null);   // avant le fix : restait 'love'

    // mood absent du payload → inchangée
    const up2 = rr({ user: u, params: { id }, body: { body: 'édité', mood: 'wow' } });
    await Notes.updateNote(up2.req, up2.res, nextThrow);
    assert.equal(up2.res.body.note.mood, 'wow');
    const up3 = rr({ user: u, params: { id }, body: { body: 'ré-édité' } });
    await Notes.updateNote(up3.req, up3.res, nextThrow);
    assert.equal(up3.res.body.note.mood, 'wow');
});

test('profile.publicProfile : le profil privé ne fuit plus avatar/bio/date (audit B2)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('Discret', 'prive@test.local');
    await pool.query('UPDATE users SET bio = ?, avatar = ? WHERE id = ?', ['ma bio perso', 'D', u.id]);
    await pool.query(
        'REPLACE INTO user_settings (user_id, data) VALUES (?, ?)',
        [u.id, JSON.stringify({ privacy: { privateProfile: true } })]
    );
    const { req, res } = rr({ params: { username: 'Discret' } });   // visiteur anonyme
    await Profile.publicProfile(req, res, nextThrow);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.hidden, true);
    assert.equal(res.body.avatar, null);
    assert.equal(res.body.bio, null);
    assert.equal(res.body.memberSince, null);
    assert.equal(res.body.stats, null);
});

test('user.importData : import batché, compteurs corrects (audit B3)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('Importeur', 'import@test.local');
    const { req, res } = rr({ user: u, body: {
        favorites: [
            { manga_id: 'a', title: 'A', source: 'weebcentral' },
            { manga_id: 'b', title: 'B' },
            { mangaId: 'c', title: 'C' },
            { title: 'sans id — ignoré' },
        ],
        progress: [
            { manga_id: 'a', chapter_id: 'ch1', chapter_number: 1, page: 3 },
            { mangaId: 'b', chapterId: 'ch9', chapter: 9.5, page: 12 },
        ],
        readChapters: [
            { manga_id: 'a', chapter_id: 'ch1', chapter_number: 1 },
        ],
        // Audit DB-04 : 9 est hors barème. Avant, l'import l'écrivait tel quel ;
        // depuis la contrainte CHECK en base, la ligne serait rejetée EN SILENCE
        // et la note perdue. L'import borne donc la valeur.
        // Audit AMEL-47 : ce fichier ne porte pas `ratingScale`, il vient donc
        // d'avant la bascule — ses notes sont lues sur 5 et doublées. 9 double
        // à 18, hors barème dans les deux échelles : la borne haute vaut 10.
        ratings: [{ manga_id: 'a', rating: 9, review: 'excellent' }],
    } });
    await User.importData(req, res, nextThrow);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.imported.favorites, 3);      // l'entrée sans id est ignorée
    assert.equal(res.body.imported.progress, 2);
    assert.equal(res.body.imported.readChapters, 1);
    assert.equal(res.body.imported.ratings, 1);

    // La note hors barème doit être ramenée dans les bornes, pas perdue
    const [[rated]] = await pool.query(
        'SELECT rating FROM ratings WHERE user_id = ? AND manga_id = ?', [u.id, 'a']);
    assert.equal(rated.rating, 10, 'la note hors barème doit être bornée, pas rejetée');

    const favs = rr({ user: u });
    await User.getFavorites(favs.req, favs.res, nextThrow);
    assert.equal(favs.res.body.length, 3);
});

// ── Commentaires : portée (audit AMEL-50) ────────────────────
// La promesse « ton avis reste privé » était fausse : /comments/:mangaId
// servait tout le monde, y compris un visiteur non connecté. Le filtre est
// désormais en SQL — ces tests exercent les trois points de vue.
test('user.getComments : le privé ne sort pas, l\'anonyme ne voit que le public (audit AMEL-50)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const alice = await createUser('vis_alice', 'vis_alice@test.local');
    const bob   = await createUser('vis_bob', 'vis_bob@test.local');
    const M = 'oeuvre-portees';

    for (const [texte, portee] of [['prive', 'private'], ['membres', 'instance'], ['ouvert', 'public']]) {
        const { req, res } = rr({ user: alice, params: { mangaId: M }, body: { text: texte, visibility: portee } });
        await User.addComment(req, res, nextThrow);
        assert.equal(res.statusCode, 200, `publication ${portee}`);
    }

    const vus = async (user) => {
        const { req, res } = rr({ user, params: { mangaId: M }, query: {} });
        await User.getComments(req, res, nextThrow);
        return res.body.items.map(c => c.text).sort();
    };
    assert.deepEqual(await vus(alice), ['membres', 'ouvert', 'prive'], 'son auteur voit ses trois portées');
    assert.deepEqual(await vus(bob),   ['membres', 'ouvert'], 'un autre membre ne voit pas le privé');
    assert.deepEqual(await vus(null),  ['ouvert'], 'un anonyme ne voit que le public');

    // `total` doit suivre le même filtre, sinon la pagination annonce des
    // commentaires que l'appelant ne recevra jamais.
    const { req, res } = rr({ params: { mangaId: M }, query: {} });
    await User.getComments(req, res, nextThrow);
    assert.equal(res.body.total, 1, 'le total est celui du point de vue, pas celui de la table');
});

test('user.addComment : portée invalide refusée, réponse ramenée à celle du parent (audit AMEL-50)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('vis_clamp', 'vis_clamp@test.local');
    const M = 'oeuvre-clamp';

    const bad = rr({ user: u, params: { mangaId: M }, body: { text: 'x', visibility: 'monde-entier' } });
    await User.addComment(bad.req, bad.res, nextThrow);
    assert.equal(bad.res.statusCode, 400, 'une portée inconnue ne doit pas retomber sur le défaut ouvert');

    const parent = rr({ user: u, params: { mangaId: M }, body: { text: 'racine privee', visibility: 'private' } });
    await User.addComment(parent.req, parent.res, nextThrow);
    const rep = rr({ user: u, params: { mangaId: M },
        body: { text: 'reponse', parentId: parent.res.body.id, visibility: 'public' } });
    await User.addComment(rep.req, rep.res, nextThrow);

    const [[row]] = await pool.query('SELECT visibility FROM comments WHERE id = ?', [rep.res.body.id]);
    assert.equal(row.visibility, 'private',
        'une réponse ne peut pas être plus visible que ce qu\'elle cite');
});

test('user.addComment : spoiler et ancrage chapitre persistés et filtrables (audit AMEL-51/52)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('vis_chap', 'vis_chap@test.local');
    const M = 'oeuvre-ancrage';

    const a = rr({ user: u, params: { mangaId: M }, body: { text: 'sur le ch. 3', chapterId: 'ch3', spoiler: true } });
    await User.addComment(a.req, a.res, nextThrow);
    const b = rr({ user: u, params: { mangaId: M }, body: { text: 'sur toute la serie' } });
    await User.addComment(b.req, b.res, nextThrow);

    const tout = rr({ user: u, params: { mangaId: M }, query: {} });
    await User.getComments(tout.req, tout.res, nextThrow);
    assert.equal(tout.res.body.items.length, 2);
    const ancre = tout.res.body.items.find(c => c.chapterId === 'ch3');
    assert.equal(ancre.spoiler, true, 'le marqueur de spoiler revient au client');

    const filtre = rr({ user: u, params: { mangaId: M }, query: { chapterId: 'ch3' } });
    await User.getComments(filtre.req, filtre.res, nextThrow);
    assert.deepEqual(filtre.res.body.items.map(c => c.text), ['sur le ch. 3']);
    assert.equal(filtre.res.body.total, 1, 'le total suit le filtre de chapitre');
});

// ── Notes : aller-retour export/import (audit AMEL-47) ───────
test('export/import : l\'échelle des notes survit à l\'aller-retour (audit AMEL-47)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('scale_u', 'scale_u@test.local');
    await pool.query('INSERT INTO ratings (user_id, manga_id, rating) VALUES (?, ?, ?)', [u.id, 'x', 9]);

    const exp = rr({ user: u });
    await User.exportData(exp.req, exp.res, nextThrow);
    assert.equal(exp.res.body.ratingScale, 10, 'l\'export annonce son échelle');
    assert.equal(exp.res.body.ratings.find(r => r.manga_id === 'x').rating, 9);

    // Réimport dans un compte neuf : la note doit rester 9, pas retomber à 5.
    const v = await createUser('scale_v', 'scale_v@test.local');
    const imp = rr({ user: v, body: exp.res.body });
    await User.importData(imp.req, imp.res, nextThrow);
    const [[apres]] = await pool.query('SELECT rating FROM ratings WHERE user_id = ? AND manga_id = ?', [v.id, 'x']);
    assert.equal(apres.rating, 9, 'réimporter sa sauvegarde ne doit pas diviser ses notes par deux');

    // Fichier d'AVANT la bascule (pas de ratingScale) : notes sur 5, doublées.
    const w = await createUser('scale_w', 'scale_w@test.local');
    const vieux = rr({ user: w, body: { ratings: [{ manga_id: 'y', rating: 4 }] } });
    await User.importData(vieux.req, vieux.res, nextThrow);
    const [[conv]] = await pool.query('SELECT rating FROM ratings WHERE user_id = ? AND manga_id = ?', [w.id, 'y']);
    assert.equal(conv.rating, 8, 'un ancien fichier /5 est converti, comme l\'a fait la migration 12');
});

// ── Notifications (audit AMEL-53/54/55/56) ───────────────────
test('createNotification : regroupe par œuvre au lieu d\'empiler (audit AMEL-53)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const { createNotification } = require('../lib/notify');
    const u = await createUser('notif_group', 'notif_group@test.local');

    for (const n of [12, 13, 14]) {
        await createNotification(u.id, {
            type: 'new_chapter', title: 'Nouveau chapitre',
            body: `Blue Lock · Chap. ${n}`, link: `/chapitre.html?manga=blue-lock&chapter=c${n}`,
            groupKey: 'blue-lock',
        });
    }
    const [lignes] = await pool.query(
        'SELECT title, body, group_count FROM notifications WHERE user_id = ? AND type = ?',
        [u.id, 'new_chapter']);
    assert.equal(lignes.length, 1, 'trois parutions d\'une même série tiennent sur une ligne');
    assert.equal(lignes[0].group_count, 3, 'le compte dit combien de parutions sont recouvertes');

    // Une série différente ne doit PAS être absorbée
    await createNotification(u.id, {
        type: 'new_chapter', title: 'Nouveau chapitre', body: 'Autre · Chap. 1',
        link: '/chapitre.html?manga=autre&chapter=c1', groupKey: 'autre',
    });
    const [apres] = await pool.query(
        'SELECT COUNT(*) AS n FROM notifications WHERE user_id = ?', [u.id]);
    assert.equal(apres[0].n, 2, 'chaque série a sa propre ligne');

    // Une notification LUE n'est jamais réécrite : la rouvrir en la modifiant
    // ferait disparaître ce que l'utilisateur a consciemment traité.
    await pool.query('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND group_key = ?', [u.id, 'blue-lock']);
    await createNotification(u.id, {
        type: 'new_chapter', title: 'Nouveau chapitre', body: 'Blue Lock · Chap. 15',
        link: '/chapitre.html?manga=blue-lock&chapter=c15', groupKey: 'blue-lock',
    });
    const [[bl]] = await pool.query(
        'SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND group_key = ?', [u.id, 'blue-lock']);
    assert.equal(bl.n, 2, 'une notification déjà lue n\'est pas ressuscitée, une nouvelle est créée');
});

test('purgerNotificationsLues : efface les lues de plus de 30 j, garde les non lues (audit AMEL-56)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const { purgerNotificationsLues } = require('../lib/notify');
    const u = await createUser('notif_purge', 'notif_purge@test.local');

    await pool.query(
        `INSERT INTO notifications (user_id, type, title, is_read, created_at) VALUES
         (?, 'new_chapter', 'vieille lue',     1, NOW() - INTERVAL 40 DAY),
         (?, 'new_chapter', 'vieille non lue', 0, NOW() - INTERVAL 40 DAY),
         (?, 'new_chapter', 'recente lue',     1, NOW() - INTERVAL 3 DAY)`,
        [u.id, u.id, u.id]);

    await purgerNotificationsLues(30);
    const [restantes] = await pool.query(
        'SELECT title FROM notifications WHERE user_id = ? ORDER BY title', [u.id]);
    assert.deepEqual(restantes.map(r => r.title), ['recente lue', 'vieille non lue'],
        'une notification non lue survit quel que soit son âge');
});

test('notif prefs : fréquence bornée, sourdine par série sans perdre le suivi (audit AMEL-54)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const Notif = require('../controllers/notif.controller');
    const u = await createUser('notif_prefs', 'notif_prefs@test.local');
    await pool.query('INSERT INTO favorites (user_id, manga_id, title) VALUES (?, ?, ?), (?, ?, ?)',
        [u.id, 'aaa', 'A', u.id, 'bbb', 'B']);

    const bad = rr({ user: u, body: { everyHours: 7 } });
    await Notif.setPrefs(bad.req, bad.res, nextThrow);
    assert.equal(bad.res.statusCode, 400, 'une fréquence hors liste est refusée');

    const ok = rr({ user: u, body: { everyHours: 24 } });
    await Notif.setPrefs(ok.req, ok.res, nextThrow);
    assert.equal(ok.res.body.everyHours, 24);

    // Sourdine sur une série : le favori reste, seule l'alerte tombe
    const mute = rr({ user: u, params: { mangaId: 'aaa' }, body: { notify: false } });
    await Notif.setWatch(mute.req, mute.res, nextThrow);
    assert.equal(mute.res.body.notify, false);

    const prefs = rr({ user: u });
    await Notif.getPrefs(prefs.req, prefs.res, nextThrow);
    assert.equal(prefs.res.body.everyHours, 24);
    assert.equal(prefs.res.body.followed, 2, 'la série reste suivie');
    assert.equal(prefs.res.body.watched, 1, 'une seule est encore surveillée');

    // Une série absente de la bibliothèque ne se met pas en sourdine
    const absente = rr({ user: u, params: { mangaId: 'zzz' }, body: { notify: false } });
    await Notif.setWatch(absente.req, absente.res, nextThrow);
    assert.equal(absente.res.statusCode, 404);
});

test('scanUserUpdates : « Lire maintenant » vise le premier NON LU, pas le dernier paru (audit AMEL-55)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const loader = require('../extensions/loader');
    const updates = require('../lib/updates');
    const u = await createUser('notif_resume', 'notif_resume@test.local');

    await pool.query(
        'INSERT INTO favorites (user_id, manga_id, source, title, last_chapter) VALUES (?, ?, ?, ?, ?)',
        [u.id, 'serie-x', 'faux', 'Serie X', 10]);
    // Chapitres 10 à 13 ; 10 et 12 déjà lus. Le premier non lu est le 11.
    await pool.query(
        'INSERT INTO read_chapters (user_id, manga_id, chapter_id, chapter_number) VALUES (?,?,?,?), (?,?,?,?)',
        [u.id, 'serie-x', 'c10', 10, u.id, 'serie-x', 'c12', 12]);

    // Source factice : le scan ne doit pas dépendre d'un site réel.
    const vrai = loader.get;
    loader.get = (id) => (id === 'faux' ? {
        getChapters: async () => ({ results: [
            // Le 13 par deux équipes : un seul chapitre à lire (FIC-04).
            { id: 'c13', chapter: 13, scanlator: 'A' }, { id: 'c13b', chapter: 13, scanlator: 'B' }, { id: 'c12', chapter: 12 },
            { id: 'c11', chapter: 11 }, { id: 'c10', chapter: 10 },
        ] }),
    } : vrai(id));
    try {
        const r = await updates.scanUserUpdates(u.id, { scope: 'all' });
        const s = r.updates.find(x => x.mangaId === 'serie-x');
        assert.equal(s.latest.chapter, 13, 'le dernier paru reste exposé');
        assert.equal(s.resume.chapter, 11,
            'on reprend au premier non lu — viser le 13 ferait sauter le 11');
        assert.equal(s.unreadCount, 2);
    } finally { loader.get = vrai; }
});

test('scanUserUpdates : notifyOnly écarte les séries en sourdine, pas le scan manuel (audit AMEL-54)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const loader = require('../extensions/loader');
    const updates = require('../lib/updates');
    const u = await createUser('notif_only', 'notif_only@test.local');
    await pool.query(
        `INSERT INTO favorites (user_id, manga_id, source, title, notify) VALUES (?,?,?,?,1), (?,?,?,?,0)`,
        [u.id, 'suivie', 'faux2', 'Suivie', u.id, 'muette', 'faux2', 'Muette']);

    const vrai = loader.get;
    loader.get = (id) => (id === 'faux2' ? {
        getChapters: async () => ({ results: [{ id: 'c1', chapter: 1 }] }),
    } : vrai(id));
    try {
        const tout = await updates.scanUserUpdates(u.id, { scope: 'all' });
        assert.equal(tout.updates.length, 2, 'le bouton « Mettre à jour » vérifie tout');
        const alerte = await updates.scanUserUpdates(u.id, { scope: 'all', notifyOnly: true });
        assert.deepEqual(alerte.updates.map(x => x.mangaId), ['suivie'],
            'la tâche de fond ignore ce qui est en sourdine');
    } finally { loader.get = vrai; }
});

// ── Profil public : confidentialité par section (audit AMEL-61/62/63) ──
test('publicProfile : chaque section a son réglage, privateProfile prime (audit AMEL-61)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('prof_a', 'prof_a@test.local');
    const autre = await createUser('prof_b', 'prof_b@test.local');
    // Un compte d'avant SOC-01 : sans réglage. Un compte neuf, lui, naît privé.
    await pool.query('DELETE FROM user_settings WHERE user_id = ?', [u.id]);
    await pool.query('INSERT INTO read_chapters (user_id, manga_id, chapter_id, chapter_number) VALUES (?,?,?,?)',
        [u.id, 'm1', 'c1', 1]);
    await pool.query('INSERT INTO favorites (user_id, manga_id, title, status) VALUES (?,?,?,?)',
        [u.id, 'm1', 'Serie Un', 'reading']);
    await pool.query('INSERT INTO lists (user_id, name, is_public) VALUES (?,?,1)', [u.id, 'Ma liste']);

    const vu = async (viewer, query = {}) => {
        const { req, res } = rr({ user: viewer, params: { username: 'prof_a' }, query });
        await Profile.publicProfile(req, res, nextThrow);
        return res.body;
    };

    // Par défaut : stats et listes visibles (comportement d'avant), pas la
    // bibliothèque — une amélioration ne doit rien publier rétroactivement.
    let p = await vu(autre);
    assert.ok(p.stats, 'les stats restent publiques par défaut');
    assert.equal(p.lists.length, 1, 'les listes publiques restent visibles');
    assert.equal(p.library, null, 'la bibliothèque n\'est PAS exposée par défaut');

    // Masquer les stats seules laisse les listes
    await pool.query(
        `INSERT INTO user_settings (user_id, data) VALUES (?, ?)
         ON DUPLICATE KEY UPDATE data = VALUES(data)`,
        [u.id, JSON.stringify({ privacy: { showStats: false, showLibrary: true } })]);
    p = await vu(autre);
    assert.equal(p.stats, null, 'stats masquées');
    assert.deepEqual(p.badges, [], 'les badges suivent les stats : ils en sont dérivés');
    assert.equal(p.lists.length, 1, 'les listes ne sont pas emportées par le masquage des stats');
    assert.equal(p.library.length, 1, 'la bibliothèque est exposée quand on l\'a demandé');

    // privateProfile prime sur tout
    await pool.query('UPDATE user_settings SET data = ? WHERE user_id = ?',
        [JSON.stringify({ privacy: { privateProfile: true, showStats: true, showLibrary: true } }), u.id]);
    p = await vu(autre);
    assert.equal(p.hidden, true);
    assert.equal(p.stats, null);
    assert.equal(p.library, undefined, 'rien d\'autre que le pseudo ne sort d\'un profil privé');
});

test('publicProfile : ?as=public montre au propriétaire ce que voit un inconnu (audit AMEL-62)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('prof_c', 'prof_c@test.local');
    await pool.query(
        `INSERT INTO user_settings (user_id, data) VALUES (?, ?)
         ON DUPLICATE KEY UPDATE data = VALUES(data)`,
        [u.id, JSON.stringify({ privacy: { privateProfile: true } })]);

    const propre = rr({ user: u, params: { username: 'prof_c' }, query: {} });
    await Profile.publicProfile(propre.req, propre.res, nextThrow);
    assert.equal(propre.res.body.isOwner, true);
    assert.ok(!propre.res.body.hidden, 'le propriétaire voit son profil complet');

    const apercu = rr({ user: u, params: { username: 'prof_c' }, query: { as: 'public' } });
    await Profile.publicProfile(apercu.req, apercu.res, nextThrow);
    assert.equal(apercu.res.body.isOwner, false);
    assert.equal(apercu.res.body.hidden, true,
        'en aperçu, le propriétaire reçoit exactement ce que reçoit un inconnu');
});

test('publicProfile : la vitrine garde l\'ordre choisi et ignore les œuvres retirées (audit AMEL-63)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('prof_d', 'prof_d@test.local');
    const autre = await createUser('prof_e', 'prof_e@test.local');
    await pool.query(
        'INSERT INTO favorites (user_id, manga_id, source, title) VALUES (?,?,?,?), (?,?,?,?)',
        [u.id, 'aa', 'src', 'Serie AA', u.id, 'bb', 'src', 'Serie BB']);
    // 'zz' n'est plus en bibliothèque : une épingle morte ne doit pas produire
    // une case vide sur le profil.
    await pool.query(
        `INSERT INTO user_settings (user_id, data) VALUES (?, ?)
         ON DUPLICATE KEY UPDATE data = VALUES(data)`,
        // Emplacement REEL ecrit par UserData : settings.userdata.pins. Le
        // premier jet de ce test ecrivait a la racine — il passait au vert
        // pendant que la vitrine restait vide dans le navigateur.
        // Format REEL ecrit par UserData.keyOf : `<source>:<mangaId>`. Mes deux
        // premiers jets de ce test ont invente l'emplacement PUIS le format —
        // verts tous les deux, pendant que la vitrine restait vide a l'ecran.
        [u.id, JSON.stringify({ userdata: { pins: ['src:bb', 'src:zz', 'src:aa'] } })]);

    const { req, res } = rr({ user: autre, params: { username: 'prof_d' }, query: {} });
    await Profile.publicProfile(req, res, nextThrow);
    assert.deepEqual(res.body.pins.map(p => p.mangaId), ['bb', 'aa'],
        'ordre de l\'utilisateur respecté, épingle morte écartée');

    // Section désactivée : plus de vitrine du tout
    await pool.query('UPDATE user_settings SET data = ? WHERE user_id = ?',
        [JSON.stringify({ userdata: { pins: ['src:bb'] }, privacy: { showPins: false } }), u.id]);
    const off = rr({ user: autre, params: { username: 'prof_d' }, query: {} });
    await Profile.publicProfile(off.req, off.res, nextThrow);
    assert.deepEqual(off.res.body.pins, []);
});

// ── Historique : suppression ciblée et export (audit AMEL-112/113) ──
test('deleteHistoryEntry : retire une série sans toucher au favori (audit AMEL-112)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('hist_a', 'hist_a@test.local');
    await pool.query('INSERT INTO favorites (user_id, manga_id, title) VALUES (?,?,?), (?,?,?)',
        [u.id, 'aa', 'A', u.id, 'bb', 'B']);
    await pool.query(
        'INSERT INTO read_chapters (user_id, manga_id, chapter_id, chapter_number) VALUES (?,?,?,?), (?,?,?,?), (?,?,?,?)',
        // NB : la cle primaire de read_chapters est (user_id, chapter_id) —
        // PAS (user_id, manga_id, chapter_id). Deux series ne peuvent donc pas
        // partager un identifiant de chapitre chez un meme utilisateur. D'ou
        // 'b1' ici plutot que 'c1'.
        [u.id, 'aa', 'c1', 1, u.id, 'aa', 'c2', 2, u.id, 'bb', 'b1', 1]);
    await pool.query(
        'INSERT INTO progress (user_id, manga_id, chapter_id, chapter_number, page) VALUES (?,?,?,?,?)',
        [u.id, 'aa', 'c2', 2, 7]);
    await pool.query('INSERT INTO events (user_id, type, manga_id, chapter_id) VALUES (?,?,?,?)',
        [u.id, 'read', 'aa', 'c1']);

    // Une seule entrée : la progression sur un AUTRE chapitre doit survivre.
    const un = rr({ user: u, params: { mangaId: 'aa' }, query: { chapterId: 'c1' } });
    await User.deleteHistoryEntry(un.req, un.res, nextThrow);
    assert.equal(un.res.body.deleted.readChapters, 1);
    assert.equal(un.res.body.deleted.progress, 0, 'la position courante (c2) n\'est pas touchée');
    const [[reste]] = await pool.query(
        'SELECT COUNT(*) AS n FROM progress WHERE user_id = ? AND manga_id = ?', [u.id, 'aa']);
    assert.equal(reste.n, 1, 'on ne perd pas sa place en effaçant une vieille ligne');

    // Toute la série
    const tout = rr({ user: u, params: { mangaId: 'aa' }, query: {} });
    await User.deleteHistoryEntry(tout.req, tout.res, nextThrow);
    const [[rc]] = await pool.query(
        'SELECT COUNT(*) AS n FROM read_chapters WHERE user_id = ? AND manga_id = ?', [u.id, 'aa']);
    assert.equal(rc.n, 0);
    const [[autre]] = await pool.query(
        'SELECT COUNT(*) AS n FROM read_chapters WHERE user_id = ? AND manga_id = ?', [u.id, 'bb']);
    assert.equal(autre.n, 1, 'les autres séries ne sont pas emportées');

    // Le favori reste : effacer sa trace de lecture n'est pas se désabonner.
    const [[fav]] = await pool.query(
        'SELECT COUNT(*) AS n FROM favorites WHERE user_id = ? AND manga_id = ?', [u.id, 'aa']);
    assert.equal(fav.n, 1);

    const mauvais = rr({ user: u, params: { mangaId: '[object Object]' }, query: {} });
    await User.deleteHistoryEntry(mauvais.req, mauvais.res, nextThrow);
    assert.equal(mauvais.res.statusCode, 400);
});

test('clearHistory : la purge sur 30 j épargne la position de lecture (audit AMEL-112)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('hist_b', 'hist_b@test.local');
    await pool.query(
        `INSERT INTO read_chapters (user_id, manga_id, chapter_id, chapter_number, read_at) VALUES
         (?,?,?,?, NOW() - INTERVAL 5 DAY), (?,?,?,?, NOW() - INTERVAL 90 DAY)`,
        [u.id, 'aa', 'c1', 1, u.id, 'aa', 'c2', 2]);
    await pool.query(
        'INSERT INTO progress (user_id, manga_id, chapter_id, chapter_number, page) VALUES (?,?,?,?,?)',
        [u.id, 'aa', 'c1', 1, 12]);

    const { req, res } = rr({ user: u, body: { days: 30 } });
    await User.clearHistory(req, res, nextThrow);
    assert.equal(res.body.scope, '30j');
    const [rows] = await pool.query(
        'SELECT chapter_id FROM read_chapters WHERE user_id = ?', [u.id]);
    assert.deepEqual(rows.map(r => r.chapter_id), ['c2'], 'seule la fenêtre récente est purgée');
    const [[p]] = await pool.query('SELECT page FROM progress WHERE user_id = ? AND manga_id = ?', [u.id, 'aa']);
    assert.equal(p.page, 12, 'la position courante survit à une purge par période');
});

test('exportHistory : JSON et CSV exploitables (audit AMEL-113)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('hist_c', 'hist_c@test.local');
    await pool.query('INSERT INTO favorites (user_id, manga_id, source, title) VALUES (?,?,?,?)',
        [u.id, 'aa', 'src', 'Titre; avec "guillemets"']);
    await pool.query('INSERT INTO read_chapters (user_id, manga_id, chapter_id, chapter_number) VALUES (?,?,?,?)',
        [u.id, 'aa', 'c1', 3]);

    const j = rr({ user: u, query: {} });
    await User.exportHistory(j.req, j.res, nextThrow);
    assert.equal(j.res.body.count, 1);
    assert.equal(j.res.body.entries[0].title, 'Titre; avec "guillemets"');
    assert.equal(Number(j.res.body.entries[0].chapter), 3);

    // CSV : le point-virgule et les guillemets du titre ne doivent pas casser
    // les colonnes — c'est exactement ce qu'un export naïf rate.
    let envoye = null;
    const c = rr({ user: u, query: { format: 'csv' } });
    c.res.setHeader = () => {};
    c.res.send = (v) => { envoye = v; return c.res; };
    await User.exportHistory(c.req, c.res, nextThrow);
    const lignes = envoye.split('\r\n');
    assert.ok(envoye.startsWith('﻿'), 'BOM présent : sans lui Excel affiche du mojibake');
    assert.equal(lignes[0].replace('﻿', ''), 'Titre;Chapitre;Source;Lu le;Identifiant;Chapitre (id)');
    assert.ok(lignes[1].startsWith('"Titre; avec ""guillemets"""'),
        'le titre est échappé, il ne déborde pas sur la colonne suivante');
    assert.equal(lignes[1].split(';').length >= 6, true);
});

// ── Lecture privée côté serveur (audit AMEL-107) ─────────────
test('pushEvent : l\'en-tête X-Inko-Private supprime la trace, pas l\'action (audit AMEL-107)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('inco_a', 'inco_a@test.local');

    // Sans l'en-tête : favori créé ET événement écrit (comportement d'avant)
    const normal = rr({ user: u, body: { mangaId: 'aa', title: 'A' } });
    normal.req.headers = {};
    await User.addFavorite(normal.req, normal.res, nextThrow);

    // Avec l'en-tête : le favori est TOUJOURS créé — refuser l'action serait
    // de la perte de données déguisée en confidentialité — mais aucune trace.
    const prive = rr({ user: u, body: { mangaId: 'bb', title: 'B' } });
    prive.req.headers = { 'x-inko-private': '1' };
    await User.addFavorite(prive.req, prive.res, nextThrow);

    const [favs] = await pool.query(
        'SELECT manga_id FROM favorites WHERE user_id = ? ORDER BY manga_id', [u.id]);
    assert.deepEqual(favs.map(f => f.manga_id), ['aa', 'bb'],
        'les deux favoris existent : le mode privé ne refuse pas l\'action');

    const [ev] = await pool.query(
        'SELECT manga_id FROM events WHERE user_id = ? ORDER BY manga_id', [u.id]);
    assert.deepEqual(ev.map(e => e.manga_id), ['aa'],
        'seule la série lue normalement laisse une trace dans l\'activité');
});

test('setProgress et markChapter : aucune trace en lecture privée (audit AMEL-107)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('inco_b', 'inco_b@test.local');

    const p = rr({ user: u, params: { mangaId: 'zz' },
        body: { chapterId: 'c1', chapter: 1, page: 4, source: 'src' } });
    p.req.headers = { 'x-inko-private': '1' };
    await User.setProgress(p.req, p.res, nextThrow);

    const m = rr({ user: u, body: { mangaId: 'zz', chapterId: 'c1', chapter: 1, read: true } });
    m.req.headers = { 'x-inko-private': '1' };
    await User.markChapter(m.req, m.res, nextThrow);

    const [[n]] = await pool.query('SELECT COUNT(*) AS n FROM events WHERE user_id = ?', [u.id]);
    assert.equal(n.n, 0, 'ni la progression ni le marquage ne remplissent le flux d\'activité');
});

// ── Sessions et mots de passe (audit AMEL-69/70) ─────────────
test('sessions : une session se ferme sans emporter les autres (audit AMEL-69)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const authMw = require('../middleware/auth');
    const u = await createUser('sess_a', 'sess_a@test.local');

    // L'inscription ouvre deja une session : on repart d'une table propre pour
    // ne mesurer que les deux connexions ajoutees ici.
    await pool.query('DELETE FROM sessions WHERE user_id = ?', [u.id]);

    // Deux connexions depuis deux appareils differents
    const faux = (ua) => ({ headers: { 'user-agent': ua }, ip: '10.0.0.1', socket: {} });
    await authMw.sign(u, faux('Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537'));
    await authMw.sign(u, faux('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari/604'));

    const l1 = rr({ user: u });
    await Auth.listSessions(l1.req, l1.res, nextThrow);
    assert.equal(l1.res.body.length, 2);
    const libelles = l1.res.body.map(s => s.device).sort();
    assert.deepEqual(libelles, ['Chrome sur Windows', 'Safari sur iOS'],
        'un user-agent brut est illisible : on en garde ce qui permet de reconnaitre l\'appareil');

    // Fermer l'une laisse l'autre
    const cible = l1.res.body[0].id;
    const del = rr({ user: u, params: { id: cible } });
    await Auth.revokeSession(del.req, del.res, nextThrow);
    assert.equal(del.res.statusCode, 200);
    const l2 = rr({ user: u });
    await Auth.listSessions(l2.req, l2.res, nextThrow);
    assert.equal(l2.res.body.length, 1, 'fermer une session n\'emporte pas les autres');

    // Une session d'un AUTRE compte n'est pas fermable
    const v = await createUser('sess_b', 'sess_b@test.local');
    const vol = rr({ user: v, params: { id: l2.res.body[0].id } });
    await Auth.revokeSession(vol.req, vol.res, nextThrow);
    assert.equal(vol.res.statusCode, 404, 'on ne ferme que ses propres sessions');
});

test("sessions : l'inscription ouvre une session revocable (audit AMEL-69)", async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('sess_reg', 'sess_reg@test.local');
    const [rows] = await pool.query('SELECT id FROM sessions WHERE user_id = ?', [u.id]);
    assert.equal(rows.length, 1,
        "un jeton emis sans ligne de session serait irrevocable a l'unite");
});

test('sessions : « fermer les autres » epargne la session courante (audit AMEL-69)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const authMw = require('../middleware/auth');
    const u = await createUser('sess_c', 'sess_c@test.local');
    await pool.query('DELETE FROM sessions WHERE user_id = ?', [u.id]);
    const faux = { headers: { 'user-agent': 'Chrome/120 Windows' }, ip: '10.0.0.2', socket: {} };
    for (let i = 0; i < 3; i++) await authMw.sign(u, faux);

    const [avant] = await pool.query('SELECT id FROM sessions WHERE user_id = ?', [u.id]);
    assert.equal(avant.length, 3);

    const courante = avant[1].id;
    const { req, res } = rr({ user: u });
    req.sessionId = courante;
    await Auth.revokeOtherSessions(req, res, nextThrow);
    assert.equal(res.body.closed, 2);

    const [apres] = await pool.query('SELECT id FROM sessions WHERE user_id = ?', [u.id]);
    assert.deepEqual(apres.map(s => s.id), [courante],
        'se deconnecter soi-meme au passage serait une punition, pas une protection');
});

test('sessions : revokeTokens nettoie les lignes devenues caduques (audit AMEL-69)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const authMw = require('../middleware/auth');
    const u = await createUser('sess_d', 'sess_d@test.local');
    await authMw.sign(u, { headers: {}, ip: '10.0.0.3', socket: {} });

    await authMw.revokeTokens(u.id);
    const [restantes] = await pool.query('SELECT id FROM sessions WHERE user_id = ?', [u.id]);
    assert.equal(restantes.length, 0,
        'les garder afficherait des sessions mortes dans la liste');
});

test('mot de passe : la politique refuse les evidences (audit AMEL-70)', async (t) => {
    const p = require('../lib/password-policy');
    // Les deux mots de passe les plus utilises au monde passaient la regle
    // « 6 caracteres minimum ».
    for (const mauvais of ['azerty', '123456', 'password', 'motdepasse', '11111111', 'abcdefgh']) {
        assert.equal(p.verifier(mauvais).ok, false, `« ${mauvais} » doit etre refuse`);
    }
    // Le pseudo ou l'email : le PREMIER essai d'un attaquant qui connait le
    // compte — et il le connait, il est dans l'URL du profil.
    assert.equal(p.verifier('kaito-lecteur', { username: 'Kaito' }).ok, false);
    assert.equal(p.verifier('monmail2026', { email: 'monmail@example.com' }).ok, false);
    // La longueur prime sur la composition : une phrase vaut mieux qu'un
    // « Motdepasse1! » conforme et trivial.
    const phrase = p.verifier('le chat dort sur le clavier');
    assert.equal(phrase.ok, true);
    assert.ok(phrase.score >= 3, 'une phrase longue doit bien scorer');
    assert.equal(p.verifier('Tr0ub4dor').ok, true);
    assert.equal(p.verifier('court1').ok, false, 'moins de 8 caracteres');
});

test('auth.register : la politique s\'applique aussi a l\'inscription (audit AMEL-70)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const faible = rr({ body: { username: 'faible1', email: 'faible1@test.local', password: 'azerty' } });
    await Auth.register(faible.req, faible.res, nextThrow);
    assert.equal(faible.res.statusCode, 400);
    assert.match(faible.res.body.error, /court|utilises au monde/i);

    const bon = rr({ body: { username: 'solide1', email: 'solide1@test.local', password: 'un mot de passe long' } });
    await Auth.register(bon.req, bon.res, nextThrow);
    assert.equal(bon.res.statusCode, 200);
});

// ── Restauration depuis l'interface (audit AMEL-73) ──────────
test('sauvegardes : on ne restaure QUE son propre compte (audit AMEL-73)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const fs = require('fs');
    const path = require('path');
    const bk = require('../lib/backup');
    const u = await createUser('bk_moi', 'bk_moi@test.local');
    const autre = await createUser('bk_autre', 'bk_autre@test.local');

    // Dump fabrique : deux comptes, des donnees differentes
    const dump = {
        inkoBackup: 1, createdAt: '2026-08-01T00:00:00.000Z',
        accounts: [
            { user: { id: 999, username: 'bk_moi', email: 'bk_moi@test.local' },
                favorites: [{ manga_id: 'aa', title: 'A' }, { manga_id: 'bb', title: 'B' }],
                readChapters: [{ manga_id: 'aa', chapter_id: 'c1', chapter_number: 1 }],
                ratings: [{ manga_id: 'aa', rating: 4 }], progress: [], lists: [] },
            { user: { id: 998, username: 'bk_autre', email: 'bk_autre@test.local' },
                favorites: [{ manga_id: 'zz', title: 'Z' }], readChapters: [], ratings: [], progress: [], lists: [] },
        ],
    };
    fs.mkdirSync(bk.BACKUP_DIR, { recursive: true });
    const nom = 'inko-backup-2026-08-01.json';
    fs.writeFileSync(path.join(bk.BACKUP_DIR, nom), JSON.stringify(dump));

    try {
        // Apercu : les compteurs de MON compte, pas ceux du dump entier
        const p = rr({ user: u, params: { file: nom }, body: {} });
        await User.previewBackup(p.req, p.res, nextThrow);
        assert.equal(p.res.body.accounts, 2);
        assert.equal(p.res.body.mine.favorites, 2);
        assert.equal(p.res.body.mine.username, 'bk_moi');
        assert.deepEqual(p.res.body.retour, { favorites: 2, readChapters: 1, apercu: ['A', 'B'] });

        // FEA-03 : l'aperçu dit ce que la restauration CHANGERAIT. Une série
        // déjà suivie ne « revient » pas.
        await pool.query("INSERT INTO favorites (user_id, manga_id, title) VALUES (?, 'aa', 'A')", [u.id]);
        const p2 = rr({ user: u, params: { file: nom }, body: {} });
        await User.previewBackup(p2.req, p2.res, nextThrow);
        assert.deepEqual(p2.res.body.retour, { favorites: 1, readChapters: 1, apercu: ['B'] });
        assert.equal(p2.res.body.actuel.favorites, 1);

        // Restauration : mes donnees arrivent, celles de l'autre compte non
        const r = rr({ user: u, params: { file: nom }, body: {} });
        await User.restoreBackup(r.req, r.res, nextThrow);
        assert.equal(r.res.body.imported.favorites, 2);
        const p3 = rr({ user: u, params: { file: nom }, body: {} });
        await User.previewBackup(p3.req, p3.res, nextThrow);
        assert.deepEqual(p3.res.body.retour, { favorites: 0, readChapters: 0, apercu: [] }, 'restaurée : plus rien ne reviendrait');

        const [mesFavs] = await pool.query(
            'SELECT manga_id FROM favorites WHERE user_id = ? ORDER BY manga_id', [u.id]);
        assert.deepEqual(mesFavs.map(f => f.manga_id), ['aa', 'bb']);
        const [sesFavs] = await pool.query('SELECT manga_id FROM favorites WHERE user_id = ?', [autre.id]);
        assert.equal(sesFavs.length, 0, 'restaurer son compte ne touche pas celui des autres');

        // Le dump date d'avant AMEL-47 : ses notes sont sur 5 et doivent
        // etre converties, sinon 4/5 deviendrait 4/10.
        const [[note]] = await pool.query(
            'SELECT rating FROM ratings WHERE user_id = ? AND manga_id = ?', [u.id, 'aa']);
        assert.equal(note.rating, 8);

        // Un compte absent du dump obtient un 404 explicite, pas un import vide
        const inconnu = await createUser('bk_absent', 'bk_absent@test.local');
        const ko = rr({ user: inconnu, params: { file: nom }, body: {} });
        await User.previewBackup(ko.req, ko.res, nextThrow);
        assert.equal(ko.res.statusCode, 404);

        // Traversee de chemin : le nom vient du client, il doit etre retrouve
        // dans la liste REELLE avant d'etre concatene au dossier.
        const trav = rr({ user: u, params: { file: '../../../etc/passwd' }, body: {} });
        await User.previewBackup(trav.req, trav.res, nextThrow);
        assert.equal(trav.res.statusCode, 404);
    } finally {
        try { fs.unlinkSync(path.join(bk.BACKUP_DIR, nom)); } catch (e) { /* deja retire */ }
    }
});

test('sauvegardes : un dump chiffre exige la bonne phrase (audit AMEL-74)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const fs = require('fs');
    const path = require('path');
    const bk = require('../lib/backup');
    const u = await createUser('bk_enc', 'bk_enc@test.local');

    const dump = { inkoBackup: 1, accounts: [{ user: { username: 'bk_enc', email: 'bk_enc@test.local' },
        favorites: [{ manga_id: 'aa', title: 'A' }], readChapters: [], ratings: [], progress: [], lists: [] }] };
    fs.mkdirSync(bk.BACKUP_DIR, { recursive: true });
    const nom = 'inko-backup-2026-08-02.json.enc';
    fs.writeFileSync(path.join(bk.BACKUP_DIR, nom), bk.encrypt(JSON.stringify(dump), 'bonne-phrase'));

    try {
        const mauvais = rr({ user: u, params: { file: nom }, body: { passphrase: 'mauvaise' } });
        await User.previewBackup(mauvais.req, mauvais.res, nextThrow);
        assert.equal(mauvais.res.statusCode, 400);
        assert.match(mauvais.res.body.error, /incorrecte/i);

        const bon = rr({ user: u, params: { file: nom }, body: { passphrase: 'bonne-phrase' } });
        await User.previewBackup(bon.req, bon.res, nextThrow);
        assert.equal(bon.res.body.mine.favorites, 1);
    } finally {
        try { fs.unlinkSync(path.join(bk.BACKUP_DIR, nom)); } catch (e) { /* deja retire */ }
    }
});

// ── API : versionnement et pagination (audit AMEL-120/121) ───
test('collections : la pagination ne change la forme QUE si on la demande (audit AMEL-121)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('pag_u', 'pag_u@test.local');
    const lignes = [];
    for (let i = 0; i < 12; i++) lignes.push([u.id, 'm' + String(i).padStart(2, '0'), 'T' + i]);
    await pool.query('INSERT INTO favorites (user_id, manga_id, title) VALUES ?', [lignes]);

    // Sans parametre : tableau brut, comme avant. Passer tout le monde a
    // { items, total } casserait le frontend embarque et les exports.
    const brut = rr({ user: u, query: {} });
    await User.getFavorites(brut.req, brut.res, nextThrow);
    assert.ok(Array.isArray(brut.res.body), 'la forme historique est preservee');
    assert.equal(brut.res.body.length, 12);

    // Avec limit : enveloppe { items, total, limit, offset }
    const page = rr({ user: u, query: { limit: '5' } });
    await User.getFavorites(page.req, page.res, nextThrow);
    assert.equal(page.res.body.items.length, 5);
    assert.equal(page.res.body.total, 12, 'le total est celui de la collection, pas de la tranche');
    assert.equal(page.res.body.limit, 5);
    assert.equal(page.res.body.offset, 0);

    // offset seul suffit a declencher l'enveloppe
    const deux = rr({ user: u, query: { offset: '10' } });
    await User.getFavorites(deux.req, deux.res, nextThrow);
    assert.equal(deux.res.body.items.length, 2, 'derniere tranche, plus courte');
    assert.equal(deux.res.body.total, 12);

    // Bornes : une limite absurde ne doit pas faire tomber le serveur ni
    // renvoyer la table entiere sous couvert de pagination.
    const abus = rr({ user: u, query: { limit: '99999', offset: '-5' } });
    await User.getFavorites(abus.req, abus.res, nextThrow);
    assert.equal(abus.res.body.limit, 500);
    assert.equal(abus.res.body.offset, 0);
});

// ── DB-01 : `sessions` ne doit plus grossir d'une ligne par page ──
// `/api/auth/local` est appelé à CHAQUE chargement de page, et signer un jeton
// insérait une session. Relevé sur la base réelle : 1 820 lignes au moment de
// l'audit pour un seul compte, 4 578 deux jours plus tard, pic à 626 en une
// heure. Le volume suivait le nombre de pages vues, pas celui des connexions.
//
// C'est la régression la plus facile à réintroduire de toute la phase : il
// suffit qu'un appel à `sign()` revienne dans `localAuth` pour que la fuite
// reprenne, sans que rien ne casse à l'écran.
test('auth.local : un appel avec un jeton vivant NE crée PAS de session (audit DB-01)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');

    const [[avant]] = await pool.query('SELECT COUNT(*) AS n FROM sessions');

    // Premier appel : aucun jeton présenté, une session doit naître.
    const un = rr({});
    await Auth.localAuth(un.req, un.res, nextThrow);
    assert.equal(un.res.statusCode, 200, JSON.stringify(un.res.body));
    const jeton = un.res.body.token;
    assert.ok(jeton, 'le premier appel doit délivrer un jeton');
    assert.ok(!un.res.body.reutilise, 'rien à réutiliser au premier appel');

    const [[apres1]] = await pool.query('SELECT COUNT(*) AS n FROM sessions');
    assert.equal(apres1.n, avant.n + 1, 'le premier appel crée exactement une session');

    // Les suivants présentent le jeton, comme le fait le client à chaque page.
    for (let i = 0; i < 5; i++) {
        const suite = rr({});
        suite.req.headers.authorization = `Bearer ${jeton}`;
        await Auth.localAuth(suite.req, suite.res, nextThrow);
        assert.equal(suite.res.statusCode, 200);
        assert.equal(suite.res.body.reutilise, true, `appel ${i + 2} : la session doit être réutilisée`);
        assert.equal(suite.res.body.token, jeton, 'le jeton rendu doit être le même');
    }

    const [[apres]] = await pool.query('SELECT COUNT(*) AS n FROM sessions');
    assert.equal(apres.n, avant.n + 1,
        `5 chargements de page de plus ont créé ${apres.n - avant.n - 1} session(s) — la fuite est revenue`);
});

test('auth.local : un jeton dont la session est révoquée n’est pas reconduit (audit DB-01)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');

    const un = rr({});
    await Auth.localAuth(un.req, un.res, nextThrow);
    const jeton = un.res.body.token;

    // Révocation SANS suppression de ligne — c'est ce que `revoked_at` permet,
    // et ce dont l'appairage a besoin pour fermer un appareil perdu.
    await pool.query('UPDATE sessions SET revoked_at = NOW() WHERE revoked_at IS NULL');

    const deux = rr({});
    deux.req.headers.authorization = `Bearer ${jeton}`;
    await Auth.localAuth(deux.req, deux.res, nextThrow);
    assert.ok(!deux.res.body.reutilise, 'une session révoquée ne doit jamais être reconduite');
    assert.notEqual(deux.res.body.token, jeton, 'un jeton neuf doit être délivré');
});

test('sessions.purger : emporte les périmées et les révoquées, garde les vivantes (audit DB-01)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');

    const u = await createUser('PurgeTest', 'purge@test.local');
    await pool.query('DELETE FROM sessions');
    await pool.query(
        `INSERT INTO sessions (id, user_id, expires_at, revoked_at) VALUES
            ('11111111-1111-1111-1111-111111111111', ?, NOW() + INTERVAL 30 DAY, NULL),
            ('22222222-2222-2222-2222-222222222222', ?, NOW() - INTERVAL 1 DAY,  NULL),
            ('33333333-3333-3333-3333-333333333333', ?, NOW() + INTERVAL 30 DAY, NOW()),
            ('44444444-4444-4444-4444-444444444444', ?, NULL,                    NULL)`,
        [u.id, u.id, u.id, u.id]);

    const n = await require('../lib/sessions').purger();
    assert.equal(n, 2, 'exactement la périmée et la révoquée');

    const [restantes] = await pool.query('SELECT id FROM sessions ORDER BY id');
    assert.deepEqual(restantes.map(r => r.id[0]), ['1', '4'],
        'la session vivante et celle d’avant la migration 18 (sans échéance) doivent rester');
});

test('sessions.dureeJeton : l’échéance suit JWT_EXPIRES', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const { dureeJeton } = require('../lib/sessions');
    const avant = process.env.JWT_EXPIRES;
    const cas = [['30d', 30 * 86400e3], ['12h', 12 * 3600e3], ['45m', 45 * 60e3], ['90', 90e3]];
    for (const [valeur, attendu] of cas) {
        process.env.JWT_EXPIRES = valeur;
        assert.equal(dureeJeton(), attendu, `JWT_EXPIRES=${valeur}`);
    }
    // Une valeur que `jsonwebtoken` accepterait mais que ce module ne sait pas
    // lire ne doit pas produire une échéance absurde (0 = tout expire aussitôt).
    process.env.JWT_EXPIRES = 'n’importe quoi';
    assert.equal(dureeJeton(), 30 * 86400e3, 'repli sur le défaut documenté');
    if (avant === undefined) delete process.env.JWT_EXPIRES; else process.env.JWT_EXPIRES = avant;
});

// ── BUG-01 : `events` porte désormais la source ──
// C'est la racine du défaut : sans source en base, le client lisait
// `item.source === undefined` et retombait sur la source COURANTE. Un roman
// Gutenberg ouvert depuis une session WeebCentral partait vers le mauvais
// catalogue, qui répondait 200 avec une fiche vide (BUG-02) — donc en silence.
test('events : la source accompagne l’identifiant (audit BUG-01)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('SourceEvt', 'srcevt@test.local');

    // 1. Source explicitement fournie par l'appelant (ajout d'un favori).
    const fav = rr({ user: u, body: { mangaId: '2701', source: 'gutenberg', title: 'Moby Dick' } });
    await User.addFavorite(fav.req, fav.res, nextThrow);
    const [[e1]] = await pool.query(
        "SELECT source FROM events WHERE user_id = ? AND type = 'favorite' AND manga_id = '2701'", [u.id]);
    assert.equal(e1?.source, 'gutenberg');

    // 2. Source ABSENTE de l'appel : elle doit être retrouvée depuis le favori.
    //    C'est le cas des cinq appelants qui ne l'ont pas sous la main
    //    (statut, note, commentaire, chapitre lu, retrait).
    const st = rr({ user: u, params: { mangaId: '2701' }, body: { status: 'reading' } });
    await User.setLibraryStatus(st.req, st.res, nextThrow);
    const [[e2]] = await pool.query(
        "SELECT source FROM events WHERE user_id = ? AND type = 'status_change' AND manga_id = '2701'", [u.id]);
    assert.equal(e2?.source, 'gutenberg', 'la source doit être résolue depuis le favori');

    // 3. Œuvre totalement inconnue : NULL, et surtout pas une source devinée.
    const note = rr({ user: u, params: { mangaId: 'inconnue-nulle-part' }, body: { rating: 8 } });
    await User.setMangaRating(note.req, note.res, nextThrow);
    const [[e3]] = await pool.query(
        "SELECT source FROM events WHERE user_id = ? AND manga_id = 'inconnue-nulle-part'", [u.id]);
    assert.equal(e3?.source, null, 'deviner une source est exactement le défaut qu’on referme');
});

test('getEvents : la source ressort de l’API (audit BUG-01)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('SourceApi', 'srcapi@test.local');
    const fav = rr({ user: u, body: { mangaId: 'abc-123', source: 'mangadex', title: 'X' } });
    await User.addFavorite(fav.req, fav.res, nextThrow);

    const ev = rr({ user: u, query: { limit: '10' } });
    await User.getEvents(ev.req, ev.res, nextThrow);
    const ligne = (ev.res.body || []).find(x => x.mangaId === 'abc-123');
    assert.ok(ligne, 'l’événement doit être listé');
    assert.equal(ligne.source, 'mangadex',
        'sans ce champ, le client retombe sur la source courante — la boucle se rouvre');
});

// ── XIII.1 : migration entre sources ──
// Trois sources ne répondent plus et 13 séries en dépendent. La migration
// touche six tables ; une erreur y déplace la progression d'un lecteur sur la
// mauvaise œuvre, en silence et sans recours. D'où l'insistance sur
// l'annulation : c'est elle qui rend l'heuristique acceptable.
const Migr = require('../lib/migration-sources');

async function poserOeuvre(u, mangaId, source) {
    await pool.query(
        'INSERT INTO favorites (user_id, manga_id, source, title, status) VALUES (?,?,?,?,?)',
        [u.id, mangaId, source, 'Solo Leveling', 'reading']);
    // La clé primaire de `read_chapters` est (user_id, chapter_id) — SANS le
    // manga. Deux œuvres du même compte ne peuvent donc pas partager un
    // identifiant de chapitre : on les préfixe.
    for (const [cid, num] of [[`${mangaId}-old-1`, 1], [`${mangaId}-old-2`, 2], [`${mangaId}-old-143`, 143]]) {
        await pool.query(
            'INSERT INTO read_chapters (user_id, manga_id, chapter_id, chapter_number) VALUES (?,?,?,?)',
            [u.id, mangaId, cid, num]);
    }
    await pool.query(
        'INSERT INTO progress (user_id, manga_id, chapter_id, chapter_number, page, source) VALUES (?,?,?,?,?,?)',
        [u.id, mangaId, `${mangaId}-old-143`, 143, 7, source]);
    await pool.query(
        'INSERT INTO ratings (user_id, manga_id, rating, review) VALUES (?,?,?,?)',
        [u.id, mangaId, 8, 'excellent']);
    await pool.query(
        'INSERT INTO bookmarks (user_id, manga_id, chapter_id, source, title, chapter_num, page) VALUES (?,?,?,?,?,?,?)',
        [u.id, mangaId, `${mangaId}-old-2`, source, 'Solo Leveling', 2, 3]);
}

const CIBLES = [{ id: 'new-1', number: '1' }, { id: 'new-2', number: '2' }, { id: 'new-143', number: '143' }];
const TOUT = ['favori', 'progression', 'chapitres_lus', 'notes', 'notation', 'signets'];

test('migration : tout suit l’œuvre vers la nouvelle source (audit XIII.1)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('MigrTout', 'migrtout@test.local');
    await poserOeuvre(u, 'novelbin-solo', 'novelbin');

    const r = await Migr.migrer(u.id,
        { source: 'novelbin', mangaId: 'novelbin-solo' },
        { source: 'sushiscan', mangaId: 'sushi-solo', titre: 'Solo Leveling' },
        TOUT, CIBLES);

    assert.equal(r.migre, true);
    assert.equal(r.chapitresReportes, 3);
    assert.deepEqual(r.chapitresAbsents, []);

    const [[fav]] = await pool.query('SELECT * FROM favorites WHERE user_id=? AND manga_id=?', [u.id, 'sushi-solo']);
    assert.ok(fav, 'le favori doit exister sur la nouvelle source');
    assert.equal(fav.source, 'sushiscan');
    assert.equal(fav.status, 'reading', 'le statut de lecture suit');

    const [[ancien]] = await pool.query('SELECT * FROM favorites WHERE user_id=? AND manga_id=?', [u.id, 'novelbin-solo']);
    assert.equal(ancien, undefined, 'l’ancien favori ne doit pas subsister en double');

    const [lus] = await pool.query('SELECT chapter_id FROM read_chapters WHERE user_id=? AND manga_id=? ORDER BY chapter_id', [u.id, 'sushi-solo']);
    assert.deepEqual(lus.map(x => x.chapter_id), ['new-1', 'new-143', 'new-2']);

    const [[prog]] = await pool.query('SELECT * FROM progress WHERE user_id=? AND manga_id=?', [u.id, 'sushi-solo']);
    assert.equal(prog.chapter_id, 'new-143', 'la position reprend au chapitre le plus avancé reporté');
    assert.equal(Number(prog.chapter_number), 143);
    assert.equal(prog.source, 'sushiscan');
    assert.equal(prog.page, 1, 'la page n’est PAS transportée : deux sources ne découpent pas pareil');

    const [[note]] = await pool.query('SELECT * FROM ratings WHERE user_id=? AND manga_id=?', [u.id, 'sushi-solo']);
    assert.equal(note.rating, 8);
    assert.equal(note.review, 'excellent');

    const [sig] = await pool.query('SELECT * FROM bookmarks WHERE user_id=? AND manga_id=?', [u.id, 'sushi-solo']);
    assert.equal(sig.length, 1);
    assert.equal(sig[0].chapter_id, 'new-2', 'le signet suit SON chapitre, pas sa position');
});

test('migration : un chapitre sans équivalent est signalé, pas rapproché (audit XIII.1)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('MigrTrou', 'migrtrou@test.local');
    await poserOeuvre(u, 'nb-trou', 'novelbin');

    // La cible ne propose PAS le 143. Le rattacher au 2 « le plus proche »
    // ferait croire au lecteur qu’il a lu ce qu’il n’a pas lu.
    const r = await Migr.migrer(u.id,
        { source: 'novelbin', mangaId: 'nb-trou' },
        { source: 'mangadex', mangaId: 'md-trou' },
        TOUT, [{ id: 'n1', number: 1 }, { id: 'n2', number: 2 }]);

    assert.equal(r.chapitresReportes, 2);
    assert.deepEqual(r.chapitresAbsents, [143]);
    const [lus] = await pool.query('SELECT chapter_id FROM read_chapters WHERE user_id=? AND manga_id=?', [u.id, 'md-trou']);
    assert.equal(lus.length, 2, 'exactement les deux chapitres qui existent en face');
    const [[prog]] = await pool.query('SELECT * FROM progress WHERE user_id=? AND manga_id=?', [u.id, 'md-trou']);
    assert.equal(prog.chapter_id, 'n2', 'la position retombe sur le plus grand numéro RÉELLEMENT reporté');
});

test('migration : ce qui n’est pas coché n’est pas touché', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('MigrPartiel', 'migrpart@test.local');
    await poserOeuvre(u, 'nb-part', 'novelbin');

    await Migr.migrer(u.id,
        { source: 'novelbin', mangaId: 'nb-part' },
        { source: 'sushiscan', mangaId: 'ss-part' },
        ['favori'], CIBLES);

    const [[fav]] = await pool.query('SELECT * FROM favorites WHERE user_id=? AND manga_id=?', [u.id, 'ss-part']);
    assert.ok(fav, 'le favori demandé a migré');
    const [[noteRestee]] = await pool.query('SELECT * FROM ratings WHERE user_id=? AND manga_id=?', [u.id, 'nb-part']);
    assert.ok(noteRestee, 'la notation NON cochée reste où elle était');
    const [lusRestes] = await pool.query('SELECT * FROM read_chapters WHERE user_id=? AND manga_id=?', [u.id, 'nb-part']);
    assert.equal(lusRestes.length, 3, 'les chapitres lus non cochés ne bougent pas');
});

test('migration : annulation dans la fenêtre — tout revient (audit XIII.1)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('MigrAnnul', 'migrannul@test.local');
    await poserOeuvre(u, 'nb-annul', 'novelbin');
    const avant = await Migr.etatDe(u.id, 'nb-annul');

    const r = await Migr.migrer(u.id,
        { source: 'novelbin', mangaId: 'nb-annul' },
        { source: 'sushiscan', mangaId: 'ss-annul' },
        TOUT, CIBLES);

    const annul = await Migr.annuler(u.id, r.id);
    assert.equal(annul.annulee, true);
    assert.equal(annul.mangaId, 'nb-annul');

    const apres = await Migr.etatDe(u.id, 'nb-annul');
    assert.equal(apres.favori?.source, avant.favori.source, 'le favori est rendu à sa source d’origine');
    assert.equal(apres.progression?.chapter_id, 'nb-annul-old-143');
    assert.equal(apres.progression?.page, 7, 'la page exacte est restaurée — c’est tout l’intérêt de la photographie');
    assert.equal(apres.chapitresLus.length, 3);
    assert.equal(apres.notation?.rating, 8);
    assert.equal(apres.signets.length, 1);

    // Et rien ne doit subsister du côté où l’on était allé.
    const [[resteFav]] = await pool.query('SELECT * FROM favorites WHERE user_id=? AND manga_id=?', [u.id, 'ss-annul']);
    assert.equal(resteFav, undefined);
    const [resteLus] = await pool.query('SELECT * FROM read_chapters WHERE user_id=? AND manga_id=?', [u.id, 'ss-annul']);
    assert.equal(resteLus.length, 0);
});

test('migration : on n’annule pas deux fois, ni au-delà de sept jours', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('MigrFenetre', 'migrfen@test.local');
    await poserOeuvre(u, 'nb-fen', 'novelbin');
    const r = await Migr.migrer(u.id,
        { source: 'novelbin', mangaId: 'nb-fen' },
        { source: 'sushiscan', mangaId: 'ss-fen' }, TOUT, CIBLES);

    await Migr.annuler(u.id, r.id);
    await assert.rejects(() => Migr.annuler(u.id, r.id), /déjà été annulée/i);

    // Une seconde migration, vieillie de huit jours : la lecture a repris
    // depuis, restaurer l’ancien état effacerait ce qui a été lu.
    await poserOeuvre(u, 'nb-vieux', 'novelbin');
    const r2 = await Migr.migrer(u.id,
        { source: 'novelbin', mangaId: 'nb-vieux' },
        { source: 'sushiscan', mangaId: 'ss-vieux' }, TOUT, CIBLES);
    await pool.query('UPDATE source_migrations SET created_at = NOW() - INTERVAL 8 DAY WHERE id = ?', [r2.id]);
    await assert.rejects(() => Migr.annuler(u.id, r2.id), /7 jours/i);
});

test('migration : refus des cas qui n’auraient aucun sens', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('MigrRefus', 'migrrefus@test.local');
    await poserOeuvre(u, 'nb-refus', 'novelbin');

    await assert.rejects(
        () => Migr.migrer(u.id, { source: 'novelbin', mangaId: 'nb-refus' },
            { source: 'sushiscan', mangaId: 'x' }, [], CIBLES),
        /Rien à conserver/i);

    await assert.rejects(
        () => Migr.migrer(u.id, { source: 'novelbin', mangaId: 'nb-refus' },
            { source: 'novelbin', mangaId: 'nb-refus' }, TOUT, CIBLES),
        /source de départ/i);

    await assert.rejects(
        () => Migr.migrer(u.id, { source: 'novelbin', mangaId: 'inexistante' },
            { source: 'sushiscan', mangaId: 'x' }, TOUT, CIBLES),
        /Rien à migrer/i);
});

test('migration : une migration ratée ne laisse rien à moitié fait', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('MigrAtomique', 'migratom@test.local');
    await poserOeuvre(u, 'nb-atom', 'novelbin');

    // `vers.mangaId` dépasse VARCHAR(191) : l’écriture échouera EN COURS de
    // transaction, après que le favori a été posé. Sans transaction, l’œuvre
    // resterait coupée en deux — la moitié ici, la moitié là-bas.
    const trop = 'x'.repeat(300);
    await assert.rejects(() => Migr.migrer(u.id,
        { source: 'novelbin', mangaId: 'nb-atom' },
        { source: 'sushiscan', mangaId: trop }, TOUT, CIBLES));

    const apres = await Migr.etatDe(u.id, 'nb-atom');
    assert.ok(apres.favori, 'le favori d’origine doit être intact');
    assert.equal(apres.chapitresLus.length, 3, 'les chapitres lus aussi');
    assert.equal(apres.progression?.chapter_id, 'nb-atom-old-143');
});

// ── VIII.5.1 : appairage d'un appareil ──
// Ce parcours donne à un téléphone l'accès à une bibliothèque entière sur la
// foi d'un code de 8 caractères. Chacune de ses garanties se vérifie ici, et
// aucune ne se voit à l'écran quand elle casse.
const Devices = require('../controllers/devices.controller');

async function codePour(u) {
    const { req, res } = rr({ user: u });
    req.socket = { localPort: 8088 };
    await Devices.emettreCode(req, res, nextThrow);
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    return res.body;
}

async function appairer(corps) {
    const { req, res } = rr({ body: corps });
    await Devices.appairer(req, res, nextThrow);
    return res;
}

test('appairage : le code désigne LE COMPTE qui l’a émis (audit XVI.1)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    // Treize comptes ont une bibliothèque dans cette base. Supposer le
    // propriétaire ferait lire à l'un celle de l'autre.
    const a = await createUser('PairA', 'paira@test.local');
    const b = await createUser('PairB', 'pairb@test.local');
    const codeA = await codePour(a);
    const codeB = await codePour(b);
    assert.notEqual(codeA.code, codeB.code);

    const res = await appairer({ code: codeA.code, nom: 'Tel de A', plateforme: 'android' });
    assert.equal(res.statusCode, 201, JSON.stringify(res.body));
    assert.equal(res.body.user.id, a.id, 'l’appareil doit être rattaché au compte émetteur');
    assert.notEqual(res.body.user.id, b.id);
});

test('appairage : le code ne sert qu’UNE fois', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('PairUnique', 'pairu@test.local');
    const c = await codePour(u);

    const un = await appairer({ code: c.code, nom: 'Premier', plateforme: 'android' });
    assert.equal(un.statusCode, 201);

    const deux = await appairer({ code: c.code, nom: 'Second', plateforme: 'android' });
    assert.equal(deux.statusCode, 409);
    assert.equal(deux.body.code, 'CODE_DEJA_UTILISE',
        'un code rejoué doit être distinguable d’un code inconnu — les deux se corrigent différemment');
});

test('appairage : un code expiré est refusé, et le dit', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('PairExpire', 'paire@test.local');
    const c = await codePour(u);
    await pool.query('UPDATE pair_codes SET expires_at = NOW() - INTERVAL 1 MINUTE WHERE code = ?', [c.code]);

    const res = await appairer({ code: c.code, nom: 'Tardif', plateforme: 'android' });
    assert.equal(res.statusCode, 410);
    assert.equal(res.body.code, 'CODE_EXPIRE');
});

test('appairage : un code inconnu ne dit pas la même chose qu’un code usé', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const res = await appairer({ code: 'ZZZZ-9999', nom: 'X', plateforme: 'android' });
    assert.equal(res.statusCode, 404);
    assert.equal(res.body.code, 'CODE_INCONNU');
});

test('appairage : émettre un code périme le précédent', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    // Sinon un code affiché puis abandonné resterait valable deux minutes de
    // plus que ce que croit l'utilisateur.
    const u = await createUser('PairRemplace', 'pairr@test.local');
    const premier = await codePour(u);
    const second = await codePour(u);
    assert.notEqual(premier.code, second.code);

    const res = await appairer({ code: premier.code, nom: 'Avec l’ancien', plateforme: 'android' });
    assert.equal(res.statusCode, 404, 'l’ancien code ne doit plus exister');
});

test('appairage : la charge du QR porte une adresse joignable, jamais 127.0.0.1', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    // 127.0.0.1 désignerait le TÉLÉPHONE. Un QR qui l'encode envoie l'app
    // parler à elle-même — échec réseau incompréhensible côté utilisateur.
    const u = await createUser('PairQR', 'pairqr@test.local');
    const c = await codePour(u);
    const charge = JSON.parse(c.qr);
    assert.equal(charge.code, c.code);
    assert.equal(charge.v, 1);
    if (charge.hub) {
        assert.ok(!/127\.0\.0\.1|localhost/.test(charge.hub),
            `le QR ne doit pas encoder une adresse de boucle locale : ${charge.hub}`);
    }
});

test('appairage : la révocation ferme les sessions de l’appareil', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('PairRevoque', 'pairrev@test.local');
    const c = await codePour(u);
    const app = await appairer({ code: c.code, nom: 'À révoquer', plateforme: 'android' });
    const deviceId = app.body.deviceId;

    const [avant] = await pool.query(
        'SELECT id FROM sessions WHERE device_id = ? AND revoked_at IS NULL', [deviceId]);
    assert.equal(avant.length, 1, 'la session doit porter l’appareil');

    const { req, res } = rr({ user: u, params: { id: deviceId } });
    await Devices.revoquer(req, res, nextThrow);
    assert.equal(res.body.revoque, true);
    assert.equal(res.body.sessionsFermees, 1);

    const [apres] = await pool.query(
        'SELECT id FROM sessions WHERE device_id = ? AND revoked_at IS NULL', [deviceId]);
    assert.equal(apres.length, 0, 'plus aucune session vivante — c’est le geste « j’ai perdu mon téléphone »');
});

test('appairage : on ne révoque pas l’appareil d’un autre compte', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const a = await createUser('PairVictime', 'pairvic@test.local');
    const b = await createUser('PairIntrus', 'pairint@test.local');
    const c = await codePour(a);
    const app = await appairer({ code: c.code, nom: 'Tel de A', plateforme: 'android' });

    const { req, res } = rr({ user: b, params: { id: app.body.deviceId } });
    await Devices.revoquer(req, res, nextThrow);
    assert.equal(res.statusCode, 404, 'B ne doit pas pouvoir déconnecter l’appareil de A');
});

test('rythme de parution : le scan l’enregistre sur le favori', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const loader = require('../extensions/loader');
    const updates = require('../lib/updates');
    const u = await createUser('rythme_scan', 'rythme_scan@test.local');
    await pool.query(
        `INSERT INTO favorites (user_id, manga_id, source, title) VALUES (?, 'hebdo', 'fauxry', 'Hebdo'), (?, 'arret', 'fauxry', 'Arrêt')`,
        [u.id, u.id]);
    const il_y_a = (j) => new Date(Date.now() - j * 86400000).toISOString();
    const vrai = loader.get;
    loader.get = (id) => (id === 'fauxry' ? {
        getChapters: async (mangaId) => ({ results: mangaId === 'hebdo'
            ? [0, 7, 14, 21, 28].map((j, i) => ({ id: `h${i}`, chapter: 50 - i, publishedAt: il_y_a(j + 1) }))
            : [200, 230, 260, 290].map((j, i) => ({ id: `a${i}`, chapter: 9 - i, publishedAt: il_y_a(j) })) }),
    } : vrai(id));
    try {
        await updates.scanUserUpdates(u.id, { scope: 'all' });
        // Le scan n'attend pas ces écritures : on relit jusqu'à les voir, sans
        // parier sur leur durée (200 ms ne suffisaient pas sur une machine chargée).
        let par = {};
        for (let essai = 0; essai < 50; essai++) {
            const g = rr({ user: u });
            await User.getFavorites(g.req, g.res, nextThrow);
            par = Object.fromEntries((g.res.body.items || g.res.body).map(f => [f.mangaId, f]));
            if (par.hebdo.rythme && par.arret.rythme) break;
            await new Promise(r => setTimeout(r, 100));
        }
        assert.deepEqual([par.hebdo.rythme, par.hebdo.rythmeJours], ['hebdo', 7]);
        assert.equal(par.arret.rythme, 'arret');
    } finally { loader.get = vrai; }
});
test('reprise des séries mises de côté : un retour après une longue pause est signalé comme tel', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const loader = require('../extensions/loader');
    const updates = require('../lib/updates');
    const u = await createUser('notif_retour', 'notif_retour@test.local');
    const jours = (n) => new Date(Date.now() - n * 86400000);
    // En pause depuis le hiatus (dernière parution il y a 200 j), abandonnée
    // pareil, abandonnée qui paraît normalement, et une série en cours ordinaire.
    await pool.query(
        `INSERT INTO favorites (user_id, manga_id, source, title, status, last_chapter, latest_at) VALUES
            (?, 'pause',  'fauxr', 'En Pause',  'paused',  100, ?),
            (?, 'aband',  'fauxr', 'Abandonnée', 'dropped', 50, ?),
            (?, 'aband2', 'fauxr', 'Abandonnée Active', 'dropped', 70, ?),
            (?, 'cours',  'fauxr', 'En Cours',  'reading', 20, ?)`,
        [u.id, jours(200), u.id, jours(200), u.id, jours(10), u.id, jours(10)]);
    await pool.query('UPDATE users SET notif_every_hours = 4, last_notif_scan = NULL WHERE id = ?', [u.id]);

    const chapitres = { pause: 101, aband: 51, aband2: 71, cours: 21 };
    const vrai = loader.get;
    loader.get = (id) => (id === 'fauxr' ? {
        getChapters: async (mangaId) => ({ results: [
            { id: `${mangaId}-n`, chapter: chapitres[mangaId], publishedAt: new Date().toISOString() },
        ] }),
    } : vrai(id));
    try {
        const manuel = await updates.scanUserUpdates(u.id, { scope: 'active' });
        assert.deepEqual(manuel.updates.map(x => x.mangaId).sort(), ['cours', 'pause'],
            'le bouton « Mettre à jour » ignore toujours les abandonnées');
        assert.ok(manuel.updates.find(x => x.mangaId === 'pause').retour.jours >= 199);
        assert.equal(manuel.updates.find(x => x.mangaId === 'cours').retour, null);

        // Le scan manuel a enregistré ces parutions (comme en vrai : un
        // chapitre vu n'est plus « nouveau »). On repart de l'état initial
        // pour la tâche de fond.
        await pool.query(
            `UPDATE favorites SET checked_at = NULL,
                last_chapter = CASE manga_id WHEN 'pause' THEN 100 WHEN 'aband' THEN 50 WHEN 'aband2' THEN 70 ELSE 20 END,
                latest_at = CASE WHEN manga_id IN ('pause', 'aband') THEN ? ELSE ? END
             WHERE user_id = ?`, [jours(200), jours(10), u.id]);
        await updates.backgroundScan();
        const [notifs] = await pool.query('SELECT title, body FROM notifications WHERE user_id = ? ORDER BY id', [u.id]);
        assert.equal(notifs.length, 3, JSON.stringify(notifs));
        assert.equal(notifs.find(n => n.body.startsWith('En Pause')).title, 'De retour après 7 mois');
        assert.match(notifs.find(n => n.body.startsWith('En Pause')).body, /reprend : chap\. 101 — tu l’avais mise de côté/);
        assert.ok(notifs.find(n => n.body.startsWith('Abandonnée reprend')), 'l’abandonnée qui REVIENT est signalée');
        assert.ok(!notifs.find(n => n.body.includes('Abandonnée Active')), 'l’abandonnée qui paraît normalement reste muette');
        assert.equal(notifs.find(n => n.body.startsWith('En Cours')).title, 'Nouveau chapitre');
    } finally { loader.get = vrai; }
});

test('CPT-10 : une catégorie cachée ne s’annonce pas dans les notifications', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const loader = require('../extensions/loader');
    const updates = require('../lib/updates');
    const u = await createUser('notif_cachee', 'notif_cachee@test.local');
    await pool.query(
        `INSERT INTO favorites (user_id, manga_id, source, title, status, last_chapter, category) VALUES
            (?, 'vue',    'fauxc', 'Visible', 'reading', 20, 'Shōnen'),
            (?, 'cachee', 'fauxc', 'Secrète', 'reading', 20, 'Privé')`, [u.id, u.id]);
    await pool.query('INSERT INTO user_settings (user_id, data) VALUES (?, ?) ON DUPLICATE KEY UPDATE data = VALUES(data)', [u.id, JSON.stringify({ libCatMasquees: ['Privé'] })]);
    await pool.query('UPDATE users SET notif_every_hours = 4, last_notif_scan = NULL WHERE id = ?', [u.id]);
    assert.deepEqual([...await updates.categoriesCachees(u.id)], ['Privé']);
    const vrai = loader.get;
    loader.get = (id) => (id === 'fauxc' ? {
        getChapters: async (mangaId) => ({ results: [{ id: `${mangaId}-21`, chapter: 21, publishedAt: new Date().toISOString() }] }),
    } : vrai(id));
    try {
        await updates.backgroundScan();
        const [notifs] = await pool.query('SELECT body FROM notifications WHERE user_id = ?', [u.id]);
        assert.equal(notifs.length, 1, JSON.stringify(notifs));
        assert.match(notifs[0].body, /^Visible/);
        const [[f]] = await pool.query('SELECT last_chapter FROM favorites WHERE user_id = ? AND manga_id = ?', [u.id, 'cachee']);
        assert.equal(Number(f.last_chapter), 21, 'la série cachée reste suivie : seule l’annonce se tait');
    } finally { loader.get = vrai; }
});

test('fusion de doublons : la cible déjà suivie garde sa progression, et l’annulation la rend intacte', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('MigrFusion', 'migrfusion@test.local');
    await poserOeuvre(u, 'nb-fus', 'novelbin');                 // lue jusqu'au 143
    // La même œuvre, déjà suivie ailleurs ET plus avancée : 300, page 9.
    await pool.query('INSERT INTO favorites (user_id, manga_id, source, title, status) VALUES (?,?,?,?,?)',
        [u.id, 'ss-fus', 'sushiscan', 'Solo Leveling', 'reading']);
    await pool.query('INSERT INTO progress (user_id, manga_id, chapter_id, chapter_number, page, source) VALUES (?,?,?,?,?,?)',
        [u.id, 'ss-fus', 'ss-fus-300', 300, 9, 'sushiscan']);
    await pool.query('INSERT INTO read_chapters (user_id, manga_id, chapter_id, chapter_number) VALUES (?,?,?,?)',
        [u.id, 'ss-fus', 'ss-fus-300', 300]);
    await pool.query('INSERT INTO reading_notes (user_id, manga_id, source, body) VALUES (?,?,?,?)',
        [u.id, 'ss-fus', 'sushiscan', 'ma note côté cible']);

    const r = await Migr.migrer(u.id, { source: 'novelbin', mangaId: 'nb-fus' },
        { source: 'sushiscan', mangaId: 'ss-fus', titre: 'Solo Leveling' }, TOUT,
        [{ id: 'ss-fus-1', number: '1' }, { id: 'ss-fus-2', number: '2' }, { id: 'ss-fus-143', number: '143' }, { id: 'ss-fus-300', number: '300' }]);
    const [[prog]] = await pool.query('SELECT * FROM progress WHERE user_id=? AND manga_id=?', [u.id, 'ss-fus']);
    assert.equal(Number(prog.chapter_number), 300, 'la plus avancée gagne : pas de retour au 143');
    assert.equal(prog.page, 9, 'même chapitre conservé : la page aussi');
    const [lus] = await pool.query('SELECT chapter_id FROM read_chapters WHERE user_id=? AND manga_id=? ORDER BY chapter_number', [u.id, 'ss-fus']);
    assert.deepEqual(lus.map(x => x.chapter_id), ['ss-fus-1', 'ss-fus-2', 'ss-fus-143', 'ss-fus-300'], 'les lectures s’additionnent');

    // Annuler : la source revient, et la cible retrouve EXACTEMENT ce qu'elle avait.
    const [[ligne]] = await pool.query('SELECT id FROM source_migrations WHERE user_id = ? ORDER BY id DESC LIMIT 1', [u.id]);
    assert.ok(r.migre);
    await Migr.annuler(u.id, ligne.id);
    const [[favCible]] = await pool.query('SELECT * FROM favorites WHERE user_id=? AND manga_id=?', [u.id, 'ss-fus']);
    assert.ok(favCible, 'le favori que la cible avait AVANT n’est pas supprimé');
    const [[progCible]] = await pool.query('SELECT * FROM progress WHERE user_id=? AND manga_id=?', [u.id, 'ss-fus']);
    assert.deepEqual([Number(progCible.chapter_number), progCible.page], [300, 9]);
    const [lusCible] = await pool.query('SELECT chapter_id FROM read_chapters WHERE user_id=? AND manga_id=?', [u.id, 'ss-fus']);
    assert.deepEqual(lusCible.map(x => x.chapter_id), ['ss-fus-300'], 'seulement ce qu’elle avait lu elle-même');
    const [notesCible] = await pool.query('SELECT body FROM reading_notes WHERE user_id=? AND manga_id=?', [u.id, 'ss-fus']);
    assert.deepEqual(notesCible.map(n => n.body), ['ma note côté cible'], 'sa note n’est pas partie avec l’annulation');
    const [[favSource]] = await pool.query('SELECT * FROM favorites WHERE user_id=? AND manga_id=?', [u.id, 'nb-fus']);
    assert.ok(favSource, 'la source est restaurée');
});

test('listes intelligentes : « pas ouverte depuis N jours » et note minimale en étoiles', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('Regles Liste', 'regleslist@test.local');
    await pool.query(
        `INSERT INTO favorites (user_id, manga_id, source, title, status) VALUES
            (?, 'oubliee', 'weebcentral', 'Oubliée', 'reading'),
            (?, 'recente', 'weebcentral', 'Récente', 'reading'),
            (?, 'jamais',  'weebcentral', 'Jamais ouverte', 'reading')`, [u.id, u.id, u.id]);
    await pool.query(
        `INSERT INTO progress (user_id, manga_id, chapter_id, page, updated_at) VALUES
            (?, 'oubliee', 'c1', 3, NOW() - INTERVAL 45 DAY),
            (?, 'recente', 'c1', 3, NOW() - INTERVAL 2 DAY)`, [u.id, u.id]);
    // Notes sur 10 (AMEL-47) : 10 = 5 étoiles, 6 = 3 étoiles.
    await pool.query(`INSERT INTO ratings (user_id, manga_id, rating) VALUES (?, 'oubliee', 10), (?, 'recente', 6)`, [u.id, u.id]);

    const creer = async (name, rules) => {
        const r = rr({ user: u, body: { name, rules } });
        await User.createList(r.req, r.res, nextThrow);
        assert.equal(r.res.statusCode, 200, JSON.stringify(r.res.body));
    };
    await creer('Laissées filer', { status: ['reading'], inactifJours: 30 });
    await creer('Cinq étoiles', { minRating: 5 });
    await creer('Actives', { status: ['reading'], sourceActive: true });

    const g = rr({ user: u });
    await User.getLists(g.req, g.res, nextThrow);
    const par = Object.fromEntries(g.res.body.map(l => [l.name, l]));
    assert.deepStrictEqual(par['Laissées filer'].items.map(i => i.id).sort(), ['jamais', 'oubliee'],
        'ouverte il y a 45 jours, ou jamais — pas celle d’avant-hier');
    assert.deepStrictEqual(par['Cinq étoiles'].items.map(i => i.id), ['oubliee'],
        '« 5 étoiles » ne ramène plus une série notée 3 étoiles');
    assert.equal(par['Actives'].rules.sourceActive, true, 'le drapeau est rendu au client, qui l’applique');
});

test('listes intelligentes : « au moins N chapitres non lus » (FEA-20)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('Non Lus', 'nonlus@test.local');
    await pool.query(
        `INSERT INTO favorites (user_id, manga_id, source, title, last_chapter, unread_count) VALUES
            (?, 'retard',  'weebcentral', 'En retard', 120, 19),
            (?, 'ajour',   'weebcentral', 'À jour', 50, 0),
            (?, 'neuve',   'weebcentral', 'Jamais lue', 8, 8),
            (?, 'sauts',   'weebcentral', 'Numéros qui sautent', 1100, 2),
            (?, 'inconnu', 'weebcentral', 'Pas encore vérifiée', 300, NULL)`, [u.id, u.id, u.id, u.id, u.id]);
    // Un autre compte suit la même série avec 40 non lus : ça ne compte pas ici.
    const autre = await createUser('Non Lus Autre', 'nonlus2@test.local');
    await pool.query("INSERT INTO favorites (user_id, manga_id, source, title, unread_count) VALUES (?, 'ajour', 'weebcentral', 'À jour', 40)", [autre.id]);

    const r = rr({ user: u, body: { name: 'Qui s’accumulent', rules: { nonLusMin: 5 } } });
    await User.createList(r.req, r.res, nextThrow);
    assert.equal(r.res.statusCode, 200, JSON.stringify(r.res.body));
    const g = rr({ user: u });
    await User.getLists(g.req, g.res, nextThrow);
    const liste = g.res.body.find(l => l.name === 'Qui s’accumulent');
    assert.deepStrictEqual(liste.rules, { nonLusMin: 5 });
    assert.deepStrictEqual(liste.items.map(i => i.id).sort(), ['neuve', 'retard'],
        '19 et 8 non lus entrent ; à jour, numéros qui sautent (2 vrais non-lus) et pas encore vérifiée non');
    const ko = rr({ user: u, body: { name: 'Bornes', rules: { nonLusMin: -3 } } });
    await User.createList(ko.req, ko.res, nextThrow);
    const g2 = rr({ user: u });
    await User.getLists(g2.req, g2.res, nextThrow);
    assert.equal(g2.res.body.find(l => l.name === 'Bornes').rules, null, 'une borne invalide n’est pas enregistrée');
});

test('progression par appareil : chaque appareil garde sa position, sans reculer', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('Deux Ecrans', 'deuxecrans@test.local');
    const ecrire = async (appareil, ua, corps) => {
        const r = rr({ user: u, params: { mangaId: 'serie-app' }, body: { source: 'weebcentral', appareil, ...corps } });
        r.req.headers['user-agent'] = ua;
        await User.setProgress(r.req, r.res, nextThrow);
        assert.equal(r.res.statusCode, 200);
    };
    const PC = 'Mozilla/5.0 (Windows NT 10.0) Chrome/120.0', TEL = 'Mozilla/5.0 (Linux; Android 14) Chrome/120.0 Mobile';
    await ecrire('pc-0000-aaaa', PC, { chapterId: 'c12', chapter: 12, page: 8, clientAt: '2026-10-20T20:00:00Z' });
    await ecrire('tel-0000-bbbb', TEL, { chapterId: 'c10', chapter: 10, page: 3, clientAt: '2026-10-20T18:00:00Z' });
    // Le téléphone rejoue une vieille écriture : sa position ne recule pas.
    await ecrire('tel-0000-bbbb', TEL, { chapterId: 'c9', chapter: 9, page: 1, clientAt: '2026-10-20T17:00:00Z' });

    const r = rr({ user: u, params: { mangaId: 'serie-app' }, query: { appareil: 'tel-0000-bbbb' } });
    await User.getProgressAppareils(r.req, r.res, nextThrow);
    const [pc, tel] = r.res.body;
    assert.deepStrictEqual([pc.nom, pc.chapterId, pc.page, pc.courant], ['Chrome sur Windows', 'c12', 8, false]);
    assert.deepStrictEqual([tel.nom, tel.chapterId, tel.page, tel.courant], ['Chrome sur Android', 'c10', 3, true]);

    // Identifiant douteux : ignoré, la progression commune s'enregistre quand même.
    await ecrire('<script>', PC, { chapterId: 'c13', chapter: 13, page: 1, clientAt: '2026-10-20T21:00:00Z' });
    const r2 = rr({ user: u, params: { mangaId: 'serie-app' } });
    await User.getProgressAppareils(r2.req, r2.res, nextThrow);
    assert.equal(r2.res.body.length, 2);
});

test('signets : la note et la page sont gardées, la note est bornée et effaçable', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('Signet Note', 'signetnote@test.local');
    const base = { mangaId: 'serie-sig', chapterId: 'ch-4', source: 'weebcentral', title: 'Série', chapterNum: 4 };
    let r = rr({ user: u, body: { ...base, page: 12, label: 'Page 12', note: '  la case à montrer  ' } });
    await User.addBookmark(r.req, r.res, nextThrow);
    assert.equal(r.res.statusCode, 200);

    r = rr({ user: u });
    await User.getBookmarks(r.req, r.res, nextThrow);
    assert.equal(r.res.body[0].page, 12, 'la page marquée, pas 1');
    assert.equal(r.res.body[0].note, 'la case à montrer');

    // Réécriture du même signet : une note trop longue est bornée, une note vide l'efface.
    r = rr({ user: u, body: { ...base, page: 12, note: 'x'.repeat(800) } });
    await User.addBookmark(r.req, r.res, nextThrow);
    r = rr({ user: u });
    await User.getBookmarks(r.req, r.res, nextThrow);
    assert.equal(r.res.body[0].note.length, 500);

    r = rr({ user: u, body: { ...base, page: 12, note: '   ' } });
    await User.addBookmark(r.req, r.res, nextThrow);
    r = rr({ user: u });
    await User.getBookmarks(r.req, r.res, nextThrow);
    assert.equal(r.res.body[0].note, '');
});

test('étiquettes personnelles : forme unique, en masse, et elles voyagent avec la série (FEA-21)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('Etiquettes', 'etiquettes@test.local');
    await pool.query(
        `INSERT INTO favorites (user_id, manga_id, source, title) VALUES
            (?, 'e1', 'weebcentral', 'Un'), (?, 'e2', 'weebcentral', 'Deux')`, [u.id, u.id]);
    const poser = async (corps) => { const r = rr({ user: u, body: corps }); await User.setEtiquettesBulk(r.req, r.res, nextThrow); return r.res; };

    const a = await poser({ mangaIds: ['e1', 'e2', 'pas-suivie'], ajouter: ['À relire', '#à-relire', '  Prêté à Léa  ', '<script>'] });
    assert.equal(a.statusCode, 200);
    assert.deepStrictEqual(a.body.ajouter, ['à-relire', 'prêté-à-léa', 'script'], 'une seule forme ; rien d’exécutable');
    assert.equal(a.body.count, 2, 'une série non suivie n’est ni créée ni comptée');
    const [[pas]] = await pool.query("SELECT COUNT(*) AS n FROM favorites WHERE user_id = ? AND manga_id = 'pas-suivie'", [u.id]);
    assert.equal(pas.n, 0);

    const b = await poser({ mangaIds: ['e2'], retirer: ['prêté-à-léa', 'script'] });
    assert.equal(b.body.count, 1);
    assert.equal((await poser({ mangaIds: ['e1'] })).statusCode, 400, 'rien à faire : refusé, pas ignoré en silence');

    const g = rr({ user: u });
    await User.getFavorites(g.req, g.res, nextThrow);
    const par = Object.fromEntries(g.res.body.map(f => [f.mangaId, f.etiquettes]));
    assert.deepStrictEqual(par, { e1: ['à-relire', 'prêté-à-léa', 'script'], e2: ['à-relire'] });

    // Elles voyagent avec la ligne : export complet, et retour de corbeille.
    const exp = rr({ user: u });
    await User.exportData(exp.req, exp.res, nextThrow);
    assert.equal(exp.res.body.tables.favorites.find(f => f.manga_id === 'e2').etiquettes, '["à-relire"]');
    const corbeille = require('../lib/corbeille');
    const cx = await pool.getConnection();
    try {
        await cx.beginTransaction();
        const r = await corbeille.retirer(cx, u.id, ['e1'], null);
        await corbeille.restaurer(cx, u.id, { lot: r.lot });
        await cx.commit();
    } finally { cx.release(); }
    const [[revenue]] = await pool.query("SELECT etiquettes FROM favorites WHERE user_id = ? AND manga_id = 'e1'", [u.id]);
    assert.equal(revenue.etiquettes, '["à-relire","prêté-à-léa","script"]', 'une série remise de la corbeille garde ses étiquettes');
});

test('listes intelligentes : aperçu sans rien enregistrer, par source et par étiquette (BIB-03)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('Apercu Liste', 'apercu@test.local');
    await pool.query(
        `INSERT INTO favorites (user_id, manga_id, source, title, status, etiquettes) VALUES
            (?, 'ap-1', 'weebcentral', 'Prêtée', 'reading', '["prêté","culte"]'),
            (?, 'ap-2', 'mangadex', 'Prête à lire', 'reading', '["prêt"]'),
            (?, 'ap-3', 'mangadex', 'Sans étiquette', 'reading', NULL)`, [u.id, u.id, u.id]);
    const voir = async (rules) => {
        const r = rr({ user: u, body: { rules } });
        await User.apercuListe(r.req, r.res, nextThrow);
        return r.res.body.items.map((i) => i.id).sort();
    };
    assert.deepStrictEqual(await voir({ etiquette: 'prêt' }), ['ap-2'], '« prêt » n’est pas « prêté »');
    assert.deepStrictEqual(await voir({ etiquette: '#Prêté' }), ['ap-1'], 'la forme écrite ne compte pas');
    assert.deepStrictEqual(await voir({ source: 'mangadex', status: ['reading'] }), ['ap-2', 'ap-3']);
    assert.deepStrictEqual(await voir({}), [], 'sans règle, pas toute la bibliothèque');
    const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM lists WHERE user_id = ?', [u.id]);
    assert.equal(n, 0, 'rien n’est enregistré');
});

test('sagas : ordre posé, renommée, défaite, jamais chez un autre (BIB-15)', async (t) => {
    if (!available) return t.skip('MySQL indisponible');
    const u = await createUser('Saga Une', 'saga1@test.local'), v = await createUser('Saga Deux', 'saga2@test.local');
    for (const [qui, id] of [[u, 'sg-1'], [u, 'sg-2'], [u, 'sg-3'], [v, 'sg-1']]) {
        await pool.query('INSERT INTO favorites (user_id, manga_id, source, title) VALUES (?, ?, ?, ?)', [qui.id, id, 'mangadex', id]);
    }
    const poser = async (corps) => { const r = rr({ user: u, body: corps }); await User.definirSaga(r.req, r.res, nextThrow); return r.res; };
    const lire = async (qui) => {
        const r = rr({ user: qui }); await User.getFavorites(r.req, r.res, nextThrow);
        return Object.fromEntries(r.res.body.map((f) => [f.mangaId, f.saga ? `${f.saga} ${f.sagaRang}` : null]));
    };
    assert.equal((await poser({ nom: ' Ma  saga ', series: ['sg-2', 'inconnue', 'sg-1', 'sg-2'] })).body.count, 2);
    assert.deepStrictEqual(await lire(u), { 'sg-1': 'Ma saga 2', 'sg-2': 'Ma saga 1', 'sg-3': null });
    assert.deepStrictEqual(await lire(v), { 'sg-1': null });
    await poser({ nom: 'Autre nom', ancien: 'Ma saga', series: ['sg-3', 'sg-2'] });
    assert.deepStrictEqual(await lire(u), { 'sg-1': null, 'sg-2': 'Autre nom 2', 'sg-3': 'Autre nom 1' });
    await poser({ nom: 'Autre nom', series: [] });
    assert.deepStrictEqual(await lire(u), { 'sg-1': null, 'sg-2': null, 'sg-3': null });
    assert.equal((await poser({ nom: '  ', series: ['sg-1'] })).statusCode, 400);
});
