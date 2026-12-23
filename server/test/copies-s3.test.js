// SAU-04 — copie sur un stockage S3 : la signature d'Amazon, puis les quatre
// gestes contre un petit serveur S3 local qui vérifie chaque signature.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-s3-'));
process.env.APPDATA = TMP;
process.env.BACKUP_DIR = path.join(TMP, 'backups');
process.env.NODE_ENV = 'test';
delete process.env.APP_VERSION;
const VARIABLES = ['BACKUP_WEBDAV_URL', 'BACKUP_S3_URL', 'BACKUP_S3_BUCKET', 'BACKUP_S3_KEY', 'BACKUP_S3_SECRET', 'BACKUP_S3_REGION', 'BACKUP_S3_PREFIX', 'BACKUP_PASSPHRASE'];
for (const k of VARIABLES) delete process.env[k];

const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert');
const W = require('../lib/sauvegarde-distante');
const S3 = require('../lib/copies/s3');
const B = require('../lib/backup');
const { signer, regionDe } = S3._internes;

// ── Les exemples de la documentation d'Amazon ────────────────
// « Authenticating Requests: Using the Authorization Header », clés publiées
// avec elle. Toute erreur dans la requête canonique change la signature.
const EXEMPLE = { cle: 'AKIAIOSFODNN7EXAMPLE', secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', region: 'us-east-1', quand: new Date('2013-05-24T00:00:00Z') };
const vide = crypto.createHash('sha256').update('').digest('hex');
const signature = (o) => /Signature=(\w+)/.exec(signer({ ...EXEMPLE, corps: vide, method: 'GET', ...o, url: new URL('https://examplebucket.s3.amazonaws.com' + o.chemin) }).Authorization)[1];

test('la signature est celle des exemples d’Amazon', () => {
    assert.strictEqual(signature({ chemin: '/test.txt', headers: { Range: 'bytes=0-9' } }), 'f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41');
    assert.strictEqual(signature({ chemin: '/?max-keys=2&prefix=J' }), '34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7');
    assert.strictEqual(signature({ chemin: '/?lifecycle' }), 'fea454ca298b7da1c68078a5d1bdbfbbe0d65c699e0f91ac7a200a0136783543');
    assert.strictEqual(signature({
        method: 'PUT', chemin: '/test%24file.text', corps: crypto.createHash('sha256').update('Welcome to Amazon S3.').digest('hex'),
        headers: { Date: 'Fri, 24 May 2013 00:00:00 GMT', 'x-amz-storage-class': 'REDUCED_REDUNDANCY' },
    }), '98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd');
});

test('la région se lit dans l’adresse des services courants', () => {
    for (const [hote, region] of [
        ['s3.eu-west-3.amazonaws.com', 'eu-west-3'], ['s3.amazonaws.com', 'us-east-1'], ['s3.fr-par.scw.cloud', 'fr-par'],
        ['s3.gra.io.cloud.ovh.net', 'gra'], ['s3.eu-central-003.backblazeb2.com', 'eu-central-003'],
        ['s3.eu-west-2.wasabisys.com', 'eu-west-2'], ['abc123.r2.cloudflarestorage.com', 'auto'], ['192.168.1.20', 'us-east-1'],
    ]) assert.strictEqual(regionDe(hote), region, hote);
});

// ── Un petit serveur S3 ──────────────────────────────────────
const CLE = 'cle-de-test', SECRET = 'secret-de-test', PHRASE = 'trois lapins bleus';
let serveur, base, objets, recus, mode;
const xml = (code, plus = '') => `<?xml version="1.0"?><Error><Code>${code}</Code>${plus}</Error>`;
before(async () => {
    serveur = http.createServer((req, res) => {
        const morceaux = [];
        req.on('data', (d) => morceaux.push(d)).on('end', () => {
            const corps = Buffer.concat(morceaux), u = new URL(req.url, 'http://' + req.headers.host);
            recus.push(`${req.method} ${req.url}`);
            const fin = (c, t = '') => { res.writeHead(c); res.end(t); };
            const h = req.headers, date = h['x-amz-date'];
            const quand = new Date(date.replace(/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/, '$1-$2-$3T$4:$5:$6Z'));
            if (mode === 'region') return fin(400, xml('AuthorizationHeaderMalformed', '<Region>gra</Region>'));
            if (mode === 'interdit') return fin(403, xml('AccessDenied'));
            if (mode === 'heure') return fin(403, xml('RequestTimeTooSkewed'));
            if (h['x-amz-content-sha256'] !== crypto.createHash('sha256').update(corps).digest('hex')) return fin(400, xml('XAmzContentSHA256Mismatch'));
            const attendu = signer({ method: req.method, url: u, corps: h['x-amz-content-sha256'], cle: CLE, secret: SECRET, region: 'fr-par', quand }).Authorization;
            if (h.authorization !== attendu) return fin(403, xml('SignatureDoesNotMatch'));
            const [, compartiment, ...reste] = u.pathname.split('/').map(decodeURIComponent);
            if (compartiment !== 'mes-copies') return fin(404, xml('NoSuchBucket'));
            const nom = reste.join('/');
            if (!nom) {
                // Deux par page, pour éprouver la suite.
                const tous = [...objets.keys()].filter((k) => k.startsWith(u.searchParams.get('prefix'))).sort();
                const d = Number((u.searchParams.get('continuation-token') || 'suite&0').split('&')[1]);
                return fin(200, '<ListBucketResult>' + tous.slice(d, d + 2).map((k) => `<Contents><Key>${k.replace(/&/g, '&amp;')}</Key></Contents>`).join('')
                    + (d + 2 < tous.length ? `<NextContinuationToken>suite&amp;${d + 2}</NextContinuationToken>` : '') + '</ListBucketResult>');
            }
            if (req.method === 'PUT') { objets.set(nom, corps); return fin(200); }
            if (req.method === 'DELETE') { objets.delete(nom); return fin(204); }
            return objets.has(nom) ? fin(200, objets.get(nom)) : fin(404, xml('NoSuchKey'));
        });
    });
    await new Promise((r) => serveur.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${serveur.address().port}`;
});
after(() => { serveur.close(); fs.rmSync(TMP, { recursive: true, force: true }); });
beforeEach(() => { objets = new Map(); recus = []; mode = ''; for (const k of VARIABLES) delete process.env[k]; W.oublier(); });

const regler = (plus = {}) => W.enregistrer({ type: 's3', url: base, compartiment: 'mes-copies', region: 'fr-par', dossier: '/Sauvegardes d’Inko/', utilisateur: CLE, motDePasse: SECRET, phrase: PHRASE, ...plus });
const envoyer = (nom = 'inko-backup-2026-12-23.json', garder = 14) => W.copier(nom, '{"accounts":[]}', { chiffrer: B.encrypt, garder, garderAvant: 10 });
const muet = async (f) => { const c = console.error; console.error = () => {}; try { return await f(); } finally { console.error = c; } };

test('la copie part chiffrée, se range dans le dossier choisi, et revient', async () => {
    regler();
    const r = await envoyer();
    assert.deepStrictEqual([r.ok, r.erreur], [true, undefined]);
    const octets = objets.get('Sauvegardes d’Inko/inko-backup-2026-12-23.json.enc');
    assert.strictEqual(octets.subarray(0, 8).toString(), 'INKOENC1');
    assert.strictEqual(B.decrypt(octets, PHRASE).toString(), '{"accounts":[]}');
    assert.strictEqual(await W.recuperer(), 'inko-backup-2026-12-23-distante.json.enc');
    assert.ok(!recus.some((x) => x.includes(SECRET)));
});

test('la rotation efface les plus vieilles, au-delà d’une page de liste, et rien d’autre', async () => {
    regler({ dossier: '' });
    objets.set('inko-photos.zip', Buffer.from('à moi'));
    for (let j = 1; j <= 5; j++) await envoyer(`inko-backup-2026-12-0${j}.json`, 3);
    assert.deepStrictEqual([...objets.keys()].sort(), ['inko-backup-2026-12-03.json.enc', 'inko-backup-2026-12-04.json.enc', 'inko-backup-2026-12-05.json.enc', 'inko-photos.zip']);
});

test('chaque refus dit quoi corriger', async () => {
    const essai = async (attendu, plus = {}, m = '') => { regler(plus); mode = m; const r = await muet(() => envoyer()); mode = ''; assert.match(r.erreur, attendu); };
    await essai(/Clé refusée/, { motDePasse: 'autre' });
    await essai(/Compartiment introuvable/, { compartiment: 'pas-le-bon' });
    await essai(/ce compartiment est dans « gra »/, {}, 'region');
    await essai(/n’a pas le droit/, {}, 'interdit');
    await essai(/heure de cet ordinateur/, {}, 'heure');
});

test('le formulaire refuse ce qui ne marcherait pas', () => {
    const non = (plus, attendu) => assert.throws(() => regler(plus), attendu);
    non({ url: 'http://s3.exemple.fr' }, /https/);
    non({ url: base + '/mes-copies' }, /leurs champs/);
    non({ compartiment: 'Mes Copies' }, /compartiment invalide/);
    non({ dossier: '../ailleurs' }, /Dossier invalide/);
    non({ region: 'fr par' }, /Région invalide/);
    non({ utilisateur: '' }, /Identifiant de clé/);
    non({ motDePasse: '' }, /Clé secrète requise/);
    non({ phrase: 'court' }, /trop courte/);
    non({ type: 'ftp' }, /Type de copie/);
});

test('la clé enregistrée reste sur place : jamais montrée, ni envoyée à une autre adresse', () => {
    regler();
    const tout = JSON.stringify(W.etat()) + fs.readFileSync(W._internes.FICHIER, 'utf8');
    assert.ok(!tout.includes(SECRET) && !tout.includes(PHRASE));
    assert.strictEqual(W.etat().type, 's3');
    regler({ motDePasse: '', phrase: '', dossier: 'autre' });   // même service, même clé
    assert.strictEqual(W.etat().dossier, 'autre');
    assert.throws(() => regler({ motDePasse: '', url: 'https://s3.exemple.fr' }), /Clé secrète requise/);
    assert.throws(() => W.enregistrer({ type: 'webdav', url: base, utilisateur: CLE, phrase: PHRASE }), /Mot de passe requis/);
});

test('un réglage d’avant garde son WebDAV, et les variables du serveur passent devant', async () => {
    W.enregistrer({ url: base + '/dav/', utilisateur: 'ines', motDePasse: 'x', phrase: PHRASE });
    const j = JSON.parse(fs.readFileSync(W._internes.FICHIER, 'utf8')); delete j.type;
    fs.writeFileSync(W._internes.FICHIER, JSON.stringify(j));
    assert.strictEqual(W.etat().type, 'webdav');
    Object.assign(process.env, { BACKUP_S3_URL: base, BACKUP_S3_BUCKET: 'mes-copies', BACKUP_S3_REGION: 'fr-par', BACKUP_S3_KEY: CLE, BACKUP_S3_SECRET: SECRET, BACKUP_PASSPHRASE: PHRASE });
    assert.deepStrictEqual([W.etat().type, W.etat().parEnv], ['s3', true]);
    assert.strictEqual((await envoyer()).ok, true);
    assert.throws(() => regler(), /BACKUP_S3_URL/);
    process.env.BACKUP_S3_BUCKET = 'NON';
    assert.match((await muet(() => envoyer())).erreur, /compartiment invalide/);
});
