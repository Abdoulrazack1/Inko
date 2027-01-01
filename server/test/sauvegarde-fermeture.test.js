// DAT-06 : quitter l'app de bureau fait la sauvegarde du jour si elle manque.
// Le point d'entrée n'obéit qu'au lanceur (boucle locale + secret de lancement).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.NODE_ENV = 'test';
process.env.BACKUP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-fermeture-'));

const { test, after } = require('node:test');
const assert = require('node:assert');
const F = require('../lib/fermeture');
const backup = require('../lib/backup');

after(() => fs.rmSync(process.env.BACKUP_DIR, { recursive: true, force: true }));

const JOUR = new Date().toISOString().slice(0, 10);

function appeler({ secret, ip = '127.0.0.1', fourni }) {
    if (secret === undefined) delete process.env.INKO_LANCEMENT; else process.env.INKO_LANCEMENT = secret;
    return new Promise((ok) => {
        const req = { ip, socket: { remoteAddress: ip }, get: (h) => (h === 'X-Inko-Lancement' ? fourni : undefined) };
        const res = { statut: 200, status(c) { this.statut = c; return this; }, json(b) { ok({ statut: this.statut, corps: b }); } };
        F.avantFermeture(req, res);
    });
}

test('sans le bon secret, ou depuis une autre machine : 403, rien n’est écrit', async () => {
    const vrai = backup.runBackup;
    let appels = 0;
    backup.runBackup = async () => { appels++; return { file: 'x' }; };
    try {
        assert.strictEqual((await appeler({ secret: 's'.repeat(64), fourni: 'mauvais' })).statut, 403);
        assert.strictEqual((await appeler({ secret: 's'.repeat(64), fourni: 's'.repeat(64), ip: '192.168.1.20' })).statut, 403);
        assert.strictEqual((await appeler({ secret: undefined, fourni: '' })).statut, 403, 'hors app de bureau, le point d’entrée n’existe pas');
        assert.strictEqual(appels, 0);
    } finally { backup.runBackup = vrai; }
});

test('le lanceur obtient la sauvegarde du jour, une seule fois par jour', async () => {
    const vrai = backup.runBackup;
    let appels = 0;
    backup.runBackup = async () => {
        appels++;
        const file = path.join(process.env.BACKUP_DIR, `inko-backup-${JOUR}.json`);
        fs.writeFileSync(file, '{}');
        return { file };
    };
    const avant = console.log; console.log = () => {};
    try {
        const s = 'a'.repeat(64);
        const r1 = await appeler({ secret: s, fourni: s });
        assert.strictEqual(r1.statut, 200);
        assert.deepStrictEqual(r1.corps, { faite: true, fichier: `inko-backup-${JOUR}.json` });
        const r2 = await appeler({ secret: s, fourni: s });
        assert.deepStrictEqual(r2.corps, { faite: false, raison: 'déjà faite aujourd’hui' });
        assert.strictEqual(appels, 1, 'quitter deux fois dans la journée n’empile pas deux fichiers');
    } finally { backup.runBackup = vrai; console.log = avant; }
});

test('une sauvegarde chiffrée du jour compte aussi', () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-fermeture-enc-'));
    try {
        assert.strictEqual(F.dejaFaiteAujourdhui(d, '2026-12-04'), false);
        fs.writeFileSync(path.join(d, 'inko-backup-2026-12-04.json.enc'), 'x');
        assert.strictEqual(F.dejaFaiteAujourdhui(d, '2026-12-04'), true);
        fs.writeFileSync(path.join(d, 'inko-avant-import-2026-12-05.json'), 'x');
        assert.strictEqual(F.dejaFaiteAujourdhui(d, '2026-12-05'), false, 'un instantané « avant » ne remplace pas la quotidienne');
    } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('si la sauvegarde échoue, on peut quand même quitter : 500 nommé, pas de blocage', async () => {
    fs.rmSync(path.join(process.env.BACKUP_DIR, `inko-backup-${JOUR}.json`), { force: true });
    const vrai = backup.runBackup;
    backup.runBackup = async () => { throw new Error('disque plein'); };
    const avant = console.error; console.error = () => {};
    try {
        const s = 'b'.repeat(64);
        const r = await appeler({ secret: s, fourni: s });
        assert.strictEqual(r.statut, 500);
        assert.deepStrictEqual(r.corps, { faite: false, raison: 'disque plein' });
    } finally { backup.runBackup = vrai; console.error = avant; }
});

test('le lanceur Tauri appelle ce point d’entrée AVANT de quitter', () => {
    const rs = fs.readFileSync(path.join(__dirname, '..', '..', 'desktop-tauri', 'src-tauri', 'src', 'main.rs'), 'utf8');
    const menu = fs.readFileSync(path.join(__dirname, '..', '..', 'desktop-tauri', 'src-tauri', 'src', 'menu.rs'), 'utf8');
    assert.match(menu, /"quitter" => crate::sortir\(app\)/);
    const quitter = /fn sortir\([^)]*\) \{([\s\S]*?)app\.exit\(0\);/.exec(rs);
    assert.ok(quitter, 'la sortie doit rester repérable');
    assert.match(quitter[1], /sauvegarder_avant_fermeture\(/);
    assert.match(rs, /POST \/api\/app\/avant-fermeture HTTP\/1\.1/);
    assert.match(rs, /X-Inko-Lancement: \{jeton\}/);
});
