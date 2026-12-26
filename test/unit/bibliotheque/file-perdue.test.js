// MOB-39 : quitter la page juste après un geste ne le fait plus disparaître.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { loadScripts } = require('../../helpers/dom');

const serie = (id) => ({ id, source: 'mangadex', title: 'Série ' + id });

/** Une page qui s'ouvre, avec ce que l'appareil et le compte ont gardé. */
function page(appareil, compte, id = 1) {
    const w = loadScripts([]);
    for (const [k, v] of Object.entries(appareil)) w.localStorage.setItem(k, v);
    w.API = { user: { id }, isLoggedIn: () => true, me: {
        settings: async () => JSON.parse(JSON.stringify(compte)),
        saveSettings: async (s) => { Object.assign(compte, JSON.parse(JSON.stringify(s))); },
        bookmarks: async () => [],
    } };
    w.eval(require('fs').readFileSync(require('path').join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'userdata.js'), 'utf8'));
    return w;
}
const garde = (w) => Object.fromEntries(Object.keys(w.localStorage).map((k) => [k, w.localStorage.getItem(k)]));
const titres = (w) => Array.from(w.UserData.file(), (e) => e.id);

test('une série mise de côté reste, même si la page se ferme avant l’envoi', async () => {
    const compte = { userdata: { file: [], pins: ['a'] } };
    const un = page({}, compte);
    await un.UserData.ready();
    un.UserData.basculerFile(serie('x'));
    const appareil = garde(un);
    un.close();                                  // 700 ms jamais écoulées
    assert.deepStrictEqual(compte.userdata.file, []);
    const deux = page(appareil, compte);
    await deux.UserData.ready();
    assert.deepStrictEqual(titres(deux), ['x']);
    await deux.UserData.envoyer();
    assert.strictEqual(compte.userdata.file.length, 1, 'le compte la reçoit enfin');
    assert.strictEqual(deux.localStorage.getItem('inko_userdata_du'), null, 'plus rien à envoyer');
    deux.close();
});

test('le reste vient toujours du compte, et un autre compte ne reçoit rien', async () => {
    const compte = { userdata: { file: [], pins: [] } };
    const un = page({}, compte);
    await un.UserData.ready();
    un.UserData.basculerFile(serie('x'));
    const appareil = garde(un);
    un.close();
    compte.userdata.pins = ['pose-ailleurs'];
    const deux = page(appareil, compte);
    await deux.UserData.ready();
    assert.deepStrictEqual(Array.from(deux.UserData.all().pins), ['pose-ailleurs']);
    deux.close();
    const autre = { userdata: { file: [], pins: [] } };
    const trois = page(appareil, autre, 2);
    await trois.UserData.ready();
    assert.deepStrictEqual(titres(trois), []);
    trois.close();
});
