// Une page sombre commençait par un éclair blanc : le navigateur peignait le
// HTML avant que theme.js ait posé le thème. Il attend maintenant la fin de page.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const WEB = path.join(__dirname, '..', '..', '..', 'web');
const PAGES = fs.readdirSync(WEB).filter((f) => f.endsWith('.html')).map((f) => [f, fs.readFileSync(path.join(WEB, f), 'utf8')]);

test('aucune page ne se peint avant son thème', () => {
    for (const [f, html] of PAGES.filter(([, h]) => h.includes('assets/js/theme.js'))) {
        assert.match(html, /<link rel="expect" href="#page-prete" blocking="render">/, f);
        assert.equal(html.split('id="page-prete"').length, 2, `${f} : un repère, et un seul`);
        assert.ok(html.lastIndexOf('<script') < html.indexOf('id="page-prete"'), `${f} : le repère vient après les scripts`);
    }
});

test('les pages qui se fondent chargent aussi transitions.js, avant le contenu', () => {
    for (const [f, html] of PAGES.filter(([, h]) => h.includes('coquille.css'))) {
        assert.match(html, /theme\.js"><\/script>\s*<script src="\/?assets\/js\/transitions\.js">/, f);
    }
});
