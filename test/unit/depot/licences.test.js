// DOC-05 — chaque livraison joint la licence de ce qu'elle redistribue.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const L = require('../../../scripts/build/gen-licences');
const RACINE = path.resolve(__dirname, '..', '..', '..');

test('web : bibliothèques, polices et textes complets', () => {
    const t = L.generer('web');
    for (const attendu of ['GSAP', 'JSZip', 'PDF.js', 'three.js', 'qrcode-generator', 'Bitter Project Authors', 'IBM Corp', 'SIL OPEN FONT LICENSE Version 1.1', 'Permission is hereby granted', 'END OF TERMS AND CONDITIONS']) assert.ok(t.includes(attendu), attendu);
});

test('android : tout ce que les build.gradle embarquent est couvert', () => {
    const t = L.generer('android');
    for (const attendu of ['@capacitor/android', 'org.conscrypt:conscrypt-android', 'androidx.work:work-runtime', 'com.google.firebase:firebase-messaging']) assert.ok(t.includes(attendu), attendu);
});

test('MariaDB : texte de la GPL et lien vers le code source de la version livrée', () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mdb-'));
    fs.writeFileSync(path.join(d, 'COPYING'), 'GNU GENERAL PUBLIC LICENSE');
    assert.throws(() => L.mariadb(d, '1.2.3'), /THIRDPARTY/, 'un texte manquant arrête le build');
    fs.writeFileSync(path.join(d, 'THIRDPARTY'), 'zlib');
    const c = L.mariadb(d, '1.2.3');
    assert.ok(c.texte.includes('GNU GENERAL PUBLIC LICENSE') && c.texte.includes('mariadb-1.2.3/source/mariadb-1.2.3.tar.gz'));
    const prep = fs.readFileSync(path.join(RACINE, 'desktop-tauri', 'prep.js'), 'utf8');
    assert.match(prep, /MDB_LICENCES = \['COPYING', 'THIRDPARTY'/);
    assert.match(prep, /--cible windows/);
});

test('crates Rust : sans licence ni texte, la construction s’arrête', () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'crate-'));
    const p = { id: 'a', name: 'a', version: '1.0.0', manifest_path: path.join(d, 'Cargo.toml'), authors: ['X'] };
    assert.throws(() => L.crates({ workspace_members: [], packages: [p] }), /sans licence/);
    assert.equal(L.crates({ workspace_members: ['a'], packages: [p] }).length, 0, 'notre propre crate est ignorée');
    assert.equal(L.crates({ workspace_members: [], packages: [{ ...p, license: 'MIT' }] })[0].licence, 'MIT');
});

test('un texte partagé n’est écrit qu’une fois', () => {
    const c = (nom) => ({ nom, licence: 'MIT', url: 'u', texte: 'LE TEXTE' });
    const t = L.rediger([{ titre: 'x', composants: [c('un'), c('deux')] }]);
    assert.equal(t.split('LE TEXTE').length, 2);
    assert.ok(t.includes('• un') && t.includes('• deux'));
});
