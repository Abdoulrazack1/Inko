// ROM-07 — la file de la voix, écran éteint : ce qui se dit, dans quel ordre, et
// d'où l'on repart. FileVoix n'utilise aucune classe d'Android : elle est
// compilée et lancée ici pour de vrai. Le reste (moteur vocal, écran verrouillé)
// se vérifie sur l'émulateur, scripts/mobile/essai-voix.js.
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const RACINE = path.join(__dirname, '..', '..', '..');
const SOURCES = path.join(RACINE, 'android', 'app', 'src', 'main', 'java', 'app', 'inko', 'mobile');
const outil = (nom) => {
    const chez = process.env.JAVA_HOME && path.join(process.env.JAVA_HOME, 'bin', nom);
    return chez && fs.existsSync(chez) ? chez : nom;
};
let java = true;
try { execFileSync(outil('javac'), ['-version'], { stdio: 'ignore' }); } catch (e) { java = false; }
const sauter = !java && !process.env.CI && 'pas de JDK sur ce poste';

let dossier;
before(() => {
    if (sauter) return;
    dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-voix-'));
    execFileSync(outil('javac'), ['-encoding', 'UTF-8', '-d', dossier, path.join(SOURCES, 'FileVoix.java'), path.join(RACINE, 'test', 'helpers', 'EssaiVoix.java')], { stdio: ['ignore', 'ignore', 'inherit'] });
});
after(() => { if (dossier) fs.rmSync(dossier, { recursive: true, force: true }); });

/** Joue des commandes, rend ce qui a été dit, ligne par ligne. */
const jouer = (...commandes) => execFileSync(outil('java'), ['-Dfile.encoding=UTF-8', '-Dstdout.encoding=UTF-8', '-cp', dossier, 'app.inko.mobile.EssaiVoix'],
    { input: commandes.map((c) => c.join('\t')).join('\n') + '\n', encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, LC_ALL: 'C.UTF-8' } }).split('\n').slice(0, -1);

test('un chapitre se dit paragraphe après paragraphe, les blancs sautés, puis le suivant', { skip: sauter }, () => {
    assert.deepStrictEqual(jouer(['poser', 'a', 0, 0, 'Un.', '   ', 'Deux.'], ['ajouter', 'b', 'Trois.'],
        ['dire'], ['dire'], ['dire'], ['suivant'], ['dire'], ['ou'], ['dire'], ['suivant']),
    ['Un.', 'Deux.', '(rien)', 'true', 'Trois.', 'b 1 0 false', '(rien)', 'false']);
});

test('on repart au début du mot où la voix s’était arrêtée', { skip: sauter }, () => {
    const t = 'Il était une fois un moulin.';
    assert.deepStrictEqual(jouer(['poser', 'a', 0, t.indexOf('fois') + 2, t], ['commencer'], ['mot', 5], ['ou'], ['commencer']),
        ['fois un moulin.', `a 0 ${t.indexOf('fois') + 5} false`, 'un moulin.']);
});

test('le même chapitre ajouté deux fois ne se lit qu’une', { skip: sauter }, () => {
    assert.deepStrictEqual(jouer(['poser', 'a', 0, 0, 'A.'], ['ajouter', 'b', 'B.'], ['ajouter', 'b', 'B.'], ['completer'], ['ou'], ['suivant'], ['ou'], ['suivant']),
        ['a 0 0 false', 'true', 'b 0 0 true', 'false']);
});

test('« précédent » revient d’abord au début du paragraphe, puis à celui d’avant', { skip: sauter }, () => {
    const long = 'Une phrase assez longue pour que l’on soit bien avancé dedans, et même au-delà.';
    assert.deepStrictEqual(jouer(['poser', 'a', 1, 60, 'Premier.', long], ['reculer'], ['ou'], ['reculer'], ['ou'], ['reculer'], ['ou']),
        ['a 1 0 false', 'a 0 0 false', 'a 0 0 false']);
});

test('« suivant » passe au chapitre d’après une fois au dernier paragraphe', { skip: sauter }, () => {
    assert.deepStrictEqual(jouer(['poser', 'a', 0, 0, 'Un.', 'Deux.'], ['ajouter', 'b', 'Trois.'], ['avancer'], ['ou'], ['avancer'], ['ou'], ['avancer']),
        ['true', 'a 1 0 false', 'true', 'b 0 0 false', 'false']);
});

test('un paragraphe trop long se coupe à une fin de phrase, sans rien perdre', { skip: sauter }, () => {
    const phrase = 'Le vent se leva sur la plaine et personne ne parla. ', t = phrase.repeat(200).trim();
    const dits = jouer(['poser', 'a', 0, 0, t], ...Array.from({ length: 4 }, () => ['dire']));
    const vrais = dits.filter((d) => d !== '(rien)');
    assert.ok(vrais.length >= 3 && vrais.every((d) => d.length <= 3500), String(vrais.map((d) => d.length)));
    assert.ok(vrais.slice(0, -1).every((d) => d.trim().endsWith('.')));
    assert.strictEqual(vrais.join(''), t);
    // Sans point ni espace, on coupe net ; en japonais, au point plein.
    assert.deepStrictEqual(jouer(['coupe', 'x'.repeat(50), 0, 20], ['coupe', 'ああああ。いいいい', 0, 7]), ['20', '5']);
});
