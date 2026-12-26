// CNF-09 — le disque qui porte les données est-il chiffré ?
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const C = require('../lib/chiffrement-disque');

const racine = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-chiffrement-'));
test.after(() => fs.rmSync(racine, { recursive: true, force: true }));
const ecrire = (p, t) => { const f = path.join(racine, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };

test('Windows : un lecteur par réponse, et rien d’inventé quand il se tait', async () => {
    let args;
    const repondre = (sortie, e = null) => (_exe, a, _o, fin) => { args = a; fin(e, sortie); };
    assert.deepStrictEqual(await C.windows(['C:', 'D:', 'E:', 'F:'], repondre('C:=1\r\nD:=2\r\nE:=5\r\nF:=\r\n')), { 'C:': 'oui', 'D:': 'non', 'E:': 'suspendu', 'F:': 'non' });
    assert.match(args.at(-1), / C: D: E: F:$/);
    assert.deepStrictEqual(await C.windows(['C:'], repondre('', new Error('absent'))), {});
});

test('Windows : seule une lettre de lecteur part dans la commande', async () => {
    let recu;
    const w = async (l) => { recu = l; return { 'C:': 'oui', 'D:': 'non' }; };
    const r = await C.regarder(['C:\\Users\\a\\db', 'c:\\b; calc', 'D:\\x', '\\\\nas\\partage'], { plateforme: 'win32', windows: w });
    assert.deepStrictEqual(recu, ['C:', 'D:']);
    assert.deepStrictEqual(r, { etat: 'non', ou: ['D:'] }, 'le moins protégé l’emporte');
});

test('Linux : LUKS sous LVM, disque nu, conteneur', () => {
    ecrire('montages', ['1 0 253:1 / / rw - ext4 /dev/mapper/vg-racine rw', '2 1 8:17 / /mnt/mes\\040livres rw - ext4 /dev/sdb1 rw', '3 1 0:50 / /app rw - overlay overlay rw'].join('\n'));
    ecrire('blocs/dm-1/dm/uuid', 'LVM-abc\n'); ecrire('blocs/dm-1/slaves/dm-0', '');
    ecrire('blocs/dm-0/dm/uuid', 'CRYPT-LUKS2-abc\n'); ecrire('blocs/sdb1/size', '1');
    const o = { montages: path.join(racine, 'montages'), blocs: path.join(racine, 'blocs'), reel: (s) => (s.includes('mapper') ? '/dev/dm-1' : s) };
    assert.strictEqual(C.linux('/var/inko', o), 'oui');
    assert.strictEqual(C.linux('/mnt/mes livres/bd', o), 'non');
    assert.strictEqual(C.linux('/app/uploads', o), null, 'on ne sait pas : on ne dit rien');
    assert.strictEqual(C.linux('/x', { ...o, montages: '/absent' }), null);
});

test('ailleurs, ou sans dossier local, aucun avis', async () => {
    assert.deepStrictEqual(await C.regarder(['/Users/a'], { plateforme: 'darwin' }), { etat: null, ou: [] });
    assert.deepStrictEqual(await C.regarder([], { plateforme: 'win32' }), { etat: null, ou: [] });
});
