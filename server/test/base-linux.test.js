'use strict';
// PLT-04 : sous Linux, la base est celle du système, lancée à part. Ni ses
// réglages ni son service ne doivent s'en mêler, et rien ne doit casser Windows.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const RACINE = path.join(__dirname, '..', '..');
const lire = (f) => fs.readFileSync(path.join(RACINE, f), 'utf8');

test('le programme livré avec l’app passe avant celui du système', () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-mdb-'));
    const exe = process.platform === 'win32' ? '.exe' : '';
    fs.mkdirSync(path.join(d, 'bin'));
    fs.writeFileSync(path.join(d, 'bin', 'mariadbd' + exe), '');
    const avant = process.env.INKO_MARIADB_DIR;
    process.env.INKO_MARIADB_DIR = d;
    try {
        const { programme } = require('../lib/embedded-db').__test;
        assert.equal(programme('mariadbd'), path.join(d, 'bin', 'mariadbd' + exe));
        assert.ok(programme('inko-introuvable').startsWith(d), 'sans programme, le chemin attendu sert au message');
    } finally {
        if (avant === undefined) delete process.env.INKO_MARIADB_DIR; else process.env.INKO_MARIADB_DIR = avant;
        fs.rmSync(d, { recursive: true, force: true });
    }
});

test('hors de Windows, la base d’Inko ignore la configuration de la machine', () => {
    const s = lire('server/lib/embedded-db.js');
    assert.match(s, /spawn\(programme\('mariadbd'\), \[\s*\.\.\.\(SUR_WINDOWS \? \[\] : \['--no-defaults'\]\)/, '--no-defaults doit venir en premier');
    assert.match(s, /--socket=\$\{path\.join\(dataDir\(\)/);
    assert.match(s, /'--bind-address=127\.0\.0\.1'|--bind-address=127\.0\.0\.1/);
});

test('le paquet Linux demande MariaDB au lieu de l’embarquer, et laisse « node » au système', () => {
    const conf = JSON.parse(lire('desktop-tauri/src-tauri/tauri.linux.conf.json')).bundle;
    assert.deepEqual(conf.targets, ['deb']);
    assert.equal(conf.resources['resources/mariadb'], null);
    // Le second apporte my_print_defaults, sans lequel la base ne se crée pas.
    for (const p of ['mariadb-server-core', 'mariadb-client-core']) assert.ok(conf.linux.deb.depends.includes(p), p);
    assert.deepEqual(conf.externalBin, ['binaries/inko-node']);
    assert.match(lire('desktop-tauri/src-tauri/src/main.rs'), /cfg!\(target_os = "linux"\) \{ "inko-node" \}/);
    assert.match(lire('desktop-tauri/prep.js'), /'inko-node-'/);
    assert.match(lire('desktop-tauri/src-tauri/inko.desktop'), /x-scheme-handler\/inko;/);
});

test('l’application macOS reçoit les fichiers et les liens, et n’attend pas de signature payante', () => {
    const conf = JSON.parse(lire('desktop-tauri/src-tauri/tauri.macos.conf.json')).bundle;
    assert.deepEqual(conf.targets, ['app']);
    assert.equal(conf.macOS.signingIdentity, '-');
    assert.equal(conf.resources['resources/mariadb'], null);
    assert.match(lire('desktop-tauri/src-tauri/Info.plist'), /CFBundleURLSchemes[\s\S]*<string>inko<\/string>/);
    assert.match(lire('desktop-tauri/src-tauri/src/main.rs'), /target_os = "macos"\)\]\s*tauri::RunEvent::Opened/);
});

test('les essais des paquets ne se branchent jamais sur une base de la machine', () => {
    for (const f of ['linux', 'macos']) {
        const s = lire(`scripts/release/essayer-${f}.sh`);
        assert.match(s, /export HOME=\$donnees.* DB_PORT=39999/, f);
    }
});
