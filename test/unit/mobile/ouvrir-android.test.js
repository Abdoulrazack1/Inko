// MOB-23 : un livre ouvert ou partagé depuis une autre application Android.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
const lire = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8').replace(/\r\n/g, '\n');
const { loadScripts } = require('../../helpers/dom');
const attendre = () => new Promise((r) => setTimeout(r, 20));

/** La page Importer dans l'app, avec les fichiers qu'Android a déposés. */
async function importer(fichiers, { connecte = true } = {}) {
    const etat = { attente: [...fichiers], envoyes: [], toasts: [], lus: [], ecoute: null };
    const w = loadScripts([], { url: 'http://localhost/import.html', html: '<!doctype html><html><head></head><body><main id="imBody"></main></body></html>' });
    w.Capacitor = { isNativePlatform: () => true, Plugins: { InkoOuverture: {
        enAttente: async () => ({ nombre: etat.attente.length }),
        prendre: async () => ({ fichiers: etat.attente.splice(0) }),
        addListener: (nom, f) => { etat.ecoute = [nom, f]; },
    } } };
    w.fetch = async (a) => { etat.lus.push(a); return { ok: true, blob: async () => new w.Blob(['contenu']) }; };
    w.API = { ready: Promise.resolve(), isLoggedIn: () => connecte };
    etat.w = w;
    w.eval(lire('web', 'assets', 'js', 'natif.js'));
    return etat;
}

test('le fichier reçu se lit à son adresse, sous son nom', async () => {
    const e = await importer([]);
    const f = await e.w.INKO_NATIF.fichiersRecus.lire({ nom: 'Tome 1.cbz', taille: 7, adresse: '/_inko_recu_/0' });
    assert.deepStrictEqual(e.lus, ['/_inko_recu_/0']);
    assert.strictEqual(f.name, 'Tome 1.cbz');
    e.w.fetch = async () => ({ ok: false });
    await assert.rejects(e.w.INKO_NATIF.fichiersRecus.lire({ nom: 'x.cbz', adresse: '/_inko_recu_/1' }), /ne donne plus accès/);
});

test('un livre qui arrive Inko déjà ouvert part à l’import', async () => {
    const e = await importer([]);
    let appels = 0;
    e.w.MH.importerRecus = () => { appels++; };
    e.w.dispatchEvent(new e.w.Event('load'));
    await attendre();
    assert.strictEqual(appels, 0, 'rien reçu, rien à faire');
    assert.strictEqual(e.ecoute[0], 'ouverture');
    e.attente.push({ nom: 'a.epub', adresse: '/_inko_recu_/0' });
    await e.ecoute[1]();
    assert.strictEqual(appels, 1);
});

test('tant que personne n’est connecté, le livre attend sans être pris', async () => {
    const e = await importer([{ nom: 'a.epub', adresse: '/_inko_recu_/0' }], { connecte: false });
    let appels = 0;
    e.w.MH.importerRecus = () => { appels++; };
    await e.ecoute[1]();
    assert.strictEqual(appels, 0);
    assert.strictEqual(e.attente.length, 1);
});

test('la page Importer refuse un format inconnu avant de le lire', () => {
    const src = lire('web', 'assets', 'js', 'import.js');
    const bloc = src.slice(src.indexOf('async function importerRecus()'), src.indexOf('// ── Dossiers entiers'));
    assert.ok(bloc.indexOf('LISIBLE.test(f.nom)') > 0 && bloc.indexOf('LISIBLE.test(f.nom)') < bloc.indexOf('recus.lire(f)'));
    assert.match(bloc, /RECU_MAX/);
});

test('Android propose Inko pour un livre, et ne donne que ce qu’une autre application confie', () => {
    const manifeste = lire('android', 'app', 'src', 'main', 'AndroidManifest.xml');
    for (const action of ['VIEW', 'SEND_MULTIPLE']) {
        const bloc = manifeste.split('<intent-filter>').find((b) => b.includes('android.intent.action.' + action + '"') && b.includes('epub'));
        assert.ok(bloc, action);
        for (const type of ['application/epub+zip', 'application/pdf', 'application/vnd.comicbook+zip', 'application/octet-stream']) assert.ok(bloc.includes('"' + type + '"'), action + ' ' + type);
    }
    assert.doesNotMatch(manifeste, /android:scheme="file"/, 'un chemin direct pourrait viser les fichiers privés d’Inko');
    const java = lire('android', 'app', 'src', 'main', 'java', 'app', 'inko', 'mobile', 'OuverturePlugin.java');
    assert.match(java, /SCHEME_CONTENT\.equals\(u\.getScheme\(\)\)/);
    assert.match(java, /!hote\.contains\(ctx\.getPackageName\(\)\)/, 'jamais notre propre fournisseur');
    assert.match(java, /intent == vue/, 'Capacitor rejoue l’intention du démarrage : une seule fois suffit');
    assert.match(java, /FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY/, 'les applications récentes ne réimportent pas');
    assert.match(lire('web', 'service-worker.js'), /startsWith\('\/_inko_recu_\/'\)\) return;/, 'le livre ne remplit pas le cache');
});
