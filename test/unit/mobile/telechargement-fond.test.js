// DL-07 — le téléchargement continue application fermée, et reprend après un
// redémarrage du téléphone.
//
// Le cœur (FileFond, Telechargeur) n'utilise aucune classe d'Android : il est
// compilé et lancé ici pour de vrai, contre un petit serveur. Chaque commande
// est un processus neuf, donc chaque passage est un « redémarrage ».
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { execFile, execFileSync } = require('child_process');

const RACINE = path.join(__dirname, '..', '..', '..');
const SOURCES = path.join(RACINE, 'android', 'app', 'src', 'main', 'java', 'app', 'inko', 'mobile');

const outil = (nom) => {
    const chez = process.env.JAVA_HOME && path.join(process.env.JAVA_HOME, 'bin', nom);
    return chez && fs.existsSync(chez) ? chez : nom;
};
let java = true;
try { execFileSync(outil('javac'), ['-version'], { stdio: 'ignore' }); } catch (e) { java = false; }
// Le runner de GitHub a une JDK : son absence y serait un contrôle perdu, pas une excuse.
const sauter = !java && !process.env.CI && 'pas de JDK sur ce poste';

const PAGE = Buffer.alloc(40000, 7);
let dossier, classes, serveur, base, demandes = [], reponse = null;

before(async () => {
    if (sauter) return;
    dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-fond-'));
    classes = path.join(dossier, 'classes');
    execFileSync(outil('javac'), ['-encoding', 'UTF-8', '-d', classes, path.join(SOURCES, 'FileFond.java'), path.join(SOURCES, 'Telechargeur.java'), path.join(SOURCES, 'Cbz.java'), path.join(RACINE, 'test', 'helpers', 'EssaiFond.java')], { stdio: ['ignore', 'ignore', 'inherit'] });
    serveur = http.createServer((req, res) => {
        demandes.push(req.url);
        const r = reponse?.(req, res);
        if (r === false || res.writableEnded) return;
        res.writeHead(200, { 'content-type': 'image/webp', 'content-length': PAGE.length });
        res.end(PAGE);
    });
    await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok));
    base = `http://127.0.0.1:${serveur.address().port}`;
});
after(() => { serveur?.close(); if (dossier) fs.rmSync(dossier, { recursive: true, force: true }); });

/** Un essai neuf : son dossier, et de quoi lancer une commande dedans. */
function telephone(r = null) {
    demandes = []; reponse = r;
    const la = fs.mkdtempSync(path.join(dossier, 'tel-'));
    const lancer = (...args) => new Promise((ok, non) => execFile(outil('java'), ['-Dfile.encoding=UTF-8', '-Dstdout.encoding=UTF-8', '-cp', classes, 'app.inko.mobile.EssaiFond', args[0], la, ...args.slice(1).map(String)], { env: { ...process.env, JAVA_TOOL_OPTIONS: '', _JAVA_OPTIONS: '', LC_ALL: 'C.UTF-8' } }, (e, out, err) => (e ? non(new Error(err || e.message)) : ok(out.replace(/\r\n/g, '\n')))));
    return { la, lancer, pages: (n, p = 'p') => Array.from({ length: n }, (_, i) => `${base}/${p}${i}.webp`) };
}
const noms = (la, ch) => fs.readdirSync(path.join(la, 'chapitres', ch)).sort();

test('coupé au milieu, le chapitre reprend à la page suivante', { skip: sauter }, async () => {
    const t = telephone();
    await t.lancer('deposer', 'un', '', '', ...t.pages(5));
    assert.match(await t.lancer('tourner', 3), /passage ARRET/);
    const avant = noms(t.la, 'un');
    assert.ok(avant.length > 0 && avant.length < 5, String(avant));
    demandes = [];

    const fin = await t.lancer('tourner', 99);
    assert.match(fin, /fin un OK/);
    assert.match(fin, /etat un .*fini=true absentes=0/);
    assert.deepEqual(noms(t.la, 'un'), ['0000.webp', '0001.webp', '0002.webp', '0003.webp', '0004.webp']);
    assert.equal(demandes.length, 5 - avant.length, 'aucune page déjà prise n’est redemandée');
});

test('une image coupée en route n’est jamais gardée', { skip: sauter }, async () => {
    let coupe = true;
    const t = telephone((req, res) => {
        if (!coupe || req.url !== '/p1.webp') return;
        res.writeHead(200, { 'content-type': 'image/webp', 'content-length': PAGE.length });
        res.write(PAGE.subarray(0, 9000));
        setTimeout(() => res.destroy(), 30);
        return false;
    });
    await t.lancer('deposer', 'un', '', '', ...t.pages(3));
    const out = await t.lancer('tourner', 99);
    assert.match(out, /fin un RESEAU/);
    assert.match(out, /essais=1 bloque=false/);
    assert.deepEqual(noms(t.la, 'un'), ['0000.webp'], 'ni la moitié d’image, ni son brouillon');
    coupe = false;
    assert.match(await t.lancer('tourner', 99), /fini=true absentes=0 essais=0/);
});

test('une page que le site n’a plus manque, sans arrêter les autres', { skip: sauter }, async () => {
    const t = telephone((req, res) => { if (req.url === '/p1.webp') { res.writeHead(404); res.end(); } });
    await t.lancer('deposer', 'un', '', '', ...t.pages(3));
    assert.match(await t.lancer('tourner', 99), /etat un .*fini=true absentes=1 .* 0000\.webp:40000 - 0002\.webp:40000/);
});

test('un site qui refuse tout : trois essais, puis la file passe au suivant', { skip: sauter }, async () => {
    const t = telephone((req, res) => { if (req.url.startsWith('/non')) { res.writeHead(403); res.end(); } });
    await t.lancer('deposer', 'refuse', '', '', ...t.pages(2, 'non'));
    await t.lancer('deposer', 'bon', '', '', ...t.pages(2));
    const un = await t.lancer('tourner', 99);
    assert.match(un, /fin refuse REFUS[\s\S]*fin bon OK/);
    await t.lancer('tourner', 99);
    assert.match(await t.lancer('tourner', 99), /etat refuse .*essais=3 bloque=true/);
    demandes = [];
    await t.lancer('tourner', 99);
    assert.deepEqual(demandes, [], 'on n’insiste plus');
    // Confié de nouveau, il repart de zéro.
    assert.match(await t.lancer('deposer', 'refuse', '', '', ...t.pages(2)), /etat refuse .*essais=0 bloque=false/);
});

test('la page de connexion d’une gare n’est pas une planche', { skip: sauter }, async () => {
    const t = telephone((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<h1>Wi-Fi</h1>'); });
    await t.lancer('deposer', 'un', '', '', ...t.pages(2));
    assert.match(await t.lancer('tourner', 99), /fin un RESEAU/);
    assert.deepEqual(noms(t.la, 'un'), []);
});

test('un site éteint : une seule attente pour tous ses chapitres', { skip: sauter }, async () => {
    const t = telephone((req, res) => { if (req.url.startsWith('/mort')) { res.writeHead(503); res.end(); } });
    for (const n of ['a', 'b', 'c']) await t.lancer('deposer', n, '', '', ...t.pages(2, 'mort'));
    const out = await t.lancer('tourner', 99);
    assert.equal(demandes.length, 2, 'deux demandes pour trois chapitres');
    assert.equal([...out.matchAll(/essais=1 bloque=false/g)].length, 3);
});

test('un chapitre que personne n’a demandé attend son tour de Wi-Fi', { skip: sauter }, async () => {
    const t = telephone();
    await t.lancer('deposer', 'seul-1', '', '', ...t.pages(1));
    await t.lancer('deposer', 'choisi', '', '', ...t.pages(1));
    const out = await t.lancer('tourner', 99);
    assert.match(out, /etat seul-1 .*fini=false .*essais=0/);
    assert.match(out, /etat choisi .*fini=true/);
});

test('les adresses ont expiré pendant la nuit : elles sont redemandées une fois', { skip: sauter }, async () => {
    const vu = [];
    const repondre = (corps) => (req, res) => {
        if (/vieux/.test(req.url)) { res.writeHead(403); res.end(); return; }
        if (!req.url.includes('/pages') && !req.url.startsWith('/at-home')) return;
        vu.push(req.headers.authorization || '');
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(corps).replace(/\//g, '\\/'));
    };
    // Le hub : `pages[].url`, avec son jeton.
    const hub = telephone(repondre({ url: 'ailleurs', pages: [0, 1, 2].map((i) => ({ page: i, url: `${base}/neuf${i}.webp`, urlSaver: null })) }));
    await hub.lancer('deposer', 'un', base + '/api', base + '/api/sources/x/chapters/1/pages', ...hub.pages(3, 'vieux'));
    assert.match(await hub.lancer('tourner', 99), /etat un .*fini=true absentes=0/);
    assert.deepEqual(vu, ['Bearer secret'], 'une seule fois, avec le jeton du téléphone');
    // MangaDex, sans hub : une adresse à recomposer, sans jeton.
    vu.length = 0;
    const seul = telephone(repondre({ result: 'ok', baseUrl: base, chapter: { hash: 'abc', data: ['1.webp', '2.webp'], dataSaver: ['p.webp', 'q.webp'] } }));
    await seul.lancer('deposer', 'deux', '', base + '/at-home/server/1', ...seul.pages(2, 'vieux'));
    assert.match(await seul.lancer('tourner', 99), /etat deux .*fini=true absentes=0/);
    assert.deepEqual(vu, [''], 'une seule fois, et sans le jeton du hub');
    assert.deepEqual(demandes.filter((d) => d.startsWith('/data')), ['/data/abc/1.webp', '/data/abc/2.webp']);
});

test('avec un hub : sa copie d’abord, le site ensuite, le hub à sa place s’il le faut', { skip: sauter }, async () => {
    const t = telephone((req, res) => {
        const u = new URL(req.url, base);
        if (u.pathname === '/api/img') {
            const page = new URL(u.searchParams.get('u')).pathname;
            if (u.searchParams.get('cache') === 'seul' && page !== '/p0.webp') { res.writeHead(404); res.end(); }
            return;
        }
        if (u.pathname !== '/p1.webp') { res.writeHead(403); res.end(); }
    });
    await t.lancer('deposer', 'un', base + '/api', '', ...t.pages(4));
    assert.match(await t.lancer('tourner', 99), /fini=true absentes=0/);
    const court = demandes.map((d) => (d.startsWith('/api') ? (d.includes('cache=seul') ? 'copie' : 'hub') : 'site'));
    assert.deepEqual(court, ['copie', 'copie', 'site', 'copie', 'site', 'hub', 'copie', 'hub'], 'un site qui refuse n’est pas redemandé');
});

test('le site refuse et le hub est éteint : on attend, on ne perd pas la page', { skip: sauter }, async () => {
    const t = telephone((req, res) => { res.writeHead(403); res.end(); });
    await t.lancer('deposer', 'un', 'http://127.0.0.1:9/api', '', ...t.pages(2));
    assert.match(await t.lancer('tourner', 99), /fin un RESEAU/);
});

test('ranger, retirer, effacer ; un nom de dossier ne sort pas du bac', { skip: sauter }, async () => {
    const t = telephone();
    for (const n of ['a', 'b', 'c']) await t.lancer('deposer', n, '', '', ...t.pages(1, n));
    const rangs = (s) => [...s.matchAll(/^etat (\w+)/gm)].map((m) => m[1]);
    assert.deepEqual(rangs(await t.lancer('ordonner', 'c', 'inconnu', 'a')), ['c', 'a', 'b']);
    assert.match(await t.lancer('tourner', 99), /fin c OK[\s\S]*fin a OK[\s\S]*fin b OK/);
    assert.deepEqual(rangs(await t.lancer('oublier', 'c')), ['a', 'b']);
    assert.deepEqual(noms(t.la, 'c'), ['0000.webp'], 'les pages restent');
    await t.lancer('effacer', 'a');
    assert.equal(fs.existsSync(path.join(t.la, 'chapitres', 'a')), false);
    for (const nom of ['../dehors', 'a/b', '', 'x'.repeat(121)]) await assert.rejects(t.lancer('deposer', nom, '', '', ...t.pages(1)), /Nom de chapitre refus/);
    assert.match(await t.lancer('ordonner'), /titre=Titre sur deux lignes/);
});

test('plus de place : on s’arrête avant de remplir le téléphone', { skip: sauter }, async () => {
    const t = telephone();
    await t.lancer('deposer', 'un', '', '', ...t.pages(2));
    assert.match(await t.lancer('tourner', 99, String(Number.MAX_SAFE_INTEGER)), /passage PLACE/);
    assert.deepEqual(demandes, []);
});

test('l’heure choisie : combien attendre, minuit compris', { skip: sauter }, async () => {
    const t = telephone();
    const minutes = async (...a) => Number((await t.lancer('plage', ...a)).trim().split('\n').pop());
    assert.deepEqual(await Promise.all([['22-7', 23, 10], ['22-7', 6, 59], ['22-7', 7, 0], ['22-7', 21, 45], ['9-17', 8, 30], ['9-17', 17, 0], ['5-5', 12, 0], ['', 12, 0]].map((x) => minutes(...x))),
        [0, 0, 900, 15, 30, 960, 0, 0]);
});

test('DL-06 : un chapitre devient un CBZ que toutes les liseuses ouvrent', { skip: sauter }, async () => {
    const JSZip = require(path.join(RACINE, 'web', 'assets', 'vendor', 'jszip.min.js'));
    const image = (i) => Buffer.from(Array.from({ length: 5000 + i * 777 }, (_, k) => (k * 31 + i * 7) % 256));
    const sha = (b) => BigInt('0x' + require('node:crypto').createHash('sha256').update(b).digest('hex')).toString(16);
    const t = telephone((req, res) => {
        const i = Number(/p(\d)/.exec(req.url)[1]);
        if (i === 1) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'content-type': i === 2 ? 'image/jpeg' : 'image/png' });
        res.end(image(i));
    });
    await t.lancer('deposer', 'un', '', '', ...t.pages(4));
    await t.lancer('tourner', 99);
    const cible = path.join(t.la, 'sortie.cbz');
    const lignes = (await t.lancer('cbz', 'un', 4, cible, 'L’été <3 & « Kanda » : tome 1/2.', '12.5')).trim().split('\n');

    assert.equal(lignes[0], `L’été 3 & « Kanda » tome 1 2|0012.5|${image(0).length + image(2).length + image(3).length}`, 'un nom que la carte mémoire accepte');
    assert.deepEqual(lignes.slice(1), [`.png 5000 ${sha(image(0))}`, 'absente', `.jpg ${image(2).length} ${sha(image(2))}`, `.png ${image(3).length} ${sha(image(3))}`],
        'chaque page se lit seule, sans ouvrir l’archive');

    const zip = await JSZip.loadAsync(fs.readFileSync(cible), { checkCRC32: true });
    assert.deepEqual(Object.keys(zip.files), ['001.png', '003.jpg', '004.png', 'ComicInfo.xml']);
    assert.ok((await zip.file('003.jpg').async('nodebuffer')).equals(image(2)));
    const info = await zip.file('ComicInfo.xml').async('string');
    assert.match(info, /<Series>L’été &lt;3 &amp; « Kanda » : tome 1\/2\.<\/Series>/);
    assert.match(info, /<Number>12\.5<\/Number>[\s\S]*<PageCount>2<\/PageCount>[\s\S]*<Publisher>mangadex</);
});

test('le manifeste, l’activité et les deux langues suivent', () => {
    const lire = (...p) => fs.readFileSync(path.join(RACINE, 'android', 'app', 'src', 'main', ...p), 'utf8');
    const manifeste = lire('AndroidManifest.xml');
    // Android 14 arrête net un service de premier plan sans type ni permission.
    for (const p of ['FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_DATA_SYNC', 'POST_NOTIFICATIONS']) assert.match(manifeste, new RegExp(`android\\.permission\\.${p}"`));
    assert.match(manifeste, /SystemForegroundService"\s+android:foregroundServiceType="dataSync"/);
    assert.match(manifeste, /TelechargementPause" android:exported="false"/);
    assert.match(lire('java', 'app', 'inko', 'mobile', 'MainActivity.java'), /registerPlugin\(TelechargementPlugin\.class\)/);
    // Une chaîne absente d'une langue fait refuser l'APK de publication.
    const noms = (d) => [...lire('res', d, 'strings.xml').matchAll(/<string name="([^"]+)">/g)].map((m) => m[1]).sort();
    const LANGUES = fs.readdirSync(path.join(RACINE, 'android', 'app', 'src', 'main', 'res')).filter((d) => /^values-[a-z]{2}$/.test(d));
    assert.ok(LANGUES.length >= 5, LANGUES.join());
    const connus = noms('values');
    for (const d of LANGUES) assert.deepEqual(noms(d), connus, d);
    const trous = (d) => [...lire('res', d, 'strings.xml').matchAll(/<string name="([^"]+)">([^<]*)</g)].map((m) => m[1] + ' ' + (m[2].match(/%\d\$[ds]/g) || []).sort().join()).sort();
    for (const d of LANGUES) assert.deepEqual(trous(d), trous('values'), 'mêmes nombres dans toutes les langues');
});
