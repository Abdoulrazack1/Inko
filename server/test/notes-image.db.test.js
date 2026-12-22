// ============================================================
// STA-08 : une image jointe à une note. Elle n'alourdit pas la liste, reste à
// son propriétaire, suit la sauvegarde, et « Annuler » la rend.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');
process.env.DB_NAME = 'inko_test_notes_image';
process.env.NODE_ENV = 'test';

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const vignette = require('../lib/vignette');

const IMAGE = 'data:image/png;base64,iVBORw0KGgo=', AUTRE = 'data:image/jpeg;base64,/9j/4A==';
let pool, admin, Notes, disponible = false;
const appel = async (f, { user = 1, id, corps = {} } = {}) => {
    const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
    await Notes[f]({ user: { id: user }, params: { id }, query: {}, body: corps }, res, (e) => { if (e) throw e; });
    return res;
};

before(async () => {
    try {
        admin = await require('mysql2/promise').createConnection({
            host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', multipleStatements: true, connectTimeout: 2500,
        });
        await admin.query('DROP DATABASE IF EXISTS inko_test_notes_image; CREATE DATABASE inko_test_notes_image CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; USE inko_test_notes_image');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        for (const [id, n] of [[1, 'lea'], [2, 'tom']]) await pool.query('INSERT INTO users (id, username, email, password_hash) VALUES (?, ?, ?, ?)', [id, n, n + '@exemple.test', 'x']);
        Notes = require('../controllers/notes.controller');
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS) throw e;
    }
});
after(async () => {
    try { await pool?.end(); await admin?.query('DROP DATABASE IF EXISTS inko_test_notes_image'); await admin?.end(); } catch (e) { /* déjà fermé */ }
});

test('vignette : une image matricielle légère, jamais une adresse ni du SVG', () => {
    assert.equal(vignette.valider(IMAGE), IMAGE);
    for (const v of ['https://exemple.test/a.png', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/png;base64,<b>', 'data:image/png;base64,' + 'A'.repeat(vignette.MAX), null, 3]) assert.equal(vignette.valider(v), null);
});

test('un passage surligné garde sa couleur, et en change sans renvoyer son texte (ROM-01)', async (t) => {
    if (!disponible) return t.skip('base indisponible');
    const corps = { mangaId: 'rom', chapterId: 'c1', body: '« Le vent se leva sur la plaine »', kind: 'citation' };
    const { note } = (await appel('createNote', { corps: { ...corps, couleur: 'vert' } })).body;
    const autre = (await appel('createNote', { corps: { ...corps, couleur: 'url(x)' } })).body.note;
    try {
        assert.equal(note.couleur, 'vert');
        assert.equal(autre.couleur, null, 'une couleur inconnue ne s’enregistre pas');
        const rose = (await appel('updateNote', { id: note.id, corps: { couleur: 'rose' } })).body.note;
        assert.deepEqual([rose.couleur, rose.body], ['rose', corps.body]);
        const annotee = (await appel('updateNote', { id: note.id, corps: { body: corps.body + '\n\nÀ relire', couleur: 'bleu' } })).body.note;
        assert.deepEqual([annotee.couleur, annotee.body], ['bleu', corps.body + '\n\nÀ relire']);
        assert.equal((await appel('updateNote', { id: note.id, corps: { couleur: 'noir' } })).statusCode, 400);
    } finally { for (const n of [note, autre]) await appel('deleteNote', { id: n.id }); }
});

test('une note porte une image, la rend à son auteur seulement, et la perd sur demande', async (t) => {
    if (!disponible) return t.skip('base indisponible');
    const note = { mangaId: 'm1', chapterId: 'c1', page: 4 };
    assert.equal((await appel('createNote', { corps: { ...note, body: '' } })).statusCode, 400);
    assert.equal((await appel('createNote', { corps: { ...note, body: 'x', image: 'https://exemple.test/a.png' } })).body.code, 'IMAGE_REFUSEE');
    const { note: n } = (await appel('createNote', { corps: { ...note, body: '', image: IMAGE } })).body;
    assert.equal(n.image, true);

    const liste = (await appel('listNotes')).body.notes;
    assert.equal(liste[0].image, true);
    assert.ok(!JSON.stringify(liste).includes('base64'), 'la liste ne transporte pas l’image');
    assert.equal((await appel('imageNote', { id: n.id })).body.image, IMAGE);
    assert.equal((await appel('imageNote', { id: n.id, user: 2 })).statusCode, 404);

    // Modifier le texte n'y touche pas ; l'effacer est permis tant que l'image reste.
    assert.equal((await appel('updateNote', { id: n.id, corps: { body: 'texte' } })).body.note.image, true);
    assert.equal((await appel('updateNote', { id: n.id, corps: { body: '' } })).statusCode, 200);
    assert.equal((await appel('updateNote', { id: n.id, corps: { body: '', image: null } })).statusCode, 400);
    await appel('updateNote', { id: n.id, corps: { body: '', image: AUTRE } });

    // La sauvegarde l'emporte et la rend.
    const { exporter, importer } = require('../lib/compte-donnees');
    const photo = JSON.parse(JSON.stringify(await exporter(1)));
    assert.equal(photo.tables.reading_notes[0].image, AUTRE);
    assert.equal((await appel('deleteNote', { id: n.id, user: 2 })).body.image, undefined);
    assert.equal((await appel('deleteNote', { id: n.id })).body.image, AUTRE);
    await importer(1, photo);
    const rendue = (await appel('listNotes')).body.notes[0];
    assert.equal((await appel('imageNote', { id: rendue.id })).body.image, AUTRE);
    assert.equal((await appel('updateNote', { id: rendue.id, corps: { body: 'seule', image: null } })).body.note.image, false);
});
