'use strict';
// MOB-27 : le suivi sans PC. Les services sont imités ; les règles (quoi
// envoyer, quand attendre, quand renoncer) sont celles du hub.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const lire = (f) => fs.readFileSync(path.join(__dirname, '../../../web/assets/js', f), 'utf8');
function monde(repondre, biblio = {}) {
    const garde = new Map(), appels = [], minuteries = [];
    const etat = { favorites: [], library: {}, readChapters: {}, ratings: {}, ...biblio };
    const w = {
        URL, URLSearchParams, Date, console, crypto,
        localStorage: { getItem: (k) => garde.get(k) ?? null, setItem: (k, v) => garde.set(k, String(v)), removeItem: (k) => garde.delete(k) },
        // Le temps ne passe pas : chaque test réveille la file lui-même.
        setTimeout: (f, ms) => { if (ms === 3000) f(); else minuteries.push(ms); return minuteries.length; }, clearTimeout() {},
        INKO_MOI_LOCAL: { _etat: () => etat },
        Capacitor: { Plugins: { CapacitorHttp: { request: async (o) => { appels.push(o); return repondre(o, appels); } } } },
    };
    w.window = w;
    vm.createContext(w);
    vm.runInContext(lire('suivi-regles.js'), w); vm.runInContext(lire('suivi-seul.js'), w);
    const S = w.InkoSuiviSeul;
    const appeler = (methode, chemin, corps) => { const [p, q] = chemin.split('?'); return S.repondre(methode, p.split('/').filter(Boolean), new URLSearchParams(q || ''), corps); };
    return { S, appeler, appels, etat, garde, minuteries, file: async () => (await appeler('GET', 'envois')).envois };
}
const plat = (x) => JSON.parse(JSON.stringify(x));
const lecture = { favorites: [{ mangaId: 'a', title: 'Alpha', source: 'mangadex' }], library: { a: { status: 'reading' } }, readChapters: { a: [{ chapter: 3 }, { chapter: '12.5' }, { chapter: null }] }, ratings: { a: { rating: 8 } } };
const bangumi = (fiche) => (o) => (o.url.endsWith('/v0/me') ? { status: 200, data: { username: 'lina', nickname: 'Lina' } }
    : o.method === 'GET' ? fiche() : { status: 200, data: '' });
async function pret(repondre, biblio = lecture) {
    const m = monde(repondre, biblio);
    await m.appeler('POST', 'bangumi/connecter', { jeton: 'secret-bgm' });
    await m.appeler('PUT', 'bangumi/lien', { mangaId: 'a', source: 'mangadex', distantId: '5', distantTitre: 'Alpha' });
    return m;
}

test('quatre services, aucun qui demande une application enregistrée', async () => {
    const { services } = await monde(() => ({})).appeler('GET', '');
    assert.deepEqual(plat(services.map((s) => [s.id, s.connexion, s.pret])), [['mangaupdates', 'motdepasse', true], ['kitsu', 'motdepasse', true], ['bangumi', 'jeton', true], ['mangabaka', 'jeton', true]]);
});

test('un chapitre lu part une fois, avec les valeurs du moment, et ne fait pas reculer le service', async () => {
    let fiche = { status: 200, data: { type: 3, ep_status: 4, vol_status: 0, rate: 0 } };
    const m = await pret(bangumi(() => fiche));
    m.S.signaler('a', 'chapitre'); m.S.signaler('a', 'note');
    assert.equal((await m.file()).length, 1, 'une ligne par série et par service');
    await m.appeler('POST', 'bangumi/envoyer', { series: [] });
    assert.equal(m.appels.filter((x) => x.method === 'PATCH').length, 0, 'rien ne part avant le délai');
    await m.appeler('POST', 'envois/rejouer', { id: 1 }); await m.S.tourner();
    assert.deepEqual(plat(m.appels.filter((x) => x.method === 'PATCH').map((x) => x.data)), [{ rate: 8 }, { ep_status: 12 }]);
    assert.deepEqual(plat((await m.file())[0].envoye), { chapitre: 12, note: 8 });
    fiche = { status: 200, data: { type: 3, ep_status: 40, rate: 8 } };
    m.S.signaler('a', 'chapitre');
    await m.appeler('POST', 'envois/rejouer', { id: 1 }); await m.S.tourner();
    assert.equal(m.appels.filter((x) => x.method === 'PATCH').length, 2, 'le service est plus avancé : rien');
});

test('une limite fait attendre, une panne réessaie, un refus se montre, un jeton expiré demande de reconnecter', async () => {
    let fiche = { status: 429, headers: { 'Retry-After': '90' }, data: '' };
    const m = await pret(bangumi(() => fiche));
    await m.appeler('POST', 'bangumi/envoyer', { series: [{ mangaId: 'a', source: 'mangadex' }] });
    await m.S.tourner();
    let [e] = await m.file();
    assert.ok(e.etat === 'attente' && e.essais === 0 && e.dans > 80, 'la limite ne compte pas comme un essai');

    const p = await pret(bangumi(() => fiche));
    fiche = { status: 503, data: '' };
    await p.appeler('POST', 'bangumi/envoyer', { series: [{ mangaId: 'a', source: 'mangadex' }] }); await p.S.tourner();
    [e] = await p.file();
    assert.ok(e.etat === 'attente' && e.essais === 1 && e.dans > 50 && e.dans <= 60);
    fiche = { status: 400, data: { message: 'non' } };
    await p.appeler('POST', 'envois/rejouer', {}); await p.S.tourner();
    [e] = await p.file();
    assert.equal(e.etat, 'echec');
    assert.match(e.erreur, /Bangumi a refusé la demande/);
    fiche = { status: 401, data: {} };
    await p.appeler('POST', 'envois/rejouer', {}); await p.S.tourner();
    assert.equal((await p.appeler('GET', '')).services.find((s) => s.id === 'bangumi').compte.etat, 'reconnecter');
    assert.equal((await p.file())[0].etat, 'attente', 'elle repartira après la reconnexion');
});

test('Kitsu rafraîchit un jeton près d’expirer, et reçoit du texte JSON:API', async () => {
    const m = monde((o) => {
        const u = new URL(o.url);
        if (u.pathname.endsWith('/token')) return { status: 200, data: { access_token: o.data.grant_type === 'password' ? 'un' : 'deux', refresh_token: 'r', expires_in: 60 } };
        if (u.pathname.endsWith('/users')) return { status: 200, data: JSON.stringify({ data: [{ id: '9', attributes: { name: 'Lina' } }] }) };
        return { status: 200, data: { data: [] } };
    }, lecture);
    await m.appeler('POST', 'kitsu/connecter', { identifiant: 'l@x.test', motDePasse: 'mdp-kitsu' });
    await m.appeler('PUT', 'kitsu/lien', { mangaId: 'a', source: 'mangadex', distantId: '55' });
    await m.appeler('POST', 'kitsu/envoyer', { series: [{ mangaId: 'a', source: 'mangadex' }] }); await m.S.tourner();
    const post = m.appels.find((x) => x.method === 'POST' && x.url.endsWith('/library-entries'));
    assert.equal(typeof post.data, 'string', 'le pont ne sait écrire un objet que pour application/json');
    assert.deepEqual(JSON.parse(post.data).data.attributes, { status: 'current', progress: 12, ratingTwenty: 16 });
    assert.equal(post.headers.Authorization, 'Bearer deux');
    assert.ok(![...m.garde.values()].join().includes('mdp-kitsu'), 'le mot de passe est oublié');
});

test('écarts, dissociation et déconnexion', async () => {
    const m = await pret((o) => (o.url.includes('/collections?') ? { status: 200, data: { data: [{ subject_id: 5, type: 2, ep_status: 20, subject: { name: 'Alpha' } }] } } : bangumi(() => ({ status: 404, data: '' }))(o)));
    const e = await m.appeler('GET', 'bangumi/ecarts');
    assert.deepEqual(plat(e.lignes.map((l) => [l.mangaId, l.champs])), [['a', ['statut', 'chapitre', 'note']]]);
    assert.equal((await m.appeler('POST', 'bangumi/proposer', { series: [{ mangaId: 'a', source: 'mangadex', titre: 'Alpha' }] })).propositions[0].candidat.id, '5');
    m.S.signaler('a', 'note');
    await m.appeler('PUT', 'bangumi/lien', { mangaId: 'a', source: 'mangadex', distantId: null });
    assert.equal((await m.file()).length, 0, 'ce qui attendait ne vaut plus');
    await m.appeler('DELETE', 'bangumi');
    assert.equal(m.garde.size, 0, 'plus rien à garder');
    await assert.rejects(m.appeler('POST', 'myanimelist/connecter', {}), /inconnu/);
});
