// FMT-08 : les livres audio parmi les autres fichiers, et la position partagée.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { loadGlobal, loadScripts } = require('../../helpers/dom');

const simple = (x) => JSON.parse(JSON.stringify(x));
function liste() {
    const { window } = loadGlobal();
    for (const f of ['import-lot.js', 'fichiers-liste.js']) window.eval(fs.readFileSync(path.join(__dirname, '../../../web/assets/js', f), 'utf8'));
    return window.MH.fichiersListe;
}
const mp3 = (id, piste, o = {}) => ({ id, type: 'mp3', title: `Dune — ${piste}`, meta: { serie: 'Dune', piste: String(piste), titre: `Partie ${piste}`, duree: 600 }, ...o });

test('les MP3 d’un livre se suivent, à part du livre à lire du même nom', () => {
    const { grouper } = liste();
    const { series, seuls } = grouper([mp3(1, 1002), mp3(2, 2), mp3(3, 1), { id: 4, type: 'epub', title: 'Dune T. 1', meta: {} }, { id: 5, type: 'epub', title: 'Dune T. 2', meta: {} },
        { id: 6, type: 'm4b', title: 'Dune T. 1', meta: { serie: 'Dune', tome: '1' } }]);
    assert.deepStrictEqual(simple(series.map((s) => [s.cle, s.parties || false, s.tomes.map((t) => [t.id, t.tome])])),
        [['parties|dune', true, [[3, 1], [2, 2], [1, 3]]], ['dune', false, [[4, 1], [5, 2]]]]);
    assert.deepStrictEqual(simple(seuls.map((x) => x.id)), [6]);
});

test('l’avancement d’une écoute, et la partie à reprendre', () => {
    const { part, aReprendre, duree } = liste();
    assert.strictEqual(part({ mode: 'audio', temps: 150, total: 600 }), 0.25);
    assert.strictEqual(part({ mode: 'audio', temps: 0, total: 0 }), 0);
    const r = aReprendre([mp3(1, 1), mp3(2, 2), mp3(3, 3)], { 1: { mode: 'audio', temps: 599, total: 600, at: 20 } });
    assert.strictEqual(r.it.id, 2, 'la première est finie : on propose la suivante');
    assert.deepStrictEqual([duree(3 * 3600 + 5 * 60), duree(7200), duree(2520), duree(10)], ['3 h 05', '2 h', '42 min', '1 min']);
});

test('positions : la plus récente gagne, et une clé piégée ne touche pas au prototype', async () => {
    const w = loadScripts(['positions-fichiers.js']);
    let envoye = null;
    w.API = { isLoggedIn: () => true, me: { settings: async () => ({ localReaderProgress: { 1: { mode: 'audio', temps: 90, at: 50 }, 2: { mode: 'epub', at: 1 } } }), saveSettings: async (d) => { envoye = simple(d); } } };
    w.localStorage.setItem('inko_lr_progress_v1', JSON.stringify({ 1: { temps: 10, at: 5 }, 2: { chapter: 3, at: 9 } }));
    await w.MH.positions.recevoir();
    assert.strictEqual(w.MH.positions.lire(1).temps, 90);
    assert.strictEqual(w.MH.positions.lire(2).chapter, 3);
    w.MH.positions.garder('__proto__', { temps: 1 }, { envoi: false });
    assert.strictEqual({}.temps, undefined);
    assert.strictEqual(w.MH.positions.lire('toString'), null);
    assert.strictEqual(envoye, null, 'rien n’est parti sans qu’on le demande');
    w.MH.positions.garder(7, { mode: 'audio', temps: 3, total: 9 }, { envoi: false });
    w.MH.positions.envoyer();
    assert.strictEqual(envoye.localReaderProgress[7].temps, 3);
});
