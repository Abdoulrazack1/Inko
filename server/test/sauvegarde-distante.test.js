// FEA-05 — copie chiffrée sur un WebDAV, contre un vrai petit serveur local.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-webdav-'));
process.env.APPDATA = TMP;
process.env.BACKUP_DIR = path.join(TMP, 'backups');
process.env.NODE_ENV = 'test';
delete process.env.APP_VERSION;
for (const k of ['BACKUP_WEBDAV_URL', 'BACKUP_PASSPHRASE']) delete process.env[k];

const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert');
const W = require('../lib/sauvegarde-distante');
const B = require('../lib/backup');

let serveur, base, fichiers, mode, recus;
const AUTH = 'Basic ' + Buffer.from('ines:mdp-de-test').toString('base64');
const PHRASE = 'trois lapins bleus';

before(async () => {
    serveur = http.createServer((req, res) => {
        const morceaux = [];
        req.on('data', d => morceaux.push(d)).on('end', () => {
            recus.push(req.method);
            const nom = decodeURIComponent(req.url.replace('/dav/inko/', ''));
            const fin = (c, corps, t) => { res.writeHead(c, t ? { 'Content-Type': t } : {}); res.end(corps); };
            if (mode === 'redirige') { res.writeHead(302, { Location: base + 'ailleurs/' }); return res.end(); }
            if (mode === 'plein' && req.method === 'PUT') return fin(507);
            if (req.headers.authorization !== AUTH) return fin(401);
            if (req.method === 'MKCOL') return fin(405);
            if (req.method === 'PUT') { fichiers.set(nom, Buffer.concat(morceaux)); return fin(201); }
            if (req.method === 'DELETE') { fichiers.delete(nom); return fin(204); }
            if (req.method === 'GET') return fichiers.has(nom) ? fin(200, fichiers.get(nom)) : fin(404);
            if (req.method === 'PROPFIND') return fin(207, '<d:multistatus xmlns:d="DAV:">' + ['', ...fichiers.keys()]
                .map(n => `<d:response><d:href>/dav/inko/${encodeURIComponent(n)}</d:href></d:response>`).join('') + '</d:multistatus>', 'application/xml');
            return fin(400);
        });
    });
    await new Promise(r => serveur.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${serveur.address().port}/dav/inko/`;
});
after(() => { serveur.close(); fs.rmSync(TMP, { recursive: true, force: true }); });
beforeEach(() => { fichiers = new Map(); recus = []; mode = ''; W.oublier(); });

const regler = (plus = {}) => W.enregistrer({ url: base, utilisateur: 'ines', motDePasse: 'mdp-de-test', phrase: PHRASE, ...plus });
const envoyer = (nom = 'inko-backup-2026-12-12.json', garder = 14) => W.copier(nom, '{"accounts":[]}', { chiffrer: B.encrypt, garder, garderAvant: 10 });
const muet = async (f) => { const c = console.error; console.error = () => {}; try { return await f(); } finally { console.error = c; } };

test('rien de réglé : rien n’est envoyé', async () => {
    assert.strictEqual(await envoyer(), null);
    assert.deepStrictEqual(recus, []);
});

test('la copie part chiffrée avec la phrase choisie, et revient lisible', async () => {
    regler();
    assert.deepStrictEqual((await envoyer()).ok, true);
    const octets = fichiers.get('inko-backup-2026-12-12.json.enc');
    assert.ok(B.isEncrypted(octets));
    assert.equal(B.decrypt(octets, PHRASE), '{"accounts":[]}');
    const local = await W.recuperer();
    assert.equal(local, 'inko-backup-2026-12-12-distante.json.enc');
    assert.ok(B.listerSauvegardes().some(b => b.file === local), 'elle apparaît dans la liste à restaurer');
    assert.deepStrictEqual(B.lireSauvegarde(local).accounts, [], 'la phrase réglée suffit');
    assert.throws(() => { W.oublier(); B.lireSauvegarde(local, 'mauvaise phrase !'); }, /incorrecte/);
});

test('rotation : nos fichiers seulement, jamais ceux des autres', async () => {
    regler();
    for (const n of ['inko-backup-2026-01-01.json.enc', 'inko-backup-2026-01-02.json.enc', 'photos.zip', 'inko-backup-notes.txt']) fichiers.set(n, Buffer.from('x'));
    await envoyer(undefined, 2);
    assert.deepStrictEqual([...fichiers.keys()].sort(), ['inko-backup-2026-01-02.json.enc', 'inko-backup-2026-12-12.json.enc', 'inko-backup-notes.txt', 'photos.zip']);
});

test('les échecs sont dits sans faire échouer la sauvegarde', async () => {
    regler({ motDePasse: 'faux' });
    assert.match((await muet(envoyer)).erreur, /mot de passe refusé/);
    regler(); mode = 'plein';
    assert.match((await muet(envoyer)).erreur, /Plus de place/);
    mode = 'redirige'; recus = [];
    assert.match((await muet(envoyer)).erreur, /redirige ailleurs/);
    assert.equal(recus.length, 1, 'la redirection n’est pas suivie');
    regler({ url: 'http://127.0.0.1:1/' });
    assert.match((await muet(envoyer)).erreur, /injoignable/);
});

test('adresse : https, sauf réseau local ; pas d’identifiant dedans', () => {
    const n = require('../lib/copies/webdav').normaliser;
    assert.equal(n('https://nuage.exemple.fr/dav/inko'), 'https://nuage.exemple.fr/dav/inko/');
    assert.equal(n('http://192.168.1.20/dav'), 'http://192.168.1.20/dav/');
    for (const u of ['http://nuage.exemple.fr/', 'http://172.32.0.1/', 'http://10.evil.fr/', 'ftp://x/', 'https://a:b@x.fr/', 'bof']) assert.throws(() => n(u), undefined, u);
});

test('ni mot de passe ni phrase dans l’état, ni en clair sur le disque', () => {
    regler();
    const tout = JSON.stringify(W.etat()) + fs.readFileSync(W._internes.FICHIER, 'utf8');
    assert.ok(!tout.includes('mdp-de-test') && !tout.includes(PHRASE));
});

test('changer d’adresse exige de redonner le mot de passe ; phrase courte refusée', () => {
    regler();
    W.enregistrer({ url: base, utilisateur: 'ines', motDePasse: '', phrase: '' });   // rien ne change
    assert.throws(() => W.enregistrer({ url: 'https://autre.exemple.fr/', utilisateur: 'ines', motDePasse: '', phrase: '' }), /Mot de passe requis/);
    assert.throws(() => regler({ phrase: 'court' }), /trop courte/);
});
