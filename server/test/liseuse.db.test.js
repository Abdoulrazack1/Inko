// INT-06 : envoyer un livre à sa liseuse. Un petit serveur SMTP reçoit les
// courriels pour de vrai, pièce jointe comprise ; base jetable.
'use strict';
process.env.DB_NAME = 'inko_test_liseuse';
process.env.NODE_ENV = 'test';
process.env.MAIL_FROM = 'Inko <hub@exemple.test>';
delete process.env.SMTP_HOST;
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const net = require('net');
const path = require('path');
const { livre } = require('./helpers/epub');

let pool, admin, disponible = false, L, idAdmin, idMembre, smtp, refus = null;
const recus = [];

/** Le strict nécessaire de SMTP : assez pour nodemailer, sans dépendance. */
function serveurSmtp() {
    return net.createServer((s) => {
        let donnees = null, tampon = '', de = '', a = '';
        s.write('220 essai\r\n');
        s.on('error', () => {});
        s.on('data', (d) => {
            tampon += d.toString('latin1');
            if (donnees !== null) {
                const fin = tampon.indexOf('\r\n.\r\n');
                if (fin < 0) return;
                donnees = tampon.slice(0, fin); tampon = tampon.slice(fin + 5);
                if (refus) s.write(refus + '\r\n'); else { recus.push({ de, a, donnees }); s.write('250 ok\r\n'); }
                donnees = null;
            }
            let i;
            while (donnees === null && (i = tampon.indexOf('\r\n')) >= 0) {
                const l = tampon.slice(0, i); tampon = tampon.slice(i + 2);
                if (/^(EHLO|HELO)/i.test(l)) s.write('250 essai\r\n');
                else if (/^MAIL/i.test(l)) { de = l; s.write('250 ok\r\n'); }
                else if (/^RCPT/i.test(l)) { a = l; s.write('250 ok\r\n'); }
                else if (/^DATA/i.test(l)) { donnees = ''; s.write('354 vas-y\r\n'); }
                else if (/^QUIT/i.test(l)) { s.write('221 au revoir\r\n'); s.end(); }
                else s.write('250 ok\r\n');
            }
        });
    });
}
const pieceJointe = (m) => Buffer.from(/Content-Transfer-Encoding: base64\r\nContent-Disposition: attachment[^\r]*(?:\r\n [^\r]*)*\r\n\r\n([A-Za-z0-9+/=\r\n]+)/.exec(m)[1], 'base64');

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({ host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10), user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', multipleStatements: true, connectTimeout: 2500 });
        await admin.query('DROP DATABASE IF EXISTS inko_test_liseuse; CREATE DATABASE inko_test_liseuse CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; USE inko_test_liseuse');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        idAdmin = (await pool.query("INSERT INTO users (username, email, password_hash, role) VALUES ('Proprio', 'proprio@exemple.test', 'x', 'admin')"))[0].insertId;
        idMembre = (await pool.query("INSERT INTO users (username, email, password_hash) VALUES ('Invite', 'invite@exemple.test', 'x')"))[0].insertId;
        L = require('../lib/liseuse');
        smtp = serveurSmtp();
        await new Promise((ok) => smtp.listen(0, '127.0.0.1', ok));
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS === '1') throw e;
        console.warn('[test] MySQL indisponible :', e.code || e.message);
    }
});
after(async () => {
    smtp?.close();
    try { await pool?.end(); await admin?.query('DROP DATABASE IF EXISTS inko_test_liseuse'); await admin?.end(); } catch (e) { /* déjà fermé */ }
});
const EPUB = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), Buffer.alloc(26), Buffer.from('mimetypeapplication/epub+zip'), Buffer.alloc(200, 7)]);
const compte = { admin: false, email: 'invite@exemple.test' };
const allumer = () => { process.env.SMTP_HOST = '127.0.0.1'; process.env.SMTP_PORT = String(smtp.address().port); };

test('à qui on accepte d’écrire : une liseuse, soi-même ; ailleurs, la personne qui gère le hub seulement', () => {
    const { lireAdresse } = require('../lib/liseuse')._internes;
    for (const a of ['moi@kindle.com', 'Moi@Free.Kindle.com', 'moi@pbsync.com', 'INVITE@exemple.test']) assert.equal(lireAdresse(` ${a} `, compte), a);
    for (const a of ['voisin@exemple.test', 'moi@kindle.com.exemple.test', 'moi@pas-kindle.com']) assert.throws(() => lireAdresse(a, compte), { status: 403 }, a);
    for (const a of ['', 'kindle.com', 'a@kindle.com,b@exemple.test', 'a@kindle.com\r\nBcc: b@exemple.test']) assert.throws(() => lireAdresse(a, { admin: true }), { status: 400 }, a);
    assert.equal(lireAdresse('voisin@exemple.test', { admin: true }), 'voisin@exemple.test');
});

test('seuls un EPUB et un PDF partent, quel que soit leur nom', () => {
    const { format, nomPropre } = require('../lib/liseuse')._internes;
    assert.equal(format(EPUB).ext, '.epub');
    assert.equal(format(Buffer.from('%PDF-1.7 ' + ' '.repeat(80))).ext, '.pdf');
    assert.equal(format(Buffer.from('MZ' + ' '.repeat(80))), null);
    assert.equal(format(livre()), null, 'une archive quelconque n’est pas un EPUB');
    assert.equal(format(livre(), 'epub').ext, '.epub', 'sauf déjà rangée comme telle');
    assert.equal(nomPropre('Tome 1/3 : « L’aube »\r\nBcc: x'), 'Tome 1 3 « L’aube » Bcc x');
});

test('sans serveur de courriel, on le dit', async (t) => {
    if (!disponible) return t.skip('base indisponible');
    await assert.rejects(L._internes.poster(compte, { adresse: 'moi@kindle.com', titre: 'x', donnees: EPUB }), { status: 409, code: 'COURRIEL_ABSENT' });
    let r; await L.etat({ user: { id: idMembre } }, { json: (o) => { r = o; } });
    assert.deepEqual([r.possible, r.expediteur, r.pieceMax], [false, null, 18 * 1048576]);
});

test('le livre arrive entier, au bon destinataire ; un refus se comprend', async (t) => {
    if (!disponible) return t.skip('base indisponible');
    allumer();
    let r; await L.etat({ user: { id: idMembre } }, { json: (o) => { r = o; } });
    assert.deepEqual([r.possible, r.expediteur], [true, 'hub@exemple.test']);
    await L._internes.poster(compte, { adresse: 'moi@kindle.com', titre: 'La Traversée (1/2)', donnees: EPUB });
    assert.match(recus[0].a, /<moi@kindle\.com>/);
    assert.match(recus[0].de, /<hub@exemple\.test>/);
    assert.match(recus[0].donnees, /Content-Type: application\/epub\+zip/);
    assert.ok(pieceJointe(recus[0].donnees).equals(EPUB), 'la pièce jointe est identique, octet pour octet');

    refus = '552 5.3.4 Message size exceeds fixed limit';
    await assert.rejects(L._internes.poster(compte, { adresse: 'moi@kindle.com', titre: 'x', donnees: EPUB }), { status: 413, code: 'PIECE_TROP_LOURDE' });
    refus = '550 boîte inconnue';
    await assert.rejects(L._internes.poster(compte, { adresse: 'moi@kindle.com', titre: 'x', donnees: EPUB }), { status: 502 });
    refus = null;
    await assert.rejects(L._internes.poster(compte, { adresse: 'moi@kindle.com', titre: 'x', donnees: Buffer.concat([EPUB, Buffer.alloc(19 * 1048576)]) }), { status: 413 });
});

test('un fichier importé part tel quel ; celui d’un autre compte est introuvable, une archive d’images demande une conversion', async (t) => {
    if (!disponible) return t.skip('base indisponible');
    allumer(); recus.length = 0;
    const racine = path.join(require('../lib/dossiers').dossierImports(), String(idMembre));
    fs.mkdirSync(racine, { recursive: true });
    const nom = 'essai-liseuse.epub', octets = livre();
    fs.writeFileSync(path.join(racine, nom), octets);
    try {
        const ajouter = async (type) => (await pool.query('INSERT INTO local_imports (user_id, title, type, filename, size) VALUES (?, ?, ?, ?, ?)', [idMembre, 'Le voyage', type, nom, octets.length]))[0].insertId;
        const envoyer = async (user, id) => {
            const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(o) { this.corps = o; } };
            await L.envoyerImport({ user: { id: user }, params: { id }, body: { adresse: 'moi@pbsync.com' } }, res, (e) => { throw e; });
            return res;
        };
        const id = await ajouter('epub');
        assert.deepEqual((await envoyer(idMembre, id)).corps, { ok: true });
        assert.ok(pieceJointe(recus[0].donnees).equals(octets));
        assert.match(recus[0].donnees, /Subject: Le voyage/);
        assert.equal((await envoyer(idAdmin, id)).statusCode, 404);
        assert.equal((await envoyer(idMembre, await ajouter('cbz'))).statusCode, 400);
        assert.equal(recus.length, 1);
    } finally { fs.unlinkSync(path.join(racine, nom)); try { fs.rmdirSync(racine); } catch (e) { /* pas vide */ } }
});
