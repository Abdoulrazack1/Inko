// HUB-03 : versions.json suit CHANGELOG.md, et son texte ne peut rien injecter.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { loadScripts } = require('../../helpers/dom');
const { lire } = require('../../../scripts/build/gen-versions');
const RACINE = path.join(__dirname, '..', '..', '..');

test('versions.json est à jour', () => {
    const md = fs.readFileSync(path.join(RACINE, 'CHANGELOG.md'), 'utf8');
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(RACINE, 'web/assets/versions.json'), 'utf8')), lire(md));
});

test('titres, listes coupées sur deux lignes, code et liens', () => {
    const [v, w] = lire('# J\n\n## 3.0.0 — Neuf\n\nUn\ntexte.\n- a [b](http://x)\n  suite\n- c\n\n    code\n      encore\n\n## 2.0\n\n### S\nx\n\n## Avant\n\nhors');
    assert.equal(v.titre, 'Neuf');
    assert.deepEqual(v.blocs, [['p', 'Un texte.'], ['li', 'a b suite'], ['li', 'c'], ['code', 'code\n  encore']]);
    assert.deepEqual(w.blocs, [['h', 'S'], ['p', 'x']]);
});

test('le texte est échappé avant d’être enrichi', () => {
    const win = loadScripts(['versions.js']);
    win.MH.esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const { corps } = win.MHVersions;
    assert.equal(corps([['li', '**a** <img src=x>'], ['p', '`b<c`']]), '<ul class="ve-points"><li><b>a</b>&lt;img src=x&gt;</li></ul><p><code>b&lt;c</code></p>');
    assert.equal(corps([['li', '**<i>** d']]), '<ul class="ve-points"><li><b>&lt;i&gt;</b>D</li></ul>');
});

test('UXD-89 : l’idée en titre, le détail dessous, et une liste simple reste simple', () => {
    const win = loadScripts(['versions.js']);
    win.MH.esc = (t) => String(t);
    const { corps } = win.MHVersions;
    assert.equal(corps([['p', '**Nouveautés.**'], ['li', '**Mode invité** : prêter son appareil.'], ['li', '**En fond**, avec sa progression.'], ['li', 'un point']]),
        '<p class="ve-partie"><b>Nouveautés</b></p><ul class="ve-points"><li><b>Mode invité</b>Prêter son appareil.</li><li><b>En fond</b>Avec sa progression.</li><li>un point</li></ul>');
    // Une capture reste avec le point qu'elle montre, sans couper la liste.
    assert.match(corps([['li', '**A** a'], ['img', 'x.jpg', 'X', 1, 2], ['li', '**B** b']]), /^<ul class="ve-points"><li class="ve-montre"><div><b>A<\/b>A<\/div><figure class="ve-capture">.*<\/figure><\/li><li><b>B<\/b>B<\/li><\/ul>$/);
    assert.equal(corps([['li', 'un **gras** au milieu'], ['li', 'deux'], ['h', 'Suite']]), '<ul><li>un <strong>gras</strong> au milieu</li><li>deux</li></ul><h3>Suite</h3>');
});

// HUB-03 : des captures, légères, légendées, avec leurs dimensions.
test('une capture devient une figure, vérifiée sur le disque', () => {
    const [v] = lire('## 3.0.0 — Neuf\n\n- a\n\n![Le mode invité](web/assets/nouveautes/2.9.0-mode-invite.jpg)\n\nb');
    assert.deepEqual(v.blocs, [['li', 'a'], ['img', 'assets/nouveautes/2.9.0-mode-invite.jpg', 'Le mode invité', 390, 600], ['p', 'b']]);
    assert.throws(() => lire('## 3.0.0\n\n![x](web/assets/nouveautes/absente.jpg)'), /introuvable/);
    assert.throws(() => lire('## 3.0.0\n\n![x](docs/images/home.png)'), /hors de/);
    assert.throws(() => lire('## 3.0.0\n\n![x](web/assets/nouveautes/../img/icon-192.png)'), /hors de/);
    assert.throws(() => lire('## 3.0.0\n\n![](web/assets/nouveautes/2.9.0-mode-invite.jpg)'), /sans légende/);
});

test('les captures livrées restent sous 150 Ko et toutes servent', () => {
    const dossier = path.join(RACINE, 'web/assets/nouveautes');
    const citees = new Set(JSON.parse(fs.readFileSync(path.join(RACINE, 'web/assets/versions.json'), 'utf8'))
        .flatMap((v) => v.blocs.filter((b) => b[0] === 'img').map((b) => path.basename(b[1]))));
    for (const f of fs.readdirSync(dossier)) {
        assert.ok(fs.statSync(path.join(dossier, f)).size <= 150 * 1024, f);
        assert.ok(citees.has(f), `${f} n’est cité par aucune version`);
    }
});

test('dimensions lues dans l’en-tête PNG et JPEG', () => {
    const { dimensions } = require('../../../scripts/build/gen-versions');
    assert.deepEqual(dimensions(fs.readFileSync(path.join(RACINE, 'web/assets/img/icon-192.png'))), [192, 192]);
    assert.deepEqual(dimensions(fs.readFileSync(path.join(RACINE, 'web/assets/nouveautes/2.9.0-chiffres-couleurs.jpg'))), [712, 697]);
    assert.strictEqual(dimensions(Buffer.from('pas une image')), null);
});

test('une capture est rendue échappée, avec ses dimensions et en chargement paresseux', () => {
    const win = loadScripts(['versions.js']);
    const T = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    win.MH.esc = (t) => String(t).replace(/[&<>"']/g, (c) => T[c]);
    const h = win.MHVersions.corps([['img', 'assets/nouveautes/a.jpg', 'Légende "x" <b>', 10, 20]]);
    assert.match(h, /<figure class="ve-capture"><img src="assets\/nouveautes\/a.jpg" alt="Légende &quot;x&quot; &lt;b&gt;" width="10" height="20" loading="lazy" decoding="async"><figcaption>Légende &quot;x&quot; &lt;b&gt;<\/figcaption><\/figure>/);
});
