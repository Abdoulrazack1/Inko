// Gutenberg : les fichiers d'un livre, seulement quand ses droits sont dits ; la catégorie.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const cp = require('child_process');

const G = 'https://www.gutenberg.org/ebooks/135';
const LIVRE = { id: 135, title: 'Les Misérables', copyright: false, formats: { 'application/epub+zip': `${G}.epub3.images`, 'application/x-mobipocket-ebook': `${G}.kf8.images`, 'text/html': `${G}.html.images`, 'application/pdf': 'https://ailleurs.example/x.pdf' } };
const OPDS = (droits) => `<feed><entry><title>Tout</title></entry><entry><title>Les Misérables</title><content><p>${droits}</p></content>
  <link type="application/epub+zip" rel="http://opds-spec.org/acquisition" title="EPUB3" href="/ebooks/135.epub3.images"/><link type="image/jpeg" rel="http://opds-spec.org/image" href="x.jpg"/></entry></feed>`;

async function avec(repondre, suite) {
    const vrai = cp.execFile, vues = [];
    cp.execFile = (_c, args, _o, cb) => { const r = repondre(args.at(-1)); vues.push(args.at(-1)); setImmediate(() => (r instanceof Error ? cb(r) : cb(null, typeof r === 'string' ? r : JSON.stringify(r)))); };
    try {
        for (const id of ['gutenberg', 'gutenberg-fr']) {
            const f = path.join(__dirname, '../../../extensions-community', id, 'index.js');
            delete require.cache[f];
            await suite(require(f), vues);
            delete require.cache[f];
        }
    } finally { cp.execFile = vrai; }
}

test('EPUB et Kindle, du site seulement, avec leurs droits', async () => {
    await avec(() => LIVRE, async (ext) => {
        assert.deepEqual((await ext.getFiles('135')).files, [
            { id: 'epub', format: 'epub', url: `${G}.epub3.images`, droits: 'domaine-public' }, { id: 'azw3', format: 'azw3', url: `${G}.kf8.images`, droits: 'domaine-public' }]);
        await assert.rejects(ext.getFiles('../x'), /introuvable/);
    });
    await avec(() => ({ ...LIVRE, copyright: true }), async (ext) => assert.equal((await ext.getFiles('135')).files[0].droits, 'libre'));
    await avec(() => ({ ...LIVRE, copyright: null }), async (ext) => assert.deepEqual((await ext.getFiles('135')).files, []));
});

test('Gutendex muet : la notice du site, si elle dit le domaine public', async () => {
    const site = (d) => (u) => (u.includes('gutendex') ? new Error('délai') : OPDS(d));
    await avec(site('Rights: Public domain in the USA.'), async (ext) => assert.deepEqual((await ext.getFiles('135')).files.map((f) => f.url), [`${G}.epub3.images`]));
    await avec(site('Rights: Copyrighted.'), async (ext) => assert.deepEqual((await ext.getFiles('135')).files, []));
});

test('une catégorie se cherche dans les sujets', async () => {
    await avec(() => ({ count: 0, results: [] }), async (ext, vues) => { await ext.search({ q: 'poetry', by: 'subject' }); assert.match(vues.at(-1), /&topic=poetry$/); });
});
