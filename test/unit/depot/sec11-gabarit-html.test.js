// SEC-11 — MH.html échappe par défaut ; la règle ESLint repère les oublis ;
// un cliquet empêche leur nombre de remonter.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const RACINE = path.join(__dirname, '..', '..', '..');
const SRC = fs.readFileSync(path.join(RACINE, 'web', 'assets', 'js', 'global.js'), 'utf8');
// Le bloc ESC_MAP/esc puis le bloc HtmlSur/html/brut, exécutés tels quels.
const debut = SRC.indexOf("    const ESC_MAP = {");
const finEsc = SRC.indexOf('\n', SRC.indexOf('    const esc = s =>'));
const debutHtml = SRC.indexOf('    class HtmlSur {');
const finHtml = SRC.indexOf('\n', SRC.indexOf('    const brut = (s) =>'));
const { html, brut } = new Function(SRC.slice(debut, finEsc) + SRC.slice(debutHtml, finHtml) + '\nreturn { html, brut };')();

test('MH.html échappe chaque valeur interpolée', () => {
    const titre = '"><img src=x onerror=alert(1)>';
    assert.strictEqual(String(html`<a title="${titre}">${titre}</a>`),
        '<a title="&quot;&gt;&lt;img src=x onerror=alert(1)&gt;">&quot;&gt;&lt;img src=x onerror=alert(1)&gt;</a>');
});

test('imbrication, listes, brut, valeurs vides', () => {
    const items = ['a<b', 'c&d'];
    assert.strictEqual(String(html`<ul>${items.map(i => html`<li>${i}</li>`)}</ul>`), '<ul><li>a&lt;b</li><li>c&amp;d</li></ul>');
    assert.strictEqual(String(html`${brut('<b>ok</b>')}`), '<b>ok</b>');
    assert.strictEqual(String(html`[${null}${undefined}${false}${0}${''}]`), '[0]');
    const d = { innerHTML: '' }; d.innerHTML = html`<i>${'x'}</i>`;
    assert.strictEqual(String(d.innerHTML), '<i>x</i>');
});

test('la règle ESLint repère l’oubli et accepte les formes sûres', () => {
    const { RuleTester } = require('eslint');
    const regle = require(path.join(RACINE, 'scripts', 'qualite', 'regles-eslint', 'innerhtml-echappe.js'));
    new RuleTester({ languageOptions: { ecmaVersion: 2022, sourceType: 'script' } }).run('innerhtml-echappe', regle, {
        valid: [
            'el.innerHTML = `<b>${MH.esc(t)}</b>`;',
            'el.innerHTML = MH.html`<b>${t}</b>`;',
            'el.innerHTML = `${n.length} — ${ICON.radio}`;',
            'el.innerHTML = `${xs.map(x => `<li>${esc(x)}</li>`).join("")}`;',
            'el.innerHTML = `${ok ? `<b>${esc(a)}</b>` : ""}`;',
            'el.textContent = `${t}`;',
        ],
        invalid: [
            { code: 'el.innerHTML = `<b>${t}</b>`;', errors: 1 },
            { code: 'el.insertAdjacentHTML("beforeend", `<i>${m.title}</i>`);', errors: 1 },
            { code: 'el.innerHTML = `${xs.map(x => `<li>${x.nom}</li>`).join("")}`;', errors: 1 },
            { code: 'el.outerHTML = `${a ? b : esc(c)}`;', errors: 1 },
        ],
    });
});

// Le cliquet : ce nombre ne peut que BAISSER. Quand un passage à MH.html le
// fait descendre, on abaisse le plafond ; jamais l'inverse.
const PLAFOND = 166;

test(`cliquet : au plus ${PLAFOND} interpolations non manifestement sûres dans du HTML`, async () => {
    const { ESLint } = require('eslint');
    const eslint = new ESLint({ cwd: RACINE });
    const res = await eslint.lintFiles(['web/assets/js/**/*.js']);
    const sites = res.flatMap(r => r.messages.filter(m => m.ruleId === 'inko/innerhtml-echappe')
        .map(m => `${path.relative(RACINE, r.filePath)}:${m.line}`));
    assert.ok(sites.length <= PLAFOND,
        `${sites.length} > ${PLAFOND} : une interpolation non échappée a été ajoutée. Passer par MH.html\`…\` ou MH.esc(…).\n`
        + sites.slice(-15).join('\n'));
});

// MH.cover échappe déjà : dans un gabarit MH.html, une adresse contenant « & » ou
// « ' » l'était deux fois, et la couverture ne se chargeait pas (UXD-84).
test('une couverture n’est pas échappée deux fois', () => {
    const fautes = [];
    const dossier = path.join(RACINE, 'web', 'assets', 'js');
    for (const f of fs.readdirSync(dossier).filter((n) => n.endsWith('.js'))) {
        fs.readFileSync(path.join(dossier, f), 'utf8').split('\n').forEach((l, i) => {
            if (/MH\.html`[^`]*\$\{MH\.cover\(/.test(l)) fautes.push(`${f}:${i + 1}`);
        });
    }
    assert.deepEqual(fautes, [], 'écrire ${MH.brut(MH.cover(…))}');
});
