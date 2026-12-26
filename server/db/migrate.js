// ============================================================
// db/migrate.js — Migrations additives idempotentes (au démarrage)
// ------------------------------------------------------------
// Permet aux installations existantes (y compris desktop, où l'on ne
// relance pas `npm run init-db`) d'obtenir les NOUVELLES tables/colonnes
// automatiquement au lancement du serveur. Toutes les opérations sont
// sûres à rejouer (CREATE IF NOT EXISTS, ADD COLUMN gardé par un check).
// Appelé par server.js (après ping MySQL) ET par db/init.js.
// ============================================================
const { pool } = require('../config/db');

// Codes d'erreur « déjà présent » qu'on peut ignorer sans bruit
const IGNORABLE = new Set([
    'ER_DUP_FIELDNAME', 'ER_DUP_KEYNAME', 'ER_FK_DUP_NAME',
    'ER_TABLE_EXISTS_ERROR', 'ER_DUP_ENTRY',
]);

// Audit DB-05 : cette fonction avalait TOUTE erreur inconnue avec un simple
// console.warn. Une migration réellement en échec laissait donc le serveur
// démarrer sur un schéma incohérent, avec un avertissement noyé dans les logs
// — et la version était quand même enregistrée dans schema_migrations, donc
// jamais rejouée. Les erreurs « déjà présent » restent ignorées (c'est le
// principe de l'idempotence) ; les autres remontent.
// MIGRATE_TOLERANT=1 rétablit l'ancien comportement pour dépanner une base
// dans un état inattendu.
const TOLERANT = process.env.MIGRATE_TOLERANT === '1';

// Le nom de table d'un `CREATE TABLE IF NOT EXISTS` — pour vérifier ensuite
// qu'elle existe VRAIMENT.
function tableCreee(sql) {
    const m = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?`?([A-Za-z0-9_]+)`?/i.exec(String(sql));
    return m ? m[1] : null;
}

async function run(sql) {
    const table = tableCreee(sql);
    try {
        await pool.query(sql);
        // Ceinture et bretelles : on VÉRIFIE que la table demandée existe.
        // Une erreur avalée par un chemin qu'on n'a pas prévu laisserait sinon
        // un schéma amputé et une migration marquée appliquée — la panne la
        // plus coûteuse, parce qu'elle ne se rejoue jamais.
        if (table && !(await tableExists(table))) {
            throw new Error(`la table \`${table}\` n'existe pas après son CREATE TABLE`);
        }
    }
    catch (e) {
        // Sur un CREATE TABLE, la seule erreur réellement anodine est « elle
        // existe déjà ». Les autres codes de cette liste — nom de clé ou de
        // contrainte en double — signifient que la table n'a PAS été créée.
        //
        // C'est arrivé : `fk_push_user` était déjà pris par une autre table
        // (les noms de contraintes sont globaux à la base dans MySQL). La
        // création a échoué, l'erreur a été ignorée, et la migration s'est
        // enregistrée comme appliquée. Schéma incohérent, définitivement, et
        // sans une ligne dans le journal — exactement le défaut DB-05, revenu
        // par la porte de la liste des ignorables.
        const anodine = table
            ? e.code === 'ER_TABLE_EXISTS_ERROR'
            : IGNORABLE.has(e.code);
        if (anodine) return;
        // Même filet, même raison : ce test sur le MESSAGE rattrapait « Duplicate
        // foreign key constraint name » quel que soit le code, et refermait donc
        // la porte qu'on vient d'ouvrir. Il ne vaut que hors CREATE TABLE.
        if (!table && /duplicate (column|key|foreign key|entry)/i.test(e.message || '')) return;
        const detail = `${e.code || 'ERREUR'} — ${e.sqlMessage || e.message}`;
        if (TOLERANT) {
            console.warn(`[migrate] ⚠ ignorée (MIGRATE_TOLERANT=1) : ${detail}`);
            return;
        }
        console.error(`[migrate] ✖ ${detail}`);
        console.error(`          SQL : ${String(sql).replace(/\s+/g, ' ').slice(0, 160)}`);
        throw new Error(`migration échouée : ${detail}`);
    }
}

async function columnExists(table, col) {
    const [[r]] = await pool.query(
        `SELECT COUNT(*) AS n FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?`,
        [table, col]
    );
    return r.n > 0;
}

async function tableExists(table) {
    const [[r]] = await pool.query(
        `SELECT COUNT(*) AS n FROM information_schema.tables
         WHERE table_schema = DATABASE() AND table_name = ?`, [table]);
    return r.n > 0;
}

async function contrainteExiste(table, nom) {
    const [[r]] = await pool.query(
        `SELECT COUNT(*) AS n FROM information_schema.table_constraints
         WHERE table_schema = DATABASE() AND table_name = ? AND constraint_name = ?`, [table, nom]);
    return r.n > 0;
}

async function indexExiste(table, nom) {
    const [[r]] = await pool.query(
        `SELECT COUNT(*) AS n FROM information_schema.statistics
         WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ?`, [table, nom]);
    return r.n > 0;
}

async function columnType(table, col) {
    const [[r]] = await pool.query(
        `SELECT COLUMN_TYPE AS t FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?`,
        [table, col]
    );
    return r ? String(r.t).toLowerCase() : null;
}

// Convertit une colonne seulement si son type actuel ne correspond pas (idempotent)
async function modifyIf(table, col, wantSubstr, ddlType) {
    const t = await columnType(table, col);
    if (t == null || t.includes(wantSubstr)) return;
    await run(`ALTER TABLE \`${table}\` MODIFY \`${col}\` ${ddlType}`);
}

// ── Audit §4 : historique de migrations versionné ────────────
// Avant, ensureSchema() refaisait ~15 requêtes information_schema à CHAQUE
// démarrage. La table schema_migrations trace ce qui est appliqué : un
// schéma à jour = 1 seule requête au boot, et « quel est le schéma
// appliqué ? » a désormais une réponse directe (SELECT * FROM
// schema_migrations). Chaque nouvelle évolution = une entrée de plus dans
// MIGRATIONS (jamais modifier une migration déjà livrée : en ajouter une).
const MIGRATIONS = [
    { version: 1, name: 'socle-historique (threads, reports, notifications, notes, imports, index, types)', apply: legacySchema },
    { version: 2, name: 'progress.total_pages (audit HIST2)', apply: async () => {
        if (!(await columnExists('progress', 'total_pages'))) {
            await run('ALTER TABLE progress ADD COLUMN total_pages INT DEFAULT NULL');
        }
    } },
    { version: 3, name: 'users.username UNIQUE + dédoublonnage (audit BUG-01)', apply: uniqueUsernames },
    { version: 4, name: 'users.token_version — révocation des JWT (audit SEC-05)', apply: async () => {
        if (!(await columnExists('users', 'token_version'))) {
            await run('ALTER TABLE users ADD COLUMN token_version INT NOT NULL DEFAULT 0');
        }
    } },
    { version: 5, name: 'intégrité des notes + colonne morte library.rating (audit DB-03/DB-04)',
      destructive: 'DROP COLUMN library.rating — non réversible', apply: async () => {
        // DB-04 : `ratings.rating` est un TINYINT sans borne — la validation
        // 1..5 était purement applicative, donc contournable par tout accès
        // direct à la base (script, restauration, correction manuelle).
        // On borne d'abord les valeurs existantes, puis on pose la contrainte.
        await run('UPDATE ratings SET rating = 5 WHERE rating > 5');
        await run('UPDATE ratings SET rating = 1 WHERE rating < 1');
        // DAT-17 : rejouée sur une base à jour, cette ligne échouait (« Duplicate
        // check constraint name », absent des erreurs anodines) et bloquait
        // toutes les migrations suivantes. On ne pose la contrainte que si elle
        // manque.
        if (!(await contrainteExiste('ratings', 'chk_rating_range'))) {
            await run('ALTER TABLE ratings ADD CONSTRAINT chk_rating_range CHECK (rating BETWEEN 1 AND 5)');
        }

        // DB-03 : `library.rating` n'est écrite NULLE PART dans le code — la
        // table `ratings` a pris le relais (avec review, horodatage et index).
        // On ne supprime la colonne que si elle est effectivement vide, pour ne
        // jamais détruire de données sur une base qui l'aurait utilisée.
        if (await columnExists('library', 'rating')) {
            const [[r]] = await pool.query('SELECT COUNT(*) AS n FROM library WHERE rating IS NOT NULL');
            if (r.n === 0) {
                await run('ALTER TABLE library DROP COLUMN rating');
                console.log('[migrate] colonne morte library.rating supprimée (0 ligne renseignée)');
            } else {
                console.warn(`[migrate] library.rating conservée : ${r.n} ligne(s) renseignée(s) — à migrer vers ratings avant suppression`);
            }
        }
    } },
    { version: 6, name: 'anilist_links sort du blob de réglages (audit PERF-09)', apply: anilistLinksTable },
    { version: 7, name: 'fusion de library dans favorites (audit DB-02)',
      destructive: 'DROP TABLE library après fusion — non réversible', apply: mergeLibraryIntoFavorites },
    { version: 8, name: 'local_imports.cover — vignette extraite du fichier (audit AMEL-25)', apply: async () => {
        // La bibliothèque locale n'affichait qu'une icône de type et un titre
        // déduit du NOM DE FICHIER. Les EPUB portent pourtant leur titre et
        // leur couverture, les CBZ leur première planche.
        // MEDIUMTEXT et non TEXT : une vignette encodée en data-URI dépasse
        // les 64 Ko de TEXT dès qu'elle est un peu détaillée, et un INSERT
        // tronqué produirait une image corrompue plutôt qu'une erreur.
        if (!(await columnExists('local_imports', 'cover'))) {
            await run('ALTER TABLE local_imports ADD COLUMN cover MEDIUMTEXT DEFAULT NULL');
        }
    } },
    { version: 9, name: 'progress_history — positions précédentes (audit AMEL-28)', apply: async () => {
        // `progress` ne garde qu'UNE ligne par (compte, série) : ouvrir par
        // erreur le chapitre 1 d'une série qu'on lisait au chapitre 300 écrasait
        // définitivement la position, sans aucun moyen de revenir en arrière.
        //
        // On garde donc une trace des positions, mais SEULEMENT aux changements
        // de chapitre : enregistrer chaque page tournée produirait des milliers
        // de lignes par série pour aucune information utile — ce qu'on veut
        // retrouver, c'est « j'étais au chapitre 300 », pas « page 14 ».
        await run(`CREATE TABLE IF NOT EXISTS progress_history (
            id          BIGINT AUTO_INCREMENT PRIMARY KEY,
            user_id     INT NOT NULL,
            manga_id    VARCHAR(191) NOT NULL,
            chapter_id  VARCHAR(191) DEFAULT NULL,
            chapter_number DECIMAL(10,2) DEFAULT NULL,
            page        INT DEFAULT 1,
            source      VARCHAR(64) DEFAULT NULL,
            recorded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_user_manga (user_id, manga_id, recorded_at),
            CONSTRAINT fk_ph_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB`);
    } },
    { version: 10, name: 'bookmarks sort du blob de réglages (audit AMEL-41)', apply: bookmarksTable },
    { version: 11, name: 'lists.rules — listes intelligentes (audit AMEL-38)', apply: async () => {
        // Une liste intelligente n'a pas de membres : elle a des RÈGLES, et son
        // contenu se recalcule à chaque lecture. C'est ce qui la distingue
        // d'une liste ordinaire — et ce qui évite d'avoir à la tenir à jour
        // quand la bibliothèque change.
        if (!(await columnExists('lists', 'rules'))) {
            await run('ALTER TABLE lists ADD COLUMN rules TEXT DEFAULT NULL');
        }
    } },
    { version: 12, name: 'notes sur 10 — demi-étoiles (audit AMEL-47)', apply: async () => {
        // `TINYINT` 1-5 est trop grossier pour classer des centaines de séries :
        // tout finit à 4 ou 5. On passe à une échelle sur 10, affichée en
        // 5 étoiles avec demis — ce qui double la granularité sans changer le
        // repère visuel auquel les gens sont habitués.
        //
        // Ordre des opérations, et il compte : la contrainte 1-5 (posée en
        // migration 5) doit tomber AVANT de doubler les valeurs, sinon
        // l'UPDATE la viole et échoue. On la repose ensuite, bornée à 10.
        const [[c]] = await pool.query(
            `SELECT COUNT(*) AS n FROM information_schema.table_constraints
             WHERE table_schema = DATABASE() AND table_name = 'ratings'
               AND constraint_name = 'chk_rating_range'`);
        // DROP CONSTRAINT, et pas DROP CHECK : MariaDB, la base livrée avec l'app
        // de bureau, ne connaît pas la seconde forme. Les deux bases acceptent
        // la première. Toute installation sans MySQL restait bloquée ici.
        if (c.n) await run('ALTER TABLE ratings DROP CONSTRAINT chk_rating_range');

        // Ne double QUE ce qui est encore sur 5 : la migration doit pouvoir
        // être rejouée sans transformer un 8 en 16.
        const [[m]] = await pool.query('SELECT COALESCE(MAX(rating), 0) AS max FROM ratings');
        if (m.max > 0 && m.max <= 5) {
            // Les étapes 11 et 12 sont sorties ensemble. Là où la 12 est restée
            // bloquée (MariaDB), une note posée après la 11 l'a été par une
            // interface déjà sur 10 : la doubler la fausserait.
            const [r] = await pool.query(`UPDATE ratings SET rating = rating * 2
                WHERE updated_at <= COALESCE((SELECT applied_at FROM schema_migrations WHERE version = 11), NOW())`);
            console.log(`[migrate] ${r.affectedRows} note(s) converties de /5 vers /10`);
        }
        await run('ALTER TABLE ratings ADD CONSTRAINT chk_rating_range CHECK (rating BETWEEN 1 AND 10)');
    } },
    { version: 13, name: 'commentaires : visibilité, spoiler, ancrage chapitre (audit AMEL-50/51/52)', apply: async () => {
        // AMEL-50 : l'UI promettait « ton avis reste privé » pendant que
        // /comments/:mangaId servait tout le monde, y compris non connecté.
        // Ce n'était pas un réglage manquant, c'était une promesse fausse.
        // Le défaut retenu est `instance` — visible des membres de CETTE
        // instance — parce que c'est ce que faisait le code jusqu'ici pour un
        // utilisateur connecté : les commentaires existants ne changent donc
        // pas de portée. Seuls les visiteurs anonymes en perdent l'accès,
        // ce qui est exactement la fuite à colmater.
        if (!(await columnExists('comments', 'visibility'))) {
            await run(`ALTER TABLE comments ADD COLUMN visibility
                ENUM('private','instance','public') NOT NULL DEFAULT 'instance'`);
        }
        // AMEL-51 : un lecteur de manga sans marqueur de spoiler force à
        // choisir entre se taire et gâcher la lecture des autres.
        if (!(await columnExists('comments', 'spoiler'))) {
            await run('ALTER TABLE comments ADD COLUMN spoiler TINYINT(1) NOT NULL DEFAULT 0');
        }
        // AMEL-52 : `chapter_id` existait déjà et n'était jamais rempli. Un
        // index le rend interrogeable — sans lui, filtrer les commentaires
        // d'un chapitre balaierait toute la table de l'œuvre.
        const [[idx]] = await pool.query(
            `SELECT COUNT(*) AS n FROM information_schema.statistics
             WHERE table_schema = DATABASE() AND table_name = 'comments'
               AND index_name = 'idx_comments_chapter'`);
        if (!idx.n) await run('CREATE INDEX idx_comments_chapter ON comments (manga_id, chapter_id)');
    } },
    { version: 14, name: 'notifications : regroupement, séries surveillées, fréquence (audit AMEL-53/54/56)', apply: async () => {
        // AMEL-53 : une notification par chapitre et par série, empilées sans
        // fin — 110 lignes pour une poignée de séries. La clé de regroupement
        // (l'œuvre) permet de METTRE À JOUR la notification non lue d'une série
        // plutôt que d'en ajouter une : la cloche montre l'état courant, pas
        // l'historique de chaque parution.
        if (!(await columnExists('notifications', 'group_key'))) {
            await run('ALTER TABLE notifications ADD COLUMN group_key VARCHAR(191) DEFAULT NULL');
            await run('ALTER TABLE notifications ADD COLUMN group_count INT NOT NULL DEFAULT 1');
            // Rattrapage des 110 lignes existantes : l'œuvre est déjà dans le
            // lien (`?manga=<id>`). Sans ce backfill, les anciennes notifications
            // resteraient orphelines et le regroupement ne commencerait qu'à la
            // prochaine parution.
            const [r] = await pool.query(
                `UPDATE notifications
                 SET group_key = SUBSTRING_INDEX(SUBSTRING_INDEX(link, 'manga=', -1), '&', 1)
                 WHERE group_key IS NULL AND link LIKE '%manga=%'`);
            console.log(`[migrate] ${r.affectedRows} notification(s) rattachées à leur œuvre`);
        }
        const [[idx]] = await pool.query(
            `SELECT COUNT(*) AS n FROM information_schema.statistics
             WHERE table_schema = DATABASE() AND table_name = 'notifications'
               AND index_name = 'idx_notif_group'`);
        if (!idx.n) await run('CREATE INDEX idx_notif_group ON notifications (user_id, type, group_key, is_read)');

        // AMEL-54 : le scan était global — toutes les séries suivies, toutes
        // les 4 h, pour tout le monde. Une série qu'on suit sans vouloir en
        // être averti n'existait pas.
        if (!(await columnExists('favorites', 'notify'))) {
            await run('ALTER TABLE favorites ADD COLUMN notify TINYINT(1) NOT NULL DEFAULT 1');
        }
        // La fréquence est une propriété du compte : une colonne sur `users`
        // plutôt qu'une table à joindre, et surtout pas le blob `user_settings`
        // — le planificateur la lit pour CHAQUE utilisateur à chaque cycle.
        if (!(await columnExists('users', 'notif_every_hours'))) {
            await run('ALTER TABLE users ADD COLUMN notif_every_hours INT NOT NULL DEFAULT 4');
            await run('ALTER TABLE users ADD COLUMN last_notif_scan TIMESTAMP NULL DEFAULT NULL');
        }
    } },
    { version: 15, name: 'regroupement rétroactif des notifications déjà empilées (audit AMEL-53)', apply: async () => {
        // La migration 14 rend le regroupement possible pour les parutions À
        // VENIR. Elle ne touche pas à l'arriéré — or c'est lui le problème
        // décrit par l'audit : 110 lignes pour une poignée de séries, dont 27
        // NON LUES sur une seule œuvre. Sans ce rattrapage, la cloche resterait
        // illisible jusqu'à ce que la rétention de 30 jours finisse le travail.
        //
        // Le regroupement se fait par (utilisateur, type, œuvre, ÉTAT DE
        // LECTURE) : fusionner une notification lue avec une non lue
        // effacerait le fait que l'utilisateur a déjà traité l'une des deux.
        // On garde la plus récente de chaque groupe — celle qui pointe vers le
        // chapitre le plus avancé — et son `group_count` dit ce qu'elle
        // recouvre. Les autres sont supprimées : les garder, c'est ne rien
        // avoir regroupé.
        const [[avant]] = await pool.query('SELECT COUNT(*) AS n FROM notifications');
        if (!avant.n) return;

        await run(`UPDATE notifications n
            JOIN (SELECT user_id, type, group_key, is_read, COUNT(*) AS n, MAX(id) AS garde
                  FROM notifications WHERE group_key IS NOT NULL
                  GROUP BY user_id, type, group_key, is_read
                  HAVING n > 1) g
              ON n.id = g.garde
            SET n.group_count = GREATEST(n.group_count, g.n)`);

        const [supp] = await pool.query(`DELETE n FROM notifications n
            JOIN (SELECT user_id, type, group_key, is_read, MAX(id) AS garde
                  FROM notifications WHERE group_key IS NOT NULL
                  GROUP BY user_id, type, group_key, is_read) g
              ON  n.user_id = g.user_id AND n.type = g.type
              AND n.group_key = g.group_key AND n.is_read = g.is_read
            WHERE n.id <> g.garde`);
        console.log(`[migrate] ${supp.affectedRows} notification(s) fusionnées dans leur série (${avant.n} → ${avant.n - supp.affectedRows})`);
    } },
    { version: 16, name: 'sessions révocables une à une (audit AMEL-69)', apply: async () => {
        // `token_version` (migration 4) ne sait révoquer que TOUT : changer son
        // mot de passe déconnecte l'intrus ET tous ses propres appareils. On ne
        // pouvait ni voir où l'on était connecté, ni fermer une seule session
        // — sur un jeton qui vit 30 jours, c'est long.
        //
        // Chaque jeton porte désormais un identifiant (`jti`) et une ligne
        // ici. Absence de ligne = session révoquée : le défaut est donc de
        // REFUSER, ce qui vaut mieux que d'accepter faute d'information.
        await run(`CREATE TABLE IF NOT EXISTS sessions (
            id          CHAR(36) NOT NULL,
            user_id     INT NOT NULL,
            user_agent  VARCHAR(255) DEFAULT NULL,
            ip          VARCHAR(45)  DEFAULT NULL,
            created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            last_seen_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            KEY idx_sessions_user (user_id, last_seen_at),
            CONSTRAINT sessions_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    } },

    { version: 17, name: 'couvertures : retirer le proxy figé dans la donnée', apply: async () => {
        // `global.js` enregistrait la couverture d'un favori en lisant le `src`
        // de l'image AFFICHÉE — donc déjà passée par le proxy, et résolue en
        // ABSOLU par le navigateur. La base contenait ainsi des couvertures du
        // type `http://127.0.0.1:8088/api/img?u=<source>`.
        //
        // Relevé avant correction : 83 favoris proxifiés, dont 67 en absolu.
        //
        // Deux conséquences, la seconde décisive : les couvertures cassent si
        // le port du hub change, et depuis un autre appareil `127.0.0.1`
        // désigne CET appareil — un téléphone n'afficherait donc aucune
        // couverture. Le proxy doit être appliqué à l'AFFICHAGE, jamais stocké.
        //
        // Le client est corrigé et le serveur normalise désormais à l'écriture ;
        // cette migration répare l'existant. `SUBSTRING_INDEX` isole la valeur
        // de `u=`, et `urldecode` n'existant pas en SQL, on ne remet en clair
        // que les deux séquences réellement produites par `encodeURIComponent`
        // sur une URL http(s) : `%3A` et `%2F`.
        await run(`UPDATE favorites
            SET cover = REPLACE(REPLACE(
                    SUBSTRING_INDEX(SUBSTRING_INDEX(cover, 'u=', -1), '&', 1),
                    '%3A', ':'), '%2F', '/')
            WHERE cover LIKE '%/api/img?u=%'`);
        // Même défaut dans les notifications, écrites par `lib/notify.js`.
        await run(`UPDATE notifications
            SET image = REPLACE(REPLACE(
                    SUBSTRING_INDEX(SUBSTRING_INDEX(image, 'u=', -1), '&', 1),
                    '%3A', ':'), '%2F', '/')
            WHERE image LIKE '%/api/img?u=%'`);
    } },

    { version: 18, name: 'sessions expirables + appareils appairés (audit DB-01/DB-02/DB-05)', apply: async () => {
        // ── DB-01 : `sessions` grossit d'une ligne par PAGE AFFICHÉE ──
        // `/api/auth/local` est appelé à chaque chargement de page, et `sign()`
        // insère une ligne. Relevé pendant l'audit : 1 820 lignes pour UN seul
        // compte sur 82 h, pic à 626 en une heure. Deux jours plus tard, 4 578.
        // Le volume suit le nombre de pages vues, pas celui des connexions.
        //
        // La table n'a ni expiration ni révocation — alors que la migration 16
        // s'intitule « sessions révocables une à une ». On ne pouvait révoquer
        // qu'en SUPPRIMANT la ligne, et rien ne purgeait.
        //
        // Le correctif tient en trois parties : ces colonnes, la purge plus bas,
        // et surtout la réutilisation de session dans `localAuth` — sans quoi la
        // fuite reprend dès le prochain démarrage.

        // ── DB-05 d'abord : la collation de `sessions` diverge ──
        // Elle est en `utf8mb4_0900_ai_ci` là où les 22 autres tables sont en
        // `utf8mb4_unicode_ci`. Ce n'est pas cosmétique ici : MySQL refuse une
        // clé étrangère entre deux colonnes de collations différentes
        // (errno 3780). La FK `sessions.device_id → devices.id` ci-dessous
        // échouerait donc. On aligne AVANT de créer la contrainte.
        //
        // `utf8mb4_0900_ai_ci` est propre à MySQL 8 : il n'existe pas sur la
        // MariaDB embarquée du desktop, où la table a hérité d'un autre défaut.
        // `utf8mb4_unicode_ci` existe des deux côtés — c'est la seule valeur
        // qui rende cette migration portable.
        const [[coll]] = await pool.query(
            `SELECT TABLE_COLLATION AS c FROM information_schema.TABLES
              WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sessions'`);
        if (coll && coll.c && coll.c !== 'utf8mb4_unicode_ci') {
            await run('ALTER TABLE sessions CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        }

        // ── Appareils appairés (stratégie mobile VIII.5) ──
        // Créés ici et non plus tard : `sessions.device_id` doit pouvoir les
        // référencer, et une session révoquée depuis un téléphone perdu doit
        // l'être immédiatement — d'où `revoked_at` des deux côtés.
        await run(`CREATE TABLE IF NOT EXISTS devices (
            id           CHAR(36)     NOT NULL,
            user_id      INT          NOT NULL,
            nom          VARCHAR(64)  NOT NULL,
            plateforme   ENUM('android','ios','desktop','web') NOT NULL,
            app_version  VARCHAR(16)  DEFAULT NULL,
            empreinte    CHAR(64)     NOT NULL,
            push_token   VARCHAR(255) DEFAULT NULL,
            push_type    ENUM('fcm','webpush') DEFAULT NULL,
            created_at   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
            last_seen_at TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
            revoked_at   TIMESTAMP    NULL DEFAULT NULL,
            PRIMARY KEY (id),
            KEY idx_devices_user (user_id, revoked_at),
            CONSTRAINT fk_devices_user FOREIGN KEY (user_id)
                REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

        // Code d'appairage à usage unique et à durée de vie courte.
        // `used_at` plutôt qu'une suppression : un code rejoué doit être
        // distinguable d'un code inconnu, sinon on ne peut pas le dire à
        // l'utilisateur ni le repérer dans les journaux.
        await run(`CREATE TABLE IF NOT EXISTS pair_codes (
            code       CHAR(9)   NOT NULL,
            user_id    INT       NOT NULL,
            expires_at TIMESTAMP NOT NULL,
            used_at    TIMESTAMP NULL DEFAULT NULL,
            PRIMARY KEY (code),
            KEY idx_pair_exp (expires_at),
            CONSTRAINT fk_pair_user FOREIGN KEY (user_id)
                REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

        // ── Les colonnes qui manquaient à `sessions` ──
        if (!(await columnExists('sessions', 'device_id')))
            await run('ALTER TABLE sessions ADD COLUMN device_id CHAR(36) NULL DEFAULT NULL');
        if (!(await columnExists('sessions', 'expires_at')))
            await run('ALTER TABLE sessions ADD COLUMN expires_at TIMESTAMP NULL DEFAULT NULL');
        if (!(await columnExists('sessions', 'revoked_at')))
            await run('ALTER TABLE sessions ADD COLUMN revoked_at TIMESTAMP NULL DEFAULT NULL');
        await run('ALTER TABLE sessions ADD KEY idx_sessions_exp (expires_at)');
        await run(`ALTER TABLE sessions ADD CONSTRAINT fk_sessions_device
            FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE`);

        // Les lignes existantes n'ont pas d'échéance. On leur donne celle que
        // portait déjà leur jeton — 30 jours après émission (`JWT_EXPIRES`) —
        // plutôt que de les traiter comme éternelles ou de les tuer d'un coup.
        // La purge juste après les emportera si elles sont déjà dépassées.
        await run(`UPDATE sessions SET expires_at = created_at + INTERVAL 30 DAY
                    WHERE expires_at IS NULL`);

        // ── La purge de rattrapage ──
        // Sans elle, la migration ajoute des colonnes à un tas qui reste un
        // tas. `sessionsExpirees()` (lib/sessions.js) rejoue le même nettoyage
        // au démarrage puis chaque jour.
        await run('DELETE FROM sessions WHERE expires_at < NOW() OR revoked_at IS NOT NULL');

        // ── DB-02 : `progress.source` NULL, racine de BUG-01 ──
        // Sans source, `getFrom(undefined, id)` interroge la source COURANTE
        // avec l'identifiant d'une autre — d'où des chapitres introuvables.
        // Le favori correspondant connaît presque toujours la bonne source :
        // on la recopie. Ce qu'aucun favori ne couvre reste NULL, et sera
        // IGNORÉ à la lecture (P0.4) : deviner une source produirait un
        // résultat faux, ce qui est pire qu'une entrée sautée.
        await run(`UPDATE progress p
                     JOIN favorites f ON f.user_id = p.user_id AND f.manga_id = p.manga_id
                      SET p.source = f.source
                    WHERE (p.source IS NULL OR p.source = '') AND f.source IS NOT NULL AND f.source <> ''`);
    } },

    { version: 19, name: 'events.source — la source voyage avec l’identifiant (audit BUG-01/BUG-11)', apply: async () => {
        // BUG-01 : `events` ne porte PAS de source. Le client lisait donc
        // `item.source === undefined` sur chaque entrée d'historique, et
        // `getFrom(undefined, id)` envoyait la requête à la source COURANTE.
        //
        // Mesuré pendant l'audit : 14 requêtes avec un identifiant étranger à
        // la source appelée, dont `/api/sources/weebcentral/mangas/2701` —
        // 2701 est l'identifiant de Moby Dick chez Project Gutenberg. Le
        // serveur répondait 200 avec une fiche vide (BUG-02), ce qui rendait
        // la faute invisible : un roman ouvrait le lecteur d'IMAGES, d'où la
        // « page blanche » signalée.
        //
        // Le correctif `sourceDe()` avait été appliqué à `readerHref` mais pas
        // à `getFrom` — soigner l'un des deux chemins laisse l'autre ouvert.
        // La colonne referme la cause plutôt que ses symptômes.
        if (!(await columnExists('events', 'source')))
            await run('ALTER TABLE events ADD COLUMN source VARCHAR(64) NULL DEFAULT NULL AFTER manga_id');

        // Rattrapage de l'existant. Les favoris d'abord : c'est la source que
        // l'utilisateur a explicitement choisie en ajoutant la série. La
        // progression ensuite, qui la connaît aussi depuis la migration 18.
        await run(`UPDATE events e
                     JOIN favorites f ON f.user_id = e.user_id AND f.manga_id = e.manga_id
                      SET e.source = f.source
                    WHERE e.source IS NULL AND f.source IS NOT NULL AND f.source <> ''`);
        await run(`UPDATE events e
                     JOIN progress p ON p.user_id = e.user_id AND p.manga_id = e.manga_id
                      SET e.source = p.source
                    WHERE e.source IS NULL AND p.source IS NOT NULL AND p.source <> ''`);
        // Ce qu'aucune des deux ne couvre reste NULL — et sera IGNORÉ à la
        // lecture. Deviner produirait exactement le défaut qu'on referme.
    } },

    { version: 20, name: 'migrations de source réversibles (audit XIII.1)', apply: async () => {
        // Trois sources ne répondent plus ou plus complètement, et 13 séries en
        // dépendent : chireads (9), novelfull (3), novelbin (1). Leur
        // progression, leurs notes et leurs signets existent toujours — mais
        // l'œuvre est devenue inatteignable. La migration transforme la perte
        // sèche en déménagement.
        //
        // Cette table existe pour UNE raison : pouvoir revenir en arrière.
        // Reporter 143 chapitres lus sur la mauvaise œuvre est une opération
        // qu'aucun utilisateur ne saurait défaire à la main, et le score qui
        // guide le choix n'est qu'une heuristique. `etat_avant` conserve donc
        // l'intégralité de ce qui a été touché, en JSON, avant de l'écrire.
        //
        // Sept jours : au-delà, la progression a repris sur la nouvelle source
        // et restaurer l'ancienne détruirait ce qui a été lu depuis. Une purge
        // accompagne la fenêtre — voir `lib/migration-sources.js`.
        await run(`CREATE TABLE IF NOT EXISTS source_migrations (
            id            INT AUTO_INCREMENT PRIMARY KEY,
            user_id       INT          NOT NULL,
            manga_id      VARCHAR(191) NOT NULL,
            source_avant  VARCHAR(64)  NOT NULL,
            id_avant      VARCHAR(191) NOT NULL,
            source_apres  VARCHAR(64)  NOT NULL,
            id_apres      VARCHAR(191) NOT NULL,
            etat_avant    JSON         NOT NULL,
            reportes      INT          NOT NULL DEFAULT 0,
            absents       INT          NOT NULL DEFAULT 0,
            created_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
            annulee_at    TIMESTAMP    NULL DEFAULT NULL,
            KEY idx_migr_user (user_id, created_at),
            CONSTRAINT fk_migr_user FOREIGN KEY (user_id)
                REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    } },

    { version: 21, name: 'jetons de notification par appareil (audit P2.5)', apply: async () => {
        // Un jeton FCM appartient à un APPAREIL, pas à un compte : le même
        // utilisateur sur deux téléphones a deux jetons, et révoquer un
        // téléphone perdu doit faire taire celui-là seulement.
        //
        // La clé étrangère vers `devices` avec ON DELETE CASCADE fait ce
        // travail toute seule. Sans elle, un appareil retiré continuerait de
        // recevoir les nouveaux chapitres de la bibliothèque de son ancien
        // propriétaire — ce qui n'est pas un défaut de confort.
        //
        // Le jeton est UNIQUE : Google le réattribue quand un appareil est
        // réinstallé, et deux lignes pour un même jeton enverraient chaque
        // notification en double.
        await run(`CREATE TABLE IF NOT EXISTS device_push_tokens (
            id          INT AUTO_INCREMENT PRIMARY KEY,
            device_id   CHAR(36)     NOT NULL,
            user_id     INT          NOT NULL,
            token       VARCHAR(512) NOT NULL,
            plateforme  VARCHAR(16)  NOT NULL DEFAULT 'android',
            created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
            last_seen_at TIMESTAMP   NULL DEFAULT NULL,
            -- 512 caractères dépassent la limite d'index de MySQL en utf8mb4
            -- (767 octets) : on indexe un préfixe, largement discriminant pour
            -- un jeton opaque, et l'unicité est portée par ce préfixe.
            UNIQUE KEY uniq_token (token(190)),
            KEY idx_push_device (device_id),
            KEY idx_push_user (user_id),
            CONSTRAINT fk_dpt_device FOREIGN KEY (device_id)
                REFERENCES devices(id) ON DELETE CASCADE,
            -- fk_dpt_* et non fk_push_* : dans MySQL, un nom de contrainte est
            -- unique dans TOUTE la base, pas dans la table. fk_push_user
            -- appartient deja a push_subscriptions — la collision a fait
            -- echouer cette creation, et l'erreur figurait dans la liste des
            -- ignorables (voir run() ci-dessus, corrige du meme coup).
            CONSTRAINT fk_dpt_user FOREIGN KEY (user_id)
                REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    } },
    { version: 22, name: 'favoris : non-lus exacts, dernière parution, dernière vérification', apply: async () => {
        // Le nombre de non-lus était ESTIMÉ côté client (« dernier chapitre
        // connu − chapitres lus ») : faux dès qu'une série saute des numéros,
        // compte des demi-chapitres ou change de source — une bibliothèque de
        // 490 séries affichait 65 740 chapitres non lus. Le scan de mises à
        // jour connaît le vrai chiffre : on le garde ici, avec la date de la
        // dernière parution (tri « activité ») et celle de la vérification.
        if (!(await columnExists('favorites', 'unread_count'))) {
            await run('ALTER TABLE favorites ADD COLUMN unread_count INT DEFAULT NULL');
        }
        if (!(await columnExists('favorites', 'latest_at'))) {
            await run('ALTER TABLE favorites ADD COLUMN latest_at DATETIME DEFAULT NULL');
        }
        if (!(await columnExists('favorites', 'checked_at'))) {
            await run('ALTER TABLE favorites ADD COLUMN checked_at DATETIME DEFAULT NULL');
        }
    } },
    { version: 23, name: 'journal : type d’entrée (note, citation, réflexion) et entrées épinglées', apply: async () => {
        if (!(await columnExists('reading_notes', 'kind'))) {
            await run("ALTER TABLE reading_notes ADD COLUMN kind VARCHAR(16) NOT NULL DEFAULT 'note'");
        }
        if (!(await columnExists('reading_notes', 'pinned'))) {
            await run('ALTER TABLE reading_notes ADD COLUMN pinned TINYINT(1) NOT NULL DEFAULT 0');
        }
    } },

    // Le lecteur MESURE deja le temps de lecture, par tranches de 30 s, et
    // l'envoie a `POST /me/temps-lecture`. Cette route n'existait pas : les
    // mesures partaient en 404, avalees par un `.catch(() => {})`, pendant
    // que le profil affichait `chapitres_lus x 8` presente comme un fait.
    //
    // Grain au JOUR, et non par evenement : c'est ce qu'on affiche (un total,
    // une carte de chaleur), et une ligne par tranche de 30 s ferait des
    // milliers d'enregistrements pour la meme information.
    { version: 24, name: 'temps de lecture reellement mesure (jour par jour)', apply: async () => {
        await run(`CREATE TABLE IF NOT EXISTS reading_time (
            user_id INT NOT NULL,
            day DATE NOT NULL,
            seconds INT UNSIGNED NOT NULL DEFAULT 0,
            PRIMARY KEY (user_id, day),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            INDEX idx_user_day (user_id, day)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    } },

    // Un signet ne retenait qu'une position. Ce qu'on veut retrouver, c'est
    // souvent POURQUOI on l'a posé (« la révélation », « la case à montrer ») :
    // une phrase, à côté de la position.
    { version: 25, name: 'signets : une note (une phrase) en plus de la position', apply: async () => {
        if (!(await columnExists('bookmarks', 'note'))) {
            await run('ALTER TABLE bookmarks ADD COLUMN note VARCHAR(500) DEFAULT NULL');
        }
    } },

    // La progression est UNE ligne par série : la plus récente, tous
    // appareils confondus (AMEL-29). Juste pour « reprendre », mais muet sur
    // la question qu'on se pose en changeant d'appareil : où en était l'AUTRE ?
    // Une ligne par appareil, en plus — la ligne commune ne change pas.
    { version: 26, name: 'progression par appareil (reprendre là où l’autre appareil s’est arrêté)', apply: async () => {
        await run(`CREATE TABLE IF NOT EXISTS progress_devices (
            user_id        INT NOT NULL,
            manga_id       VARCHAR(191) NOT NULL,
            appareil_id    VARCHAR(64)  NOT NULL,
            appareil_nom   VARCHAR(80)  DEFAULT NULL,
            chapter_id     VARCHAR(191) DEFAULT NULL,
            chapter_number DECIMAL(10,2) DEFAULT NULL,
            page           INT DEFAULT 1,
            total_pages    INT DEFAULT NULL,
            source         VARCHAR(64)  DEFAULT NULL,
            updated_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (user_id, manga_id, appareil_id),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    } },

    // Le rythme de parution d'une série (hebdomadaire, mensuel, irrégulier, à
    // l'arrêt), calculé par le scan sur les dates des derniers chapitres.
    { version: 27, name: 'favoris : rythme de parution', apply: async () => {
        if (!(await columnExists('favorites', 'rythme'))) {
            await run('ALTER TABLE favorites ADD COLUMN rythme VARCHAR(16) DEFAULT NULL');
        }
        if (!(await columnExists('favorites', 'rythme_jours'))) {
            await run('ALTER TABLE favorites ADD COLUMN rythme_jours SMALLINT DEFAULT NULL');
        }
    } },

    // ── La corbeille de la bibliothèque (audit DAT-01 / DAT-02) ──
    // Le 9 novembre, 993 retraits en deux minutes ont vidé une bibliothèque de
    // 495 séries : le serveur n'avait aucune raison de refuser, aucun retour
    // arrière, et rien pour dire d'où venait la demande. Chaque retrait passe
    // désormais par une corbeille de 30 jours (la ligne ENTIÈRE, en JSON : une
    // colonne ajoutée plus tard y sera conservée sans nouvelle migration), et
    // chaque événement note son origine.
    { version: 28, name: 'favoris : corbeille de 30 jours et origine des événements', apply: async () => {
        await run(`CREATE TABLE IF NOT EXISTS favorites_corbeille (
            id          BIGINT AUTO_INCREMENT PRIMARY KEY,
            user_id     INT NOT NULL,
            manga_id    VARCHAR(191) NOT NULL,
            donnees     LONGTEXT NOT NULL,
            lot         CHAR(36) NOT NULL,
            origine     VARCHAR(96) DEFAULT NULL,
            supprime_le TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_corbeille_user (user_id, supprime_le),
            INDEX idx_corbeille_lot (user_id, lot),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
        if (!(await columnExists('events', 'origine'))) {
            await run('ALTER TABLE events ADD COLUMN origine VARCHAR(96) DEFAULT NULL');
        }
    } },
    { version: 29, name: 'réalignement sur une installation neuve (audit DAT-18)', apply: async () => {
        // Une base ancienne différait d'une installation neuve : l'index
        // `favorites (user_id, status)` de schema.sql n'y avait jamais été
        // posé (les filtres par statut de la bibliothèque balayaient tout).
        if (await tableExists('favorites') && !(await indexExiste('favorites', 'idx_status'))) {
            await run('ALTER TABLE favorites ADD INDEX idx_status (user_id, status)');
        }
        // Et une table `spotify_accounts` subsistait, avec des colonnes de
        // jetons, alors que plus aucun code ne la lit ni ne l'écrit. Elle
        // n'est supprimée que VIDE : des données inattendues ne se perdent
        // jamais sur une migration.
        if (await tableExists('spotify_accounts')) {
            const [[r]] = await pool.query('SELECT COUNT(*) AS n FROM spotify_accounts');
            if (r.n === 0) await run('DROP TABLE spotify_accounts');
            else console.warn(`[migrate] spotify_accounts conservée : ${r.n} ligne(s) — à examiner avant suppression`);
        }
    } },
    // FEA-21 : des étiquettes qui se cumulent (« à relire », « prêté »), à
    // côté de la catégorie qui, elle, range. Tableau JSON en texte.
    { version: 30, name: 'favoris : étiquettes personnelles', apply: async () => {
        if (!(await columnExists('favorites', 'etiquettes'))) {
            await run('ALTER TABLE favorites ADD COLUMN etiquettes VARCHAR(512) DEFAULT NULL');
        }
    } },
    { version: 31, name: 'opds_access — jeton des liseuses (FEA-28)', apply: async () => {
        // Une liseuse (KOReader, Moon+…) garde ses identifiants OPDS en clair :
        // on lui confie un jeton à part, jamais le mot de passe du compte. Un
        // par compte ; seule son empreinte SHA-256 est stockée, et l'unicité
        // de l'empreinte sert d'index à l'authentification.
        await run(`CREATE TABLE IF NOT EXISTS opds_access (
            user_id      INT NOT NULL PRIMARY KEY,
            token_hash   CHAR(64) NOT NULL,
            created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            last_used_at TIMESTAMP NULL DEFAULT NULL,
            UNIQUE KEY uq_opds_token (token_hash),
            CONSTRAINT fk_opds_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB`);
    } },
    // BIB-07/08 : titre, auteur, résumé, genres et couverture choisis par
    // l'utilisateur, posés par-dessus la fiche de la source. MEDIUMTEXT : une
    // image importée y tient, réduite par le navigateur.
    { version: 32, name: 'favoris : fiche personnelle', apply: async () => {
        if (!(await columnExists('favorites', 'perso'))) {
            await run('ALTER TABLE favorites ADD COLUMN perso MEDIUMTEXT DEFAULT NULL');
        }
    } },
    // MAJ-02/03 : heures calmes (« 22-7 »), heure du résumé quotidien, fuseau
    // du compte (un serveur hébergé vit en UTC), et l'heure d'arrivée d'une
    // notification différée.
    { version: 33, name: 'notifications : heures calmes et résumé', apply: async () => {
        for (const [c, type] of [['notif_calme', 'VARCHAR(5)'], ['notif_resume', 'TINYINT'], ['notif_fuseau', 'VARCHAR(64)']]) {
            if (!(await columnExists('users', c))) await run(`ALTER TABLE users ADD COLUMN ${c} ${type} DEFAULT NULL`);
        }
        if (!(await columnExists('notifications', 'differee_au'))) {
            await run('ALTER TABLE notifications ADD COLUMN differee_au DATETIME DEFAULT NULL, ADD INDEX idx_notif_differee (differee_au)');
        }
    } },
    // MAJ-04 : { "Catégorie": heures } — absente, la catégorie suit le compte ; 0 = jamais.
    { version: 34, name: 'comptes : fréquence par catégorie', apply: async () => {
        if (!(await columnExists('users', 'notif_categories'))) await run('ALTER TABLE users ADD COLUMN notif_categories TEXT DEFAULT NULL');
    } },
    // INT-03 : jetons d'API personnels — portée, échéance, révocables à l'unité.
    // Seule l'empreinte est stockée ; l'unicité de l'empreinte sert d'index.
    { version: 35, name: 'api_tokens — jetons d’API personnels (INT-03)', apply: async () => {
        await run(`CREATE TABLE IF NOT EXISTS api_tokens (
            id           INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
            user_id      INT NOT NULL,
            nom          VARCHAR(80) NOT NULL,
            token_hash   CHAR(64) NOT NULL,
            portee       VARCHAR(16) NOT NULL DEFAULT 'lecture',
            expires_at   DATETIME NULL DEFAULT NULL,
            created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            last_used_at TIMESTAMP NULL DEFAULT NULL,
            UNIQUE KEY uq_api_token (token_hash),
            KEY idx_api_tokens_user (user_id),
            CONSTRAINT fk_api_tokens_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB`);
    } },
    // SRC-06 : santé des sources, par heure (entier : ms / 3 600 000), 30 jours.
    { version: 36, name: 'source_sante_heures — historique de santé des sources (SRC-06)', apply: async () => {
        await run(`CREATE TABLE IF NOT EXISTS source_sante_heures (
            source  VARCHAR(64) NOT NULL,
            heure   INT NOT NULL,
            oks     INT NOT NULL DEFAULT 0,
            fails   INT NOT NULL DEFAULT 0,
            vides   INT NOT NULL DEFAULT 0,
            erreur  VARCHAR(200) NULL DEFAULT NULL,
            PRIMARY KEY (source, heure),
            KEY idx_sante_heure (heure)
        ) ENGINE=InnoDB`);
    } },
    // SUI-02 : comptes des services de suivi (jetons chiffrés, propres à ce
    // hub) et liens série Inko ↔ fiche du service (données du compte).
    { version: 37, name: 'suivi_comptes et suivi_liens — services de suivi (SUI-02)', apply: async () => {
        await run(`CREATE TABLE IF NOT EXISTS suivi_comptes (
            user_id     INT NOT NULL,
            service     VARCHAR(32) NOT NULL,
            jetons      TEXT NOT NULL,
            compte_id   VARCHAR(64) NOT NULL DEFAULT '',
            compte_nom  VARCHAR(120) NOT NULL DEFAULT '',
            etat        VARCHAR(16) NOT NULL DEFAULT 'ok',
            created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (user_id, service),
            CONSTRAINT fk_suivi_comptes_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB`);
        await run(`CREATE TABLE IF NOT EXISTS suivi_liens (
            user_id       INT NOT NULL,
            service       VARCHAR(32) NOT NULL,
            manga_id      VARCHAR(191) NOT NULL,
            source        VARCHAR(64) NOT NULL DEFAULT '',
            distant_id    VARCHAR(64) NOT NULL,
            distant_titre VARCHAR(255) NOT NULL DEFAULT '',
            created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (user_id, service, manga_id, source),
            CONSTRAINT fk_suivi_liens_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB`);
    } },
    { version: 38, name: 'local_imports.meta — série, numéro, auteurs et genres lus dans le fichier (FMT-03)', apply: async () => {
        if (!(await columnExists('local_imports', 'meta'))) {
            await run('ALTER TABLE local_imports ADD COLUMN meta TEXT DEFAULT NULL');
        }
    } },
    // CPT-11 : profil enfant. Une ligne = un compte limité ; pas de ligne,
    // aucune limite. Le code pour quitter le profil est haché comme un mot de passe.
    { version: 39, name: 'controle_parental — profils enfants (CPT-11)', apply: async () => {
        await run(`CREATE TABLE IF NOT EXISTS controle_parental (
            user_id        INT NOT NULL PRIMARY KEY,
            classification VARCHAR(8) NOT NULL DEFAULT 'enfant',
            sources        TEXT DEFAULT NULL,
            plage          VARCHAR(5) DEFAULT NULL,
            fuseau         VARCHAR(64) DEFAULT NULL,
            code_hash      VARCHAR(100) NOT NULL,
            regle_par      INT DEFAULT NULL,
            updated_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            CONSTRAINT fk_controle_parental_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB`);
    } },
    // FMT-02 : dossiers surveillés. Leurs fichiers entrent dans local_imports
    // sans copie : `dossier_id` et `chemin` (relatif au dossier) remplacent
    // `filename`, `mtime` dit si le fichier a changé depuis le dernier passage.
    { version: 40, name: 'dossiers_surveilles — dossiers du hub indexés sans copie (FMT-02)', apply: async () => {
        await run(`CREATE TABLE IF NOT EXISTS dossiers_surveilles (
            id              INT AUTO_INCREMENT PRIMARY KEY,
            user_id         INT NOT NULL,
            chemin          VARCHAR(1024) NOT NULL,
            nb_fichiers     INT NOT NULL DEFAULT 0,
            nb_non_lus      INT NOT NULL DEFAULT 0,
            erreur          VARCHAR(255) DEFAULT NULL,
            dernier_passage TIMESTAMP NULL DEFAULT NULL,
            created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT fk_dossiers_surveilles_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB`);
        if (!(await columnExists('local_imports', 'dossier_id'))) {
            await run('ALTER TABLE local_imports ADD COLUMN dossier_id INT DEFAULT NULL, ADD COLUMN chemin VARCHAR(1024) DEFAULT NULL, ADD COLUMN mtime BIGINT DEFAULT NULL, ADD INDEX idx_local_dossier (dossier_id)');
        }
    } },
    // INT-02 : synchronisation KOReader. Le jeton des liseuses (opds_access)
    // sert de mot de passe ; KOReader n'en envoie que le MD5, dont on garde
    // l'empreinte. Les positions reçues sont gardées par document (empreinte
    // KOReader du fichier), et chaque fichier importé reçoit la sienne.
    { version: 41, name: 'koreader — synchronisation de la progression avec KOReader (INT-02)', apply: async () => {
        if (!(await columnExists('opds_access', 'kosync_hash'))) await run('ALTER TABLE opds_access ADD COLUMN kosync_hash CHAR(64) DEFAULT NULL, ADD INDEX idx_opds_kosync (kosync_hash)');
        if (!(await columnExists('local_imports', 'koreader_md5'))) await run('ALTER TABLE local_imports ADD COLUMN koreader_md5 CHAR(32) DEFAULT NULL, ADD INDEX idx_local_koreader (user_id, koreader_md5)');
        await run(`CREATE TABLE IF NOT EXISTS koreader_progress (
            user_id     INT NOT NULL,
            document    VARCHAR(64) NOT NULL,
            progress    VARCHAR(512) NOT NULL DEFAULT '',
            percentage  DOUBLE NOT NULL DEFAULT 0,
            device      VARCHAR(100) NOT NULL DEFAULT '',
            device_id   VARCHAR(100) NOT NULL DEFAULT '',
            updated_at  BIGINT NOT NULL,
            PRIMARY KEY (user_id, document),
            CONSTRAINT fk_koreader_progress_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB`);
    } },
    // MAJ-06 : flux RSS des nouveautés et agenda ICS des sorties, lus par un
    // lecteur de flux ou un agenda qui ne sait pas s'authentifier. L'adresse
    // porte un jeton à part, gardé en empreinte, révocable seul.
    { version: 42, name: 'flux_prives — flux RSS et agenda ICS à jeton (MAJ-06)', apply: async () => {
        await run(`CREATE TABLE IF NOT EXISTS flux_prives (
            user_id      INT NOT NULL PRIMARY KEY,
            token_hash   CHAR(64) NOT NULL,
            created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            last_used_at TIMESTAMP NULL DEFAULT NULL,
            UNIQUE KEY uq_flux_token (token_hash),
            CONSTRAINT fk_flux_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB`);
    } },
    // BIB-20 : archiver une série au lieu de la retirer. Elle sort des vues et
    // des vérifications, mais garde sa progression, ses notes et ses lectures.
    { version: 43, name: 'favoris : archivage (BIB-20)', apply: async () => {
        if (!(await columnExists('favorites', 'archived_at'))) {
            await run('ALTER TABLE favorites ADD COLUMN archived_at DATETIME DEFAULT NULL');
        }
    } },
    { version: 44, name: 'notifications : archivage (MAJ-07)', apply: async () => {
        if (!(await columnExists('notifications', 'archivee_au'))) {
            await run('ALTER TABLE notifications ADD COLUMN archivee_au DATETIME DEFAULT NULL');
        }
    } },
    { version: 45, name: 'connexions_journal — journal des connexions (CPT-16)', apply: async () => {
        await run(`CREATE TABLE IF NOT EXISTS connexions_journal (
            id         BIGINT AUTO_INCREMENT PRIMARY KEY,
            user_id    INT NOT NULL,
            methode    VARCHAR(16) NOT NULL,
            reussie    TINYINT(1) NOT NULL DEFAULT 1,
            user_agent VARCHAR(255) DEFAULT NULL,
            ip         VARCHAR(45)  DEFAULT NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            KEY idx_connexions_user (user_id, id),
            CONSTRAINT connexions_journal_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    } },
    { version: 46, name: 'dates_lecture — début, fin et relectures d’une série (FIC-14)', apply: async () => {
        await run(`CREATE TABLE IF NOT EXISTS dates_lecture (
            user_id    INT NOT NULL,
            manga_id   VARCHAR(191) NOT NULL,
            debut      DATE DEFAULT NULL,
            fin        DATE DEFAULT NULL,
            relectures SMALLINT UNSIGNED NOT NULL DEFAULT 0,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (user_id, manga_id),
            CONSTRAINT dates_lecture_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    } },
    { version: 47, name: 'invitations — créer un compte par lien à usage unique (CPT-05)', apply: async () => {
        await run(`CREATE TABLE IF NOT EXISTS invitations (
            id           INT AUTO_INCREMENT PRIMARY KEY,
            empreinte    CHAR(64) NOT NULL,
            cree_par     INT NOT NULL,
            note         VARCHAR(80) DEFAULT NULL,
            cree_le      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            expire_le    DATETIME NOT NULL,
            utilisee_le  DATETIME DEFAULT NULL,
            utilisee_par INT DEFAULT NULL,
            UNIQUE KEY uq_invitations_empreinte (empreinte),
            CONSTRAINT invitations_cree_par_fk FOREIGN KEY (cree_par) REFERENCES users (id) ON DELETE CASCADE,
            CONSTRAINT invitations_utilisee_par_fk FOREIGN KEY (utilisee_par) REFERENCES users (id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    } },
    { version: 48, name: 'listes_suivies et reports.list_id — suivre ou signaler une liste publique (PAGE-18)', apply: async () => {
        await run(`CREATE TABLE IF NOT EXISTS listes_suivies (
            user_id   INT NOT NULL,
            list_id   INT NOT NULL,
            suivie_le TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (user_id, list_id),
            INDEX idx_listes_suivies_liste (list_id),
            CONSTRAINT listes_suivies_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
            CONSTRAINT listes_suivies_list_fk FOREIGN KEY (list_id) REFERENCES lists (id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
        if (!(await columnExists('reports', 'list_id'))) {
            await run('ALTER TABLE reports ADD COLUMN list_id INT DEFAULT NULL');
            await run('ALTER TABLE reports ADD CONSTRAINT fk_report_list FOREIGN KEY (list_id) REFERENCES lists(id) ON DELETE CASCADE');
        }
    } },
    { version: 49, name: 'favorites.rappel_le et rappel_chapitres — rappels par série (BIB-21)', apply: async () => {
        if (!(await columnExists('favorites', 'rappel_le'))) {
            await run('ALTER TABLE favorites ADD COLUMN rappel_le DATETIME DEFAULT NULL');
        }
        if (!(await columnExists('favorites', 'rappel_chapitres'))) {
            await run('ALTER TABLE favorites ADD COLUMN rappel_chapitres SMALLINT DEFAULT NULL');
        }
    } },
    { version: 50, name: 'users.photo, photo_type et photo_v — photo de profil importée (CPT-14)', apply: async () => {
        if (!(await columnExists('users', 'photo'))) await run('ALTER TABLE users ADD COLUMN photo MEDIUMBLOB DEFAULT NULL');
        if (!(await columnExists('users', 'photo_type'))) await run('ALTER TABLE users ADD COLUMN photo_type VARCHAR(16) DEFAULT NULL');
        if (!(await columnExists('users', 'photo_v'))) await run('ALTER TABLE users ADD COLUMN photo_v VARCHAR(16) DEFAULT NULL');
    } },
    // STA-03 : le temps de lecture était compté par JOUR seulement. Le même
    // compteur, rangé aussi par série : de là, le temps par source, par
    // auteur et par genre. Un total par série (pas une ligne par tranche).
    { version: 51, name: 'reading_time_series — temps de lecture par série (STA-03)', apply: async () => {
        await run(`CREATE TABLE IF NOT EXISTS reading_time_series (
            user_id  INT NOT NULL,
            source   VARCHAR(64)  NOT NULL DEFAULT '',
            manga_id VARCHAR(191) NOT NULL,
            seconds  INT UNSIGNED NOT NULL DEFAULT 0,
            last_day DATE DEFAULT NULL,
            PRIMARY KEY (user_id, source, manga_id),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);   // même interclassement que favorites : la jointure en dépend
    } },
    // CPT-12 : double authentification. Le secret est chiffré (lib/crypto.js),
    // les codes de secours rangés par empreinte.
    { version: 52, name: 'users.totp_* — double authentification et codes de secours (CPT-12)', apply: async () => {
        if (!(await columnExists('users', 'totp_secret'))) await run('ALTER TABLE users ADD COLUMN totp_secret VARCHAR(255) DEFAULT NULL');
        if (!(await columnExists('users', 'totp_actif'))) await run('ALTER TABLE users ADD COLUMN totp_actif TINYINT(1) NOT NULL DEFAULT 0');
        if (!(await columnExists('users', 'totp_pas'))) await run('ALTER TABLE users ADD COLUMN totp_pas BIGINT DEFAULT NULL');
        if (!(await columnExists('users', 'totp_secours'))) await run('ALTER TABLE users ADD COLUMN totp_secours TEXT DEFAULT NULL');
    } },
    { version: 53, name: 'reading_notes.image — une image jointe à la note (STA-08)', apply: async () => {
        if (!(await columnExists('reading_notes', 'image'))) await run('ALTER TABLE reading_notes ADD COLUMN image MEDIUMTEXT DEFAULT NULL');
    } },
    { version: 54, name: 'favorites.saga et saga_rang — sagas et ordre de lecture (BIB-15)', apply: async () => {
        // Le nom suffit à relier les séries : une saga n'a rien d'autre à elle.
        if (!(await columnExists('favorites', 'saga'))) await run('ALTER TABLE favorites ADD COLUMN saga VARCHAR(160) DEFAULT NULL');
        if (!(await columnExists('favorites', 'saga_rang'))) await run('ALTER TABLE favorites ADD COLUMN saga_rang SMALLINT UNSIGNED DEFAULT NULL');
    } },
    { version: 55, name: 'collection_papier et tomes — les volumes qu’on possède en vrai (BIB-17)', apply: async () => {
        await run(`CREATE TABLE IF NOT EXISTS collection_papier (
            user_id    INT NOT NULL,
            manga_id   VARCHAR(191) NOT NULL,
            source     VARCHAR(64) DEFAULT NULL,
            title      VARCHAR(255) DEFAULT NULL,
            cover      TEXT DEFAULT NULL,
            total      SMALLINT UNSIGNED DEFAULT NULL,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (user_id, manga_id),
            CONSTRAINT collection_papier_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
        await run(`CREATE TABLE IF NOT EXISTS tomes (
            user_id    INT NOT NULL,
            manga_id   VARCHAR(191) NOT NULL,
            numero     SMALLINT UNSIGNED NOT NULL,
            prix       DECIMAL(8,2) DEFAULT NULL,
            prete_a    VARCHAR(80) DEFAULT NULL,
            prete_le   DATE DEFAULT NULL,
            isbn       CHAR(13) DEFAULT NULL,
            achete_le  DATE DEFAULT NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (user_id, manga_id, numero),
            CONSTRAINT tomes_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    } },
    { version: 56, name: 'notif_canaux — recevoir ses notifications ailleurs (MAJ-05)', apply: async () => {
        await run(`CREATE TABLE IF NOT EXISTS notif_canaux (
            id         INT AUTO_INCREMENT PRIMARY KEY,
            user_id    INT NOT NULL,
            type       VARCHAR(16) NOT NULL,
            reglage    TEXT NOT NULL,
            actif      TINYINT(1) NOT NULL DEFAULT 1,
            erreur     VARCHAR(255) DEFAULT NULL,
            envoye_at  TIMESTAMP NULL DEFAULT NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            KEY notif_canaux_user (user_id),
            CONSTRAINT notif_canaux_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    } },
    { version: 57, name: 'favorites.liees — la même série sur plusieurs sources (BIB-09)', apply: async () => {
        if (!(await columnExists('favorites', 'liees'))) await run('ALTER TABLE favorites ADD COLUMN liees TEXT DEFAULT NULL');
    } },
    { version: 58, name: 'reading_notes.couleur — la couleur d’un passage surligné (ROM-01)', apply: async () => {
        if (!(await columnExists('reading_notes', 'couleur'))) await run('ALTER TABLE reading_notes ADD COLUMN couleur VARCHAR(8) DEFAULT NULL');
    } },
    // SUI-06 : une ligne par série et par service. `champs` dit quoi relire au
    // moment d'envoyer ; `marque` change à chaque demande, pour ne pas classer
    // « fait » un envoi dépassé par un chapitre lu entre-temps.
    { version: 59, name: 'suivi_envois — file d’envoi vers les services de suivi (SUI-06)', apply: async () => {
        if (!(await columnExists('suivi_comptes', 'auto'))) await run('ALTER TABLE suivi_comptes ADD COLUMN auto TINYINT(1) NOT NULL DEFAULT 1');
        await run(`CREATE TABLE IF NOT EXISTS suivi_envois (
            id          INT AUTO_INCREMENT PRIMARY KEY,
            user_id     INT NOT NULL,
            service     VARCHAR(32) NOT NULL,
            manga_id    VARCHAR(191) NOT NULL,
            source      VARCHAR(64) NOT NULL DEFAULT '',
            distant_id  VARCHAR(64) NOT NULL,
            champs      SET('statut', 'chapitre', 'note') NOT NULL DEFAULT '',
            force_envoi TINYINT(1) NOT NULL DEFAULT 0,
            etat        VARCHAR(8) NOT NULL DEFAULT 'attente',
            essais      INT NOT NULL DEFAULT 0,
            marque      INT NOT NULL DEFAULT 0,
            erreur      VARCHAR(255) DEFAULT NULL,
            envoye      TEXT DEFAULT NULL,
            prochain    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            modifie_le  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_suivi_envois (user_id, service, manga_id, source),
            KEY idx_suivi_envois_du (etat, prochain),
            CONSTRAINT fk_suivi_envois_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB`);
    } },
    { version: 60, name: 'liste_membres et list_items.ajoute_par — listes à plusieurs mains (SOC-05)', apply: async () => {
        await run(`CREATE TABLE IF NOT EXISTS liste_membres (
            list_id INT NOT NULL,
            user_id INT NOT NULL,
            ecrire  TINYINT(1) NOT NULL DEFAULT 0,
            depuis  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (list_id, user_id),
            KEY idx_liste_membres_user (user_id),
            CONSTRAINT fk_liste_membres_liste FOREIGN KEY (list_id) REFERENCES lists(id) ON DELETE CASCADE,
            CONSTRAINT fk_liste_membres_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB`);
        if (!(await columnExists('list_items', 'ajoute_par'))) {
            await run('ALTER TABLE list_items ADD COLUMN ajoute_par INT DEFAULT NULL');
            await run('ALTER TABLE list_items ADD CONSTRAINT fk_list_items_ajoute_par FOREIGN KEY (ajoute_par) REFERENCES users(id) ON DELETE SET NULL');
        }
    } },
    { version: 61, name: 'reactions_planches — réagir à une planche ou à un chapitre (SOC-07)', apply: async () => {
        await run(`CREATE TABLE IF NOT EXISTS reactions_planches (
            user_id        INT NOT NULL,
            source         VARCHAR(64)  NOT NULL DEFAULT '',
            chapter_id     VARCHAR(191) NOT NULL,
            page           INT NOT NULL DEFAULT 0,
            manga_id       VARCHAR(191) NOT NULL,
            chapter_number DECIMAL(10,2) DEFAULT NULL,
            reaction       VARCHAR(16)  NOT NULL,
            cree_le        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (user_id, source, chapter_id, page),
            KEY idx_reactions_chapitre (chapter_id, source),
            CONSTRAINT fk_reactions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB`);
    } },
    // La casse et les accents distinguent deux mots : la comparaison est exacte.
    { version: 62, name: 'mots_rencontres — mots gardés en lisant, à revoir (STA-10)', apply: async () => {
        await run(`CREATE TABLE IF NOT EXISTS mots_rencontres (
            user_id        INT NOT NULL,
            langue         VARCHAR(8) NOT NULL DEFAULT 'fr',
            mot            VARCHAR(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
            definition     TEXT DEFAULT NULL,
            phrase         VARCHAR(400) DEFAULT NULL,
            source         VARCHAR(64)  DEFAULT NULL,
            manga_id       VARCHAR(191) DEFAULT NULL,
            titre          VARCHAR(255) DEFAULT NULL,
            chapter_id     VARCHAR(191) DEFAULT NULL,
            chapter_number DECIMAL(10,2) DEFAULT NULL,
            etape          TINYINT UNSIGNED NOT NULL DEFAULT 0,
            du             DATE NOT NULL,
            vus            INT NOT NULL DEFAULT 0,
            cree_le        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (user_id, langue, mot),
            KEY idx_mots_du (user_id, du),
            CONSTRAINT fk_mots_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB`);
    } },
    // STA-07 : une ligne par destination du journal. `curseur` : ce qui est déjà parti.
    { version: 63, name: 'journal_destinations — le journal vers un dossier ou Readwise (STA-07)', apply: async () => {
        await run(`CREATE TABLE IF NOT EXISTS journal_destinations (
            user_id    INT NOT NULL,
            type       VARCHAR(16) NOT NULL,
            reglage    TEXT NOT NULL,
            curseur    TIMESTAMP NULL DEFAULT NULL,
            notes      INT NOT NULL DEFAULT 0,
            erreur     VARCHAR(255) DEFAULT NULL,
            envoye_at  TIMESTAMP NULL DEFAULT NULL,
            PRIMARY KEY (user_id, type),
            CONSTRAINT fk_journal_dest_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    } },
    // INT-01 : lire une série depuis une liseuse fait avancer la progression, sauf refus.
    { version: 64, name: 'opds_access : la liseuse fait avancer la lecture (INT-01)', apply: async () => {
        if (!(await columnExists('opds_access', 'progression'))) {
            await run('ALTER TABLE opds_access ADD COLUMN progression TINYINT(1) NOT NULL DEFAULT 1');
        }
    } },
    { version: 65, name: 'cles_acces — se connecter sans mot de passe (CPT-13)', apply: async () => {
        // L'identifiant peut atteindre 1 023 octets selon la norme ; en pratique
        // 16 à 64. 255 caractères de base64url en tiennent 191.
        await run(`CREATE TABLE IF NOT EXISTS cles_acces (
            id            VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL PRIMARY KEY,
            user_id       INT NOT NULL,
            nom           VARCHAR(80)  NOT NULL,
            domaine       VARCHAR(253) NOT NULL,
            cle_publique  TEXT NOT NULL,
            algorithme    INT NOT NULL,
            compteur      BIGINT NOT NULL DEFAULT 0,
            synchronisee  TINYINT(1) NOT NULL DEFAULT 0,
            transports    VARCHAR(120) DEFAULT NULL,
            utilisee_le   TIMESTAMP NULL DEFAULT NULL,
            created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            KEY idx_cles_acces_user (user_id),
            CONSTRAINT cles_acces_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    } },
    { version: 66, name: 'identites_oidc — se connecter avec le fournisseur d’identité du foyer (CPT-17)', apply: async () => {
        // Chez un fournisseur, seul `sub` désigne quelqu'un pour toujours :
        // l'adresse et le nom changent. Il distingue les majuscules.
        await run(`CREATE TABLE IF NOT EXISTS identites_oidc (
            emetteur      VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
            sujet         VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
            user_id       INT NOT NULL,
            email         VARCHAR(255) DEFAULT NULL,
            utilisee_le   TIMESTAMP NULL DEFAULT NULL,
            created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (emetteur, sujet),
            KEY idx_identites_oidc_user (user_id),
            CONSTRAINT identites_oidc_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    } },
    { version: 67, name: 'chapitres_du_jour — la limite de téléchargements d’un compte (CPT-15)', apply: async () => {
        // Une ligne par chapitre et par jour, effacée le lendemain : une
        // empreinte suffit à ne pas compter deux fois la même reprise.
        await run(`CREATE TABLE IF NOT EXISTS chapitres_du_jour (
            user_id    INT NOT NULL,
            jour       DATE NOT NULL,
            empreinte  CHAR(40) CHARACTER SET ascii NOT NULL,
            PRIMARY KEY (user_id, jour, empreinte),
            CONSTRAINT chapitres_du_jour_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    } },
    { version: 68, name: 'clubs, club_membres, club_etapes, club_messages — lire à plusieurs au même rythme (SOC-09)', apply: async () => {
        await run(`CREATE TABLE IF NOT EXISTS clubs (
            id        INT AUTO_INCREMENT PRIMARY KEY,
            nom       VARCHAR(80)  DEFAULT NULL,
            manga_id  VARCHAR(191) NOT NULL,
            source    VARCHAR(64)  DEFAULT NULL,
            titre     VARCHAR(255) NOT NULL,
            cover     TEXT         DEFAULT NULL,
            cree_le   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB`);
        // L'ordre des arrivées désigne qui organise : le plus ancien membre.
        await run(`CREATE TABLE IF NOT EXISTS club_membres (
            id        INT AUTO_INCREMENT PRIMARY KEY,
            club_id   INT NOT NULL,
            user_id   INT NOT NULL,
            accepte   TINYINT(1) NOT NULL DEFAULT 0,
            position  DECIMAL(10,2) DEFAULT NULL,
            UNIQUE KEY uq_club_membres (club_id, user_id),
            KEY idx_club_membres_user (user_id),
            CONSTRAINT fk_club_membres_club FOREIGN KEY (club_id) REFERENCES clubs(id) ON DELETE CASCADE,
            CONSTRAINT fk_club_membres_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB`);
        await run(`CREATE TABLE IF NOT EXISTS club_etapes (
            club_id   INT NOT NULL,
            du        DECIMAL(10,2) NOT NULL,
            au        DECIMAL(10,2) NOT NULL,
            nom       VARCHAR(80) DEFAULT NULL,
            pour      DATE DEFAULT NULL,
            finie_le  TIMESTAMP NULL DEFAULT NULL,
            PRIMARY KEY (club_id, du),
            CONSTRAINT fk_club_etapes_club FOREIGN KEY (club_id) REFERENCES clubs(id) ON DELETE CASCADE
        ) ENGINE=InnoDB`);
        // `chapitre` : celui où finissait l'étape quand on a écrit. Un nouveau découpage garde les messages à leur place.
        await run(`CREATE TABLE IF NOT EXISTS club_messages (
            id        INT AUTO_INCREMENT PRIMARY KEY,
            club_id   INT NOT NULL,
            user_id   INT NOT NULL,
            chapitre  DECIMAL(10,2) NOT NULL,
            texte     TEXT NOT NULL,
            cree_le   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            KEY idx_club_messages (club_id, chapitre, id),
            CONSTRAINT fk_club_messages_club FOREIGN KEY (club_id) REFERENCES clubs(id) ON DELETE CASCADE,
            CONSTRAINT fk_club_messages_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB`);
    } },
    { version: 69, name: 'recherches_relances — ce que le hub a déjà vu des recherches enregistrées (DEC-08)', apply: async () => {
        // `vus` et `sources` : des listes JSON courtes, lues et réécrites
        // d'un bloc à chaque relance. L'heure est celle du hub, en
        // millisecondes : elle se compare à celle des réglages du lecteur.
        await run(`CREATE TABLE IF NOT EXISTS recherches_relances (
            user_id       INT NOT NULL,
            recherche_id  VARCHAR(40) NOT NULL,
            vus           MEDIUMTEXT NOT NULL,
            sources       TEXT NOT NULL,
            verifie_ms    BIGINT NOT NULL,
            PRIMARY KEY (user_id, recherche_id),
            CONSTRAINT recherches_relances_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        ) ENGINE=InnoDB`);
    } },
    { version: 70, name: 'synchro_hubs — garder deux hubs d’accord (SAU-09)', apply: async () => {
        // `commun` : ce que les deux hubs avaient en commun à la dernière
        // synchronisation (JSON compressé). C'est lui qui distingue une série
        // retirée ici d'une série ajoutée là-bas (lib/synchro-fusion.js).
        await run(`CREATE TABLE IF NOT EXISTS synchro_hubs (
            user_id   INT NOT NULL PRIMARY KEY,
            url       VARCHAR(255) NOT NULL,
            hub       VARCHAR(64) NOT NULL,
            compte    VARCHAR(120) NOT NULL,
            jeton     TEXT NOT NULL,
            commun    LONGBLOB DEFAULT NULL,
            bilan     MEDIUMTEXT DEFAULT NULL,
            erreur    VARCHAR(255) DEFAULT NULL,
            reussi_le DATETIME DEFAULT NULL,
            CONSTRAINT synchro_hubs_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        ) ENGINE=InnoDB`);
    } },
    { version: 71, name: 'kobo_acces, kobo_livres — les liseuses Kobo (INT-05)', apply: async () => {
        await run(`CREATE TABLE IF NOT EXISTS kobo_acces (
            id           INT AUTO_INCREMENT PRIMARY KEY,
            user_id      INT NOT NULL,
            nom          VARCHAR(60) NOT NULL,
            token_hash   CHAR(64) NOT NULL,
            lot          INT UNSIGNED NOT NULL DEFAULT 0,
            created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            last_used_at TIMESTAMP NULL DEFAULT NULL,
            UNIQUE KEY uq_kobo_jeton (token_hash),
            CONSTRAINT kobo_acces_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        ) ENGINE=InnoDB`);
        // Ce que chaque liseuse a reçu. `retire` : 1 = plus dans Inko, la liseuse
        // doit l'effacer ; 2 = effacé sur la liseuse, ne pas le lui rendre.
        await run(`CREATE TABLE IF NOT EXISTS kobo_livres (
            acces_id  INT NOT NULL,
            uuid      CHAR(36) NOT NULL,
            import_id INT NOT NULL,
            empreinte CHAR(64) NOT NULL,
            lot       INT UNSIGNED NOT NULL,
            retire    TINYINT NOT NULL DEFAULT 0,
            etat_le   BIGINT NOT NULL DEFAULT 0,
            PRIMARY KEY (acces_id, uuid),
            CONSTRAINT kobo_livres_acces_fk FOREIGN KEY (acces_id) REFERENCES kobo_acces (id) ON DELETE CASCADE
        ) ENGINE=InnoDB`);
    } },
];

// ── Migration 10 : sortir les signets des réglages (audit AMEL-41) ──
// Même défaut que `anilistLinks` (traité en PERF-09) : jusqu'à 200 signets,
// chacun avec titre et URL de couverture, vivaient dans `user_settings.data` —
// un blob JSON rechargé À CHAQUE PAGE et réécrit en entier au moindre ajout.
// Un signet n'a rien d'une préférence : c'est une donnée qui croît, se liste,
// se trie et se supprime à l'unité.
async function bookmarksTable() {
    await run(`CREATE TABLE IF NOT EXISTS bookmarks (
        user_id     INT NOT NULL,
        manga_id    VARCHAR(191) NOT NULL,
        chapter_id  VARCHAR(191) NOT NULL,
        source      VARCHAR(64)  DEFAULT NULL,
        title       VARCHAR(512) DEFAULT NULL,
        cover       VARCHAR(512) DEFAULT NULL,
        chapter_num DECIMAL(10,2) DEFAULT NULL,
        page        INT DEFAULT 1,
        label       VARCHAR(255) DEFAULT NULL,
        created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (user_id, manga_id, chapter_id),
        INDEX idx_user_date (user_id, created_at),
        CONSTRAINT fk_bm_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB`);

    // Reprise des signets déjà posés, puis retrait du blob.
    let rows;
    try {
        [rows] = await pool.query(
            `SELECT user_id, data FROM user_settings
             WHERE JSON_EXTRACT(data, '$.userdata.bookmarks') IS NOT NULL`);
    } catch (e) { return; }   // colonne JSON absente : rien à migrer

    for (const r of rows) {
        const d = typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
        const liste = d?.userdata?.bookmarks || [];
        const valides = liste
            .filter(b => b && b.mangaId && b.chapterId)
            .map(b => [r.user_id, String(b.mangaId).slice(0, 191), String(b.chapterId).slice(0, 191),
                b.source || null, (b.title || '').slice(0, 512) || null, (b.cover || '').slice(0, 512) || null,
                Number.isFinite(+b.chapterNum) ? +b.chapterNum : null,
                Number.isFinite(+b.page) ? +b.page : 1,
                (b.label || '').slice(0, 255) || null,
                b.at ? new Date(b.at) : new Date()]);
        if (valides.length) {
            for (let i = 0; i < valides.length; i += 500) {
                await pool.query(
                    `INSERT INTO bookmarks
                     (user_id, manga_id, chapter_id, source, title, cover, chapter_num, page, label, created_at)
                     VALUES ? ON DUPLICATE KEY UPDATE page = VALUES(page), label = VALUES(label)`,
                    [valides.slice(i, i + 500)]);
            }
        }
        // Le blob n'est allégé QU'APRÈS insertion réussie : en cas d'échec on
        // préfère des signets en double aux deux endroits plutôt que perdus.
        if (d?.userdata) {
            delete d.userdata.bookmarks;
            await pool.query('UPDATE user_settings SET data = ? WHERE user_id = ?',
                [JSON.stringify(d), r.user_id]);
        }
        if (valides.length) {
            console.log(`[migrate] user ${r.user_id} : ${valides.length} signet(s) sortis des réglages`);
        }
    }
}

// ── Migration 7 : fusionner `library` dans `favorites` (audit DB-02) ──
// Les deux tables avaient EXACTEMENT la même clé primaire (user_id, manga_id).
// `library` n'apportait qu'un `status` et son horodatage : un attribut
// optionnel de `favorites`, isolé dans sa propre table sans raison. Le prix
// était payé à chaque lecture de la bibliothèque — un LEFT JOIN obligatoire
// (user.controller.js, updates.js), et deux écritures à tenir cohérentes.
//
// Relevé sur la base de développement avant la fusion : 392 favoris, 11 lignes
// de `library`, et **aucune** ligne de `library` sans favori correspondant. Le
// découpage ne servait donc à rien en pratique non plus.
//
// Conséquence assumée : poser un statut implique désormais d'être dans la
// bibliothèque. C'était déjà le comportement visible — l'interface se nourrit
// de `favorites`, donc un statut sans favori n'était affiché nulle part.
async function mergeLibraryIntoFavorites() {
    if (!(await columnExists('favorites', 'status'))) {
        await run(`ALTER TABLE favorites
            ADD COLUMN status ENUM('reading','completed','planned','paused','dropped') DEFAULT NULL,
            ADD COLUMN status_updated_at TIMESTAMP NULL DEFAULT NULL`);
    }
    if (!(await tableExists('library'))) return;   // déjà fusionnée, ou base neuve

    // Un statut sans favori ne devrait pas exister, mais s'il en reste un on
    // crée le favori manquant : la migration ne doit jamais perdre une donnée
    // parce qu'un cas de bord était réputé impossible.
    await run(`INSERT INTO favorites (user_id, manga_id, added_at)
               SELECT l.user_id, l.manga_id, l.added_at
               FROM library l
               LEFT JOIN favorites f ON f.user_id = l.user_id AND f.manga_id = l.manga_id
               WHERE f.manga_id IS NULL`);
    await run(`UPDATE favorites f
               JOIN library l ON l.user_id = f.user_id AND l.manga_id = f.manga_id
               SET f.status = l.status, f.status_updated_at = l.updated_at`);

    // Vérification AVANT le DROP : on ne supprime pas la source tant qu'on n'a
    // pas constaté que la destination contient au moins autant de statuts.
    const [[chk]] = await pool.query(
        `SELECT (SELECT COUNT(*) FROM library) AS avant,
                (SELECT COUNT(*) FROM favorites WHERE status IS NOT NULL) AS apres`);
    if (chk.apres < chk.avant) {
        throw new Error(`fusion library→favorites incomplète : ${chk.avant} statut(s) avant, `
            + `${chk.apres} après. La table library est CONSERVÉE — rien n'est perdu, `
            + `mais le schéma reste à l'ancien état tant que l'écart n'est pas expliqué.`);
    }
    await run('DROP TABLE library');
    console.log(`[migrate] library fusionnée dans favorites (${chk.avant} statut(s) repris)`);
}

// ── Migration 6 : sortir le cache AniList des réglages (audit PERF-09) ──
// `user_settings.data` est chargé À CHAQUE PAGE. Il pesait 8 188 octets, dont
// 7 348 rien que pour `anilistLinks` — un cache de résolution titre → id
// AniList, une entrée par titre jamais consulté, sans aucune éviction. Un cache
// de lecture n'a pas sa place dans des préférences synchronisées : il ne fait
// que croître et il est retransmis à chaque navigation.
async function anilistLinksTable() {
    await run(`CREATE TABLE IF NOT EXISTS anilist_links (
        user_id    INT NOT NULL,
        title_key  VARCHAR(191) NOT NULL,
        anilist_id INT NOT NULL,
        exact      TINYINT(1) NOT NULL DEFAULT 0,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (user_id, title_key),
        CONSTRAINT fk_anilist_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB`);

    // Reprise des liens déjà résolus, puis retrait du blob.
    let rows;
    try {
        [rows] = await pool.query(
            `SELECT user_id, data FROM user_settings
             WHERE JSON_EXTRACT(data, '$.anilistLinks') IS NOT NULL`);
    } catch (e) { return; }   // colonne JSON absente : rien à migrer

    for (const r of rows) {
        const data = typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
        const links = data?.anilistLinks || {};
        const entries = Object.entries(links)
            .filter(([k, v]) => k && v && v.id != null)
            .map(([k, v]) => [r.user_id, k.slice(0, 191), parseInt(v.id, 10), v.exact ? 1 : 0])
            .filter(e => Number.isFinite(e[2]));
        if (entries.length) {
            for (let i = 0; i < entries.length; i += 500) {
                await pool.query(
                    `INSERT INTO anilist_links (user_id, title_key, anilist_id, exact) VALUES ?
                     ON DUPLICATE KEY UPDATE anilist_id = VALUES(anilist_id), exact = VALUES(exact)`,
                    [entries.slice(i, i + 500)]);
            }
        }
        await pool.query(
            `UPDATE user_settings SET data = JSON_REMOVE(data, '$.anilistLinks') WHERE user_id = ?`,
            [r.user_id]);
        console.log(`[migrate] user ${r.user_id} : ${entries.length} lien(s) AniList sortis des réglages`);
    }
}

// ── Migration 3 : unicité des pseudos (audit BUG-01) ──────────
// `users.username` n'avait qu'un INDEX, pas de contrainte UNIQUE, et aucun
// contrôle applicatif. Or profile.controller résout le profil public par
// `WHERE username = ?` : avec deux comptes homonymes, MySQL renvoie celui qu'il
// veut. Constaté en production : « Kaito » ×2 et « Otaku » ×9 — l'utilisateur
// voyait les statistiques d'un inconnu sur son propre profil public, et son
// réglage « profil privé » était contourné puisqu'il s'appliquait à l'autre
// compte.
//
// Dédoublonnage : on garde le pseudo au compte le plus « réel » (plus grosse
// bibliothèque, puis le plus ancien — même heuristique que resolveOwner), les
// autres reçoivent un suffixe numérique. Le suffixe respecte la règle de
// validation des pseudos (lettres/chiffres/espace/._-) et la limite de 32
// caractères.
async function uniqueUsernames() {
    // Déjà unique ? (migration rejouée sur une base saine)
    const [[idx]] = await pool.query(
        `SELECT COUNT(*) AS n FROM information_schema.statistics
         WHERE table_schema = DATABASE() AND table_name = 'users'
           AND index_name = 'uq_username' AND non_unique = 0`);
    if (idx.n > 0) return;

    const [dups] = await pool.query(
        `SELECT username FROM users GROUP BY username HAVING COUNT(*) > 1`);

    for (const { username } of dups) {
        const [rows] = await pool.query(
            `SELECT u.id, (SELECT COUNT(*) FROM favorites f WHERE f.user_id = u.id) AS favs
             FROM users u WHERE u.username = ?
             ORDER BY favs DESC, u.id ASC`, [username]);
        // rows[0] conserve le pseudo ; les suivants sont suffixés
        for (let i = 1; i < rows.length; i++) {
            let n = i + 1, candidate;
            // Cherche un suffixe libre (un « Otaku2 » peut déjà exister)
            for (;;) {
                const suffix = String(n);
                const base = username.slice(0, Math.max(1, 32 - suffix.length));
                candidate = base + suffix;
                const [[taken]] = await pool.query(
                    'SELECT COUNT(*) AS n FROM users WHERE username = ?', [candidate]);
                if (!taken.n) break;
                n++;
            }
            await pool.query('UPDATE users SET username = ? WHERE id = ?', [candidate, rows[i].id]);
            console.log(`[migrate] pseudo dédoublonné : #${rows[i].id} "${username}" → "${candidate}"`);
        }
    }

    await run('ALTER TABLE users ADD UNIQUE KEY uq_username (username)');
}

async function ensureSchema() {
    await run(`CREATE TABLE IF NOT EXISTS schema_migrations (
        version    INT PRIMARY KEY,
        name       VARCHAR(255) DEFAULT NULL,
        applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB`);
    // Les versions DÉJÀ appliquées, pas seulement la plus haute. Avec
    // `MAX(version)`, deux branches développées en parallèle — l'une ajoute la
    // 25, l'autre la 26 — se fusionnaient en silence dans le mauvais ordre :
    // une base passée à 26 sautait la 25 pour toujours. Toutes les migrations
    // sont rejouables (en-tête du fichier), appliquer un trou est donc sûr.
    let appliquees = new Set();
    try {
        const [rows] = await pool.query('SELECT version FROM schema_migrations');
        appliquees = new Set(rows.map(r => Number(r.version)));
    } catch (e) { /* table toute neuve */ }
    // TRIEES PAR VERSION, pas dans l'ordre du tableau. Mesure du
    // 9 novembre : le tableau se termine par 23, 24, 27, 26, 25 — deux
    // branches developpees en parallele, fusionnees sans se relire. Sur
    // une base neuve, la 27 s'appliquait donc AVANT la 26 et la 25.
    //
    // Ici, ca n'a rien casse : ces trois-la sont independantes, et
    // l'essai sur base jetable rend le meme schema dans les deux sens.
    // Mais le commentaire ci-dessus explique precisement le danger de
    // l'ordre, et le tableau le contredisait. La premiere migration qui
    // dependra d'une precedente echouera sur une installation NEUVE
    // uniquement — le pire endroit pour trouver ca.
    //
    // DAT-11 : le tableau est désormais rangé (test migrations-ordre), et le
    // tri reste — c'est lui qui fait foi.
    const ordonnees = [...MIGRATIONS].sort((x, y) => x.version - y.version);
    await sauvegarderAvantDestruction(ordonnees.filter(m => !appliquees.has(m.version) && m.destructive));
    for (const m of ordonnees) {
        if (appliquees.has(m.version)) continue;
        // Audit DB-05 : la version n'est enregistrée QUE si la migration a
        // réellement abouti. Avant, `run()` avalait l'échec et l'INSERT suivait
        // quand même : la migration était marquée comme appliquée et n'était
        // jamais rejouée, laissant un schéma incohérent de façon permanente.
        try {
            await m.apply();
        } catch (e) {
            console.error(`[migrate] ✖ migration ${m.version} (${m.name}) a échoué — versions suivantes non appliquées.`);
            throw e;
        }
        await run(`INSERT IGNORE INTO schema_migrations (version, name) VALUES (${m.version}, ${pool.escape(m.name)})`);
        console.log(`[migrate] migration ${m.version} appliquée : ${m.name}`);
    }
}

/**
 * DAT-11 : une migration marquée `destructive` (DROP COLUMN, DROP TABLE) ne
 * se défait pas. Avant de l'appliquer à une base qui a des comptes, on fait
 * une sauvegarde « avant-migration » (lib/backup.js, même format que la
 * sauvegarde quotidienne, restaurable par restore-backup.js). Si elle échoue,
 * on n'applique PAS : mieux vaut un schéma en retard, signalé en rouge au
 * démarrage, qu'une donnée perdue sans copie. MIGRATE_SANS_SAUVEGARDE=1 passe
 * outre, en connaissance de cause.
 */
async function sauvegarderAvantDestruction(destructrices) {
    if (!destructrices.length || process.env.MIGRATE_SANS_SAUVEGARDE === '1') return null;
    let comptes = 0;
    try { [[{ n: comptes }]] = await pool.query('SELECT COUNT(*) AS n FROM users'); }
    catch (e) { return null; }   // base neuve : rien à perdre
    if (!comptes) return null;
    const quoi = destructrices.map(m => `${m.version} (${m.destructive})`).join(', ');
    try {
        const r = await require('../lib/backup').runBackup({ etiquette: 'migration' });
        console.log(`[migrate] sauvegarde avant migration non réversible ${quoi} : ${r.file}`);
        return r;
    } catch (e) {
        throw new Error(`sauvegarde impossible avant la migration non réversible ${quoi} : ${e.message}. `
            + 'Rien n’a été appliqué. MIGRATE_SANS_SAUVEGARDE=1 pour passer outre.');
    }
}

// Migration 1 : tout l'historique idempotent d'avant le versionnage.
// (Sûre à rejouer sur une base existante : gardes IF NOT EXISTS partout.)
async function legacySchema() {
    // 1. Commentaires hiérarchiques (threads) : comments.parent_id
    if (!(await columnExists('comments', 'parent_id'))) {
        await run('ALTER TABLE comments ADD COLUMN parent_id INT DEFAULT NULL');
        await run('ALTER TABLE comments ADD INDEX idx_parent (parent_id)');
        await run('ALTER TABLE comments ADD CONSTRAINT fk_comment_parent ' +
                  'FOREIGN KEY (parent_id) REFERENCES comments(id) ON DELETE CASCADE');
    }

    // 2. Modération : drapeau de bannissement utilisateur
    if (!(await columnExists('users', 'banned'))) {
        await run('ALTER TABLE users ADD COLUMN banned TINYINT(1) NOT NULL DEFAULT 0');
    }

    // 3. Signalements de commentaires (file de modération)
    await run(`CREATE TABLE IF NOT EXISTS reports (
        id          INT AUTO_INCREMENT PRIMARY KEY,
        reporter_id INT NOT NULL,
        comment_id  INT DEFAULT NULL,
        manga_id    VARCHAR(191) DEFAULT NULL,
        reason      VARCHAR(255) DEFAULT NULL,
        status      ENUM('open','resolved','dismissed') NOT NULL DEFAULT 'open',
        created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_report_user    FOREIGN KEY (reporter_id) REFERENCES users(id)    ON DELETE CASCADE,
        CONSTRAINT fk_report_comment FOREIGN KEY (comment_id)  REFERENCES comments(id) ON DELETE CASCADE,
        INDEX idx_report_status (status, created_at)
    ) ENGINE=InnoDB`);

    // 4. Notifications in-app (cloche header)
    await run(`CREATE TABLE IF NOT EXISTS notifications (
        id         INT AUTO_INCREMENT PRIMARY KEY,
        user_id    INT NOT NULL,
        type       VARCHAR(32) NOT NULL,          -- reply | mention | chapter | badge | system
        title      VARCHAR(255) DEFAULT NULL,
        body       VARCHAR(512) DEFAULT NULL,
        link       VARCHAR(512) DEFAULT NULL,
        actor      VARCHAR(50)  DEFAULT NULL,      -- username de l'auteur de l'action
        image      VARCHAR(512) DEFAULT NULL,      -- cover de l'oeuvre (nouveau chapitre)
        is_read    TINYINT(1) NOT NULL DEFAULT 0,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_notif_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        INDEX idx_notif_user (user_id, is_read, created_at)
    ) ENGINE=InnoDB`);

    // Réglages applicatifs par base (ex. local_owner_id) : le choix du
    // propriétaire vit DANS la base — un fichier partagé entre la base
    // externe et l'embarquée désignait le mauvais compte après une bascule.
    await run(`CREATE TABLE IF NOT EXISTS app_settings (
        k VARCHAR(64) PRIMARY KEY,
        v TEXT,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB`);

    if (!await columnExists('notifications', 'image')) {
        await run('ALTER TABLE notifications ADD COLUMN image VARCHAR(512) DEFAULT NULL');
    }

    // 5. Abonnements Web Push (notifications push navigateur)
    await run(`CREATE TABLE IF NOT EXISTS push_subscriptions (
        id         INT AUTO_INCREMENT PRIMARY KEY,
        user_id    INT NOT NULL,
        endpoint   VARCHAR(512) NOT NULL,
        p256dh     VARCHAR(255) DEFAULT NULL,
        auth       VARCHAR(255) DEFAULT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_push_endpoint (endpoint(191)),
        CONSTRAINT fk_push_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB`);

    // ── Index manquants (audit DB6/DB7/DB9) ──
    await run('ALTER TABLE read_chapters  ADD INDEX idx_read_at (read_at)');                 // stats/historique par date
    await run('ALTER TABLE events         ADD INDEX idx_user_type_time (user_id, type, created_at)'); // filtres timeline
    await run('ALTER TABLE password_resets ADD INDEX idx_expires (expires_at)');             // cleanup tokens expirés

    // ── Types : précision & longueur (audit DB1/DB2/DB4) ──
    await modifyIf('favorites',     'last_chapter',   'decimal', 'DECIMAL(10,2) DEFAULT NULL');   // FLOAT → DECIMAL
    await modifyIf('progress',      'chapter_number', 'decimal', 'DECIMAL(10,2) DEFAULT NULL');
    await modifyIf('read_chapters', 'chapter_number', 'decimal', 'DECIMAL(10,2) DEFAULT NULL');
    await modifyIf('favorites',     'cover',  'text', 'TEXT DEFAULT NULL');                       // URLs longues (CDN signées)
    await modifyIf('list_items',    'cover',  'text', 'TEXT DEFAULT NULL');
    await modifyIf('users',         'avatar', 'varchar(255)', 'VARCHAR(255) DEFAULT NULL');       // emojis longs / URLs

    // 7. Notes de lecture personnelles (journal du lecteur)
    //    Privées, synchronisées, rattachées au contexte (série / chapitre / page).
    await run(`CREATE TABLE IF NOT EXISTS reading_notes (
        id          INT AUTO_INCREMENT PRIMARY KEY,
        user_id     INT NOT NULL,
        manga_id    VARCHAR(191) NOT NULL,
        source      VARCHAR(64) DEFAULT NULL,
        manga_title VARCHAR(512) DEFAULT NULL,     -- dénormalisé pour le journal
        cover       TEXT DEFAULT NULL,
        chapter_id  VARCHAR(191) DEFAULT NULL,      -- NULL = note au niveau de la série
        chapter_num DECIMAL(10,2) DEFAULT NULL,
        page        INT DEFAULT NULL,               -- position dans le chapitre
        body        TEXT NOT NULL,
        mood        VARCHAR(24) DEFAULT NULL,        -- humeur / étiquette (optionnel)
        created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        CONSTRAINT fk_note_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        INDEX idx_note_user_manga (user_id, manga_id),
        INDEX idx_note_user_time (user_id, created_at)
    ) ENGINE=InnoDB`);

    // 6. Imports locaux (EPUB / CBZ / CBR téléversés par l'utilisateur)
    await run(`CREATE TABLE IF NOT EXISTS local_imports (
        id         INT AUTO_INCREMENT PRIMARY KEY,
        user_id    INT NOT NULL,
        title      VARCHAR(512) NOT NULL,
        type       VARCHAR(16) NOT NULL,            -- cbz | epub | pdf (audit BUG-17 : jamais cbr, refusé à l'upload)
        filename   VARCHAR(255) NOT NULL,           -- nom du fichier sur disque
        size       BIGINT DEFAULT 0,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_local_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        INDEX idx_local_user (user_id, created_at)
    ) ENGINE=InnoDB`);
}

module.exports = {
    ensureSchema, MIGRATIONS, _sauvegarderAvantDestruction: sauvegarderAvantDestruction };
