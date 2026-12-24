// ============================================================
// server/test/hub-livre.test.js — le hub démarre tel qu'on le LIVRE
// ------------------------------------------------------------
// Dans le dépôt, le site est à côté du serveur, dans web/. Dans l'image Docker
// et dans l'app du PC, il est ailleurs, et FRONTEND_DIR le dit. Du 22 au
// 24 décembre 2026, quatre fichiers du hub demandaient `../../web/…` : tous
// les tests passaient, et l'app installée ne démarrait pas.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const SERVEUR = path.join(__dirname, '..');

test('le hub se charge avec le site rangé ailleurs que dans web/', () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-livre-'));
    try {
        const pasLivre = new Set(['node_modules', 'test', 'uploads', 'backups', 'journaux', 'voix', '.env']);
        fs.cpSync(SERVEUR, path.join(d, 'resources', 'server'), { recursive: true, filter: (f) => !pasLivre.has(path.relative(SERVEUR, f)) });
        fs.symlinkSync(path.join(SERVEUR, 'node_modules'), path.join(d, 'resources', 'server', 'node_modules'), 'junction');
        fs.cpSync(path.join(SERVEUR, '..', 'web'), path.join(d, 'resources', 'frontend'), { recursive: true });
        const r = spawnSync(process.execPath, ['-e', "require('./app.js'); require('./lib/parcours'); process.stdout.write('charge'); process.exit(0)"], {
            cwd: path.join(d, 'resources', 'server'), encoding: 'utf8', timeout: 60000,
            env: { ...process.env, NODE_ENV: 'test', FRONTEND_DIR: path.join(d, 'resources', 'frontend'), DB_NAME: 'inko_test_livre' },
        });
        assert.match(r.stdout, /charge$/, r.stderr.slice(0, 1500));
    } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('aucun fichier du hub ne va chercher le site par un chemin du dépôt', () => {
    const fautifs = [];
    (function voir(dossier) {
        for (const e of fs.readdirSync(dossier, { withFileTypes: true })) {
            const p = path.join(dossier, e.name);
            if (e.isDirectory()) { if (!['node_modules', 'test', 'uploads', 'backups'].includes(e.name)) voir(p); continue; }
            if (e.name.endsWith('.js') && /require\(\s*['"][./]*\/web\//.test(fs.readFileSync(p, 'utf8'))) fautifs.push(path.relative(SERVEUR, p));
        }
    })(SERVEUR);
    assert.deepEqual(fautifs, [], 'passer par lib/du-site.js');
});
