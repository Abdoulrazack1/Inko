// ============================================================
// test/unit/mobile/sources-rejouees.test.js — les mêmes sites, vus du téléphone
// ------------------------------------------------------------
// `server/test/contrats-extensions.test.js` rejoue sur le PC des réponses
// enregistrées sur les vrais sites. Ici, ces MÊMES réponses passent par
// l'adaptateur du téléphone : son faux axios, son faux cheerio, son faux curl.
// Le résumé doit être identique au caractère près.
//
// Écrit le 24 décembre 2026, ce test a trouvé trois sources sur six cassées
// sans que rien ne le dise : la fiche de Weeb Central (`:contains` refusé par
// le navigateur), Wikisource (`el.attribs` absent), et le texte de NovelFull,
// rendu sans que ses attributs aient été nettoyés.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..', '..', '..');
const H = require('../../../scripts/extensions/contrats/harnais');
const lire = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const LECTEUR = lire('web', 'assets', 'js', 'cheerio-navigateur.js');
const ADAPTATEUR = lire('web', 'assets', 'js', 'extensions-navigateur.js');
const extensions = fs.readdirSync(H.DOSSIER_EXT).filter((d) => fs.existsSync(path.join(H.DOSSIER_EXT, d, 'index.js')));

// Les fonctions d'une sélection cheerio, relevées sur la version du serveur : le contrôle rapide de la CI ne l'installe pas.
const CHEERIO = `cheerio splice attr prop data val removeAttr hasClass addClass removeClass toggleClass parent parents parentsUntil next nextAll nextUntil prev prevAll
    prevUntil siblings children find closest contents each map filter filterArray is not has first last eq get toArray index slice end add addBack append
    prepend wrap wrapInner appendTo prependTo unwrap wrapAll after insertAfter before insertBefore remove replaceWith empty html toString text clone css
    serialize serializeArray extract`;

/** Un téléphone dont le client Android sert les réponses enregistrées. */
function telephone(repondre) {
    const w = new JSDOM('<!doctype html>', { url: 'https://localhost/', runScripts: 'outside-only' }).window;
    w.console = { log() {}, warn() {}, error() {} };
    w.Capacitor = { Plugins: { CapacitorHttp: { request: async (c) => repondre(c) } } };
    w.eval(LECTEUR);
    w.eval(ADAPTATEUR);
    return w;
}

for (const id of extensions.filter((x) => fs.existsSync(H.cheminFixture(x)))) {
    test(`${id} : le téléphone lit ce que lit le PC`, async () => {
        const f = H.lireFixture(id), manquantes = [];
        const w = telephone(({ url, method }) => {
            const e = f.requetes[`${method} ${url}`] || f.requetes[`CURL ${url}`];
            if (!e) { manquantes.push(url); throw new Error('requête non enregistrée : ' + url); }
            // curl écrit le statut après le corps : l'adaptateur le rajoute lui-même.
            const corps = e.type === 'curl' ? e.corps.replace(/\n@@INKO_HTTP@@\d{3}$/, '') : e.corps;
            return { status: e.statut, headers: { 'Content-Type': e.type }, data: /json/.test(e.type) ? JSON.parse(corps) : corps };
        });
        for (const [nom, contenu] of Object.entries(f.fichiersTemp || {})) {
            let c = contenu;
            try { const j = JSON.parse(c); if (typeof j.expires === 'number') { j.expires = Date.now() + 3600 * 1000; c = JSON.stringify(j); } } catch (e) { /* pas du JSON */ }
            w.localStorage.setItem('inko-fs:/tmp/' + nom, c);
        }
        const resume = await H.scenario(w.INKO_EXTENSIONS.charger(id, lire('extensions-community', id, 'index.js')));
        assert.deepEqual(manquantes, []);
        assert.deepEqual(JSON.parse(JSON.stringify(resume)), f.resume);
    });
}

test('tout ce que les sources demandent à cheerio existe sur le téléphone', () => {
    // Une source écrite demain avec `.wrap()` marcherait sur le PC et lèverait ici.
    const methodes = new Set(CHEERIO.split(/\s+/));
    const nous = telephone(() => ({})).INKO_CHEERIO.Selection.prototype;
    const manques = [];
    for (const id of extensions) {
        // `p.append(…)` et `cache.has(…)` : une URL, une Map, pas une sélection.
        const code = lire('extensions-community', id, 'index.js').replace(/\/\/.*$/gm, '');
        for (const [, avant, m] of code.matchAll(/([\w$)\]]+)\.(\w+)\(/g)) {
            if (methodes.has(m) && !(m in nous) && (avant.endsWith(')') || /^(\$\w*|n|el|corps|root|zone|bloc)$/.test(avant))) manques.push(`${id} : .${m}()`);
        }
    }
    assert.deepEqual([...new Set(manques)], []);
});

test('le texte d’un chapitre perd ses scripts cachés, comme sur le PC', () => {
    const w = telephone(() => ({})), $ = w.INKO_CHEERIO.load('<div id="t"><p onclick="x()" class="a">Un</p><a href="javascript:x()" title="b">Deux</a><!-- trois --></div>');
    // Le nettoyage tel que NovelBin et Royal Road l'écrivent.
    $('#t *').each((_, el) => {
        for (const nom of Object.keys(el.attribs)) if (/^on/i.test(nom) || nom === 'class') delete el.attribs[nom];
        if (/^javascript:/.test(el.attribs.href || '')) delete el.attribs.href;
    });
    $('#t').find('*').addBack().contents().filter((_, n) => n.type === 'comment').remove();
    $('#t a').each((_, el) => { assert.deepEqual([el.name, el.tagName, el.type], ['a', 'a', 'tag']); $(el).replaceWith($(el).contents()); });
    assert.equal($('#t').html(), '<p>Un</p>Deux');
    assert.equal($('p:contains("Un"), a').length, 1);
    assert.ok(!$('#t').html().includes('data-inko'), 'les marques de recherche ne restent pas');
});
