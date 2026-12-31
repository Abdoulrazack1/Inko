// ============================================================
// test/unit/sources/gutendex-slash-et-tri.test.js — deux sources mortes pour un
// slash et un tri
// ------------------------------------------------------------
// Le bac a sable disait des deux Gutenberg : « pas de reponse en 20 s ».
// On en concluait que la source etait tombee. Elle repond en 80 ms.
//
// ── Le slash final n'est pas cosmetique ──
//
// Mesure du 9 novembre, curl, meme machine, meme instant :
//
//   /books/?page=1                              0,08 s
//   /books/?page=1&sort=popular                 0,08 s
//   /books?page=1&sort=popular                  PEND (30 s)
//   /books/78027/                               0,08 s
//   /books/78027                                PEND (22 s)
//
// `/books` sans slash rend un 301 vers `/books/`. Suivre cette
// redirection est gratuit — sauf avec un parametre derriere, ou la
// requete ne revient jamais. L'extension demandait exactement cette
// forme-la, sur les listes ET sur les fiches.
//
// ── Le tri est une preference, pas une exigence ──
//
//   /books/?languages=fr&page=1                 0,11 s
//   /books/?languages=fr&page=1&sort=popular    PEND (25 s)
//   /books/?languages=fr&page=1&sort=descending 503 apres 15 s
//
// Gutendex ne sait plus servir un tri combine a un filtre de langue.
// Attendre trente secondes puis echouer, c'est rendre une source morte
// pour un ordre d'affichage. On essaie le tri avec un delai court, et
// on retombe sur la requete qui, elle, repond.
//
// ── Apres ──
//
//   gutenberg      complet, 1 038 ms  (778 749 caracteres de texte)
//   gutenberg-fr   complet, 1 091 ms
//
// Contre 20 s de delai depasse et 40 s de partiel avant.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const RACINE = path.join(__dirname, '..', '..', '..');
const lire = (f) => fs.readFileSync(path.join(RACINE, 'extensions-community', f, 'index.js'), 'utf8')
    .replace(/\r\n/g, '\n');
// La note « Gutendex est muet » d'un essai ne doit pas servir au suivant.
const NOTE = path.join(fs.mkdtempSync(path.join(require('os').tmpdir(), 'inko-gutendex-')), 'inko-gutendex-muet.json');
process.env.TMPDIR = process.env.TEMP = process.env.TMP = path.dirname(NOTE);
const LES_DEUX = ['gutenberg', 'gutenberg-fr'];

test('aucune URL Gutendex ne part sans son slash final', () => {
    for (const f of LES_DEUX) {
        const src = lire(f);
        // Une URL construite vers /books suivie d'autre chose qu'un slash.
        const fautives = [...src.matchAll(/\$\{API\}\/books(?!\/)[^`]*/g)].map((m) => m[0]);
        assert.deepEqual(fautives, [],
            f + ' : ' + fautives.join(', ') + ' — sans slash, la redirection pend');
        assert.match(src, /\$\{API\}\/books\/\?/, f + ' : les listes passent par /books/?');
        assert.match(src, /\$\{API\}\/books\/\$\{encodeURIComponent\(id\)\}\//,
            f + ' : les fiches aussi');
    }
});

test('le tri se replie, il ne fait pas tomber la source', () => {
    for (const f of LES_DEUX) {
        const src = lire(f);
        assert.match(src, /async function getJsonOuSansTri\(base, extra, ttl, tout\)/, f);
        assert.ok(+(/const DELAI_TRI_MS = (\d+);/.exec(src) || [])[1] <= 8000,
            f + ' : le tri a un delai COURT — on veut echouer vite pour se rabattre');
        assert.match(src, /triAbandonne = true;/, f + ' : une fois suffit, on n’insiste pas');
        assert.match(src, /return getJson\(base, ttl\);/, f + ' : le repli demande la meme chose, sans tri');
        assert.match(src, /liste rendue SANS tri/,
            f + ' : il faut le DIRE, sinon on croit le tri actif');
    }
});

test('le repli n’est pas plus lent que l’echec qu’il remplace', () => {
    // Un repli qui attend 30 s puis refait une requete serait pire que le
    // defaut. Le delai court est passe jusqu'a curl, et une tentative
    // suffit quand on sait qu'on va se rabattre.
    for (const f of LES_DEUX) {
        const src = lire(f);
        assert.match(src, /function curlGet\(url, maxBuffer = 32 \* 1024 \* 1024, asBuffer = false, delaiMs = 0\)/, f);
        assert.match(src, /const max = delaiMs \? String\(Math\.max\(1, Math\.round\(delaiMs \/ 1000\)\)\) : '30';/,
            f + ' : le delai doit atteindre curl, pas seulement la promesse');
        assert.match(src, /delaiMs \? JSON\.parse\(await curlGet\(url, undefined, false, delaiMs\)\) : await insister/,
            f + ' : une requête qu’on sait facultative n’est pas relancée');
    }
});

test('le bac à sable choisit la porte sur le TYPE déclaré', async () => {
    // Project Gutenberg expose `getPages` uniquement pour lever une
    // erreur explicative. Deviner le type d'apres les methodes presentes
    // faisait appeler la mauvaise, et le bac a sable rapportait l'echec
    // comme un defaut de la source — alors qu'il s'etait trompe de porte.
    const { essayer } = require('../../../server/lib/bac-a-sable');
    for (const type of ['novel', 'book']) {
        const r = await essayer({
            id: 'x', type,
            popular: async () => ({ results: [{ id: '1', title: 'Moby Dick' }] }),
            getManga: async () => ({ id: '1', title: 'Moby Dick' }),
            getChapters: async () => ({ results: [{ id: 'c1', chapter: 1 }] }),
            getPages: async () => { throw new Error('un livre n’a pas de planches'); },
            getText: async () => ({ content: 'Appelez-moi Ismaël. '.repeat(20) }),
        });
        assert.deepEqual(r.etapes.filter(e => !e.ok), [], type);
        assert.equal(r.etapes.at(-1).etape, 'texte du chapitre');
    }
    for (const f of LES_DEUX) {
        assert.match(lire(f), /type:\s*'book'/, f + ' : la source doit declarer son type');
    }
});

test('un tri en panne ne fait pas oublier le titre cherché', async () => {
    // Mesuré le 14 décembre : « hugo » et « berserk » rendaient la même liste.
    const cp = require('child_process');
    const vrai = cp.execFile;
    const vues = [];
    cp.execFile = (cmd, args, o, cb) => {
        const url = args[args.length - 1];
        vues.push(url);
        if (url.includes('sort=')) return cb(new Error('délai'));
        return cb(null, JSON.stringify({ count: 1, next: null, results: [{ id: 1, title: 'x', formats: {} }] }));
    };
    const avertir = console.warn;
    console.warn = () => {};
    try {
        for (const f of LES_DEUX) {
            const chemin = path.join(RACINE, 'extensions-community', f, 'index.js');
            delete require.cache[chemin];
            const ext = require(chemin);
            const avant = vues.length;
            await ext.popular({});
            // C8 : « populaire » est l’ordre habituel de Gutendex ; le demander bloquait la liste.
            assert.deepEqual(vues.slice(avant).filter((u) => u.includes('sort=')), [], f);
            await ext.latest({});                     // le tri échoue : abandonné pour la session
            await ext.search({ q: 'victor hugo' });
            assert.match(vues.at(-1), /&search=victor%20hugo$/, f);
            delete require.cache[chemin];
        }
    } finally { cp.execFile = vrai; console.warn = avertir; }
});

// ── C51 : Gutendex muet ─────────────────────────────────────
/** L'extension avec un site joué : `repondre(url, n)` rend un texte, une erreur, ou rien (demande pendante). */
async function avecSite(f, repondre, suite, garder = false) {
    const cp = require('child_process'), vrai = cp.execFile, vues = [];
    cp.execFile = (cmd, args, o, cb) => {
        const url = args.at(-1), r = repondre(url, vues.filter((u) => u === url).length);
        vues.push(url);
        const s = Number(args[args.indexOf('-m') + 1]);
        if (r instanceof Error) setImmediate(cb, r);
        else if (r) setImmediate(cb, null, r);
        else setTimeout(cb, s * 1000, new Error('délai dépassé'));
    };
    const chemin = path.join(RACINE, 'extensions-community', f, 'index.js');
    delete require.cache[chemin];
    if (!garder) fs.rmSync(NOTE, { force: true });
    try { return await suite(require(chemin), vues); } finally { cp.execFile = vrai; delete require.cache[chemin]; }
}
/** Fait passer le temps jusqu'à la fin de la promesse ; rend [résultat ou erreur, millisecondes]. */
async function chrono(t, promesse) {
    let fini = false, r;
    promesse.then((v) => { fini = true; r = v; }, (e) => { fini = true; r = e; });
    let ms = 0;
    for (; !fini && ms < 90_000; ms += 100) { await new Promise((s) => setImmediate(s)); await new Promise((s) => setImmediate(s)); if (!fini) t.mock.timers.tick(100); }
    return [r, ms];
}

test('une demande qui pend est relancée, sans attendre son échec', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    for (const f of LES_DEUX) {
        await avecSite(f, (_u, n) => (n ? JSON.stringify({ count: 1, results: [{ id: 5, title: 'Alice : $b suite' }] }) : null), async (x) => {
            const [r, ms] = await chrono(t, x.search({ q: 'alice' }));
            assert.equal(r.results[0].title, 'Alice : suite');
            assert.ok(ms <= 4500, `${f} : ${ms} ms`);
        });
        // Muet jusqu'au bout : une liste échoue avant les 15 s de la recherche générale.
        await avecSite(f, () => null, async (x, vues) => {
            const [e, ms] = await chrono(t, x.popular({}));
            assert.ok(e instanceof Error);
            assert.ok(ms < 15_000, `${f} : ${ms} ms`);
            assert.equal(vues.length, 3);
        });
    }
});

test('Gutendex muet : la fiche vient de gutenberg.org, jamais de sa recherche', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    // Forme relevée le 31 décembre sur /ebooks/11.opds, raccourcie.
    const opds = `<?xml version="1.0" encoding="utf-8"?><feed><title>Alice by Lewis</title><author>
<name>Project Gutenberg</name></author><entry><title>Sans images</title></entry>
<entry>
<title>Alice&#39;s Adventures &amp; more</title>
<content type="xhtml"><div><p>
Title:
Alice
</p><p>
Summary:
A <i>curious</i> girl.
</p></div></content>
<author>
<name>Carroll, Lewis</name>
</author>
<category scheme="http://purl.org/dc/terms/LCSH" term="Fantasy fiction"/><category scheme="http://purl.org/dc/terms/LCC" term="PR" label="x"/>
<dcterms:language>en</dcterms:language>
</entry></feed>`;
    for (const f of LES_DEUX) {
        await avecSite(f, (u) => (u.includes('gutendex') ? null : opds), async (x, vues) => {
            const [m, ms] = await chrono(t, x.getManga('11'));
            assert.deepEqual([m.id, m.title, m.author, m.description, m.tags, m.langs], ['11', "Alice's Adventures & more", 'Carroll, Lewis', 'A curious girl.', ['Fantasy fiction'], ['en']]);
            assert.equal(m.cover, 'https://www.gutenberg.org/cache/epub/11/pg11.cover.medium.jpg');
            assert.ok(ms <= 6500, `${f} : ${ms} ms`);
            assert.ok(!vues.some((u) => u.includes('/ebooks/search')));
        });
        await avecSite(f, () => new Error('HTTP 404'), async (x) => {
            const [e] = await chrono(t, x.getManga('999999999'));
            assert.match(e.message, /404/);
        });
    }
});

test('recherche muette : le catalogue publié par gutenberg.org répond', async () => {
    const zlib = require('node:zlib');
    const csv = `Text#,Type,Issued,Title,Language,Authors,Subjects,LoCC,Bookshelves
135,Text,1994-05-01,Les Misérables,en,"Hugo, Victor, 1802-1885; Hapgood, Isabel Florence, 1851-1928 [Translator]",Epic literature; Paris (France) -- Fiction,PQ,
17489,Text,2006-01-10,"Les misérables Tome I
Fantine, dite ""la blonde""",fr,"Hugo, Victor, 1802-1885",Epic literature,PQ,
99,Sound,2000-01-01,Les misérables (audio),fr,"Hugo, Victor, 1802-1885",,,
7,Text,2000-01-01,Autre chose,fr,"Personne, Un",Les misérables,,
`;
    for (const [octets, quoi] of [[zlib.gzipSync(csv), 'compressé'], [Buffer.from(csv), 'déjà ouvert']]) {
        for (const f of LES_DEUX) {
            await avecSite(f, (u) => (u.includes('gutendex') ? new Error('HTTP 503') : octets), async (x, vues) => {
                const r = await x.search({ q: 'MISERABLES hugo' }), fr = r.results.at(-1);
                assert.deepEqual(r.results.map((l) => l.id), f === 'gutenberg' ? ['135', '17489'] : ['17489'], `${f}, ${quoi}`);
                assert.deepEqual([fr.title, fr.author, fr.langs, r.total], ['Les misérables Tome I Fantine, dite "la blonde"', 'Hugo, Victor', ['fr'], r.results.length]);
                if (f === 'gutenberg') assert.equal(r.results[0].author, 'Hugo, Victor, Hapgood, Isabel Florence');
                // Dix minutes sans redemander à Gutendex, et un seul téléchargement.
                const avant = vues.length;
                assert.equal((await x.search({ q: 'miserables', limit: 1, offset: 5 })).results.length, 0);
                assert.equal(vues.length, avant);
            });
            // Une autre page du téléphone recharge l'extension : elle ne réattend pas Gutendex.
            await avecSite(f, () => octets, async (x, vues) => {
                await x.search({ q: 'miserables' });
                assert.deepEqual(vues, ['https://www.gutenberg.org/cache/epub/feeds/pg_catalog.csv.gz']);
            }, true);
        }
    }
    // Ni l'un ni l'autre : une erreur, pas une liste vide.
    await avecSite('gutenberg', () => new Error('HTTP 503'), (x) => assert.rejects(x.search({ q: 'hugo' }), /503/));
});

test('les deux sources cherchent avec le même code', () => {
    const bloc = (f) => /\/\/ ── La recherche, quand[\s\S]*?async function chercher\(/.exec(lire(f))[0];
    assert.equal(bloc('gutenberg'), bloc('gutenberg-fr'));
});

test('la lecture du catalogue rend la main : l’écran ne se fige pas', async () => {
    let csv = 'Text#,Type,Issued,Title,Language,Authors,Subjects,LoCC,Bookshelves\n';
    for (let i = 1; i < 40_000; i++) csv += `${i},Text,2000-01-01,"Le livre numéro ${i}, ou l’été",fr,"Hugo, Victor, 1802-1885",Epic literature,PQ,\n`;
    await avecSite('gutenberg', (u) => (u.includes('gutendex') ? new Error('HTTP 503') : Buffer.from(csv)), async (x) => {
        let tours = 0;
        const rythme = setInterval(() => { tours++; }, 1);
        const r = await x.search({ q: 'hugo', limit: 5 });
        clearInterval(rythme);
        assert.equal(r.total, 39_999);
        assert.ok(tours >= 5, `${tours} tours de boucle pendant la lecture`);
    });
});
