// ============================================================
// INT-08 : la présence Discord, face à un faux Discord qui écoute sur un vrai
// socket. On vérifie surtout ce qui ne doit JAMAIS partir.
// ============================================================
'use strict';
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-discord-'));
process.env.DB_NAME = 'inko_test_discord';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(32).toString('hex');
process.env.INKO_REGLAGES_DIR = dossier;
process.env.INKO_UPLOADS_DIR = dossier;

const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert');
const discord = require('../lib/presence-discord');

test('les chemins où Discord écoute, selon le système', () => {
    assert.equal(discord.chemins({}, 'win32')[0], '\\\\?\\pipe\\discord-ipc-0');
    const l = discord.chemins({ XDG_RUNTIME_DIR: '/run/user/1000', TMPDIR: '/ailleurs' }, 'linux');
    assert.equal(l[0], '/run/user/1000/discord-ipc-0');
    assert.ok(l.includes('/run/user/1000/app/com.discordapp.Discord/discord-ipc-0'));
    assert.equal(discord.chemins({ TMPDIR: '/var/t' }, 'darwin')[1], '/var/t/discord-ipc-1');
    assert.equal(discord.chemins({}, 'linux')[0], '/tmp/discord-ipc-0');
});

test('ce qui est montré : titre et chapitre, en deux langues, jamais trop long', () => {
    const a = discord.activite({ titre: 'Kaze no Uta', chapitre: '12.50' }, 1000);
    assert.deepEqual(a, { type: 3, details: 'Kaze no Uta', state: 'Chapitre 12.5', timestamps: { start: 1000 }, instance: false });
    assert.equal(discord.activite({ titre: 'X', chapitre: 3, unite: 'volume', langue: 'en' }, 1).state, 'Volume 3');
    assert.equal(discord.activite({ titre: 'X' }, 1).details, 'X ', 'Discord refuse un texte d’une seule lettre');
    assert.equal(discord.activite({ titre: 'a'.repeat(300) }, 1).details.length, 128);
    const muet = discord.activite({ type: 'novel', chapitre: 4 }, 1);
    assert.equal(muet.details, 'Un roman');
    assert.ok(!('state' in muet), 'sans titre, le chapitre ne se dit pas non plus');
});

let pool, admin, serveur, BASE, disponible = false, faux, A, B;
const recues = [], poignees = [];
let refuser = false;
/** Un Discord de théâtre : la poignée de main, puis il note ce qu'on lui montre. */
function fauxDiscord() {
    const branches = new Set();
    const s = net.createServer((c) => {
        branches.add(c); c.on('close', () => branches.delete(c)); c.on('error', () => {});
        let recu = Buffer.alloc(0);
        c.on('data', (d) => {
            recu = Buffer.concat([recu, d]);
            while (recu.length >= 8) {
                const code = recu.readUInt32LE(0), n = recu.readUInt32LE(4);
                if (recu.length < 8 + n) return;
                const m = JSON.parse(recu.subarray(8, 8 + n).toString()); recu = recu.subarray(8 + n);
                if (code === 0) {
                    poignees.push(m);
                    if (refuser) { c.write(discord.trame(2, { code: 4000, message: 'Invalid Client ID' })); return; }
                    // En deux morceaux : rien ne dit qu'une trame arrive entière.
                    const t = discord.trame(1, { cmd: 'DISPATCH', evt: 'READY', data: { user: { username: 'lectrice42', global_name: 'La Lectrice' } } });
                    c.write(t.subarray(0, 11)); setTimeout(() => c.write(t.subarray(11)), 15);
                } else recues.push(m);
            }
        });
    });
    s.raccrocher = () => { for (const c of branches) c.destroy(); };
    return new Promise((ok) => s.listen(path.join(dossier, 'discord-ipc-1'), () => ok(s)));
}

before(async () => {
    try {
        const mysql = require('mysql2/promise');
        admin = await mysql.createConnection({ host: process.env.DB_HOST || '127.0.0.1', port: parseInt(process.env.DB_PORT || '3306', 10),
            user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', multipleStatements: true, connectTimeout: 2500 });
        await admin.query('DROP DATABASE IF EXISTS inko_test_discord');
        await admin.query('CREATE DATABASE inko_test_discord CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        await admin.query('USE inko_test_discord');
        await admin.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
        ({ pool } = require('../config/db'));
        await require('../db/migrate').ensureSchema();
        const chargeur = require('../extensions/loader');
        const SRC = { sure: { id: 'sure', type: 'manga' }, tomes: { id: 'tomes', type: 'manga', unit: 'volume' }, melange: { id: 'melange', contenu: 'mixte' }, plus18: { id: 'plus18', nsfw: true } };
        chargeur.get = (id) => SRC[id];
        const express = require('express');
        const app = express();
        app.use(express.json());
        app.use('/api', require('../routes'));
        const { notFound, errorHandler } = require('../middleware/errorHandler');
        app.use('/api', notFound);
        app.use(errorHandler);
        await new Promise((ok) => { serveur = app.listen(0, '127.0.0.1', ok); });
        BASE = `http://127.0.0.1:${serveur.address().port}/api`;
        const inscrire = async (u) => (await fetch(BASE + '/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: u, email: u.toLowerCase() + '@exemple.test', password: 'Phrase-' + require('crypto').randomBytes(12).toString('hex') }) })).json();
        A = await inscrire('Lectrice'); B = await inscrire('Voisin');
        await pool.query('UPDATE users SET role = "admin" WHERE id IN (?, ?)', [A.user.id, B.user.id]);
        const fav = (id, source, titre, plus = {}) => pool.query('INSERT INTO favorites (user_id, manga_id, source, title, category, archived_at, perso) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [A.user.id, id, source, titre, plus.category || null, plus.archived ? new Date() : null, plus.perso ? JSON.stringify(plus.perso) : null]);
        await fav('m1', 'sure', 'Kaze no Uta');
        await fav('m2', 'sure', 'Titre du site', { perso: { title: 'Mon titre à moi' } });
        await fav('m3', 'sure', 'Rangée à part', { category: 'Privé' });
        await fav('m4', 'sure', 'Archivée', { archived: true });
        await fav('m5', 'melange', 'Peut-être pas pour tous');
        await fav('m6', 'plus18', 'Pour adultes');
        await fav('m7', 'tomes', 'Par volumes');
        await pool.query('INSERT INTO user_settings (user_id, data) VALUES (?, ?) ON DUPLICATE KEY UPDATE data = VALUES(data)', [A.user.id, JSON.stringify({ libCatMasquees: ['Privé'] })]);
        process.env.XDG_RUNTIME_DIR = dossier;
        disponible = true;
    } catch (e) {
        if (process.env.REQUIRE_DB_TESTS) throw e;
        console.warn('[test] base indisponible :', e.message);
    }
});
after(async () => {
    discord._oublier();
    faux?.raccrocher(); faux?.close();
    serveur?.closeAllConnections?.(); serveur?.close();
    if (admin) { await admin.query('DROP DATABASE IF EXISTS inko_test_discord').catch(() => {}); await admin.end(); }
    await pool?.end?.();
    fs.rmSync(dossier, { recursive: true, force: true });
});
beforeEach(() => { recues.length = 0; poignees.length = 0; });

const appel = async (qui, methode, route, corps) => {
    const r = await fetch(BASE + route, { method: methode, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + qui.token }, ...(corps ? { body: JSON.stringify(corps) } : {}) });
    return { statut: r.status, corps: await r.json().catch(() => ({})) };
};
const tourner = (qui, id, source, chapitre) => appel(qui, 'PUT', `/me/progress/${id}`, { chapterId: `${id}-${chapitre}`, chapter: chapitre, page: 2, totalPages: 20, source });
const attendre = async (f, ms = 1500) => { const fin = Date.now() + ms; while (!f() && Date.now() < fin) await new Promise((r) => setTimeout(r, 10)); return f(); };
const ID = '123456789012345678';

test('coupée, rien ne part ; mal réglée, une phrase le dit', async (t) => {
    if (!disponible) return t.skip('base indisponible');
    faux = await fauxDiscord();
    assert.deepEqual((await appel(A, 'GET', '/app/discord')).corps, { actif: false, application: '', titre: true, autreCompte: false, relie: false });
    assert.equal((await tourner(A, 'm1', 'sure', 1)).statut, 200);
    assert.equal((await appel(A, 'PUT', '/app/discord', { actif: true, application: 'abc' })).statut, 400);
    const sans = await appel(A, 'PUT', '/app/discord', { actif: true, application: '' });
    assert.equal(sans.statut, 400);
    assert.match(sans.corps.error, /identifiant de ton application/);
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(poignees.length, 0);
});

test('allumée : le titre, le chapitre, et le temps qui court d’un chapitre à l’autre', async (t) => {
    if (!disponible) return t.skip('base indisponible');
    assert.equal((await appel(A, 'PUT', '/app/discord', { actif: true, application: ID, titre: true, langue: 'fr' })).corps.actif, true);
    await tourner(A, 'm1', 'sure', 7);
    assert.ok(await attendre(() => recues.length === 1), 'le statut arrive');
    assert.deepEqual(poignees, [{ v: 1, client_id: ID }]);
    assert.equal(recues[0].cmd, 'SET_ACTIVITY');
    assert.equal(recues[0].args.pid, process.pid);
    assert.equal(recues[0].args.activity.details, 'Kaze no Uta');
    assert.equal(recues[0].args.activity.state, 'Chapitre 7');
    await tourner(A, 'm1', 'sure', 7);
    await tourner(A, 'm1', 'sure', 8);
    assert.ok(await attendre(() => recues.length === 2));
    assert.equal(recues[1].args.activity.state, 'Chapitre 8');
    assert.equal(recues[1].args.activity.timestamps.start, recues[0].args.activity.timestamps.start, 'même série : le temps continue');
    assert.equal(poignees.length, 1, 'le lien reste ouvert');
    await tourner(A, 'm2', 'sure', 1);
    assert.ok(await attendre(() => recues.length === 3));
    assert.equal(recues[2].args.activity.details, 'Mon titre à moi');
    await tourner(A, 'm7', 'tomes', 3);
    assert.ok(await attendre(() => recues.length === 4));
    assert.equal(recues[3].args.activity.state, 'Tome 3');
    assert.equal((await appel(A, 'GET', '/app/discord')).corps.relie, true);
});

test('jamais montrés : adultes, catégorie cachée, archivée ; dans le doute, pas de titre', async (t) => {
    if (!disponible) return t.skip('base indisponible');
    for (const [id, source] of [['m6', 'plus18'], ['m3', 'sure'], ['m4', 'sure']]) {
        recues.length = 0;
        await tourner(A, 'm1', 'sure', 20);
        assert.ok(await attendre(() => recues.some((m) => m.args.activity)));
        recues.length = 0;
        await tourner(A, id, source, 1);
        assert.ok(await attendre(() => recues.length === 1), id);
        assert.ok(!('activity' in recues[0].args), `${id} : le statut d’avant est retiré, rien ne le remplace`);
    }
    recues.length = 0;
    await tourner(A, 'm5', 'melange', 2);
    assert.ok(await attendre(() => recues.length === 1));
    assert.equal(recues[0].args.activity.details, 'Un manga');
    assert.ok(!('state' in recues[0].args.activity));
    recues.length = 0;
    await tourner(A, 'hors-biblio', 'sure', 2);
    await tourner(A, 'm1', 'sure', 21);
    assert.ok(await attendre(() => recues.some((m) => m.args.activity?.details === 'Kaze no Uta')));
    assert.ok(recues.every((m) => !JSON.stringify(m).includes('hors-biblio')));
});

test('un autre compte du même ordinateur ne montre rien ; sans titre, on ne dit que « Un manga »', async (t) => {
    if (!disponible) return t.skip('base indisponible');
    recues.length = 0;
    await tourner(B, 'm1', 'sure', 3);
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(recues.length, 0);
    const vu = (await appel(B, 'GET', '/app/discord')).corps;
    assert.equal(vu.autreCompte, true);
    assert.equal(vu.application, '', 'l’identifiant de l’autre ne se lit pas');
    await appel(A, 'PUT', '/app/discord', { actif: true, application: ID, titre: false, langue: 'en' });
    recues.length = 0;
    await tourner(A, 'm1', 'sure', 30);
    assert.ok(await attendre(() => recues.some((m) => m.args.activity)));
    assert.equal(recues.find((m) => m.args.activity).args.activity.details, 'A manga');
});

test('l’essai dit chez qui ; Discord fermé ou identifiant refusé, il le dit aussi', async (t) => {
    if (!disponible) return t.skip('base indisponible');
    const bon = await appel(A, 'POST', '/app/discord/essai', {});
    assert.equal(bon.statut, 200);
    assert.equal(bon.corps.compte, 'La Lectrice');
    refuser = true;
    await appel(A, 'PUT', '/app/discord', { actif: true, application: '999999999999999999' });
    const refus = await appel(A, 'POST', '/app/discord/essai', {});
    assert.equal(refus.statut, 409);
    assert.match(refus.corps.error, /refuse cet identifiant/);
    faux.raccrocher();
    await new Promise((r) => faux.close(r));
    faux = null;
    const absent = await appel(A, 'POST', '/app/discord/essai', {});
    assert.equal(absent.statut, 409);
    assert.match(absent.corps.error, /n’est pas ouvert/);
    // Discord fermé n'empêche jamais de lire.
    assert.equal((await tourner(A, 'm1', 'sure', 31)).statut, 200);
});
