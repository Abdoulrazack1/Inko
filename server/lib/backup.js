// ============================================================
// backup.js — Sauvegardes automatiques planifiées (audit N35)
// ------------------------------------------------------------
// L'export manuel existait (bouton Paramètres) mais dépendait de la
// mémoire de l'utilisateur. Ici : un dump JSON de TOUS les comptes est
// écrit chaque nuit dans server/backups/ (rotation, 14 fichiers max).
// Fichiers locaux uniquement — jamais servis par HTTP (le dossier n'est
// pas dans l'arborescence statique).
// ============================================================
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pool } = require('../config/db');

const ailleurs = require('./sauvegarde-distante');

const BACKUP_DIR = require('./dossiers').dossierSauvegardes();   // DAT-24 : hors du dossier d'installation
const KEEP = Math.max(2, parseInt(process.env.BACKUP_KEEP || '14', 10) || 14);
const KEEP_AVANT = 10;   // instantanés pris avant une action destructrice (DAT-06)

// ── Audit SEC-15 : chiffrement des sauvegardes ───────────────
// Le dump contient l'email et TOUTE la bibliothèque de chaque compte, en clair
// sur le disque. Correctement exclu de git et bloqué en HTTP, mais lisible par
// n'importe quel autre processus ou compte de la machine, et emporté tel quel
// par une synchro cloud ou une sauvegarde système.
// Chiffrement optionnel, activé en posant BACKUP_PASSPHRASE : AES-256-GCM,
// clé dérivée par scrypt avec un sel aléatoire par fichier. Sans passphrase on
// garde le clair — l'imposer casserait les installations existantes et
// rendrait les dumps irrécupérables si l'utilisateur perd la phrase.
// SEC-04 : en desktop, une passphrase est TIRÉE AU SORT au premier démarrage
// plutôt que de laisser les dumps en clair. Le raisonnement d'origine
// ci-dessus reste valable pour un serveur — imposer une phrase à un
// administrateur casserait ses sauvegardes existantes et les rendrait
// irrécupérables s'il la perd. Mais sur une installation desktop, personne ne
// pose jamais cette variable : le défaut était donc « email et bibliothèque de
// tous les comptes, en clair sur le disque », pour tout le monde.
//
// La passphrase générée vit dans le profil de l'utilisateur, avec les mêmes
// droits que le mot de passe de la base (`lib/secrets-locaux.js`). Elle est
// donc récupérable pour restaurer — c'est la différence avec une phrase perdue.
const IS_DESKTOP = !!process.env.APP_VERSION;
const PASSPHRASE = process.env.BACKUP_PASSPHRASE
    || (IS_DESKTOP ? (require('./secrets-locaux').obtenir('backup-passphrase', 32) || '') : '');
const MAGIC = 'INKOENC1';           // en-tête : permet de reconnaître un dump chiffré

function encrypt(plaintext, passphrase) {
    const salt = crypto.randomBytes(16);
    const iv   = crypto.randomBytes(12);
    const key  = crypto.scryptSync(passphrase, salt, 32);
    const c    = crypto.createCipheriv('aes-256-gcm', key, iv);
    const enc  = Buffer.concat([c.update(plaintext, 'utf8'), c.final()]);
    // MAGIC | salt(16) | iv(12) | tag(16) | données
    return Buffer.concat([Buffer.from(MAGIC, 'ascii'), salt, iv, c.getAuthTag(), enc]);
}

function decrypt(buf, passphrase) {
    if (buf.slice(0, MAGIC.length).toString('ascii') !== MAGIC) {
        throw new Error('ce fichier n\'est pas une sauvegarde chiffrée Inko');
    }
    let o = MAGIC.length;
    const salt = buf.slice(o, o += 16);
    const iv   = buf.slice(o, o += 12);
    const tag  = buf.slice(o, o += 16);
    const key  = crypto.scryptSync(passphrase, salt, 32);
    const d    = crypto.createDecipheriv('aes-256-gcm', key, iv);
    d.setAuthTag(tag);
    // GCM authentifie : une passphrase fausse fait échouer final(), elle ne
    // produit pas de JSON corrompu qu'on croirait valide.
    return Buffer.concat([d.update(buf.slice(o)), d.final()]).toString('utf8');
}

function isEncrypted(buf) {
    return Buffer.isBuffer(buf) && buf.slice(0, MAGIC.length).toString('ascii') === MAGIC;
}

// Mêmes données que l'export manuel (user.controller exportData), par compte
async function buildUserExport(u) {
    const uid = u.id;
    const [favorites]    = await pool.query('SELECT manga_id, source, title, cover, category, last_chapter, added_at FROM favorites WHERE user_id = ?', [uid]);
    // `library.rating` a été supprimée (colonne morte, migration 5) — la
    // sélectionner faisait échouer buildUserExport pour CHAQUE compte, et le
    // dump nocturne tombait de 120 Ko à 2 Ko de messages d'erreur. Les notes
    // vivent dans la table `ratings`, déjà exportée plus bas.
    // La table `library` a fusionné dans `favorites` (migration 7, audit
    // DB-02). La clé `library` du fichier reste : une sauvegarde doit rester
    // relisible, y compris par une version antérieure.
    const [library]      = await pool.query(
        'SELECT manga_id, status FROM favorites WHERE user_id = ? AND status IS NOT NULL', [uid]);
    const [progress]     = await pool.query('SELECT manga_id, chapter_id, chapter_number, page, source FROM progress WHERE user_id = ?', [uid]);
    const [readChapters] = await pool.query('SELECT manga_id, chapter_id, chapter_number FROM read_chapters WHERE user_id = ?', [uid]);
    const [ratings]      = await pool.query('SELECT manga_id, rating, review FROM ratings WHERE user_id = ?', [uid]);
    const [lists]        = await pool.query('SELECT id, name, description, is_public, created_at FROM lists WHERE user_id = ?', [uid]);
    const [listItems] = lists.length
        ? await pool.query('SELECT list_id, manga_id, source, title, position FROM list_items WHERE list_id IN (?)', [lists.map(l => l.id)])
        : [[]];
    const [[settingsRow]] = await pool.query('SELECT data FROM user_settings WHERE user_id = ?', [uid]);
    return {
        user: { id: uid, username: u.username, email: u.email },
        // Les clés historiques restent : une version antérieure doit pouvoir
        // relire ce fichier. `tables` (DAT-15) est la photographie complète.
        favorites, library, progress, readChapters, ratings, lists, listItems,
        settings: settingsRow ? (typeof settingsRow.data === 'string' ? JSON.parse(settingsRow.data) : settingsRow.data) : {},
        ...(await require('./compte-donnees').exporter(uid)),
    };
}

// `etiquette` : instantané pris AVANT une action destructrice (audit DAT-06).
// Il a son propre nom et sa propre rotation : dix retraits en lot ne doivent
// pas chasser deux semaines de sauvegardes quotidiennes.
async function runBackup(/** @type {any} */ { etiquette } = {}) {
    const [users] = await pool.query('SELECT id, username, email FROM users');
    const accounts = [];
    for (const u of users) {
        try { accounts.push(await buildUserExport(u)); }
        catch (e) { accounts.push({ user: { id: u.id, username: u.username }, error: e.message }); }
    }
    const payload = {
        inkoBackup: 1,
        createdAt: new Date().toISOString(),
        accounts,
    };
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const day = new Date().toISOString().slice(0, 10);
    // Extension distincte : on voit d'un coup d'œil ce qui est chiffré, et le
    // script de restauration sait quoi faire sans deviner (audit SEC-15).
    const ext = PASSPHRASE ? 'json.enc' : 'json';
    const marque = etiquette ? String(etiquette).replace(/[^a-z0-9-]/gi, '').slice(0, 24) : '';
    const file = path.join(BACKUP_DIR, marque
        ? `inko-avant-${marque}-${new Date().toISOString().replace(/[:.]/g, '-')}.${ext}`
        : `inko-backup-${day}.${ext}`);
    const json = JSON.stringify(payload);
    fs.writeFileSync(file, PASSPHRASE ? encrypt(json, PASSPHRASE) : json);   // écrase le dump du jour si relancé
    // Le dump reste lisible par le seul propriétaire (POSIX ; sans effet sur
    // Windows, où le dossier de l'app fait déjà la séparation).
    try { fs.chmodSync(file, 0o600); } catch (e) { /* système de fichiers sans permissions */ }
    tourner(BACKUP_DIR);
    const copie = copierHorsMachine(file, json);
    // FEA-05 : le réseau peut être lent. Un instantané « avant … » précède un
    // geste que quelqu'un attend : lui n'attend pas l'envoi.
    const envoi = ailleurs.copier(path.basename(file).replace(/\.enc$/, ''), json, { chiffrer: encrypt, garder: KEEP, garderAvant: KEEP_AVANT });
    const distante = marque ? null : await envoi;
    // SAU-11 : la sauvegarde du jour est relue et restaurée à blanc. Un
    // instantané « avant … » précède un geste que quelqu'un attend : pas lui.
    const verification = marque ? null : await verifierEtNoter(path.basename(file));
    return { file, accounts: accounts.length, encrypted: !!PASSPHRASE, ...(copie ? { copie } : {}), ...(distante ? { distante } : {}),
        ...(verification ? { verification } : {}) };
}

/** SAU-11 : relire, restaurer à blanc, garder le résultat, prévenir en cas d'échec. Ne lève pas. */
async function verifierEtNoter(nom) {
    const V = require('./verification-sauvegarde');
    try {
        const r = await V.verifier(nom, { pool, sauvegardes: module.exports });
        V.noter(BACKUP_DIR, r);
        if (!r.ok) {
            console.warn(`[backup] ⚠ ${nom} ne se restaure pas entièrement (${r.problemes.length} problème(s))`);
            await V.prevenir(r, { pool });
        }
        return r;
    } catch (e) {
        console.warn('[backup] vérification impossible :', e.message);
        return null;
    }
}

// Rotation : garde les KEEP quotidiennes les plus récentes (les deux formats
// confondus) ; les instantanés « avant … » ont leur propre quota.
function tourner(dossier) {
    const effacer = (f) => { try { fs.unlinkSync(path.join(dossier, f)); } catch (e) { /* déjà supprimé */ } };
    const quotidiennes = fs.readdirSync(dossier).filter(f => /^inko-backup-.*\.json(\.enc)?$/.test(f)).sort();
    quotidiennes.slice(0, Math.max(0, quotidiennes.length - KEEP)).forEach(effacer);
    const instantanes = fs.readdirSync(dossier).filter(f => /^inko-avant-.*\.json(\.enc)?$/.test(f))
        .map(f => ({ f, t: fs.statSync(path.join(dossier, f)).mtimeMs }))
        .sort((a, b) => a.t - b.t || a.f.localeCompare(b.f));
    instantanes.slice(0, Math.max(0, instantanes.length - KEEP_AVANT)).forEach(x => effacer(x.f));
}

// ── OPS-03 : une copie hors de la machine ────────────────────
// Toutes les sauvegardes vivaient sur le disque qu'elles protègent : un disque
// qui lâche, un PC volé, et il ne reste rien. BACKUP_COPIE_DIR désigne un
// second dossier — un dossier synchronisé (OneDrive, Nextcloud…), un disque
// externe, un partage réseau monté — où chaque sauvegarde est recopiée, avec
// la même rotation.
//
// SEC-08 : la copie quitte la machine, elle est donc TOUJOURS chiffrée.
//   · app de bureau : la clé de l'installation (SEC-04), déjà dans le profil ;
//   · serveur : BACKUP_PASSPHRASE est exigée. Une clé tirée au sort vivrait
//     dans le conteneur et disparaîtrait à sa recréation : des copies
//     illisibles, découvertes le jour où on en a besoin. On refuse plutôt,
//     en le disant.
// Une copie qui échoue (dossier non monté, disque plein) ne fait jamais
// échouer la sauvegarde locale : l'échec est retenu et affiché.
let derniereCopie = null;
function copierHorsMachine(fichier, json) {
    const dossier = process.env.BACKUP_COPIE_DIR;
    if (!dossier) return null;
    const le = new Date().toISOString();
    if (!PASSPHRASE) {
        derniereCopie = { le, ok: false, dossier, erreur: 'BACKUP_PASSPHRASE requise : une copie hors machine n’est jamais écrite en clair' };
        console.error('[backup] copie hors machine refusée : pose BACKUP_PASSPHRASE (la copie est toujours chiffrée)');
        return derniereCopie;
    }
    try {
        fs.mkdirSync(dossier, { recursive: true });
        const nom = path.basename(fichier).replace(/\.json$/, '.json.enc');
        const local = fs.readFileSync(fichier);
        const octets = isEncrypted(local) ? local : encrypt(json, PASSPHRASE);
        const cible = path.join(dossier, nom);
        fs.writeFileSync(cible + '.part', octets);
        fs.renameSync(cible + '.part', cible);   // jamais de copie à moitié écrite sous le vrai nom
        tourner(dossier);
        derniereCopie = { le, ok: true, dossier, fichier: nom };
    } catch (e) {
        derniereCopie = { le, ok: false, dossier, erreur: e.code || e.message };
        console.error(`[backup] copie hors machine impossible (${dossier}) : ${e.code || e.message}`);
    }
    return derniereCopie;
}

// Planification : premier passage 5 min après le démarrage (laisse la DB
// s'initialiser), puis toutes les 24 h. Idempotent sur la journée (même nom
// de fichier) : un serveur redémarré plusieurs fois n'empile pas les dumps.
let scheduled = false;
function scheduleBackups() {
    if (scheduled || process.env.DISABLE_BACKUPS === '1') return;
    scheduled = true;
    if (!PASSPHRASE) {
        console.warn('[backup] ⚠ sauvegardes EN CLAIR (email + bibliothèque de tous les comptes).');
        console.warn('         Définis BACKUP_PASSPHRASE pour les chiffrer (AES-256-GCM).');
    } else if (!process.env.BACKUP_PASSPHRASE) {
        // Le chiffrement est actif sans que l'utilisateur ait rien fait : il
        // doit savoir OÙ est la clé, sinon une restauration depuis une autre
        // machine est impossible et le dump devient un fichier inerte.
        console.log(`[backup] sauvegardes chiffrées — clé dans ${path.join(require('./secrets-locaux').dossier(), 'backup-passphrase.json')}`);
    }
    const run = () => runBackup()
        .then(r => console.log(`[backup] ${r.accounts} compte(s) → ${r.file}${r.encrypted ? ' (chiffré)' : ''}`))
        .catch(e => console.warn('[backup] échec :', e.message));
    // Audit : `.unref()` comme les autres minuteries du projet (app.js) —
    // sans lui, le process Node ne peut plus se terminer naturellement.
    setTimeout(run, 5 * 60_000).unref();
    setInterval(run, 24 * 3600_000).unref();
}

// ── Acces depuis l'interface (audit AMEL-73/75) ──────────────
// Le script CLI de restauration existe (BUG-12), mais il faut un acces shell
// au serveur. Une sauvegarde qu'on ne sait restaurer qu'en SSH n'existe pas
// pour la personne qui utilise l'app.
//
// Le dossier reste hors de l'arborescence statique : rien n'est SERVI, on
// expose seulement la liste et une lecture ciblee, cote serveur.
function listerSauvegardes() {
    try {
        const verifs = require('./verification-sauvegarde').resumes(BACKUP_DIR);
        return fs.readdirSync(BACKUP_DIR)
            .filter(f => /^inko-(backup|avant)-.*\.json(\.enc)?$/.test(f))
            .map(f => {
                const st = fs.statSync(path.join(BACKUP_DIR, f));
                // FEA-03 : un instantané dit avant QUOI il a été pris — c'est
                // celui-là qu'on cherche après un retrait malheureux.
                const avant = /^inko-avant-([a-z0-9]+)-/i.exec(f);
                return { file: f, size: st.size, at: st.mtime, encrypted: f.endsWith('.enc'), avant: avant ? avant[1] : null,
                    verification: verifs.get(f) || null };   // SAU-11
            })
            .sort((a, b) => b.at - a.at || b.file.localeCompare(a.file));
    } catch (e) { return []; }
}

// SAU-05 : « aucune sauvegarde depuis N jours ». Rend le nombre de jours quand
// il faut prévenir (null : aucune copie n'existe), sinon `false`. La passe
// automatique part 5 min après le démarrage : un ordinateur rallumé après les
// vacances n'est pas en retard, il n'a pas encore eu le temps.
function retardSauvegarde({ liste = listerSauvegardes(), depuis = process.uptime(), maintenant = Date.now(), seuil = 7 } = {}) {
    if (process.env.DISABLE_BACKUPS !== '1' && depuis < 15 * 60) return false;
    const derniere = liste.find(b => !b.avant);
    if (!derniere) return { jours: null };
    const jours = Math.floor((maintenant - new Date(derniere.at).getTime()) / 86400_000);
    return jours >= seuil ? { jours } : false;
}

// Le nom vient du client : on ne le concatene JAMAIS au chemin sans l'avoir
// retrouve dans la liste reelle. Un `../../etc/passwd` ne correspond a aucune
// entree, donc ne mene nulle part.
function cheminSur(nom) {
    const connu = listerSauvegardes().find(b => b.file === nom);
    return connu ? path.join(BACKUP_DIR, connu.file) : null;
}

function lireSauvegarde(nom, passphrase) {
    const chemin = cheminSur(nom);
    if (!chemin) { const e = new Error('Sauvegarde introuvable'); e.status = 404; throw e; }
    const brut = fs.readFileSync(chemin);
    let json;
    if (isEncrypted(brut)) {
        // Une copie rapatriée (FEA-05) porte la phrase choisie, pas celle de l'installation.
        const essais = [passphrase, PASSPHRASE, ailleurs.phrase()].filter(Boolean);
        if (!essais.length) { const e = new Error('Cette sauvegarde est chiffree : phrase secrete requise'); e.status = 400; throw e; }
        for (const pass of essais) { try { json = decrypt(brut, pass); break; } catch (err) { /* phrase suivante */ } }
        if (json === undefined) { const e = new Error('Phrase secrete incorrecte'); e.status = 400; throw e; }
    } else {
        json = brut.toString('utf8');
    }
    const data = JSON.parse(json);
    if (!data || !Array.isArray(data.accounts)) {
        const e = new Error('Fichier de sauvegarde illisible'); e.status = 400; throw e;
    }
    return data;
}

module.exports = {
    runBackup, retardSauvegarde, scheduleBackups, encrypt, decrypt, isEncrypted,
    listerSauvegardes, lireSauvegarde, verifierEtNoter, BACKUP_DIR,
    chiffrementActif: () => !!PASSPHRASE,
    derniereCopie: () => derniereCopie,
};
