// « 1 chapitre(s) » à l'écran, c'est le code qui se montre. i18n.js accorde
// d'après le nombre écrit juste avant.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'i18n.js'), 'utf8');
const bloc = (debut, fin) => { const i = SRC.indexOf(debut); assert.ok(i > 0, debut); return SRC.slice(i, SRC.indexOf(fin, i)); };
const accorder = new Function(bloc('const MARQUE', 'MH.accorder') + 'return accorder;')();
const sansMarque = new Function(bloc('const sansMarque', '\n') + ';return sansMarque;')();

test('le mot s’accorde avec le nombre qui le précède', () => {
    assert.equal(accorder('1 chapitre(s) lu(s)'), '1 chapitre lu');
    assert.equal(accorder('4 chapitre(s) marqué(s) lu(s) dans 1 série(s)'), '4 chapitres marqués lus dans 1 série');
    assert.equal(accorder('0 œuvre(s)'), '0 œuvre', 'zéro est singulier en français');
    assert.equal(accorder('1 234 page(s)'), '1 234 pages', 'les milliers sont séparés par une espace');
    assert.equal(accorder('1,5 jour(s)'), '1,5 jour');
    assert.equal(accorder(' chapitre(s)', '12'), ' chapitres', 'le nombre peut être dans la balise d’à côté');
});

test('sans nombre, rien ne change', () => {
    assert.equal(accorder('Source(s) à vérifier'), 'Source(s) à vérifier');
    assert.equal(accorder('f(s) = 3'), 'f(s) = 3');
});

test('en anglais, zéro est pluriel', () => {
    assert.equal(accorder('0 chapter(s)', '', 'en'), '0 chapters');
    assert.equal(accorder('1 chapter(s)', '', 'en'), '1 chapter');
});

test('un guillemet ou un point d’interrogation ne se retrouve jamais seul en bout de ligne', () => {
    const insecables = new Function(bloc('const COUPABLE', 'function accorderNoeud') + 'return insecables;')();
    assert.equal(insecables('Dis « page suivante » ou « reprendre ».'), 'Dis «\u00a0page suivante\u00a0» ou «\u00a0reprendre\u00a0».');
    assert.equal(insecables('Retirer cette série ? Oui ; non : jamais !'), 'Retirer cette série\u00a0? Oui\u00a0; non\u00a0: jamais\u00a0!');
    for (const t of ['a:b', 'https://inko', 'x ?y=1', '12 :30', 'sans rien']) assert.equal(insecables(t), t);
});

test('un motif de traduction reconnaît la phrase accordée ou non', () => {
    const re = new RegExp(sansMarque('^(\\d+) page\\(s\\) manquante\\(s\\)$'));
    for (const t of ['3 page(s) manquante(s)', '3 pages manquantes', '1 page manquante']) assert.match(t, re);
    assert.match('Réglage (tous les 3 j)', new RegExp(sansMarque('\\(tous les (\\d+) j\\)')));
});

test('chaque langue a ses marques, et peut écrire les deux formes', () => {
    assert.equal(accorder('1 Serie(n), 3 Kapitel in 2 Quelle(n)', '', 'de'), '1 Serie, 3 Kapitel in 2 Quellen');
    assert.equal(accorder('2 Ergebnis(se), 1 Notiz(en)', '', 'de'), '2 Ergebnisse, 1 Notiz');
    assert.equal(accorder('0 fuente(s), 2 error(es)', '', 'es'), '0 fuentes, 2 errores');
    assert.equal(accorder('0 série(s)', '', 'pt'), '0 série');
    const it = '{capitolo letto|capitoli letti} su $2'.replace('$2', '5 {fonte|fonti}');
    assert.equal(accorder(`1 ${it}`, '', 'it'), '1 capitolo letto su 5 fonti');
    assert.equal(accorder(it, '0', 'it'), 'capitoli letti su 5 fonti');
    assert.equal(accorder('{ora|ore}', '', 'it'), 'ore', 'sans nombre, le pluriel : jamais l’accolade');
    assert.equal(accorder('3 Serie(n)'), '3 Serie(n)', 'le français ne connaît que les siennes');
});
