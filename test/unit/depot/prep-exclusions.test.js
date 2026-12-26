// robocopy /XD exclut un simple nom à TOUS les niveaux : « romans » visait les
// données locales et emportait aussi server/lib/romans, donc un serveur qui ne
// démarrait pas une fois installé.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('fs');
const path = require('path');

const RACINE = path.join(__dirname, '..', '..', '..');

test('l’installeur Windows n’écarte aucun dossier de code du serveur', () => {
    const prep = fs.readFileSync(path.join(RACINE, 'desktop-tauri', 'prep.js'), 'utf8');
    const liste = /'\/XD',([\s\S]*?)\]\);/.exec(prep);
    assert.ok(liste, 'la liste /XD est introuvable dans prep.js');
    const noms = [...liste[1].replace(/path\.join\([^)]*\)/g, '').matchAll(/'([^'/\\]+)'/g)].map((m) => m[1]);
    assert.ok(noms.includes('backups'), 'la lecture de la liste ne marche plus');
    const suivis = execFileSync('git', ['ls-files', 'server'], { cwd: RACINE, encoding: 'utf8' }).split('\n').filter((f) => !f.startsWith('server/test/'));
    const perdus = suivis.filter((f) => f.split('/').slice(1, -1).some((d) => noms.includes(d)));
    assert.deepEqual(perdus, [], 'ces fichiers manqueraient une fois l’app installée');
});
