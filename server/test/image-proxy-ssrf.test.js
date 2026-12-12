// ============================================================
// server/test/image-proxy-ssrf.test.js — comportement du proxy d'images
// ------------------------------------------------------------
// `cache-images.test.js` lit le code SOURCE et cherche des motifs : il prouve
// que certaines lignes existent, pas que le proxy refuse ce qu'il doit
// refuser. Ici on EXÉCUTE `proxy` avec une fausse requête et une fausse
// réponse, sans réseau : `curl` (execFile) et le DNS sont remplacés.
//
// Ce qui est protégé : le proxy relaie une URL fournie par le client, depuis
// l'IP du hub. Il ne doit jamais atteindre le réseau interne (SSRF), ni un
// hôte hors liste blanche, ni lancer curl quand le cache suffit.
'use strict';

// Avant tout `require` du contrôleur : le cache disque écrirait dans le
// dossier de l'utilisateur, et ces tests ne doivent rien laisser derrière eux.
process.env.IMG_DISK_CACHE = '0';
process.env.NODE_ENV = 'test';

const { test, beforeEach } = require('node:test');
const assert = require('node:assert');
const childProcess = require('child_process');
const dns = require('dns');

// ── Doubles ──────────────────────────────────────────────────
// Le contrôleur extrait `execFile` À SON CHARGEMENT : il faut donc le
// remplacer avant le `require`.
let appelsCurl = [];
// Le corps rendu doit etre une VRAIE image : depuis que le proxy lit les
// octets au lieu de croire l'extension de l'URL, un remplissage
// quelconque est refuse (502) et les assertions de ce fichier portaient
// alors sur le mauvais echec. Un en-tete PNG suffit — ce qu'on teste
// ici, c'est le filtrage des hotes, pas le decodage.
const PNG = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
    Buffer.alloc(120, 1),
]);
// Le proxy passe `-w <format>` à curl, qui écrit après le corps le code HTTP
// et, pour une redirection, l'adresse visée. Le double rend la même chose.
// `redirections` fait répondre un 302 à une adresse donnée.
let redirections = new Map();
function sortieCurl(args, corps, code = '200', cible = '') {
    const i = args.indexOf('-w');
    if (i < 0) return corps;
    const fin = args[i + 1].replace('%{http_code}', code).replace('%{redirect_url}', cible);
    return Buffer.concat([corps, Buffer.from(fin)]);
}
childProcess.execFile = (cmd, args, opts, cb) => {
    appelsCurl.push({ cmd, args });
    const url = args[args.length - 1];
    if (redirections.has(url)) return cb(null, sortieCurl(args, Buffer.alloc(0), '302', redirections.get(url)));
    cb(null, sortieCurl(args, PNG));
};

// `dns.promises.lookup` est lu à chaque appel : on peut le piloter par test.
let reponseDns = [{ address: '93.184.216.34', family: 4 }];
let appelsDns = [];
dns.promises.lookup = async (hote) => {
    appelsDns.push(hote);
    if (reponseDns instanceof Error) throw reponseDns;
    return reponseDns;
};

const { proxy } = require('../controllers/image.controller');

/** Fausse réponse Express : enregistre statut, en-têtes et corps. */
function fausseReponse() {
    const r = { statut: 200, entetes: {}, corps: null, fini: false };
    r.status = (s) => { r.statut = s; return r; };
    r.set = (k, v) => { r.entetes[k] = v; return r; };
    r.end = (b) => { r.corps = b ?? null; r.fini = true; return r; };
    return r;
}

async function appeler(url, extra = {}) {
    const res = fausseReponse();
    await proxy({ query: { u: url, ...extra } }, res);
    return res;
}

beforeEach(() => {
    appelsCurl = [];
    appelsDns = [];
    reponseDns = [{ address: '93.184.216.34', family: 4 }];
    redirections = new Map();
    delete process.env.IMG_PROXY_OPEN;
    delete process.env.IMG_PROXY_ALLOW;
});

// ══════════════════════ Forme de l'URL ══════════════════════

test('sans URL, ou hors http(s), le proxy répond 400 sans rien contacter', async () => {
    for (const u of [undefined, '', 'ftp://mangadex.org/a.png', 'file:///etc/passwd',
        'javascript:alert(1)', '//mangadex.org/a.png']) {
        const res = await appeler(u);
        assert.strictEqual(res.statut, 400, `u=${u}`);
    }
    assert.strictEqual(appelsCurl.length, 0);
    assert.strictEqual(appelsDns.length, 0);
});

test('une URL illisible répond 400', async () => {
    const res = await appeler('http://');
    assert.strictEqual(res.statut, 400);
});

// ══════════════════════ Liste blanche ══════════════════════

test('un hôte hors liste blanche est refusé (403, domain-blocked)', async () => {
    const res = await appeler('https://exemple-inconnu.test/a.png');
    assert.strictEqual(res.statut, 403);
    assert.strictEqual(res.entetes['X-Inko-Proxy'], 'domain-blocked');
    // On compte les appels POUR CETTE URL, pas tous les appels.
    // Le compteur global est remis a zero avant chaque test, mais des
    // requetes lancees par un test precedent peuvent encore retomber
    // dedans : la CI a vu 7 la ou le local voyait 0, parce que son cache
    // disque est vide et que les memes tests y font donc des appels
    // reseau. Une assertion qui depend de ce qui traine est une
    // assertion qui echouera un jour, sur une machine ou l'autre.
    const pourCetHote = (l) => l.filter((x) => JSON.stringify(x).includes('exemple-inconnu.test'));
    assert.strictEqual(pourCetHote(appelsCurl).length, 0);
    assert.strictEqual(pourCetHote(appelsDns).length, 0,
        'le DNS ne doit pas être interrogé pour un hôte refusé');
});

test('un sous-domaine d’un domaine autorisé passe', async () => {
    const res = await appeler('https://cdn.mangadex.network/ok-sous-domaine.png');
    assert.strictEqual(res.statut, 200);
    assert.strictEqual(appelsCurl.length, 1);
});

test('un hôte qui ne fait que TERMINER par le nom autorisé est refusé', async () => {
    // `evilmangadex.org` finit par `mangadex.org` sans en être un sous-domaine.
    const res = await appeler('https://evilmangadex.org/a.png');
    assert.strictEqual(res.statut, 403);
    assert.strictEqual(res.entetes['X-Inko-Proxy'], 'domain-blocked');
});

test('IMG_PROXY_ALLOW ajoute un domaine, sans en ouvrir d’autres', async () => {
    process.env.IMG_PROXY_ALLOW = 'cdn-perso.test, autre.test';
    const ok = await appeler('https://img.cdn-perso.test/allow.png');
    assert.strictEqual(ok.statut, 200);
    const non = await appeler('https://voisin.test/a.png');
    assert.strictEqual(non.statut, 403);
});

// ══════════════════════ Anti-SSRF : IP littérales ══════════════════════
// IMG_PROXY_OPEN=1 lève la liste blanche : ce qui reste est la défense
// anti-SSRF seule, celle qu'on veut vérifier ici.

const IP_INTERNES = [
    'http://127.0.0.1/a.png',
    'http://0.0.0.0/a.png',
    'http://10.0.0.5/a.png',
    'http://172.16.0.1/a.png',
    'http://172.31.255.255/a.png',
    'http://192.168.1.1/a.png',
    'http://169.254.169.254/latest/meta-data/',   // métadonnées cloud
    'http://100.64.0.1/a.png',                    // CGNAT
    'http://224.0.0.1/a.png',                     // multicast
    'http://[::1]/a.png',
    'http://[::]/a.png',
    'http://[fe80::1]/a.png',
    'http://[fc00::1]/a.png',
    'http://[fd12:3456::1]/a.png',
];

for (const url of IP_INTERNES) {
    test(`IP interne refusée : ${url}`, async () => {
        process.env.IMG_PROXY_OPEN = '1';
        const res = await appeler(url);
        assert.strictEqual(res.statut, 403);
        assert.strictEqual(appelsCurl.length, 0, 'curl ne doit jamais être lancé');
    });
}

test('IPv4 mappée en IPv6 vers une adresse interne refusée', async () => {
    // `new URL` normalise `::ffff:127.0.0.1` en `::ffff:7f00:1` : la forme
    // pointée que le contrôleur attend n'arrive donc jamais telle quelle.
    // Contournement SSRF : 200 au lieu de 403 (IMG_PROXY_OPEN=1, ou domaine
    // autorisé qui résout vers cette adresse).
    process.env.IMG_PROXY_OPEN = '1';
    for (const url of ['http://[::ffff:127.0.0.1]/a.png', 'http://[::ffff:169.254.169.254]/a.png',
        'http://[::ffff:10.0.0.1]/a.png']) {
        const res = await appeler(url);
        assert.strictEqual(res.statut, 403, url);
    }
    assert.strictEqual(appelsCurl.length, 0);
});

test('bornes des plages privées : 172.15 et 172.32 sont publiques', async () => {
    process.env.IMG_PROXY_OPEN = '1';
    const a = await appeler('http://172.15.0.1/borne-a.png');
    const b = await appeler('http://172.32.0.1/borne-b.png');
    assert.strictEqual(a.statut, 200);
    assert.strictEqual(b.statut, 200);
});

test('une IP publique littérale passe, sans épinglage DNS', async () => {
    process.env.IMG_PROXY_OPEN = '1';
    const res = await appeler('http://93.184.216.34/publique.png');
    assert.strictEqual(res.statut, 200);
    assert.strictEqual(appelsDns.length, 0);
    assert.ok(!appelsCurl[0].args.includes('--resolve'));
});

test('localhost et *.localhost sont refusés sans résolution DNS', async () => {
    process.env.IMG_PROXY_OPEN = '1';
    for (const url of ['http://localhost/a.png', 'http://LOCALHOST:8088/a.png', 'http://api.localhost/a.png']) {
        const res = await appeler(url);
        assert.strictEqual(res.statut, 403, url);
    }
    assert.strictEqual(appelsDns.length, 0);
    assert.strictEqual(appelsCurl.length, 0);
});

// ══════════════════════ Anti-SSRF : résolution DNS ══════════════════════

test('un domaine autorisé qui résout vers une IP privée est refusé', async () => {
    reponseDns = [{ address: '127.0.0.1', family: 4 }];
    const res = await appeler('https://mangadex.org/dns-prive.png');
    assert.strictEqual(res.statut, 403);
    assert.strictEqual(appelsCurl.length, 0);
});

test('UNE seule IP privée parmi plusieurs réponses DNS suffit à refuser', async () => {
    reponseDns = [{ address: '93.184.216.34', family: 4 }, { address: '10.0.0.1', family: 4 }];
    const res = await appeler('https://mangadex.org/dns-mixte.png');
    assert.strictEqual(res.statut, 403);
    assert.strictEqual(appelsCurl.length, 0);
});

test('une résolution DNS qui échoue est un refus, pas un passage', async () => {
    reponseDns = new Error('ENOTFOUND');
    const res = await appeler('https://mangadex.org/dns-echec.png');
    assert.strictEqual(res.statut, 403);
    assert.strictEqual(appelsCurl.length, 0);
});

test('une réponse DNS vide est un refus', async () => {
    reponseDns = [];
    const res = await appeler('https://mangadex.org/dns-vide.png');
    assert.strictEqual(res.statut, 403);
});

test('curl reçoit l’IP vérifiée (anti DNS rebinding) et le bon Referer', async () => {
    const res = await appeler('https://mangadex.org/epingle.png');
    assert.strictEqual(res.statut, 200);
    const { args } = appelsCurl[0];
    const i = args.indexOf('--resolve');
    assert.ok(i >= 0, '--resolve manquant');
    assert.strictEqual(args[i + 1], 'mangadex.org:443:93.184.216.34');
    assert.strictEqual(args[args.indexOf('-e') + 1], 'https://mangadex.org/');
    assert.strictEqual(args[args.length - 1], 'https://mangadex.org/epingle.png');
});

// ══════════════════════ Redirections ══════════════════════
// curl ne suit plus les redirections seul (`-L`) : avec lui, seule la
// première adresse passait le contrôle, et un 302 vers 169.254.169.254
// (métadonnées cloud) ou le réseau local était suivi sans question.

test('curl ne suit jamais une redirection lui-même', async () => {
    await appeler('https://mangadex.org/sans-L.png');
    assert.ok(!appelsCurl[0].args.includes('-L'));
    assert.ok(!appelsCurl[0].args.includes('--location'));
});

test('une redirection vers une IP privée est refusée, sans la contacter', async () => {
    redirections.set('https://mangadex.org/vers-metadonnees.png', 'http://169.254.169.254/latest/meta-data/');
    const res = await appeler('https://mangadex.org/vers-metadonnees.png');
    assert.strictEqual(res.statut, 502);
    assert.strictEqual(appelsCurl.length, 1, 'le saut vers l’adresse privée ne doit pas être tenté');
});

test('une redirection vers un hôte qui résout en privé est refusée', async () => {
    redirections.set('https://mangadex.org/vers-interne.png', 'https://interne.mangadex.org/x.png');
    const lookupPublic = dns.promises.lookup;
    dns.promises.lookup = async (hote) => {
        appelsDns.push(hote);
        return hote === 'interne.mangadex.org' ? [{ address: '10.1.2.3', family: 4 }] : reponseDns;
    };
    try {
        const res = await appeler('https://mangadex.org/vers-interne.png');
        assert.strictEqual(res.statut, 502);
        assert.strictEqual(appelsCurl.length, 1);
        assert.ok(appelsDns.some((h) => h === 'interne.mangadex.org'), 'la cible doit être résolue et vérifiée');
    } finally {
        dns.promises.lookup = lookupPublic;
    }
});

test('une redirection publique est suivie, avec la nouvelle IP épinglée', async () => {
    redirections.set('https://mangadex.org/deplacee.png', 'https://uploads.mangadex.org/ici.png');
    const res = await appeler('https://mangadex.org/deplacee.png');
    assert.strictEqual(res.statut, 200);
    assert.strictEqual(appelsCurl.length, 2);
    const { args } = appelsCurl[1];
    assert.strictEqual(args[args.length - 1], 'https://uploads.mangadex.org/ici.png');
    assert.strictEqual(args[args.indexOf('--resolve') + 1], 'uploads.mangadex.org:443:93.184.216.34');
});

test('une boucle de redirections s’arrête', async () => {
    redirections.set('https://mangadex.org/boucle.png', 'https://mangadex.org/boucle.png');
    const res = await appeler('https://mangadex.org/boucle.png');
    assert.strictEqual(res.statut, 502);
    assert.strictEqual(appelsCurl.length, 5, 'quatre redirections au plus, comme --max-redirs 4');
});

// ══════════════════════ Cache ══════════════════════

test('MISS puis HIT : la deuxième demande ne relance pas curl', async () => {
    const url = 'https://mangadex.org/cache-miss-hit.png';
    const a = await appeler(url);
    assert.strictEqual(a.statut, 200);
    assert.strictEqual(a.entetes['X-Inko-Cache'], 'MISS');
    assert.strictEqual(a.entetes['Content-Type'], 'image/png');
    const b = await appeler(url);
    assert.strictEqual(b.entetes['X-Inko-Cache'], 'HIT');
    assert.strictEqual(appelsCurl.length, 1);
});

test('cache=seul : 404 ABSENT, sans curl ni DNS', async () => {
    const res = await appeler('https://mangadex.org/jamais-vue.png', { cache: 'seul' });
    assert.strictEqual(res.statut, 404);
    assert.strictEqual(res.entetes['X-Inko-Cache'], 'ABSENT');
    assert.strictEqual(res.entetes['Cache-Control'], 'no-store');
    assert.strictEqual(appelsCurl.length, 0);
    assert.strictEqual(appelsDns.length, 0);
});

test('cache=seul sert une image déjà en cache, sans curl', async () => {
    const url = 'https://mangadex.org/cache-seul-hit.png';
    await appeler(url);
    appelsCurl = [];
    const res = await appeler(url, { cache: 'seul' });
    assert.strictEqual(res.statut, 200);
    assert.strictEqual(res.entetes['X-Inko-Cache'], 'HIT');
    assert.strictEqual(appelsCurl.length, 0);
});

test('cache=seul respecte la liste blanche', async () => {
    const res = await appeler('https://exemple-inconnu.test/a.png', { cache: 'seul' });
    assert.strictEqual(res.statut, 403);
});

// ══════════════════════ Échec amont ══════════════════════

test('curl en échec : 502 source-error, jamais un faux GIF', async () => {
    const reel = childProcess.execFile;
    childProcess.execFile = (cmd, args, opts, cb) => cb(new Error('curl: (28) timeout'));
    try {
        // Le contrôleur a déjà extrait `execFile` : on vérifie donc via un
        // module rechargé, pour que le double d'échec soit bien pris en compte.
        const chemin = require.resolve('../controllers/image.controller');
        delete require.cache[chemin];
        const { proxy: proxyEchec } = require('../controllers/image.controller');
        const res = fausseReponse();
        await proxyEchec({ query: { u: 'https://mangadex.org/echec-amont.png' } }, res);
        assert.strictEqual(res.statut, 502);
        assert.strictEqual(res.entetes['X-Inko-Proxy'], 'source-error');
        assert.strictEqual(res.entetes['Cache-Control'], 'no-store');
        assert.strictEqual(res.corps, null);
    } finally {
        childProcess.execFile = reel;
    }
});

test('une image de moins de 64 octets est traitée comme un échec', async () => {
    const reel = childProcess.execFile;
    childProcess.execFile = (cmd, args, opts, cb) => cb(null, sortieCurl(args, Buffer.alloc(10)));
    try {
        const chemin = require.resolve('../controllers/image.controller');
        delete require.cache[chemin];
        const { proxy: proxyVide } = require('../controllers/image.controller');
        const res = fausseReponse();
        await proxyVide({ query: { u: 'https://mangadex.org/image-vide.png' } }, res);
        assert.strictEqual(res.statut, 502);
    } finally {
        childProcess.execFile = reel;
    }
});

test('curl reçoit une adresse recomposée : sans identifiants, et sans développement des crochets', async () => {
    await appeler('https://u:p@mangadex.org/serie[1-100].png?v=1#x');
    assert.strictEqual(appelsCurl.length, 1);
    const { args } = appelsCurl[0];
    assert.strictEqual(args[args.length - 1], 'https://mangadex.org/serie[1-100].png?v=1');
    assert.ok(args.includes('--globoff'));
});
