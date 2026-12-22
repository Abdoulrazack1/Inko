// SUI-07 : une liste Goodreads, du fichier à la bibliothèque. Les sources et
// le compte sont simulés : on regarde ce que la page demande et envoie.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', locale: 'fr-FR' });

const CSV = `Book Id,Title,Author,Author l-f,My Rating,Date Read,Date Added,Exclusive Shelf,My Review,Read Count
1,"Frankenstein: The 1818 Text","Mary Shelley","Shelley, Mary",4,2026/03/09,2025/12/01,read,"Un choc.<br/>Relu.",1
2,"Emma","Jane Austen","Austen, Jane",0,,2026/01/15,to-read,,0
3,"Un roman récent","Quelqu'un","Quelqu'un",0,,2026/01/15,to-read,,0
4,"Berserk, Vol. 1 (Berserk, #1)","Kentaro Miura","Miura, Kentaro",0,,2026/02/01,read,,1
5,"Ulysses","James Joyce","Joyce, James",0,,2026/02/01,did-not-finish,,0`;

const SOURCES = [
    { id: 'mangadex', name: 'MangaDex', lang: 'fr', type: 'manga', capabilities: ['search'] },
    { id: 'novelfull', name: 'NovelFull', lang: 'en', type: 'novel', capabilities: ['search'] },
    { id: 'gutenberg', name: 'Project Gutenberg', lang: 'en', type: 'book', capabilities: ['search'] },
    { id: 'wikisource', name: 'Wikisource', lang: 'fr', type: 'book', capabilities: ['search'] },
];
const CATALOGUE = {
    gutenberg: [{ id: '84', title: 'Frankenstein; Or, The Modern Prometheus', author: 'Shelley, Mary Wollstonecraft' }, { id: '99', title: 'Emma', author: 'Un homonyme' }, { id: '158', title: 'Emma', author: 'Austen, Jane' }],
    mangadex: [{ id: 'b', title: 'Berserk' }],
};

async function preparer(page) {
    const envois = [], recherches = [];
    await passerPremierLancement(page, { consentement: true });
    await page.route(/\/api\/sources(\?|$)/, (r) => r.fulfill({ json: SOURCES }));
    await page.route(/\/api\/sources\/([\w-]+)\/mangas\/(.+)$/, (r) => {
        const u = new URL(r.request().url()), [, source, reste] = /sources\/([\w-]+)\/mangas\/(.+)$/.exec(u.pathname);
        if (reste !== 'search') return r.fulfill({ json: /chapters/.test(reste) ? { results: [{ id: 'c1', chapter: 1 }, { id: 'c2', chapter: 2 }] } : {} });
        recherches.push(`${source}:${u.searchParams.get('q')}`);
        const mot = u.searchParams.get('q').toLowerCase().split(' ')[0];
        return r.fulfill({ json: { results: (CATALOGUE[source] || []).filter((m) => m.title.toLowerCase().includes(mot)) } });
    });
    // La vérification périodique des séries suivies peut partir pendant l'essai.
    await page.route(/\/api\/(me|ratings)\//, (r) => {
        const q = r.request(), chemin = new URL(q.url()).pathname.replace('/api', '');
        if (q.method() === 'GET' || /settings|journal-serveur|updates\/scan/.test(chemin)) return q.method() === 'GET' ? r.continue() : r.fulfill({ json: { ok: true } });
        envois.push([q.method() + ' ' + chemin, q.postDataJSON()]);
        return r.fulfill({ json: { ok: true } });
    });
    return { envois, recherches };
}
const donner = (page, contenu) => page.locator('#importListeFichier').setInputFiles({ name: 'goodreads_library_export.csv', mimeType: 'text/csv', buffer: Buffer.from(contenu) });

test('une liste Goodreads entre dans la bibliothèque : livres, tomes, note, avis et dates', async ({ page }) => {
    const { envois, recherches } = await preparer(page);
    await page.goto('/parametres.html#donnees');
    await donner(page, CSV);
    const zone = page.locator('#importListeZone');
    await expect(zone).toContainText('4 livres et 1 série en tomes dans l’export Goodreads');
    // On peut laisser de côté ce qu'on a abandonné.
    await zone.getByRole('checkbox', { name: /Abandonnés/ }).uncheck();
    await zone.getByRole('button', { name: 'Importer 4 titres' }).click();
    await expect(zone).toContainText('3 titres dans ta bibliothèque');
    await zone.getByText('1 introuvable').click();
    await expect(zone.getByRole('link', { name: 'Un roman récent' })).toHaveAttribute('href', /recherche\.html\?q=Un%20roman/);

    const vers = (motif) => envois.filter(([c]) => motif.test(c)).map(([c, corps]) => [c.split('/').pop(), corps]);
    expect(vers(/POST \/me\/favorites/).map(([, c]) => c.title || c.mangaId).length + vers(/PUT \/me\/favorites/).length).toBe(3);
    expect(JSON.stringify(envois)).not.toContain('"99"');           // « Emma », d'un autre auteur
    expect(vers(/PUT \/ratings/)).toEqual([['84', { rating: 8, review: 'Un choc.\nRelu.' }]]);
    expect(vers(/dates-lecture/)).toEqual([['84', { fin: '2026-03-09', relectures: 0 }]]);
    const lus = envois.filter(([c]) => /read-chapters\/bulk/.test(c)).map(([, c]) => c);
    expect(lus).toEqual([{ mangaId: '84', chapters: [{ chapterId: 'c1', chapter: 1 }, { chapterId: 'c2', chapter: 2 }], le: '2026-03-09' }]);
    // Les catalogues de livres d'abord, le français en tête ; le manga va chez les mangas.
    expect(recherches[0]).toMatch(/^wikisource:/);
    expect(recherches).toContain('mangadex:Berserk');
    expect(recherches.some((r) => /^mangadex:(Emma|Frank)/.test(r))).toBe(false);
});

test('un fichier inconnu le dit, et rien ne part', async ({ page }) => {
    const { envois } = await preparer(page);
    await page.goto('/parametres.html#donnees');
    await donner(page, 'nom;prix\nPain;2');
    await expect(page.locator('#importListeZone')).toContainText('Format non reconnu');
    expect(envois).toEqual([]);
});
