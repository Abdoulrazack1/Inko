// ============================================================
// import-adresse-seul.test.js — importer depuis une adresse, sans PC (MBM-16)
// ============================================================
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const lire = (f) => fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', f), 'utf8');

/** `fichier` : ce que rend le site ; `entetes` : sa réponse à la question d'avant. */
function telephone({ fichier = '', entetes = {}, statut = 200, natif = true, strict = false, telecharge = async () => {} } = {}) {
    const traces = [];
    const window = { MH: { modeStrict: () => strict, audioLivre: require('../../../web/assets/js/audio-livre.js'), charger: async () => {} } };
    const Fs = {
        addListener: async (n, f) => { traces.push('écoute'); window.avance = f; return { remove: () => traces.push('fin') }; },
        downloadFile: async (o) => { traces.push('télécharge ' + o.directory); window.avance?.({ url: o.url, bytes: 50, contentLength: 200 }); await telecharge(); },
        getUri: async () => ({ uri: 'file:///cache/x' }), deleteFile: async () => { traces.push('efface'); },
    };
    if (natif) window.Capacitor = { convertFileSrc: () => 'local', Plugins: { Filesystem: Fs, CapacitorHttp: { request: async (o) => { traces.push(o.method); return { status: statut, headers: entetes }; } } } };
    const fetch = async (u) => { traces.push('lit ' + u); return new Response(Buffer.from(fichier, 'latin1'), { status: natif ? 200 : statut, headers: natif ? {} : entetes }); };
    vm.runInNewContext(lire('import-adresse-seul.js'), { window, fetch, URL, Blob, File, TextDecoder, Uint8Array, Date, Error });
    return { ...window.InkoImportAdresse, traces };
}
const ZIP = 'PK\x03\x04' + 'x'.repeat(300), EPUB = 'PK\x03\x04' + '\0'.repeat(26) + 'mimetypeapplication/epub+zip' + 'x'.repeat(200);

test('le nom vient du site, l’extension du contenu', async () => {
    const nom = async (fichier, adresse, disposition) => (await telephone({ fichier, entetes: disposition ? { 'Content-Disposition': disposition } : {} }).prendre(adresse)).name;
    assert.equal(await nom(EPUB, 'https://livres.test/dl?id=4', "attachment; filename*=UTF-8''L%C3%A9gende.epub"), 'Légende.epub');
    assert.equal(await nom(EPUB, 'https://livres.test/dl'), 'dl.epub');
    assert.equal(await nom(ZIP, 'https://livres.test/tome%201'), 'tome 1.cbz');
    assert.equal(await nom(ZIP, 'https://livres.test/notes.docx'), 'notes.docx');
    assert.equal(await nom('%PDF-1.7 …', 'https://livres.test/a/', 'filename="../../x.pdf"'), 'x.pdf');
    assert.equal(await nom('\0\0\0\x20ftypM4B ', 'https://livres.test/conte'), 'conte.m4b');
    assert.equal(await nom('<?xml version="1.0"?>\n<FictionBook>', 'https://livres.test/f.fb2'), 'f.fb2');
});

test('ce qui n’est pas un livre est refusé, et rien ne reste dans le cache', async () => {
    const t = telephone({ fichier: '<html>' });
    await assert.rejects(t.prendre('https://livres.test/page.epub'), /ne mène pas à un livre/);
    assert.deepEqual(t.traces, ['HEAD', 'télécharge CACHE', 'lit local', 'efface']);
    const coupe = telephone({ telecharge: async () => { throw new Error('connection reset'); } });
    await assert.rejects(coupe.prendre('https://livres.test/a.epub'), /Le site n’a pas donné ce fichier/);
    assert.ok(coupe.traces.includes('efface'));
});

test('une absence, un fichier énorme et une adresse douteuse s’arrêtent avant de télécharger', async () => {
    for (const [o, adresse, dit] of [[{ statut: 404 }, 'https://x.test/a', /Aucun fichier/], [{ entetes: { 'Content-Length': String(400 * 1024 * 1024) } }, 'https://x.test/a', /trop volumineux/],
        [{ strict: true }, 'https://x.test/a', /Mode strict/], [{}, 'rien', /illisible/], [{}, 'file:///etc/passwd', /http et https/], [{}, 'https://a:b@x.test/', /mot de passe/]]) {
        const t = telephone(o);
        await assert.rejects(t.prendre(adresse), dit);
        assert.ok(!t.traces.some((x) => x.startsWith('télécharge')), adresse);
    }
});

test('l’avancée se dit, et l’écoute s’arrête', async () => {
    const vu = [], t = telephone({ fichier: EPUB });
    await t.prendre('https://livres.test/a.epub', (p) => vu.push(p));
    assert.deepEqual(vu, [0.25]);
    assert.ok(t.traces.includes('fin'));
    assert.equal((await telephone({ fichier: EPUB, natif: false }).prendre('https://livres.test/a.epub')).name, 'a.epub');
});
