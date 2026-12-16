// EXT-14 : extensions-community/extension.d.ts (types pour l'éditeur) ne doit
// pas s'écarter du contrat que le hub applique réellement.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const DTS = fs.readFileSync(path.join(__dirname, '..', '..', 'extensions-community', 'extension.d.ts'), 'utf8');
const { REQUIRED_METHODS, validateSource } = require('../lib/source-interface');
const { FORMES } = require('../lib/formes-extensions');

const interfaceSource = /export interface Source \{([\s\S]*?)\n\}/.exec(DTS)[1];

test('chaque méthode obligatoire est déclarée, et pas comme optionnelle', () => {
    for (const m of REQUIRED_METHODS) {
        assert.match(interfaceSource, new RegExp(`\\n\\s+${m}\\(`), `${m} doit être déclarée obligatoire dans extension.d.ts`);
    }
});

test('getPages et getText sont optionnelles : une source a l’une OU l’autre', () => {
    assert.match(interfaceSource, /\n\s+getPages\?\(/);
    assert.match(interfaceSource, /\n\s+getText\?\(/);
    // … et le validateur le dit pareil
    const base = { id: 'x', name: 'X', version: '1.0.0' };
    for (const m of REQUIRED_METHODS) base[m] = async () => ({});
    assert.strictEqual(validateSource({ ...base, getPages: async () => ({}) }).ok, true);
    assert.strictEqual(validateSource({ ...base, type: 'novel', getText: async () => ({}) }).ok, true);
    assert.strictEqual(validateSource({ ...base, type: 'novel' }).ok, false);
});

test('les champs du manifeste exigés par le validateur sont obligatoires dans les types', () => {
    for (const champ of ['id', 'name', 'version']) {
        assert.match(interfaceSource, new RegExp(`\\n\\s+${champ}: string;`), champ);
    }
});

test('les formes refusées à l’exécution sont celles que décrivent les types', () => {
    assert.match(DTS, /export interface MangasPage \{[\s\S]*?results: Manga\[\];/);
    assert.strictEqual(FORMES.liste({ results: [] }), null);
    assert.match(DTS, /export interface PagesPayload \{[\s\S]*?pages: Array<string \| Page>;/);
    assert.strictEqual(FORMES.pages({ pages: ['https://x/1.jpg'] }), null);
    assert.match(DTS, /export interface TextPayload \{[\s\S]*?content: string;/);
    assert.strictEqual(FORMES.texte({ content: '<p>…</p>' }), null);
    assert.match(DTS, /export type ChaptersPage = Chapter\[\] \| \{[^}]*results: Chapter\[\] \} \| \{[^}]*chapters: Chapter\[\] \};/);
    for (const forme of [[], { results: [] }, { chapters: [] }]) assert.strictEqual(FORMES.chapitres(forme), null);
});

test('les extensions officielles déclarent ce que les types connaissent', () => {
    const dossier = path.join(__dirname, '..', '..', 'extensions-community');
    const types = /type\?: ([^;]+);/.exec(interfaceSource)[1];
    for (const id of fs.readdirSync(dossier)) {
        const f = path.join(dossier, id, 'index.js');
        if (!fs.existsSync(f)) continue;
        const src = fs.readFileSync(f, 'utf8');
        // Le type de la SOURCE, au premier niveau de l'objet exporté : les
        // réglages déclarés (SRC-04) ont aussi un `type: 'select'`.
        const t = /^ {4}type:\s*'([a-z]+)'/m.exec(src);
        if (t) assert.ok(types.includes(`'${t[1]}'`), `${id} : type « ${t[1]} » absent de extension.d.ts`);
    }
});
