// ============================================================
// SAU-09 : deux vrais hubs, chacun sa base et son processus, un compte sur
// chacun. On lit ici, on lit là-bas, et on regarde ce que chacun a ensuite.
// ============================================================
'use strict';
const path = require('path');
const { fork } = require('child_process');
const Hub = require('./helpers/hub-essai');
Hub.preparer('inko_test_synchro_a');
const { test, before, after } = require('node:test');
const assert = require('node:assert');

let A = null, voisin = null, B = '', ici, labas, uid, jetonB, jetonLecture;

async function appel(base, jeton, method, chemin, corps) {
    const r = await fetch(base + '/api' + chemin, { method, headers: { 'Content-Type': 'application/json', ...(jeton ? { Authorization: 'Bearer ' + jeton } : {}) }, body: corps === undefined ? undefined : JSON.stringify(corps) });
    return { status: r.status, json: await r.json().catch(() => null) };
}
const inscrire = async (base, u) => (await appel(base, null, 'POST', '/auth/register', { username: u, email: u + '@essai.test', password: 'Phrase-' + require('crypto').randomBytes(12).toString('hex') })).json;
const surA = (m, c, d) => appel(A.base, ici, m, c, d), surB = (m, c, d) => appel(B, labas, m, c, d);
const favoris = async (s) => { const r = (await s('GET', '/me/synchro/photo')).json.tables.favorites; return Object.fromEntries(r.map((f) => [f.manga_id, f])); };
const passage = async (corps = {}) => { const r = await surA('POST', '/me/synchro/lien/passage', corps); assert.equal(r.status, 200, JSON.stringify(r.json)); return r.json; };

before(async () => {
    try { A = await Hub.ouvrir('inko_test_synchro_a'); } catch (e) {
        if (process.env.REQUIRE_DB_TESTS) throw e;
        return;
    }
    voisin = fork(path.join(__dirname, 'helpers', 'hub-essai.js'), ['inko_test_synchro_b'], { env: { ...process.env, JWT_SECRET: 'b'.repeat(64) } });
    const pret = await new Promise((ok) => voisin.once('message', ok));
    assert.ok(pret.base, pret.erreur);
    B = pret.base;
    ({ token: ici, user: { id: uid } } = await inscrire(A.base, 'alix'));
    labas = (await inscrire(B, 'alix')).token;
    jetonB = (await surB('POST', '/me/api-tokens', { nom: 'Hub', portee: 'ecriture', jours: null })).json.jeton;
    jetonLecture = (await surB('POST', '/me/api-tokens', { nom: 'Lire', portee: 'lecture', jours: null })).json.jeton;
}, { timeout: 120000 });
after(async () => {
    if (voisin) { voisin.send('fin'); await new Promise((ok) => voisin.once('exit', ok)); }
    if (A) await A.fermer();
});
const essai = (nom, f) => test(nom, async (t) => (A ? f(t) : t.skip('MariaDB indisponible')));

essai('un jeton faux, en lecture seule, ou sa propre adresse : dit avant de rien écrire', async () => {
    const relier = (url, jeton) => surA('POST', '/me/synchro/lien', { url, jeton });
    assert.match((await relier(B, 'inko_pat_faux')).json.error, /refuse ce jeton/);
    assert.match((await relier(B, jetonLecture)).json.error, /lecture seule/);
    const sien = (await surA('POST', '/me/api-tokens', { nom: 'Moi', portee: 'ecriture', jours: null })).json.jeton;
    assert.match((await relier(A.base, sien)).json.error, /celle de ce hub-ci/);
    assert.match((await relier('http://exemple.org', jetonB)).json.error, /https/);
    assert.match((await relier('http://127.0.0.1:1', jetonB)).json.error, /injoignable/);
    assert.deepEqual((await surA('GET', '/me/synchro/lien')).json, { relie: false });
});

essai('la première fois réunit les deux bibliothèques, sans rien effacer', async () => {
    await surA('POST', '/me/favorites', { mangaId: 'a1', source: 'mangadex', title: 'Le phare' });
    await surA('POST', '/me/favorites', { mangaId: 'deux', source: 'mangadex', title: 'La mer' });
    await surB('POST', '/me/favorites', { mangaId: 'b1', source: 'mangadex', title: 'Le vent' });
    await surB('POST', '/me/favorites', { mangaId: 'deux', source: 'mangadex', title: 'La mer' });
    await surB('PUT', '/me/progress/b1', { chapterId: 'c4', chapterNumber: 4, page: 7, source: 'mangadex', totalPages: 20 });
    await A.pool.query("INSERT INTO read_chapters (user_id, manga_id, chapter_id, chapter_number) VALUES (?, 'a1', 'x1', 1), (?, 'a1', 'x2', 2.5)", [uid, uid]);
    await A.pool.query("INSERT INTO reading_notes (user_id, manga_id, body) VALUES (?, 'a1', 'Relire la fin 🌊')", [uid]);
    const r = await surA('POST', '/me/synchro/lien', { url: B + '/parametres.html', jeton: jetonB });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.compte, 'alix');
    assert.equal(r.json.erreur, null);
    assert.equal(r.json.bilan.laissees, 0, JSON.stringify(r.json.bilan));
    assert.doesNotMatch(JSON.stringify(r.json), /inko_pat_/, 'le jeton ne ressort jamais');
    const [[l]] = await A.pool.query('SELECT jeton FROM synchro_hubs');
    assert.doesNotMatch(l.jeton, /inko_pat_/, 'et il est chiffré en base');
    for (const s of [surA, surB]) assert.deepEqual(Object.keys(await favoris(s)).sort(), ['a1', 'b1', 'deux']);
    const pa = (await surA('GET', '/me/synchro/photo')).json.tables, pb = (await surB('GET', '/me/synchro/photo')).json.tables;
    for (const t of Object.keys(pa)) {
        // La date d'ajout voyage sans être comparée : « deux » est ajoutée des
        // deux côtés, et chaque hub garde la sienne, parfois une seconde plus tard.
        const tri = (l) => l.map((x) => JSON.stringify({ ...x, 'added_at@': !!x['added_at@'] })).sort();
        assert.deepEqual(tri(pa[t]), tri(pb[t]), t);
    }
    assert.equal(pb.read_chapters.length, 2);
    assert.equal(pb.reading_notes[0].body, 'Relire la fin 🌊');
    assert.equal(pa.progress[0].page, 7);
    const calme = (await passage()).bilan;
    assert.deepEqual([calme.recus, calme.envoyes, calme.retires, calme.nombreConflits], [0, 0, 0, 0], 'une deuxième fois ne trouve rien à faire');
});

essai('ensuite : ajouts, retraits et changements passent dans les deux sens', async () => {
    await surA('DELETE', '/me/favorites/a1');
    await surB('POST', '/me/favorites', { mangaId: 'b2', source: 'mangadex', title: 'La nuit' });
    await surB('PUT', '/me/progress/b1', { chapterId: 'c5', chapterNumber: 5, page: 2, source: 'mangadex', totalPages: 18 });
    await A.pool.query("UPDATE favorites SET category = 'Mer' WHERE user_id = ? AND manga_id = 'deux'", [uid]);
    await surB('PUT', '/me/favorites/deux/status', { status: 'completed' });
    const b = (await passage()).bilan;
    assert.equal(b.nombreConflits, 0, JSON.stringify(b));
    for (const s of [surA, surB]) {
        const f = await favoris(s);
        assert.deepEqual(Object.keys(f).sort(), ['b1', 'b2', 'deux']);
        assert.equal(f.deux.category, 'Mer');
    }
    assert.equal((await favoris(surA)).deux.status, (await favoris(surB)).deux.status);
    const [[p]] = await A.pool.query("SELECT chapter_id, page FROM progress WHERE user_id = ? AND manga_id = 'b1'", [uid]);
    assert.deepEqual({ ...p }, { chapter_id: 'c5', page: 2 });
});

essai('une ligne qui bouge pendant la synchronisation n’est pas écrasée', async () => {
    const S = require('../lib/synchro-hubs'), F = require('../lib/synchro-fusion');
    const f = (await favoris(surA)).b1, vu = F.empreinte('favorites', f);
    await A.pool.query("UPDATE favorites SET category = 'Entre-temps' WHERE user_id = ? AND manga_id = 'b1'", [uid]);
    assert.deepEqual(await S.appliquer(uid, 'favorites', { ecrire: [{ ligne: { ...f, category: 'Vieux' }, avant: vu }], effacer: [] }), ['["b1"]']);
    assert.deepEqual(await S.appliquer(uid, 'favorites', { effacer: [{ cle: '["b1"]', avant: vu }] }), ['["b1"]']);
    assert.equal((await favoris(surA)).b1.category, 'Entre-temps');
    await passage();
    assert.equal((await favoris(surB)).b1.category, 'Entre-temps');
});

essai('seules les tables et les colonnes prévues s’écrivent, sur son seul compte', async () => {
    assert.equal((await surA('POST', '/me/synchro/appliquer', { table: 'users', ecrire: [], effacer: [] })).status, 400);
    assert.equal((await surA('POST', '/me/synchro/appliquer', { table: 'constructor', ecrire: [], effacer: [] })).status, 400);
    const autre = (await inscrire(A.base, 'billie')).token;
    const r = await appel(A.base, autre, 'POST', '/me/synchro/appliquer', { table: 'favorites', ecrire: [{ ligne: { manga_id: 'z', source: 's', title: 'Z', user_id: uid, 'id`=1': 3 }, avant: null }], effacer: [{ cle: '["b1"]', avant: null }] });
    assert.deepEqual([r.status, r.json], [200, { laissees: [] }]);
    const f = await favoris(surA);
    assert.ok(f.b1 && !f.z);
    assert.equal((await appel(A.base, autre, 'GET', '/me/synchro/lien')).status, 403, 'relier un hub est un geste d’administrateur');
    assert.equal((await appel(B, jetonLecture, 'POST', '/me/synchro/appliquer', { table: 'favorites', ecrire: [], effacer: [] })).status, 403);
});

essai('beaucoup de retraits d’un coup : rien ne se fait sans accord', async () => {
    const lignes = Array.from({ length: 40 }, (_, i) => [uid, 'm' + i, 'mangadex', 'Série ' + i]);
    await A.pool.query('INSERT INTO favorites (user_id, manga_id, source, title) VALUES ?', [lignes]);
    await passage();
    assert.equal(Object.keys(await favoris(surB)).length, 43);
    await A.pool.query("DELETE FROM favorites WHERE user_id = ? AND manga_id LIKE 'm%'", [uid]);
    const r = await passage();
    assert.deepEqual(r.bilan.arret, { ici: 0, labas: 40 });
    assert.equal(Object.keys(await favoris(surB)).length, 43, 'rien n’est parti');
    await require('../lib/synchro-hubs').passerTous();
    assert.ok((await surA('GET', '/me/synchro/lien')).json.bilan.arret, 'le passage automatique attend la réponse');
    assert.equal((await passage({ force: true })).bilan.retires, 40);
    assert.equal(Object.keys(await favoris(surB)).length, 3);
});

essai('un jeton révoqué arrête tout, et la page le dit ; oublier n’efface aucune lecture', async () => {
    const l = (await surB('GET', '/me/api-tokens')).json;
    await surB('DELETE', '/me/api-tokens/' + (l.jetons || l).find((j) => j.nom === 'Hub').id);
    assert.equal((await surA('POST', '/me/synchro/lien/passage', {})).status, 502);
    assert.match((await surA('GET', '/me/synchro/lien')).json.erreur, /révoqué/);
    assert.deepEqual((await surA('DELETE', '/me/synchro/lien')).json, { relie: false });
    assert.equal(Object.keys(await favoris(surA)).length, 3);
});
