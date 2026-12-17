// ING-06 : chaque route d'écriture valide son entrée par un schéma déclaré
// (lib/schema.js). Les routes plus anciennes qui n'en ont pas encore sont
// listées ici : la liste ne peut que raccourcir, et toute nouvelle route
// d'écriture doit arriver avec son schéma.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { T, schema, verifier } = require('../lib/schema');

const SANS_SCHEMA_ENCORE = new Set([
    'POST /app/update',
    'POST /app/avant-fermeture',
    'POST /auth/google',
    'PUT /auth/google-config',
    'POST /auth/local',
    'POST /auth/register',
    'POST /auth/login',
    'POST /auth/logout',
    'POST /auth/profils',
    'POST /auth/profils/garder',
    'POST /auth/profils/choisir',
    'POST /auth/profils/oublier',
    'POST /auth/password-strength',
    'POST /auth/forgot',
    'POST /auth/reset',
    'PUT /auth/password',
    'PUT /auth/profile',
    'POST /auth/delete',
    'PUT /instance/sorties/:hote',
    'PUT /instance/reseau',
    'POST /instance/reparer',
    'PUT /extensions/:id/reglages',
    'POST /extensions/:id/bac-a-sable',
    'POST /extensions/update',
    'POST /extensions/depots/apercu',
    'POST /extensions/depots',
    'POST /extensions/depots/retirer',
    'POST /extensions/:id/uninstall',
    'POST /extensions/:id/reinstall',
    'POST /catalogue-local',
    'PUT /anilist/config',
    'POST /me/favorites/corbeille/restaurer',
    'POST /me/favorites/reparer-couvertures',
    'PUT /me/favorites/:mangaId/meta',
    'PUT /me/favorites/:mangaId/perso',
    'PUT /me/library/:mangaId',
    'POST /me/lists',
    'POST /me/lists/copier',
    'PUT /me/lists/:id',
    'POST /me/lists/:id/items',
    'PUT /me/lists/:id/order',
    'POST /me/bookmarks',
    'POST /devices/pair-code',
    'POST /devices/pair',
    'POST /me/remote',
    'POST /devices/push-token',
    'POST /me/migrate',
    'POST /me/migrate/:id/annuler',
    'POST /comments/:mangaId',
    'POST /comments/:commentId/report',
    'POST /library/import/local',
    'POST /library/import/adresse',
    'POST /me/api-tokens',
    'POST /me/opds',
    'POST /me/notifications/read-all',
    'POST /me/notifications/:id/read',
    'PUT /me/notif-prefs',
    'PUT /me/notif-watch/:mangaId',
    'POST /me/push/subscribe',
    'PUT /admin/users/:id/role',
    'PUT /admin/users/:id/ban',
    'POST /admin/reports/:id/resolve',
    'PUT /ratings/:mangaId',
    'POST /me/notes',
    'PUT /me/notes/:id',
    'PUT /me/settings',
    'PUT /me/anilist-links',
    'POST /me/suivi/retour',
    'POST /me/suivi/:service/connecter',
    'POST /me/suivi/:service/autoriser',
    'PUT /me/suivi/:service/lien',
    'POST /me/suivi/:service/proposer',
    'POST /me/suivi/:service/liens',
    'PUT /me/suivi/:service/entree/:distantId',
    'PUT /suivi/config/:service',
    'POST /me/import',
    'POST /me/clear-history',
    'POST /me/backups',
    'POST /me/backups/:file/preview',
    'POST /app/emplacements/:cle/ouvrir',
    'PUT /app/sauvegarde-distante',
    'POST /app/sauvegarde-distante/copier',
    'POST /app/sauvegarde-distante/recuperer',
    'POST /me/backups/:file/restore',
    'POST /me/temps-lecture',
    'POST /me/updates/scan',
    'POST /me/categories/rename',
    'POST /me/categories/delete',
    'POST /me/favorites/category-bulk',
    'POST /me/favorites/etiquettes',
]);

function routesEcriture() {
    const src = fs.readFileSync(path.join(__dirname, '..', 'routes', 'index.js'), 'utf8');
    return [...src.matchAll(/^router\.(post|put|patch)\s*\(\s*'([^']+)'(.*)$/gm)].map((m) => ({ nom: `${m[1].toUpperCase()} ${m[2]}`, avecSchema: m[3].includes('schema(') }));
}

test('toute nouvelle route d’écriture déclare son schéma', () => {
    const fautives = routesEcriture().filter((r) => !r.avecSchema && !SANS_SCHEMA_ENCORE.has(r.nom)).map((r) => r.nom);
    assert.deepEqual(fautives, [], 'ajouter schema({ … }) à ces routes (lib/schema.js)');
});

test('la liste des routes sans schéma ne garde que des routes qui en manquent vraiment', () => {
    const toutes = new Map(routesEcriture().map((r) => [r.nom, r]));
    const perimees = [...SANS_SCHEMA_ENCORE].filter((n) => !toutes.has(n) || toutes.get(n).avecSchema);
    assert.deepEqual(perimees, [], 'retirer ces lignes de SANS_SCHEMA_ENCORE : la route a son schéma, ou n’existe plus');
});

test('les types : ce qui passe, ce qui est refusé', () => {
    const def = { id: T.id().requis(), titre: T.texte(5), n: T.entier(1, 10), x: T.nombre(), num: T.numero(), ok: T.booleen(),
        l: T.liste(T.id(), 2), o: T.objet(), p: T.parmi(['a', 'b']), u: T.ou(T.booleen(), T.texte(3)) };
    assert.equal(verifier(def, { id: 'm1', titre: 'abc', n: '7', x: '12.5', num: 'Extra', ok: false, l: ['a', 3], o: {}, p: 'b', u: 'oui', autre: [1] }), null);
    assert.equal(verifier(def, { id: 'm1', titre: null }), null, 'null vaut absent');
    const fautes = [
        [{}, 'id'], [{ id: '' }, 'id'], [{ id: [] }, 'id'], [{ id: 'm', titre: 'abcdef' }, 'titre'], [{ id: 'm', titre: {} }, 'titre'],
        [{ id: 'm', n: 0 }, 'n'], [{ id: 'm', n: 1.5 }, 'n'], [{ id: 'm', n: '1e3' }, 'n'], [{ id: 'm', x: 'abc' }, 'x'], [{ id: 'm', x: Infinity }, 'x'],
        [{ id: 'm', ok: 'true' }, 'ok'], [{ id: 'm', l: ['a', 'b', 'c'] }, 'l'], [{ id: 'm', l: [null] }, 'l'], [{ id: 'm', o: [] }, 'o'],
        [{ id: 'm', p: 'c' }, 'p'], [{ id: 'm', u: 4 }, 'u'],
    ];
    for (const [corps, champ] of fautes) assert.equal(verifier(def, corps)?.champ, champ, JSON.stringify(corps));
    assert.deepEqual(verifier(def, [1]), { champ: null, attendu: 'un objet JSON' });
});

test('le middleware répond 400 en nommant le champ, sans appeler le contrôleur', () => {
    const mw = schema({ mangaId: T.id().requis(), page: T.nombre() });
    let statut, corps, suivi = false;
    const res = { status(s) { statut = s; return this; }, json(j) { corps = j; return this; } };
    mw({ body: { mangaId: 'm1', page: { x: 1 } } }, res, () => { suivi = true; });
    assert.equal(statut, 400);
    assert.deepEqual([corps.code, corps.champ], ['SCHEMA', 'page']);
    assert.match(corps.error, /« page » invalide : nombre attendu/);
    assert.equal(suivi, false);
    mw({ body: { mangaId: 'm1', page: 3 } }, res, () => { suivi = true; });
    assert.equal(suivi, true);
});
