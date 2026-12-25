// Les profils du téléphone sans PC (MOB-32) : chacun retrouve le sien, et un
// profil enfant ne sort pas de ses limites. IndexedDB est imité au plus court.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const JS = path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js');
const lireJs = (n) => fs.readFileSync(path.join(JS, n), 'utf8');

/** Un téléphone : son stockage et ses bases restent d'une page à l'autre. */
function telephone() {
    const local = new Map(), session = new Map(), bases = new Map();
    const requete = (f) => { const q = {}; queueMicrotask(() => { q.result = f(); q.onsuccess && q.onsuccess(); }); return q; };
    const magasin = (m) => ({
        get: (k) => requete(() => structuredClone(m.get(k))), delete: (k) => requete(() => { m.delete(k); }),
        put: (v) => requete(() => { m.set(v.id, structuredClone(v)); }), getAllKeys: () => requete(() => [...m.keys()]),
    });
    const indexedDB = {
        open(nom) {
            const q = {};
            queueMicrotask(() => {
                if (!bases.has(nom)) {
                    let abandon = false;
                    const neuve = new Map();
                    q.result = { createObjectStore: (n) => { neuve.set(n, new Map()); } };
                    q.transaction = { abort: () => { abandon = true; } };
                    q.onupgradeneeded && q.onupgradeneeded();
                    if (abandon) { q.onerror(); return; }
                    bases.set(nom, neuve);
                }
                const b = bases.get(nom);
                q.result = { objectStoreNames: { contains: (n) => b.has(n) }, close() {}, transaction: () => {
                    const t = { objectStore: (n) => magasin(b.get(n)) };
                    setTimeout(() => t.oncomplete && t.oncomplete(), 0);
                    return t;
                } };
                q.onsuccess();
            });
            return q;
        },
        deleteDatabase: (nom) => { bases.delete(nom); },
    };
    /** Une page : ses scripts repartent de zéro, avec le stockage du moment. */
    function page(fichier = 'profils.html', { sources = null } = {}) {
        class Storage {
            constructor(m) { return new Proxy(this, { ownKeys: () => [...m.keys()], getOwnPropertyDescriptor: (_, k) => (m.has(k) ? { enumerable: true, configurable: true, value: m.get(k) } : undefined), get: (c, k) => (k === '_m' ? m : c[k]) }); }
            getItem(k) { return this._m.has(k) ? this._m.get(k) : null; }
            setItem(k, v) { this._m.set(k, String(v)); }
            removeItem(k) { this._m.delete(k); }
            clear() { this._m.clear(); }
        }
        const allees = [];
        const w = { Storage, localStorage: new Storage(local), sessionStorage: new Storage(session), indexedDB, crypto: globalThis.crypto, btoa, atob, TextEncoder, console,
            location: { pathname: '/' + fichier, replace: (u) => allees.push(u), reload: () => allees.push('recharger') }, addEventListener() {} };
        w.window = w;
        const s = () => JSON.parse(local.get('inko_moi_local') || '{}');
        w.INKO_MOI_LOCAL = { personne: () => ({ id: 'appareil', username: 'Lecteur', ...s().profil }), ABSENT: 'absent' };
        if (sources) w.INKO_SOURCES_EMBARQUEES = sources;
        const oublies = [];
        w.MH = { charger: async () => { w.InkoSauvegardesSeules = { oublier: async (id) => { oublies.push(id); } }; } };
        const ctx = vm.createContext(w);
        for (const n of ['parental-regles.js', 'lecteur-seul.js', 'profils-seul.js']) vm.runInContext(lireJs(n), ctx, { filename: n });
        const P = w.InkoProfilsSeul;
        return { w, P, allees, oublies, demander: (p, corps = {}, method = 'POST') => P.repondre(method, p, corps) };
    }
    return { local, session, bases, page };
}
/** Ce qui vient d'une page vit dans un autre contexte : on compare le contenu. */
const pareil = (a, b, m) => assert.equal(JSON.stringify(a), JSON.stringify(b), m);
const refuse = (code) => (e) => { assert.equal(e.data.code, code); return true; };

test('chacun retrouve sa bibliothèque, et ce qui est à l’appareil ne bouge pas', async () => {
    const t = telephone();
    t.local.set('inko_moi_local', JSON.stringify({ favorites: ['a'], profil: { username: 'Abel' } }));
    t.local.set('inko_verrou', 'v'); t.local.set('inko_lang', 'en'); t.local.set('mh_reprises', 'r');
    let p = t.page();
    const lea = await p.P.creer('  Léa ');
    pareil((await p.demander('/auth/profils')).profils.map((x) => [x.id, x.username, x.actuel, x.enfant]), [[1, 'Abel', true, false], [2, 'Léa', false, false]]);
    assert.equal(JSON.parse(t.local.get('inko_profils')).n, 2);

    await p.demander('/auth/profils/choisir', { id: lea.id });
    p.w.localStorage.setItem('inko_moi_local', 'la page d’avant');   // elle n'écrit plus
    assert.equal(JSON.parse(t.local.get('inko_moi_local')).profil.username, 'Léa');
    assert.equal(t.local.get('inko_verrou'), 'v');
    assert.equal(t.local.get('inko_lang'), 'en');
    assert.equal(t.local.has('mh_reprises'), false);
    assert.equal(t.session.get('inko_profil_ok'), '1');

    p = t.page();
    await p.demander('/auth/profils/choisir', { id: 1 });
    pareil(JSON.parse(t.local.get('inko_moi_local')).favorites, ['a']);
    assert.equal(t.local.get('mh_reprises'), 'r');
    p = t.page();
    pareil((await p.demander('/auth/profils/oublier', { id: 2 })).profils.map((x) => x.username), ['Abel']);
    assert.equal(t.bases.get('inko-lecteurs').get('lecteurs').has('profil-2'), false);
    pareil(p.oublies, [2], 'ses sauvegardes partent avec lui');
});

test('un nom trop court est refusé, et le profil ouvert ne se retire ni ne se limite', async () => {
    const p = telephone().page();
    await assert.rejects(p.P.creer('a'), /Nom trop court/);
    await p.P.creer('Léa');
    await assert.rejects(p.demander('/auth/profils/oublier', { id: 1 }), refuse('PROFIL_OUVERT'));
    await assert.rejects(p.demander('/admin/users/1/parental', {}, 'PUT'), refuse('ADMIN'));
    await assert.rejects(p.demander('/auth/profils/choisir', { id: 9 }), refuse('PROFIL_ABSENT'));
});

async function avecEnfant(reglage = {}) {
    const t = telephone();
    t.local.set('inko_moi_local', JSON.stringify({ profil: { username: 'Abel' } }));
    t.local.set('inko_dl_file_v1', JSON.stringify({ items: [{ chapterId: 'enFile' }] }));
    t.bases.set('inko-dl', new Map([['chapters', new Map([['ch1', 1]])]]));
    const p = t.page();
    await p.P.creer('Tom');
    await p.demander('/admin/users/2/parental', { classification: 'enfant', sources: ['b'], plage: null, code: '4321', ...reglage }, 'PUT');
    await p.demander('/auth/profils/choisir', { id: 2 });
    return t;
}

test('sortir d’un profil enfant demande son code, et cinq erreurs font attendre', async () => {
    const t = await avecEnfant(), p = t.page();
    assert.ok(!t.local.get('inko_lecteurs').includes('4321'));
    await assert.rejects(p.demander('/auth/profils/choisir', { id: 1 }), refuse('CODE_PARENTAL'));
    for (let i = 0; i < 5; i++) await assert.rejects(p.demander('/auth/profils/choisir', { id: 1, code: '0000' }), /Code incorrect/);
    await assert.rejects(p.demander('/auth/profils/choisir', { id: 1, code: '4321' }), /Trop d’essais/);
    const r = JSON.parse(t.local.get('inko_lecteurs'));
    r.liste[1].parental.attente = 0;
    t.local.set('inko_lecteurs', JSON.stringify(r));
    await p.demander('/auth/profils/choisir', { id: 1, code: '4321' });
    assert.equal(JSON.parse(t.local.get('inko_moi_local')).profil.username, 'Abel');
});

test('un profil enfant ne crée, ne retire ni ne règle aucun profil', async () => {
    const p = (await avecEnfant()).page();
    await assert.rejects(p.P.creer('Zoé'), refuse('PROFIL_ENFANT'));
    await assert.rejects(p.demander('/auth/profils/oublier', { id: 1 }), refuse('PROFIL_ENFANT'));
    await assert.rejects(p.demander('/admin/users/2/parental', {}, 'DELETE'), refuse('PROFIL_ENFANT'));
    pareil(await p.demander('/me/parental', {}, 'GET'), { actif: true, classification: 'enfant', sources: ['b'], plage: null, ouvert: true, message: null });
});

test('les réglages et les sources renvoient à « Qui lit ? », les autres pages non', async () => {
    const t = await avecEnfant();
    for (const f of ['parametres.html', 'sources.html', 'demenager.html', 'connexion.html']) pareil(t.page(f).allees, ['profils.html?reserve=1'], f);
    for (const f of ['accueil.html', 'serie.html', 'profils.html']) pareil(t.page(f).allees, [], f);
});

const deuxSources = () => {
    const liste = [{ id: 'a', nsfw: false }, { id: 'b', nsfw: false }];
    return { pret: Promise.resolve(), parId: (id) => liste.find((s) => s.id === id) || null, repondre: async (p) => (p === '/sources' ? liste
        : p.startsWith('/search-all') ? { groups: [{ source: 'a', items: [{ id: 1 }] }, { source: 'b', items: [{ id: 2 }, { id: 3, tags: ['Ecchi'] }] }] }
            : /popular/.test(p) ? { results: [{ id: 2 }, { id: 4, contentRating: 'erotica' }] }
                : /adulte$/.test(p) ? { id: 'adulte', contentRating: 'erotica' } : { id: 'sage' }) };
};

test('les sources, les listes et les fiches suivent les limites de l’enfant', async () => {
    const t = await avecEnfant(), S = t.page('catalogue.html', { sources: deuxSources() }).w.INKO_SOURCES_EMBARQUEES;
    pareil((await S.repondre('/sources')).map((s) => s.id), ['b']);
    pareil((await S.repondre('/sources/b/mangas/popular')).results.map((m) => m.id), [2]);
    const partout = await S.repondre('/search-all?q=x');
    pareil(partout.groups.map((g) => [g.source, g.items.map((m) => m.id)]), [['b', [2]]]);
    assert.equal((await S.repondre('/sources/b/mangas/sage')).id, 'sage');
    await assert.rejects(S.repondre('/sources/b/mangas/adulte'), refuse('CLASSIFICATION'));
    await assert.rejects(S.repondre('/sources/a/chapters/1/pages'), refuse('SOURCE_INTERDITE'));
    assert.equal(t.local.get('mh_source'), 'b');
});

test('hors des heures permises, rien ne se lit', async () => {
    const h = new Date().getHours(), ailleurs = `${(h + 2) % 24}-${(h + 3) % 24}`;
    const S = (await avecEnfant({ plage: ailleurs })).page('serie.html', { sources: deuxSources() }).w.INKO_SOURCES_EMBARQUEES;
    await assert.rejects(S.repondre('/sources/b/mangas/sage'), refuse('HORS_HORAIRE'));
});

test('l’enfant ne voit que ce qu’il a gardé lui-même, même après un aller-retour', async () => {
    const t = await avecEnfant();
    const vus = async () => (await t.page().w.InkoLecteurSeul.visibles('chapitres', ['ch1', 'enFile', 'sien', 'ch2'], (x) => x)).join();
    assert.equal(await vus(), 'sien,ch2');
    t.bases.get('inko-dl').get('chapters').set('sien', 1);
    await t.page().demander('/auth/profils/choisir', { id: 1, code: '4321' });
    assert.equal(await vus(), 'ch1,enFile,sien,ch2');   // l'adulte voit tout
    t.bases.get('inko-dl').get('chapters').set('ch2', 1);
    await t.page().demander('/auth/profils/choisir', { id: 2 });
    assert.equal(await vus(), 'sien');
});

test('une page restée sur l’autre profil se recharge', async () => {
    const t = telephone();
    t.local.set('inko_moi_local', '{}');
    const p = t.page();
    await p.P.creer('Léa');
    const ecoutes = {}, vieille = t.page('serie.html');
    vieille.w.addEventListener = (n, f) => { ecoutes[n] = f; };
    vm.runInContext(lireJs('lecteur-seul.js'), vieille.w);
    ecoutes.pageshow({ persisted: true });
    pareil(vieille.allees, []);
    await p.demander('/auth/profils/choisir', { id: 2 });
    ecoutes.pageshow({ persisted: true });
    pareil(vieille.allees, ['recharger']);
});
