// A11-02 : les langues ouvertes aux contributions, et le passage de l'une à l'autre.
'use strict';
const { test, afterEach } = require('node:test');
const assert = require('node:assert');
const { loadScripts } = require('../../helpers/dom');
const { PRETE, codes, lire, defauts, liste, ranger, manque, taux } = require('../../../scripts/qualite/check-langues');

const en = lire('en.json');
const ouvertes = [];
afterEach(() => { while (ouvertes.length) ouvertes.pop().close(); });

test('chaque langue est juste, et langues.json dit où elle en est', () => {
    assert.ok(codes().length >= 4, codes().join());
    for (const c of codes()) assert.deepStrictEqual(defauts(lire(`${c}.json`), en), [], c);
    assert.deepStrictEqual(lire('langues.json'), liste(en), 'relancer node scripts/qualite/check-langues.js --ecrire');
});

test('l’app propose les langues prêtes, et elles seules', () => {
    const racine = require('path').join(__dirname, '../../..');
    const lu = (f) => require('fs').readFileSync(require('path').join(racine, f), 'utf8');
    const pretes = liste(en).filter((l) => l.taux >= PRETE).map((l) => l.code);
    const accueil = [...lu('web/bienvenue.html').matchAll(/name="bvLangue" value="(\w+)"/g)].map((m) => m[1]);
    assert.deepStrictEqual(accueil.sort(), pretes.sort(), 'le premier écran et langues.json doivent proposer les mêmes langues');
    assert.match(lu('web/assets/js/i18n.js'), new RegExp(`const PRETE = ${PRETE};`));
});

test('une faute de traduction se voit', () => {
    const modele = { strings: { 'Tout lire': 'Read all' }, keys: {}, patterns: [['^Page (\\d+) sur (\\d+)$', 'Page $1 of $2']] };
    const langue = { nom: 'Español', locale: 'es-ES', et: ' y ' };
    const faux = defauts({ langue, strings: { 'Tout lire': 'Leer <b>todo</b>', 'Phrase disparue': 'Frase' }, patterns: [['^Page (\\d+) sur (\\d+)$', 'Página $1']] }, modele);
    assert.deepStrictEqual(faux, ['une balise : Tout lire', 'texte disparu de l’app : Phrase disparue', 'trous différents ($1,$2) : ^Page (\\d+) sur (\\d+)$']);
    assert.deepStrictEqual(defauts({ strings: {}, patterns: [] }, modele), ['« langue » doit donner nom, locale et et']);
    assert.deepStrictEqual(defauts({ langue, strings: { 'Tout lire': ' Leer todo' }, patterns: [] }, modele), ['espace en trop ou en moins au bord : Tout lire']);
});

test('ranger retire ce qui n’existe plus, --manque dit ce qui reste', () => {
    const modele = { keys: {}, strings: { A: 'a', B: 'b' }, patterns: [['^x$', 'x']] };
    const l = { langue: {}, keys: {}, strings: { Z: 'z', B: 'be' }, patterns: [] };
    assert.deepStrictEqual(ranger(l, modele).strings, { B: 'be' });
    assert.deepStrictEqual(manque(l, modele), { strings: { A: 'a' }, patterns: [['^x$', 'x']] });
    assert.strictEqual(taux(ranger(l, modele), modele), 33);
});

// Le vrai i18n.js, avec les dictionnaires qu'on lui donne.
function page(html, fichiers) {
    const window = loadScripts(['i18n.js'], { html });
    ouvertes.push(window);
    window.fetch = async (u) => {
        const f = fichiers[u.split('/').pop()];
        if (!f) throw new Error('404');
        return { json: async () => f };
    };
    return window;
}
const attendre = (window) => new Promise((r) => window.setTimeout(r, 40));
const FICHIERS = {
    'en.json': { keys: {}, strings: { Accueil: 'Home', Fermer: 'Close', Note: 'Rating', Suivant: 'Next' }, patterns: [['^(\\d+) chapitre\\(s\\)$', '$1 chapter(s)'], ['^Page (\\d+)$', 'Page $1']] },
    'es.json': { langue: { nom: 'Español', locale: 'es-ES', et: ' y ' }, keys: {}, strings: { Accueil: 'Inicio', Fermer: 'Cerrar' }, patterns: [['^(\\d+) chapitre\\(s\\)$', '$1 capítulo(s)']] },
    // « Suivant » devient « Note », qui est aussi un texte français de l'app.
    'it.json': { langue: { nom: 'Italiano', locale: 'it-IT', et: ' e ' }, keys: {}, strings: { Accueil: 'Home', Suivant: 'Note', Note: 'Voto' }, patterns: [] },
};

test('ce qui manque s’affiche en anglais, et le pluriel suit le nombre', async () => {
    const w = page('<p id="a">Accueil</p><p id="b">Suivant</p><p id="c">3 chapitre(s)</p><p id="d">Page 4</p><button aria-label="Fermer"></button>', FICHIERS);
    await w.MH.loadI18n('es');
    const t = (id) => w.document.getElementById(id).textContent;
    assert.deepStrictEqual([t('a'), t('b'), t('c'), t('d')], ['Inicio', 'Next', '3 capítulos', 'Page 4']);
    assert.strictEqual(w.document.querySelector('button').getAttribute('aria-label'), 'Cerrar');
    assert.strictEqual(w.document.documentElement.lang, 'es');
    assert.strictEqual(w.MH.enumerer(['Alex', 'Lou', 'Sam']), 'Alex, Lou y Sam');
    assert.strictEqual(w.MH.locale(), 'es-ES');
});

test('d’une langue à l’autre sans recharger, puis retour au français', async () => {
    const w = page('<p id="a">Accueil</p><p id="b">Suivant</p><button aria-label="Fermer"></button>', FICHIERS);
    const t = (id) => w.document.getElementById(id).textContent;
    await w.MH.loadI18n('es');
    await w.MH.loadI18n('it'); await attendre(w);
    assert.deepStrictEqual([t('a'), t('b')], ['Home', 'Note'], '« Note » ne se retraduit pas en « Voto »');
    assert.strictEqual(w.document.querySelector('button').getAttribute('aria-label'), 'Close');
    // L'app change un texte pendant qu'on lit : le retour au français ne ramène pas l'ancien.
    w.document.getElementById('b').firstChild.nodeValue = 'Fermer'; await attendre(w);
    assert.strictEqual(t('b'), 'Close');
    await w.MH.loadI18n('fr'); await attendre(w);
    assert.deepStrictEqual([t('a'), t('b')], ['Accueil', 'Fermer']);
    assert.strictEqual(w.document.querySelector('button').getAttribute('aria-label'), 'Fermer');
    assert.strictEqual(w.MH.enumerer(['Alex', 'Sam']), 'Alex et Sam');
});

test('le dernier choix gagne, même si la réponse d’avant arrive après', async () => {
    const w = page('<p id="a">Accueil</p>', FICHIERS);
    const vite = w.fetch, lentes = [];
    w.fetch = (u) => (u.endsWith('/es.json') ? new Promise((r) => { lentes.push(() => r(vite(u))); }) : vite(u));
    const premier = w.MH.loadI18n('es');
    await attendre(w);
    await w.MH.loadI18n('it');
    lentes.forEach((f) => f()); await premier; await attendre(w);
    assert.strictEqual(w.MH.lang, 'it');
    assert.strictEqual(w.document.getElementById('a').textContent, 'Home');
    assert.strictEqual(w.MH.enumerer(['A', 'B']), 'A e B');
});

test('une langue introuvable laisse l’anglais, un code bizarre le français', async () => {
    const w = page('<p id="a">Accueil</p>', FICHIERS);
    await w.MH.loadI18n('nl');
    assert.strictEqual(w.document.getElementById('a').textContent, 'Home');
    await w.MH.loadI18n('../../x'); await attendre(w);
    assert.strictEqual(w.document.getElementById('a').textContent, 'Accueil');
    assert.strictEqual(w.MH.lang, 'fr');
});

test('la liste des langues se remplit et change la page', async () => {
    const w = page('<select data-langues></select><p id="a">Accueil</p>', { ...FICHIERS, 'langues.json': [{ code: 'fr', nom: 'Français', taux: 100 }, { code: 'es', nom: 'Español', taux: 13 }, { code: 'it', nom: 'Italiano', taux: 95 }] });
    await w.MH.choixLangue();
    const s = w.document.querySelector('select');
    const vues = () => [...s.options].map((o) => o.textContent);
    assert.deepStrictEqual(vues(), ['Français', 'Italiano'], 'une langue commencée n’est pas proposée');
    assert.strictEqual(s.value, 'fr');
    w.MH.lang = 'es'; await w.MH.choixLangue();
    assert.deepStrictEqual(vues(), ['Français', 'Español · en partie', 'Italiano'], 'qui l’a déjà la garde');
    s.value = 'es'; s.dispatchEvent(new w.Event('change', { bubbles: true })); await attendre(w);
    assert.strictEqual(w.document.getElementById('a').textContent, 'Inicio');
    assert.strictEqual(w.localStorage.getItem('inko_lang'), 'es');
});

test('les dates sont dans la langue choisie, même avant que le dictionnaire soit lu', () => {
    for (const [code, mois] of [['es', 'diciembre'], ['de', 'Dezember'], ['it', 'dicembre'], ['pt', 'dezembro'], ['en', 'December'], ['fr', 'décembre']]) {
        const w = page('<p></p>', FICHIERS);
        w.MH.lang = code;
        assert.match(new Date(2026, 11, 25).toLocaleDateString(w.MH.locale(), { month: 'long' }), new RegExp(mois));
    }
});

test('un morceau qui commence par « · » se traduit, un nom entre guillemets reste', async () => {
    const f = { 'en.json': { keys: {}, strings: { 'à jour': 'up to date', Note: 'Rating' }, patterns: [['^Retirer « (.+) »$', 'Remove “$1”']] }, 'de.json': { langue: { nom: 'Deutsch', locale: 'de-DE', et: ' und ' }, keys: {}, strings: { 'à jour': 'aktuell', Note: 'Bewertung' }, patterns: [['^Retirer « (.+) »$', '„$1“ entfernen']] } };
    const w = page('<p id="a"><b>2</b> · à jour</p><p id="b">Retirer « Note »</p>', f);
    await w.MH.loadI18n('de');
    assert.strictEqual(w.document.getElementById('a').textContent, '2 · aktuell');
    assert.strictEqual(w.document.getElementById('b').textContent, '„Note“ entfernen');
});
