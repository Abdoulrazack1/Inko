// BIB-21 — les rappels par série : quand ils sonnent, ce qu'ils disent.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { echu, message, passer } = require('../lib/rappels-series');

const MAINTENANT = Date.parse('2026-12-20T10:00:00Z');

test('un rappel à date sonne une fois la date passée', () => {
    assert.strictEqual(echu({ rappel_le: '2026-12-20T09:59:00Z' }, MAINTENANT), true);
    assert.strictEqual(echu({ rappel_le: new Date('2026-12-21T00:00:00Z') }, MAINTENANT), false);
    assert.strictEqual(echu({ rappel_le: 'pas une date' }, MAINTENANT), false);
});

test('un rappel aux chapitres sonne quand assez de chapitres attendent', () => {
    assert.strictEqual(echu({ rappel_chapitres: 10, unread_count: 9 }, MAINTENANT), false);
    assert.strictEqual(echu({ rappel_chapitres: 10, unread_count: 10 }, MAINTENANT), true);
    assert.strictEqual(echu({ rappel_chapitres: 10, unread_count: null }, MAINTENANT), false);
    assert.strictEqual(echu({}, MAINTENANT), false);
});

test('le message mène à la série et dit pourquoi il arrive', () => {
    const m = message({ manga_id: 'a b', source: 'weebcentral', title: 'Berserk', rappel_chapitres: 10, unread_count: 12 });
    assert.strictEqual(m.type, 'rappel_serie');
    assert.strictEqual(m.title, 'Reprends « Berserk »');
    assert.match(m.body, /12 chapitres/);
    assert.strictEqual(m.link, '/serie.html?id=a%20b&source=weebcentral');
    assert.match(message({ manga_id: 'x', rappel_le: '2026-12-01' }).body, /aujourd'hui/);
});

test('un passage envoie les rappels échus, les efface, et ne renvoie pas un rappel déjà pris', async () => {
    const lignes = [
        { user_id: 1, manga_id: 'm1', title: 'Un', rappel_le: '2026-12-19T00:00:00Z', rappel_chapitres: null },
        { user_id: 1, manga_id: 'm2', title: 'Deux', rappel_le: '2027-01-01T00:00:00Z', rappel_chapitres: null },
        { user_id: 2, manga_id: 'm3', title: 'Trois', rappel_le: null, rappel_chapitres: 5, unread_count: 6 },
        { user_id: 3, manga_id: 'm4', title: 'Quatre', rappel_le: null, rappel_chapitres: 5, unread_count: 7 },
    ];
    const effaces = [];
    const pool = {
        query: async (sql, p) => {
            if (/^\s*SELECT/.test(sql)) return [lignes];
            // m4 : un autre passage l'a déjà pris.
            if (p[1] === 'm4') return [{ affectedRows: 0 }];
            effaces.push(p[1]);
            return [{ affectedRows: 1 }];
        },
    };
    const envois = [];
    const r = await passer({ pool, notifier: async (u, n) => envois.push([u, n.title]), maintenant: MAINTENANT });
    assert.deepStrictEqual(r, { envoyes: 2 });
    assert.deepStrictEqual(effaces, ['m1', 'm3']);
    assert.deepStrictEqual(envois, [[1, 'Reprends « Un »'], [2, 'Reprends « Trois »']]);
});
