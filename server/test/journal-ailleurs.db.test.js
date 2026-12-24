// STA-07 : le journal se tient à jour dans un dossier et dans Readwise.
// Un dossier temporaire, un faux Readwise ; base jetable.
'use strict';
process.env.DB_NAME = 'inko_test_journal_ailleurs';
process.env.NODE_ENV = 'test';
process.env.JOURNAL_AILLEURS_ATTENTE_MS = '1';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const axios = require('axios');

let pool, admin, disponible = false, moi, recepteur, LOCAL, statut = 200;
const recues = [];
const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-coffre-'));
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const adaptateur = axios.defaults.adapter;

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({ host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10), user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', multipleStatements: true, connectTimeout: 2500 });
        await admin.query('DROP DATABASE IF EXISTS inko_test_journal_ailleurs; CREATE DATABASE inko_test_journal_ailleurs CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; USE inko_test_journal_ailleurs');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        const [r] = await pool.query("INSERT INTO users (username, email, password_hash, role) VALUES ('Proprio', 'proprio@exemple.test', 'x', 'admin')");
        moi = r.insertId;
        recepteur = http.createServer((req, res) => {
            let corps = '';
            req.on('data', (d) => { corps += d; });
            req.on('end', () => { recues.push({ url: req.url, jeton: req.headers.authorization, corps: corps ? JSON.parse(corps) : null }); res.writeHead(/auth/.test(req.url) && statut === 200 ? 204 : statut, { 'content-type': 'application/json' }); res.end(/auth/.test(req.url) ? '' : '[]'); });
        });
        await new Promise((ok) => recepteur.listen(0, '127.0.0.1', ok));
        LOCAL = `http://127.0.0.1:${recepteur.address().port}`;
        axios.defaults.adapter = (config) => axios.getAdapter('http')({ ...config, url: config.url.replace(/^https:\/\/readwise\.io/, LOCAL) });
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});
after(async () => {
    axios.defaults.adapter = adaptateur;
    fs.rmSync(dossier, { recursive: true, force: true });
    try { if (recepteur) await new Promise((ok) => recepteur.close(ok)); } catch (e) { /* déjà fermé */ }
    try { if (pool) await pool.end(); } catch (e) { /* déjà fermé */ }
    try { if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_journal_ailleurs'); await admin.end(); } } catch (e) { /* rien */ }
});

const A = require('../lib/journal-ailleurs');
const { nomDeFichier, partie, remplacer, serieDuFichier, fichierNeuf, pourReadwise, DEBUT, FIN } = A._internes;
async function route(f, { params = {}, body = {}, role = 'admin', deviceId } = {}) {
    const r = { statut: 200, corps: null };
    const res = { status(s) { r.statut = s; return res; }, json(c) { r.corps = c; return res; } };
    await f({ user: { id: moi, role }, params, body, deviceId }, res, (e) => { throw e; });
    return r;
}
const noter = async (o) => (await pool.query('INSERT INTO reading_notes (user_id, manga_id, source, manga_title, chapter_num, page, body, image, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [moi, o.serie || 'lune', 'weebcentral', o.titre || 'Le Passeur : lune ?', o.ch ?? 3, o.page ?? null, o.body, o.image || null, o.le || '2026-12-01 10:00:00']))[0].insertId;

test('un nom de fichier que tous les systèmes et un lien Obsidian acceptent', () => {
    assert.equal(nomDeFichier('Re:Zero / Tome 1 [VF] #2 ?'), 'Re Zero Tome 1 VF 2');
    assert.equal(nomDeFichier('..'), 'Série');
    assert.equal(nomDeFichier('CON'), 'Série CON');
    assert.equal(nomDeFichier('a'.repeat(300)).length, 120);
});

test('la partie d’Inko se remplace, ce qui l’entoure reste', () => {
    const n = { id: 7, chapter_num: '12.50', page: 4, body: '« Un passage\nsur deux lignes »\n\nMon avis', created_at: '2026-12-01T10:00:00Z' };
    const corps = partie([n]);
    assert.match(corps, /## Chapitre 12\.5\n\n> Un passage sur deux lignes\n\nMon avis\n\n\*2026-12-01, page 4\* \^inko-7/);
    const f = fichierNeuf({ id: 'a"b', titre: 'Titre "cité"', source: 's' }, corps);
    assert.equal(serieDuFichier(f), 'a"b');
    const annote = f.replace(DEBUT, 'Mon introduction.\n\n' + DEBUT) + '\n[[Un lien]]\n';
    const neuf = remplacer(annote, `${DEBUT}\nneuf\n${FIN}`);
    assert.match(neuf, /Mon introduction\./);
    assert.match(neuf, /neuf/);
    assert.match(neuf, /\[\[Un lien\]\]\n$/);
    assert.doesNotMatch(neuf, /Un passage/);
    assert.equal(remplacer('sans repère', 'x'), null);
});

test('ce que Readwise reçoit : le passage, l’avis en note, l’ordre du livre', () => {
    const base = { id: 9, manga_id: 'lune', manga_title: 'Lune', auteur: 'Autrice', chapter_num: '3', page: 12, cover: 'http://sans-tls.test/a.jpg', created_at: '2026-12-01T10:00:00Z' };
    const p = pourReadwise({ ...base, body: '« Un passage »\n\nMon avis' }, 'http://hub.test');
    assert.deepEqual([p.text, p.note, p.title, p.author, p.location, p.highlight_url, p.image_url], ['Un passage', 'Mon avis', 'Lune', 'Autrice', 30012, 'http://hub.test/notes.html#note-9', undefined]);
    assert.equal(pourReadwise({ ...base, body: 'Juste une note' }, '').note, 'Chapitre 3');
    assert.equal(pourReadwise({ ...base, body: '' }, ''), null, 'une image seule ne part pas');
});

test('le dossier : un fichier par série, tenu à jour, sans toucher au reste', async (t) => {
    if (!disponible) return t.skip('base indisponible');
    const [id] = [await noter({ body: 'Première note', image: PNG })];
    await noter({ serie: 'kaze', titre: 'Kaze', ch: null, body: 'Sur la série' });
    fs.mkdirSync(path.join(dossier, 'Inko'));
    fs.writeFileSync(path.join(dossier, 'Inko', 'Kaze.md'), 'à moi');       // même nom, pas de nous

    assert.equal((await route(A.relierDossier, { body: { chemin: 'relatif' } })).statut, 400);
    const r = await route(A.relierDossier, { body: { chemin: dossier } });
    assert.equal(r.statut, 200, JSON.stringify(r.corps));
    assert.equal(r.corps.dossier.notes, 2);
    const racine = path.join(dossier, 'Inko'), lune = path.join(racine, 'Le Passeur lune.md');
    assert.deepEqual(fs.readdirSync(racine).sort(), ['Kaze (2).md', 'Kaze.md', 'Le Passeur lune.md', 'images']);
    assert.equal(fs.readFileSync(path.join(racine, 'Kaze.md'), 'utf8'), 'à moi');
    assert.match(fs.readFileSync(lune, 'utf8'), new RegExp(`Première note[\\s\\S]*images/note-${id}\\.png`));
    assert.ok(fs.existsSync(path.join(racine, 'images', `note-${id}.png`)));

    // Un ajout à la main survit, une note modifiée suit, un fichier renommé reste le même.
    const renomme = path.join(racine, 'Lune, mon avis.md');
    fs.writeFileSync(renomme, fs.readFileSync(lune, 'utf8') + '\nVoir [[Autre série]]\n');
    fs.unlinkSync(lune);
    await pool.query('UPDATE reading_notes SET body = ? WHERE id = ?', ['Note corrigée', id]);
    await route(A.maintenant, { params: { type: 'dossier' } });
    const relu = fs.readFileSync(renomme, 'utf8');
    assert.match(relu, /Note corrigée/);
    assert.match(relu, /Voir \[\[Autre série\]\]/);
    assert.ok(!fs.existsSync(lune));

    // Les repères retirés : le fichier est laissé tel quel, et on le dit.
    fs.writeFileSync(renomme, relu.replace(DEBUT, ''));
    const apres = await route(A.maintenant, { params: { type: 'dossier' } });
    assert.match(apres.corps.dossier.erreur, /1 fichier\(s\) laissé\(s\) tels quels/);

    // Le dossier disparaît : l'échec est gardé, puis rattrapé.
    fs.renameSync(dossier, dossier + '-loin');
    assert.equal((await route(A.maintenant, { params: { type: 'dossier' } })).statut, 400);
    assert.match((await route(A.voir)).corps.dossier.erreur, /n’existe pas/);
    fs.renameSync(dossier + '-loin', dossier);
    await A.reprendre();
    assert.doesNotMatch((await route(A.voir)).corps.dossier.erreur || '', /n’existe pas/);
});

test('Readwise : un jeton vérifié, puis seulement le nouveau', async (t) => {
    if (!disponible) return t.skip('base indisponible');
    statut = 401;
    const refus = await route(A.relierReadwise, { body: { jeton: 'mauvaisjeton', adresse: 'http://hub.test/notes.html' } });
    assert.equal(refus.statut, 400);
    assert.match(refus.corps.error, /ne reconnaît pas ce jeton/);
    statut = 200; recues.length = 0;
    const r = await route(A.relierReadwise, { body: { jeton: 'bonjeton123', adresse: 'http://hub.test/notes.html' } });
    assert.equal(r.corps.readwise.notes, 2);
    assert.deepEqual(recues.map((x) => x.url), ['/api/v2/auth/', '/api/v2/highlights/']);
    assert.equal(recues[1].jeton, 'Token bonjeton123');
    assert.match(recues[1].corps.highlights[0].highlight_url, /^http:\/\/hub\.test\/notes\.html#note-\d+$/);
    const [[l]] = await pool.query("SELECT reglage FROM journal_destinations WHERE type = 'readwise'");
    assert.doesNotMatch(l.reglage, /bonjeton/, 'le jeton est chiffré');
    assert.doesNotMatch(JSON.stringify((await route(A.voir)).corps), /bonjeton/, 'et ne ressort pas');

    // Une note de plus, écrite plus tard : elle seule part.
    await pool.query("UPDATE reading_notes SET updated_at = NOW() - INTERVAL 1 HOUR");
    const seule = await noter({ body: 'Une de plus', le: '2026-12-02 10:00:00' });
    recues.length = 0;
    assert.equal((await route(A.maintenant, { params: { type: 'readwise' } })).corps.envoyees, 1);
    assert.equal(recues[0].corps.highlights[0].text, 'Une de plus');
    await pool.query('DELETE FROM reading_notes WHERE id = ?', [seule]);

    // Délier n'efface rien là-bas.
    recues.length = 0;
    assert.equal((await route(A.delier, { params: { type: 'readwise' } })).corps.readwise, null);
    assert.equal(recues.length, 0);
});

test('depuis un appareil ou un autre compte, le dossier n’est pas proposé', async (t) => {
    if (!disponible) return t.skip('base indisponible');
    assert.equal((await route(A.voir)).corps.possible, true);
    assert.equal((await route(A.voir, { deviceId: 3 })).corps.possible, false);
    assert.equal((await route(A.voir, { role: 'user' })).corps.possible, false);
});
