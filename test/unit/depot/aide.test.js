// HUB-02 : aide.json suit docs/guides/aide.md, son texte ne peut rien injecter,
// et la recherche ignore accents et casse.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { loadScripts } = require('../../helpers/dom');
const { lire, ancre, relier, empreinte } = require('../../../scripts/build/gen-aide');
const RACINE = path.join(__dirname, '..', '..', '..');

test('aide.json est à jour', () => {
    const md = fs.readFileSync(path.join(RACINE, 'docs/guides/aide.md'), 'utf8');
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(RACINE, 'web/assets/aide.json'), 'utf8')), lire(md));
});

test('l’aide en anglais suit le français, sujet par sujet', () => {
    const texte = (f) => fs.readFileSync(path.join(RACINE, f), 'utf8');
    const francais = lire(texte('docs/guides/aide.md'));
    const { sujets, soucis } = relier(francais, lire(texte('docs/guides/en/aide.md'), 'en'));
    assert.deepEqual(soucis, [], 'corrige docs/guides/en/aide.md, puis : node scripts/build/gen-aide.js --relu');
    assert.deepEqual(JSON.parse(texte('web/assets/aide.en.json')), sujets);
    // Les mêmes ancres, dans le même ordre : un lien vers un sujet vaut dans les deux langues.
    assert.deepEqual(sujets.map((s) => s.id), francais.map((s) => s.id));
    // Les mêmes blocs : une étape ou une commande oubliée se verrait ici.
    const forme = (s) => s.id + ' ' + s.blocs.map((b) => b[0]).join(' ');
    assert.deepEqual(sujets.map(forme), francais.map(forme));
    // Rien de resté en français : ni guillemets, ni noms de réglages.
    assert.deepEqual(sujets.filter((s) => /[«»]|Paramètres|Réglages|Téléchargements/.test(JSON.stringify(s))).map((s) => s.titre), []);
});

test('un sujet français modifié, ajouté ou retiré est nommé', () => {
    const [f] = lire('## Lire\n<!-- thème : Lire -->\n\nOuvre un livre.\n');
    const en = (tete, marque) => lire(`## ${tete}\n${marque}\n\nOpen a book: “x”.\n`, 'en');
    const bon = relier([f], en('Read', `<!-- de : lire ${empreinte(f)} -->`));
    assert.deepEqual(bon, { sujets: [{ id: 'lire', titre: 'Read', theme: 'Lire', blocs: [['p', 'Open a book: “x”.']] }], soucis: [] });
    assert.match(relier([f], en('Read', '<!-- de : lire 00000000 -->')).soucis.join(), /« Lire » a changé : relis « Read »/);
    assert.match(relier([f], []).soucis.join(), /« Lire » manque en anglais/);
    assert.match(relier([], en('Read', '')).soucis.join(), /ne suit aucun sujet français/);
});

test('chaque sujet est rangé dans un thème que la page connaît', () => {
    const js = fs.readFileSync(path.join(RACINE, 'web/assets/js/aide.js'), 'utf8');
    const themes = [...(/const THEMES = \[([\s\S]+?)\n {4}\];/.exec(js) || [])[1].matchAll(/nom: '([^']+)'/g)].map((m) => m[1]);
    const sujets = lire(fs.readFileSync(path.join(RACINE, 'docs/guides/aide.md'), 'utf8'));
    assert.deepEqual(sujets.filter((s) => !themes.includes(s.theme)).map((s) => s.titre), [], 'ajoute « <!-- thème : … --> » sous le titre');
    assert.deepEqual(themes.filter((t) => !sujets.some((s) => s.theme === t)), []);
    const debut = [...(/const DEBUT = \[([\s\S]+?)\n {4}\];/.exec(js) || [])[1].matchAll(/id: '([^']+)'/g)].map((m) => m[1]);
    assert.equal(debut.length, 4);
    assert.deepEqual(debut.filter((id) => !sujets.some((s) => s.id === id)), []);
});

test('sujets, listes numérotées, code entre barrières et liens', () => {
    const [s, t] = lire('# Aide\n\nintro\n\n## J\'ai perdu « ça »\n<!-- thème : Lire -->\n\n1. Un\n   suite\n2. [Deux](http://x)\n\n```sh\na  b\n\nc\n```\n\n## Autre\n\n### Sous\n- x\n');
    assert.equal(s.id, 'j-ai-perdu-ca');
    // L'espace des guillemets et de la ponctuation double ne coupe pas la ligne.
    assert.equal(s.titre, 'J\'ai perdu «\u00a0ça\u00a0»');
    assert.deepEqual([s.theme, t.theme], ['Lire', '']);
    assert.deepEqual(s.blocs, [['ol', 'Un suite'], ['ol', 'Deux'], ['code', 'a  b\n\nc']]);
    assert.deepEqual(t.blocs, [['h', 'Sous'], ['li', 'x']]);
    assert.equal(ancre('Windows bloque l\'installeur'), 'windows-bloque-l-installeur');
});

test('le texte est échappé avant d’être enrichi, et la recherche ignore les accents', () => {
    const win = loadScripts(['aide.js']);
    win.MH.esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const { corps, filtrer, extrait } = win.MHAide;
    assert.equal(corps([['ol', '**a** <img src=x>'], ['ol', 'b'], ['li', '`c<d`']]),
        '<ol><li><strong>a</strong> &lt;img src=x&gt;</li><li>b</li></ol><ul><li><code>c&lt;d</code></li></ul>');
    const sujets = [{ id: 'a', titre: 'Sauvegarder', blocs: [['p', 'Une copie chiffrée']] }, { id: 'b', titre: 'Téléphone', blocs: [] }];
    assert.deepEqual(filtrer(sujets, 'CHIFFREE sauvegarder'), ['a']);
    assert.deepEqual(filtrer(sujets, 'telephone'), ['b']);
    assert.deepEqual(filtrer(sujets, ''), ['a', 'b']);
    assert.deepEqual(filtrer(sujets, 'rien'), []);
    // Le titre qui répond passe devant ; un mot court commence un mot.
    const deux = [{ id: 'x', titre: 'Autre', blocs: [['p', 'Le téléphone et son EPC.']] }, { id: 'y', titre: 'Mon téléphone', blocs: [['p', 'Sur le PC.']] }];
    assert.deepEqual(filtrer(deux, 'telephone'), ['y', 'x']);
    assert.deepEqual(filtrer(deux, 'pc'), ['y']);
    assert.equal(extrait({ blocs: [['p', 'Avant.'], ['p', 'Le **Téléphone** <b> est là.']] }, 'telephone'), 'Le <mark>Téléphone</mark> &lt;b&gt; est là.');
});
