// DL-07 — la page confie les chapitres au téléphone, et range ce qu'il a fini.
//
// `dl-file.js` et `dl-fond.js` tournent ici pour de vrai, face à un faux
// téléphone qui tient la même promesse que TelechargementPlugin.java. Ouvrir
// une deuxième page sur le même téléphone, c'est revenir dans l'application.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const JS = path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js');
const code = (f) => fs.readFileSync(path.join(JS, f), 'utf8');
const attendre = (ms) => new Promise((r) => setTimeout(r, ms));
async function jusqua(vrai, quoi) {
    for (let i = 0; i < 300; i++) { if (await vrai()) return; await attendre(10); }
    assert.fail('jamais arrivé : ' + quoi);
}

/** Ce que fait le téléphone, sans télécharger : les travaux restent quand la page s'en va. */
function telephone() {
    const T = { travaux: [], pause: undefined, actif: false, courant: null, plein: false, demarrages: [], effaces: [], ecoute: {} };
    T.dire = (quoi, d = {}) => (T.ecoute[quoi] || []).forEach((f) => f(d));
    T.finir = (id, absentes = 0) => { Object.assign(T.travaux.find((t) => t.id === id), { fini: true, absentes, faits: 2 - absentes }); T.dire('change'); };
    T.bloquer = (id, message) => { Object.assign(T.travaux.find((t) => t.id === id), { bloque: true, essais: 3, message }); T.dire('change'); };
    T.plugin = {
        addListener(quoi, f) { (T.ecoute[quoi] = T.ecoute[quoi] || []).push(f); },
        async confier(t) {
            const i = T.travaux.findIndex((x) => x.nom === t.nom), neuf = { ...t, total: t.urls.length, faits: 0, fini: false, absentes: 0, essais: 0, bloque: false, message: '' };
            if (i < 0) T.travaux.push(neuf); else T.travaux[i] = neuf;
        },
        async demarrer(r) { T.demarrages.push(r); T.actif = true; },
        async pause({ actif }) { T.pause = actif; T.actif = !actif; },
        async etat() { return { travaux: T.travaux.map((t) => ({ ...t })), actif: T.actif, plein: T.plein, libre: 5e9, ...(T.courant ? { courant: T.courant } : {}), ...(T.pause === undefined ? {} : { pause: T.pause }) }; },
        async lire({ nom }) { const t = T.travaux.find((x) => x.nom === nom); return { urls: t.urls, fichiers: t.urls.map((u, i) => (i < t.faits ? `file:///data/${nom}/${i}` : '')), octets: 4200 }; },
        async oublier({ nom }) { T.travaux = T.travaux.filter((t) => t.nom !== nom); },
        async effacer({ noms }) { T.effaces.push(...noms); T.travaux = T.travaux.filter((t) => !noms.includes(t.nom)); },
        async ordonner({ noms }) { const rang = (t) => { const i = noms.indexOf(t.nom); return i < 0 ? 99 : i; }; T.travaux.sort((a, b) => rang(a) - rang(b)); },
    };
    return T;
}

function ouvrir(T, { pagesDe = (id) => [{ url: `https://img.test/${id}/1.webp` }, { url: `https://img.test/${id}/2.webp` }], file = null, hub = null, regles = null } = {}) {
    const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/downloads.html', runScripts: 'outside-only' });
    const w = dom.window, demandes = [], ranges = [], toasts = [];
    w.Capacitor = { isNativePlatform: () => true, Plugins: { InkoFond: T.plugin } };
    w.MH = { err() {}, toast: (t) => toasts.push(t) };
    if (hub) { w.INKO_HUB = hub; w.INKO_TOKEN = 'jeton-du-telephone'; }
    w.API = { base: hub ? hub + '/api' : '/api', mangas: { pagesFor: async (s, id) => { demandes.push(`${s}:${id}`); return { pages: await pagesDe(id) }; }, pages: async (id) => { demandes.push(id); return { pages: await pagesDe(id) }; } } };
    w.Downloads = { autoriser: async () => {}, adopter: async (info, d) => { ranges.push({ id: info.chapterId, ...d }); } };
    if (regles) w.MHDl = regles;
    if (file) w.localStorage.setItem('inko_dl_file_v1', JSON.stringify(file));
    w.eval(code('dl-fond.js'));
    w.eval(code('dl-file.js'));
    return { w, F: w.DlFile, fond: w.INKO_FOND, demandes, ranges, toasts };
}
const ch = (n, plus = {}) => ({ chapterId: 'ch' + n, mangaId: 'm1', chapterNum: n, mangaTitle: 'Une série', source: 'test', ...plus });

test('tout ce qui est demandé est confié tout de suite, puis rangé une fois fini', async () => {
    const T = telephone(), p = ouvrir(T);
    p.F.ajouter([ch(1), ch(2), ch(3, { auto: true })]);
    await jusqua(() => T.travaux.length === 3, 'trois chapitres confiés');
    assert.deepEqual(p.demandes, ['test:ch1', 'test:ch2', 'test:ch3'], 'chacun à SA source');
    assert.deepEqual(T.travaux.map((t) => t.seul), [false, false, true]);
    assert.equal(T.travaux[0].titre, 'Une série · Ch. 1');
    assert.ok(T.demarrages[0].agent, 'l’agent de la vue web, pour les sites');

    T.dire('progression', { nom: T.travaux[0].nom, faits: 1, total: 2 });
    assert.deepEqual({ ...p.F.enCours() }, { chapterId: 'ch1', fait: 1, total: 2 });
    T.finir('ch1');
    await jusqua(() => p.ranges.length === 1, 'le chapitre fini est rangé');
    assert.equal(p.ranges[0].octets, 4200);
    assert.equal(p.ranges[0].fichiers.length, 2);
    assert.deepEqual(p.F.liste().map((i) => i.chapterId), ['ch2', 'ch3']);
    assert.equal(T.travaux.length, 2, 'le téléphone oublie');
    assert.deepEqual(T.effaces, [], 'sans toucher aux images');
});

test('fini application fermée : rangé à la prochaine ouverture', async () => {
    const T = telephone(), avant = ouvrir(T);
    avant.F.ajouter([ch(1), ch(2)]);
    await jusqua(() => T.travaux.length === 2, 'confiés');
    const file = { items: avant.F.liste(), pause: false };
    T.ecoute = {};                       // la page n'existe plus
    T.finir('ch1');

    const apres = ouvrir(T, { file });
    await apres.fond.pret();
    assert.deepEqual(apres.ranges.map((r) => r.id), ['ch1'], 'avant même qu’on regarde la liste');
    assert.deepEqual(apres.F.liste().map((i) => i.chapterId), ['ch2']);
    assert.deepEqual(apres.demandes, [], 'rien n’est redemandé à la source');
});

test('la page fermée pile au moment de ranger : le chapitre ne repart pas de zéro', async () => {
    const T = telephone(), avant = ouvrir(T);
    avant.F.ajouter([ch(1), ch(2)]);
    await jusqua(() => T.travaux.length === 2, 'confiés');
    const oublier = T.plugin.oublier;
    // Le téléphone oublie, mais la page n'est plus là pour l'entendre.
    T.plugin.oublier = async (o) => { await oublier(o); return new Promise(() => {}); };
    T.finir('ch1');
    await jusqua(() => T.travaux.length === 1, 'oublié par le téléphone');
    const file = { items: avant.F.liste(), pause: false };
    T.ecoute = {}; T.plugin.oublier = oublier;

    const apres = ouvrir(T, { file });
    await apres.fond.pret();
    await attendre(60);
    assert.deepEqual(apres.F.liste().map((i) => i.chapterId), ['ch2']);
    assert.deepEqual(apres.demandes, [], 'rien n’est redemandé à la source');
});

test('la pause est immédiate, dans les deux sens, et celle de la notification compte', async () => {
    const T = telephone(), p = ouvrir(T);
    p.F.ajouter([ch(1)]);
    await jusqua(() => T.actif, 'parti');
    p.F.basculerPause();
    await jusqua(() => T.pause === true, 'le téléphone s’arrête');
    p.F.basculerPause();
    await jusqua(() => T.pause === false, 'il repart');
    T.pause = true; T.actif = false; T.dire('change');   // le bouton de la notification
    await jusqua(() => p.F.enPause(), 'la page le sait');

    // Une file mise en pause avant la mise à jour ne repart pas toute seule.
    const T2 = telephone(), p2 = ouvrir(T2, { file: { items: [{ ...ch(9), echecs: 0 }], pause: true } });
    await jusqua(() => T2.pause === true, 'la pause est transmise');
    assert.equal(p2.F.enPause(), true);
    assert.equal(T2.travaux.length, 0);
});

test('retirer, vider, réordonner valent aussi pour le téléphone', async () => {
    const T = telephone(), p = ouvrir(T);
    p.F.ajouter([ch(1), ch(2), ch(3)]);
    await jusqua(() => T.travaux.length === 3, 'confiés');
    p.F.placer('ch3', 0);
    await jusqua(() => T.travaux[0].id === 'ch3', 'le troisième passe devant');
    p.F.retirer('ch1');
    await jusqua(() => T.travaux.length === 2, 'retiré');
    assert.deepEqual(T.effaces, [p.fond.nomDe('ch1')], 'ses images aussi');
    p.F.vider();
    await jusqua(() => T.travaux.length === 0, 'vidé');
});

test('un échec se voit, et « Relancer » repart avec les pages déjà prises', async () => {
    const T = telephone(), p = ouvrir(T);
    p.F.ajouter([ch(1)]);
    await jusqua(() => T.travaux.length === 1, 'confié');
    T.bloquer('ch1', 'Le site refuse ces pages');
    // D'abord des adresses fraîches, une fois, sans rien demander à personne.
    await jusqua(() => p.demandes.length === 2 && !T.travaux[0].bloque, 'adresses redemandées');
    T.bloquer('ch1', 'Le site refuse ces pages');
    await jusqua(() => p.F.liste()[0].bloque, 'marqué en échec');
    assert.equal(p.F.liste()[0].erreur, 'Le site refuse ces pages');
    p.F.relancer('ch1');
    await jusqua(() => p.demandes.length === 3 && !T.travaux[0]?.bloque, 'reconfié');
    assert.equal(p.F.liste()[0].bloque, false);
    assert.deepEqual(T.effaces, [], 'les pages prises restent');
});

test('avec un hub, le téléphone sait où redemander les adresses', async () => {
    const T = telephone(), p = ouvrir(T, { hub: 'http://192.168.1.5:8088' });
    p.F.ajouter([ch(1), { ...ch(2), chapterId: '@mangadex~a/b' }]);
    await jusqua(() => T.travaux.length === 2, 'confiés');
    assert.equal(T.travaux[0].base, 'http://192.168.1.5:8088/api');
    assert.equal(T.travaux[0].relais, 'http://192.168.1.5:8088/api/sources/test/chapters/ch1/pages');
    assert.equal(T.travaux[1].relais, 'http://192.168.1.5:8088/api/sources/mangadex/chapters/a%2Fb/pages');
    assert.equal(T.demarrages[0].jeton, 'jeton-du-telephone');

    const seul = telephone(), q = ouvrir(seul);
    q.F.ajouter([ch(1), ch(2, { source: 'mangadex' })]);
    await jusqua(() => seul.travaux.length === 2, 'confiés');
    assert.deepEqual(seul.travaux.map((t) => t.relais), ['', 'https://api.mangadex.org/at-home/server/ch2']);
    assert.equal(seul.demarrages[0].jeton, undefined);
});

test('« Télécharger » sur un chapitre : il passe devant et la page suit sa progression', async () => {
    const T = telephone(), p = ouvrir(T);
    p.F.ajouter([ch(1), ch(2)]);
    await jusqua(() => T.travaux.length === 2, 'confiés');
    const vus = [];
    const promesse = p.fond.prendre(ch(5), ['https://img.test/a.webp', 'https://img.test/b.webp'], (d, n) => vus.push(`${d}/${n}`));
    await jusqua(() => T.travaux[0].id === 'ch5', 'en tête');
    assert.equal(p.F.liste()[0].chapterId, 'ch5', 'et visible dans la file');
    T.dire('progression', { nom: T.travaux[0].nom, faits: 1, total: 2 });
    T.finir('ch5', 1);
    // Une page absente : adresses redemandées une fois, puis on fait avec.
    await jusqua(() => p.demandes.includes('test:ch5'), 'redemandé');
    await jusqua(() => T.travaux.find((t) => t.id === 'ch5' && !t.fini), 'reconfié');
    T.finir('ch5', 1);
    assert.deepEqual({ ...await promesse }, { count: 2, failed: 1 });
    assert.deepEqual(vus, ['1/2']);

    const annule = p.fond.prendre(ch(6), ['https://img.test/c.webp']);
    await jusqua(() => T.travaux.some((t) => t.id === 'ch6'), 'confié');
    p.F.retirer('ch6');
    await assert.rejects(annule, /__cancelled__/);
});

test('les règles de l’appareil partent avec ; « quand même » les suspend', async () => {
    let force = null;
    const regles = { conditions: () => ({ wifi: true, secteur: false, plage: '22-7' }), force: () => force, attente: async () => (force ? '' : 'plage') };
    const T = telephone(), p = ouvrir(T, { regles });
    p.F.ajouter([ch(1)]);
    await jusqua(() => T.demarrages.length, 'programmé, même hors de l’heure');
    assert.deepEqual([T.demarrages[0].wifi, T.demarrages[0].plage, 'forcer' in T.demarrages[0]], [true, '22-7', false]);
    T.actif = false; T.dire('change');
    await jusqua(() => p.F.attente() === 'plage', 'la page dit ce qu’on attend');
    force = true;
    const avant = T.demarrages.length;
    p.F.reessayer();
    await jusqua(() => T.demarrages.length > avant, 'relancé');
    assert.equal(T.demarrages.at(-1).forcer, true);
    T.plein = true; T.actif = false; T.dire('change');
    await jusqua(() => p.F.attente() === 'place', 'plus de place');
});

test('un nom de dossier sûr, et deux chapitres au même début ne se mélangent pas', () => {
    const { fond } = ouvrir(telephone());
    const long = 'https://site.test/' + 'a'.repeat(200);
    assert.match(fond.nomDe('../../dehors'), /^[A-Za-z0-9_-]{1,120}$/);
    assert.match(fond.nomDe(long), /^[A-Za-z0-9_-]{1,120}$/);
    assert.notEqual(fond.nomDe(long + '/1'), fond.nomDe(long + '/2'));
    assert.notEqual(fond.nomDe('a/b'), fond.nomDe('a_b'));
});

test('hors de l’application Android, rien ne change', () => {
    const w = new JSDOM('', { url: 'http://localhost/', runScripts: 'outside-only' }).window;
    w.eval(code('dl-fond.js'));
    assert.equal(w.INKO_FOND, undefined);
});

test('DL-06 : un chapitre rangé dans le dossier choisi garde ses adresses de CBZ', async () => {
    const T = telephone(), p = ouvrir(T);
    const lire = T.plugin.lire;
    T.plugin.lire = async (o) => ({ ...await lire(o), fichiers: [`cbz:${o.nom}/0`, ''], range: true });
    T.plugin.ranger = async ({ nom, total, info }) => { T.demande = JSON.parse(info); return { fichiers: Array.from({ length: total }, (_, i) => (i ? '' : `cbz:${nom}/0`)), octets: 9, range: true }; };
    T.plugin.verifier = async ({ nom, total }) => { T.verifie = [nom, total]; return { manquantes: total }; };
    p.F.ajouter([ch(1)]);
    await jusqua(() => T.travaux.length === 1, 'confié');
    const nom = T.travaux[0].nom;
    T.finir('ch1');
    await jusqua(() => p.ranges.length === 1, 'rangé');
    assert.deepEqual([p.ranges[0].range, [...p.ranges[0].fichiers]], [true, [`cbz:${nom}/0`, null]]);

    const c = { dossier: 'x1', pages: ['a', 'b'], mangaTitle: 'Une série', chapterNum: 3, source: 'test' };
    assert.deepEqual([...(await p.fond.sortir(c)).fichiers], ['cbz:x1/0', null]);
    assert.deepEqual(T.demande, { mangaTitle: 'Une série', chapterNum: 3, source: 'test' });
    assert.equal(await p.fond.manquantes(c), 2, 'un fichier déplacé, tout le chapitre manque');
    assert.deepEqual(T.verifie, ['x1', 2]);
});
