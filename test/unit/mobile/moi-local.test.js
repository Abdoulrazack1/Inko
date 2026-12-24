// ============================================================
// test/unit/mobile/moi-local.test.js — les données personnelles sans hub
// ------------------------------------------------------------
// Un inventaire page par page l'a montré : sept pages étaient INUTILISABLES
// sans ordinateur, et l'écrasante majorité des appels en échec visaient
// `me.*`. Une source embarquée permet de TROUVER des œuvres ; ce magasin
// permet d'en garder quelque chose. Sans lui : une liseuse sans mémoire.
//
// Ces tests portent sur le contrat exact que consomment les pages — les
// formes ont été relevées dans le code appelant, pas supposées :
//   `progress` et `readChapters` sont des OBJETS indexés par mangaId,
//   `favorites` et `lists` des TABLEAUX.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..', '..', '..');
const SRC = fs.readFileSync(path.join(ROOT, 'web', 'assets', 'js', 'moi-local.js'), 'utf8');

function charger({ stockageCasse = false } = {}) {
    // `runScripts: 'outside-only'` : sans lui, `w.eval` s'exécute dans le
    // contexte de Node et `window` n'y existe pas.
    const dom = new JSDOM('<!doctype html><html><body></body></html>',
        { url: 'http://localhost/', runScripts: 'outside-only' });
    const w = dom.window;
    if (stockageCasse) {
        Object.defineProperty(w, 'localStorage', {
            value: {
                getItem() { throw new Error('Access is denied'); },
                setItem() { throw new Error('QuotaExceededError'); },
            },
            configurable: true,
        });
    }
    w.MH = { charger: async (f) => w.eval(fs.readFileSync(path.join(ROOT, 'web', f), 'utf8')) };
    w.eval(SRC);
    return w.INKO_MOI_LOCAL;
}

test('les favoris s’ajoutent, se relisent et se retirent', () => {
    const M = charger();
    assert.deepEqual(M.repondre('GET', '/me/favorites'), []);
    M.repondre('POST', '/me/favorites', { mangaId: 'abc', title: 'Une série', source: 'mangadex' });
    const l = M.repondre('GET', '/me/favorites');
    assert.equal(l.length, 1);
    assert.equal(l[0].title, 'Une série');
    assert.ok(l[0].addedAt, 'la date d’ajout doit être posée');
    M.repondre('DELETE', '/me/favorites/abc');
    assert.deepEqual(M.repondre('GET', '/me/favorites'), []);
});

test('mettre deux fois en favori ne crée pas de doublon', () => {
    // La page appelle `addFavorite` sans savoir si c'est déjà fait : un
    // doublon apparaîtrait deux fois dans la bibliothèque.
    const M = charger();
    M.repondre('POST', '/me/favorites', { mangaId: 'x', title: 'A' });
    M.repondre('POST', '/me/favorites', { mangaId: 'x', title: 'A (mis à jour)' });
    const l = M.repondre('GET', '/me/favorites');
    assert.equal(l.length, 1);
    assert.equal(l[0].title, 'A (mis à jour)', 'le second appel met à jour');
});

test('la progression est un OBJET indexé par série', () => {
    // `accueil.js` fait `Object.entries(progress).map(([id, p]) => …)` :
    // rendre un tableau casserait la reprise de lecture, sans erreur visible.
    const M = charger();
    assert.deepEqual(M.repondre('GET', '/me/progress'), {});
    M.repondre('PUT', '/me/progress/serie1', { chapterId: 'c1', chapter: 12, page: 3, totalPages: 20 });
    const p = M.repondre('GET', '/me/progress');
    assert.ok(!Array.isArray(p), 'ce doit être un objet, pas un tableau');
    assert.equal(p.serie1.chapter, 12);
    assert.equal(p.serie1.page, 3);
    assert.ok(p.serie1.updatedAt);
});

test('`clientAt` fait foi sur l’heure d’envoi', () => {
    // Une écriture rejouée depuis la file hors-ligne arriverait horodatée à
    // son envoi et écraserait une lecture plus récente.
    const M = charger();
    M.repondre('PUT', '/me/progress/s', { chapter: 1, clientAt: '2020-01-01T00:00:00.000Z' });
    assert.equal(M.repondre('GET', '/me/progress').s.updatedAt, '2020-01-01T00:00:00.000Z');
});

test('les chapitres lus se marquent à l’unité et en masse', () => {
    const M = charger();
    M.repondre('POST', '/me/read-chapters', { mangaId: 'm', chapterId: 'c1', chapter: 1 });
    assert.deepEqual((M.repondre('GET', '/me/read-chapters').m || []).map(x => x.chapterId), ['c1']);

    M.repondre('POST', '/me/read-chapters/bulk', { mangaId: 'm', chapters: [{ chapterId: 'c2' }, { chapterId: 'c3' }] });
    assert.deepEqual((M.repondre('GET', '/me/read-chapters').m || []).map(x => x.chapterId), ['c1', 'c2', 'c3']);

    M.repondre('POST', '/me/read-chapters/unmark-bulk', { mangaId: 'm', chapterIds: ['c2'] });
    assert.deepEqual((M.repondre('GET', '/me/read-chapters').m || []).map(x => x.chapterId), ['c1', 'c3']);
});

test('marquer deux fois le même chapitre ne le compte pas deux fois', () => {
    const M = charger();
    M.repondre('POST', '/me/read-chapters', { mangaId: 'm', chapterId: 'c1' });
    M.repondre('POST', '/me/read-chapters', { mangaId: 'm', chapterId: 'c1' });
    assert.deepEqual((M.repondre('GET', '/me/read-chapters').m || []).map(x => x.chapterId), ['c1']);
    assert.equal(M.repondre('GET', '/me/stats').totals.chapters_read, 1);
});

test('notes : créer, modifier, filtrer par série, supprimer', () => {
    const M = charger();
    const n = M.repondre('POST', '/me/notes', { mangaId: 'm1', text: 'première' });
    assert.ok(n.id, 'la note doit recevoir un identifiant');
    M.repondre('POST', '/me/notes', { mangaId: 'm2', text: 'autre série' });

    assert.equal(M.repondre('GET', '/me/notes').total, 2);
    assert.equal(M.repondre('GET', '/me/notes?mangaId=m1').total, 1);

    M.repondre('PUT', '/me/notes/' + n.id, { text: 'corrigée' });
    assert.equal(M.repondre('GET', '/me/notes?mangaId=m1').notes[0].text, 'corrigée');

    M.repondre('DELETE', '/me/notes/' + n.id);
    assert.equal(M.repondre('GET', '/me/notes').total, 1);
});

test('listes : créer, y ajouter, en retirer, supprimer', () => {
    const M = charger();
    const l = M.repondre('POST', '/me/lists', { name: 'À lire' });
    assert.ok(l.id);
    assert.deepEqual(l.items, []);

    M.repondre('POST', `/me/lists/${l.id}/items`, { mangaId: 'a', title: 'A' });
    M.repondre('POST', `/me/lists/${l.id}/items`, { mangaId: 'a', title: 'A' });   // doublon
    assert.equal(M.repondre('GET', '/me/lists')[0].items.length, 1, 'pas de doublon dans une liste');

    M.repondre('DELETE', `/me/lists/${l.id}/items/a`);
    assert.equal(M.repondre('GET', '/me/lists')[0].items.length, 0);

    M.repondre('DELETE', '/me/lists/' + l.id);
    assert.deepEqual(M.repondre('GET', '/me/lists'), []);
});

test('les réglages fusionnent au lieu d’écraser', () => {
    // `saveSettings` est appelé avec des fragments : écraser perdrait les
    // réglages que la page courante ne connaît pas.
    const M = charger();
    M.repondre('PUT', '/me/settings', { theme: 'sombre' });
    M.repondre('PUT', '/me/settings', { langue: 'fr' });
    assert.deepEqual(M.repondre('GET', '/me/settings'), { privacy: { privateProfile: true }, theme: 'sombre', langue: 'fr' });
});

test('« aucune mise à jour » n’est pas annoncé comme un scan réussi', () => {
    // Le scan de toutes les sources appartient au hub. Rendre `{updates: []}`
    // sans plus ferait afficher « Tout est à jour ✓ » — un mensonge.
    const r = charger().repondre('GET', '/me/updates');
    assert.deepEqual(r.updates, []);
    assert.equal(r.frais, false, 'le résultat ne doit pas se prétendre frais');
    assert.equal(r.raison, 'sans-hub');
});

test('les statistiques se disent locales', () => {
    // Le hub en calcule bien plus. Rendre zéro sans le dire ferait croire à
    // une régression des chiffres.
    const M = charger();
    M.repondre('POST', '/me/favorites', { mangaId: 'a' });
    const s = M.repondre('GET', '/me/stats');
    assert.equal(s.totals.favorites, 1);
    assert.equal(s.local, true, 'l’interface doit pouvoir dire d’où viennent ces chiffres');
});

test('l’import FUSIONNE — il n’efface pas ce qui a été lu depuis', async () => {
    const M = charger();
    M.repondre('POST', '/me/favorites', { mangaId: 'recent', title: 'Ajouté depuis' });
    await M.repondre('POST', '/me/import', {
        donnees: { favorites: [{ mangaId: 'ancien', title: 'De la sauvegarde' }], progress: { x: { chapter: 3 } } },
    });
    const favs = M.repondre('GET', '/me/favorites').map((f) => f.mangaId).sort();
    assert.deepEqual(favs, ['ancien', 'recent'], 'les deux doivent survivre');
    assert.equal(M.repondre('GET', '/me/progress').x.chapter, 3);
});

test('restaurer : le plus récent gagne, rien n’est oublié, rien n’est doublé (MOB-22)', async () => {
    const M = charger(), clair = (x) => JSON.parse(JSON.stringify(x)), hier = '2026-01-02T10:00:00Z', s = M._etat();
    M.repondre('POST', '/me/favorites', { mangaId: 'a', title: 'A' });
    M.repondre('PUT', '/me/progress/a', { chapterId: 'c9', chapter: 9, page: 4, clientAt: '2026-06-01T10:00:00Z' });
    M.repondre('POST', '/me/read-chapters', { mangaId: 'a', chapterId: 'c9', chapter: 9 });
    M.repondre('PUT', '/me/library/a', { status: 'completed' });
    s.tempsLecture = { '2026-01-02': 300, '2026-06-01': 60 };
    const copie = clair(M.repondre('GET', '/me/export'));
    Object.assign(copie.donnees, {
        progress: { a: { chapterId: 'c3', chapter: 3, updatedAt: hier }, b: { chapterId: 'x', chapter: 1, updatedAt: hier } },
        readChapters: { a: [{ chapterId: 'c3', chapter: 3 }, { chapterId: 'c9', chapter: 9 }] },
        library: { a: { status: 'reading', updatedAt: hier } }, tempsLecture: { '2026-01-02': 100, '2026-01-03': 40 },
        tomes: { a: { mangaId: 'a', title: 'A', total: 5, tomes: [{ numero: 1 }] } }, datesLecture: { a: { debut: '2026-01-01', fin: null, relectures: 1 } }, notifWatch: { a: true },
        notes: [{ id: 'l1', mangaId: 'a', body: 'Vu' }, null, 'rien'], profil: { username: 'Mina', photo: 'https://ailleurs.test/x.png' }, ratings: { a: { rating: 8 }, b: { rating: 99 } },
    });
    const r = await M.repondre('POST', '/me/import', copie);
    assert.equal(r.imported.favorites, 0);
    assert.equal(s.progress.a.chapterId, 'c9', 'la position d’aujourd’hui reste');
    assert.equal(s.progress.b.chapterId, 'x');
    assert.deepEqual(clair(s.readChapters.a.map((x) => x.chapterId)).sort(), ['c3', 'c9']);
    assert.equal(s.library.a.status, 'completed');
    assert.deepEqual(clair(s.tempsLecture), { '2026-01-02': 300, '2026-06-01': 60, '2026-01-03': 40 });
    assert.deepEqual([s.tomes.a.tomes.length, s.datesLecture.a.debut, s.notifWatch.a, s.notes.length, s.ratings.a.rating, s.ratings.b], [1, '2026-01-01', true, 1, 8, undefined]);
    assert.deepEqual(clair(s.profil), { username: 'Mina' }, 'une photo d’un autre site n’entre pas');
    const une = JSON.stringify(s);
    await M.repondre('POST', '/me/import', copie);
    assert.equal(JSON.stringify(M._etat()), une, 'deux fois la même copie : rien ne bouge');
});

test('une copie trop lourde est refusée, et rien ne change', async () => {
    const M = charger();
    M.repondre('POST', '/me/favorites', { mangaId: 'a' });
    const avant = JSON.stringify(M._etat()), notes = [{ id: 'l1', mangaId: 'a', body: 'x'.repeat(6e6) }];
    await assert.rejects(M.repondre('POST', '/me/import', { donnees: { notes } }), /Rien n’a été changé/);
    assert.equal(JSON.stringify(M._etat()), avant);
});

test('l’export rend tout, et se déclare local', () => {
    const M = charger();
    M.repondre('POST', '/me/favorites', { mangaId: 'a' });
    const e = M.repondre('GET', '/me/export');
    assert.equal(e.source, 'local');
    assert.equal(e.donnees.favorites.length, 1);
});

test('le journal local est borné', () => {
    // Un journal sans plafond finit par occuper toute la place — l'audit
    // avait déjà relevé ce défaut côté serveur (DB-06).
    const M = charger();
    for (let i = 0; i < 2100; i++) M.repondre('POST', '/me/read-chapters', { mangaId: 'm', chapterId: 'c' + i });
    assert.ok(M._etat().events.length <= 2000, `journal à ${M._etat().events.length} entrées`);
});

test('un stockage refusé ne fait pas tomber l’application', () => {
    // Navigation privée, cookies bloqués, certains WebView : `localStorage`
    // LÈVE. Perdre des favoris est grave ; ne plus démarrer l'est plus.
    const M = charger({ stockageCasse: true });
    assert.deepEqual(M.repondre('GET', '/me/favorites'), []);
    assert.doesNotThrow(() => M.repondre('POST', '/me/favorites', { mangaId: 'a' }));
});

test('ce qui n’est pas du ressort local est refusé, pas inventé', () => {
    const M = charger();
    assert.equal(M.repondre('GET', '/me/backups'), M.ABSENT);
    assert.equal(M.repondre('GET', '/mangas/search'), M.ABSENT, 'les sources ne passent pas par ici');
});

test('chapitres lus : le format du serveur ({ chapterId }), et les anciennes données converties', () => {
    // Les pages font « (lus[id] || []).map(r => r.chapterId) » : une liste de
    // simples identifiants rendait toutes les coches « lu » invisibles en autonome.
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/', runScripts: 'outside-only' });
    const w = dom.window;
    w.localStorage.setItem('inko_moi_local', JSON.stringify({ version: 1, readChapters: { m: ['c1', 'c2'] } }));
    w.eval(SRC);
    const lus = w.INKO_MOI_LOCAL.repondre('GET', '/me/read-chapters').m;
    assert.deepEqual(lus.map(x => x.chapterId), ['c1', 'c2']);
    w.INKO_MOI_LOCAL.repondre('POST', '/me/read-chapters', { mangaId: 'm', chapterId: 'c3', chapter: 3 });
    const c3 = w.INKO_MOI_LOCAL.repondre('GET', '/me/read-chapters').m.find(x => x.chapterId === 'c3');
    assert.equal(c3.chapter, 3);
    assert.ok(c3.readAt);
});

// ── La même forme que le PC ─────────────────────────────────

test('un signet par chapitre : le reposer le déplace, le retirer l’enlève', () => {
    const M = charger();
    M.repondre('POST', '/me/bookmarks', { mangaId: 'a/b', chapterId: 'c 1', page: 2 });
    M.repondre('POST', '/me/bookmarks', { mangaId: 'a/b', chapterId: 'c 1', page: 9 });
    const l = M.repondre('GET', '/me/bookmarks');
    assert.equal(l.length, 1);
    assert.equal(l[0].page, 9);
    assert.equal(typeof l[0].at, 'number');
    M.repondre('DELETE', '/me/bookmarks/' + encodeURIComponent('a/b') + '/' + encodeURIComponent('c 1'));
    assert.equal(M.repondre('GET', '/me/bookmarks').length, 0);
});

test('le statut posé se lit sur le favori et dans la bibliothèque', () => {
    const M = charger();
    M.repondre('POST', '/me/favorites', { mangaId: 'a', source: 'mangadex' });
    M.repondre('PUT', '/me/library/a', { status: 'paused' });
    assert.equal(M.repondre('GET', '/me/favorites')[0].status, 'paused');
    assert.equal(M.repondre('GET', '/me/library')[0].status, 'paused');
});

test('les statistiques comptent les suites de jours et les mois', () => {
    const M = charger();
    const jour = (n) => new Date(Date.now() - n * 86400000).toISOString();
    M._etat().readChapters = { m: [0, 1, 2, 10, 11].map((n) => ({ chapterId: 'c' + n, chapter: '' + n, readAt: jour(n) })) };
    const s = M.repondre('GET', '/me/stats');
    assert.equal(s.streak.current, 3);
    assert.equal(s.streak.longest, 3);
    assert.equal(s.totals.chapters_this_month, 5);
    assert.equal(Object.keys(s.heatmap).length, 5);
    const d = M.repondre('GET', '/me/stats/distribution?months=6');
    assert.equal(d.months.length, 6);
    assert.equal(d.total, 5);
    assert.equal(d.bySource.inconnue.reduce((a, b) => a + b, 0), 5);
});

test('les notes se cherchent et se filtrent avec les paramètres des pages', () => {
    const M = charger();
    M.repondre('POST', '/me/notes', { mangaId: 'a', body: 'Le château brûle' });
    M.repondre('POST', '/me/notes', { mangaId: 'b', body: 'Autre chose' });
    assert.equal(M.repondre('GET', '/me/notes?manga=a').total, 1);
    assert.equal(M.repondre('GET', '/me/notes?q=CH%C3%82TEAU').notes[0].mangaId, 'a');
    const p = M.repondre('GET', '/me/notes?limit=1&offset=1');
    assert.equal(p.notes.length, 1);
    assert.equal(p.total, 2);
});

test('la note et l’avis se gardent sans PC, avec les règles du PC (MBM-06)', () => {
    const dom = new JSDOM('', { url: 'http://localhost/', runScripts: 'outside-only' });
    dom.window.eval(SRC);
    const M = dom.window.INKO_MOI_LOCAL, r = (m, c, b) => { const x = M.repondre(m, c, b); return x === M.ABSENT ? 'absent' : JSON.parse(JSON.stringify(x)); };
    assert.deepEqual(r('GET', '/ratings/a%2F1'), { average: null, count: 0, mine: null });
    r('PUT', '/ratings/a%2F1', { rating: 7, review: 'Très beau.' });
    r('PUT', '/ratings/a%2F1', { rating: 4, scale: 5 });
    assert.deepEqual(r('GET', '/ratings/a%2F1').mine, { rating: 8, review: 'Très beau.' }, 'une note seule garde l’avis');
    r('PUT', '/ratings/b', { rating: 3 });
    assert.deepEqual(r('GET', '/me/ratings').map((n) => [n.mangaId, n.rating]).sort(), [['a/1', 8], ['b', 3]]);
    for (const n of [0, 11, 'x', null]) assert.throws(() => M.repondre('PUT', '/ratings/b', { rating: n }), /Note entre 1 et 10/);
    r('DELETE', '/ratings/b');
    assert.equal(r('GET', '/ratings/b').mine, null);
    assert.equal(r('GET', '/ratings/__proto__').mine, null);
    dom.window.INKO_HUB = 'http://pc:8088';
    assert.equal(r('GET', '/ratings/a%2F1'), 'absent', 'PC joignable : il donne aussi la moyenne');
    dom.window.INKO_HORS_LIGNE = true;
    assert.equal(r('GET', '/ratings/a%2F1').mine.rating, 8);
});

test('appairé, ce que seul le PC possède vient du PC ; hors ligne, le téléphone répond', () => {
    const dom = new JSDOM('', { url: 'http://localhost/', runScripts: 'outside-only' });
    dom.window.INKO_HUB = 'http://pc:8088';
    dom.window.eval(SRC);
    const M = dom.window.INKO_MOI_LOCAL;
    for (const u of ['notifications', 'notifications/unread', 'notif-prefs', 'updates', 'ratings']) {
        assert.equal(M.repondre('GET', '/me/' + u), M.ABSENT, u);
    }
    assert.notEqual(M.repondre('GET', '/me/favorites'), M.ABSENT, 'la bibliothèque reste locale d’abord');
    dom.window.INKO_HORS_LIGNE = true;
    assert.equal(M.repondre('GET', '/me/notifications').total, 0);
});

test('la veille Android lit le champ que le serveur envoie', () => {
    const fs = require('fs'), path = require('path');
    const lire = (...p) => fs.readFileSync(path.join(__dirname, '..', '..', '..', ...p), 'utf8');
    const java = lire('android', 'app', 'src', 'main', 'java', 'app', 'inko', 'mobile', 'VeilleWorker.java');
    const serveur = lire('server', 'controllers', 'notif.controller.js');
    const lus = [...java.matchAll(/\bn\.opt\w+\("(\w+)"/g)].map((m) => m[1]);
    assert.ok(lus.length >= 4);
    for (const champ of lus) assert.match(serveur, new RegExp('\\b' + champ + ': '), champ);
});

test('l’historique, la période et les listes répondent sans PC', () => {
    const M = charger();
    M.repondre('POST', '/me/favorites', { mangaId: 'a', title: 'Épée', source: 'x' });
    const le = (j, h) => new Date(2026, 4, j, h).toISOString();
    M._etat().readChapters = { a: [{ chapterId: 'c1', chapter: '1', readAt: le(1, 0) }, { chapterId: 'c2', chapter: '2', readAt: le(3, 23) }], b: Array.from({ length: 70 }, (_, i) => ({ chapterId: 'z' + String(i).padStart(2, '0'), chapter: i, readAt: le(2, 12) })) };
    const p1 = M.repondre('GET', '/me/history');
    assert.equal(p1.lectures.length, 60);
    const p2 = M.repondre('GET', `/me/history?avant=${p1.suite.avant}&apres=${p1.suite.apres}`);
    assert.equal(new Set([...p1.lectures, ...p2.lectures].map((l) => l.chapterId)).size, 72, 'ni trou ni doublon');
    assert.equal(p2.suite, null);
    assert.equal(M.repondre('GET', '/me/history?q=epee').lectures.length, 2);
    const p = M.repondre('GET', '/me/stats/periode?du=2026-05-01&au=2026-05-03');
    assert.deepEqual([p.chapitres, p.series, p.jours, p.secondes], [72, 2, 3, null]);
    assert.equal(M.repondre('GET', '/me/stats/periode?du=2026-05-02&au=2026-05-02').chapitres, 70);
    M.repondre('DELETE', '/me/history/a?chapterId=c1');
    assert.equal(M.repondre('GET', '/me/history?q=epee').lectures.length, 1);

    const l = M.repondre('POST', '/me/lists', { name: 'L' });
    M._etat().lists[0].items = [{ id: 'pc', title: 'Venue du PC' }];
    M.repondre('POST', `/me/lists/${l.id}/items`, { mangaId: 'a', title: 'Épée' });
    M.repondre('POST', `/me/lists/${l.id}/items`, { mangaId: 'pc' });
    assert.equal(M.repondre('GET', '/me/lists')[0].items.map((x) => x.id).join(), 'pc,a');
    M.repondre('DELETE', `/me/lists/${l.id}/items/pc`);
    assert.equal(M.repondre('GET', '/me/lists')[0].mangaIds.join(), 'a');
});

test('une saga se range sans PC (BIB-15)', () => {
    const M = charger();
    for (const id of ['a', 'b', 'c']) M.repondre('POST', '/me/favorites', { mangaId: id, title: id, source: 'x' });
    assert.equal(M.repondre('PUT', '/me/sagas', { nom: 'S', series: ['c', 'a', 'absente'] }).count, 2);
    const lire = () => Object.fromEntries(M.repondre('GET', '/me/favorites').map((f) => [f.mangaId, f.saga && f.saga + f.sagaRang]));
    assert.deepEqual(lire(), { a: 'S2', b: null, c: 'S1' });
    M.repondre('PUT', '/me/sagas', { nom: 'T', ancien: 'S', series: ['b'] });
    assert.deepEqual(lire(), { a: null, b: 'T1', c: null });
});

test('une catégorie se renomme, se vide et se pose sur plusieurs séries', () => {
    const M = charger();
    for (const id of ['a', 'b', 'c']) M.repondre('POST', '/me/favorites', { mangaId: id, title: id, source: 'mangadex' });
    const cats = () => M.repondre('GET', '/me/favorites').map((f) => f.category).sort();
    assert.equal(M.repondre('POST', '/me/favorites/category-bulk', { mangaIds: ['a', 'b'], category: '  À  lire ' }).count, 2);
    assert.equal(M.repondre('POST', '/me/categories/rename', { from: 'À lire', to: 'Été' }).count, 2);
    assert.deepEqual(cats(), [null, 'Été', 'Été']);
    assert.equal(M.repondre('POST', '/me/categories/delete', { name: 'Été' }).count, 2);
    assert.deepEqual(cats(), [null, null, null]);
});

test('étiquettes et archives : mêmes règles que le PC', () => {
    const M = charger();
    M.repondre('POST', '/me/favorites', { mangaId: 'a', title: 'a', source: 'mangadex' });
    const une = () => M.repondre('GET', '/me/favorites')[0];
    M.repondre('POST', '/me/favorites/etiquettes', { mangaIds: ['a'], ajouter: ['#À relire', 'Prêté !', 'prêté'], retirer: [] });
    assert.deepEqual([...une().etiquettes], require('../../../server/lib/etiquettes').normaliser(['#À relire', 'Prêté !', 'prêté']));
    M.repondre('POST', '/me/favorites/etiquettes', { mangaIds: ['a'], ajouter: [], retirer: ['prêté'] });
    assert.deepEqual([...une().etiquettes], ['à-relire']);
    assert.ok(M.repondre('PUT', '/me/favorites/a/archive', { archive: true }).archivedAt); assert.ok(une().archivedAt);
    M.repondre('PUT', '/me/favorites/a/archive', { archive: false }); assert.equal(une().archivedAt, null);
});
