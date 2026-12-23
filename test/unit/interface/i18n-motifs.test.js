// Les motifs de traduction (textes à nombre variable) : cinq avaient perdu
// leurs barres obliques — « (d+) » au lieu de « (\d+) » — et ne reconnaissaient
// plus rien, sans erreur ni avertissement.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { patterns } = require('../../../web/assets/i18n/en.json');
const traduire = (t) => { for (const [m, r] of patterns) if (new RegExp(m).test(t)) return t.replace(new RegExp(m), r); return null; };

test('aucun motif n’a perdu ses échappements', () => {
    assert.deepStrictEqual(patterns.map(([m]) => m).filter((m) => /(^|[^\\])\(?\bd\+|[^\\]\(s\)/.test(m)), []);
});

test('les textes que ces motifs visent sont traduits', () => {
    assert.equal(traduire('Toutes les séries (12)'), 'All series (12)');
    assert.equal(traduire('Lecture — 3 note(s)'), 'Lecture — 3 note(s)');
    assert.match(traduire('Notifications — 4 non lues'), /4/);
    assert.equal(traduire('— 1 série avec des chapitres non lus'), '— 1 series with unread chapters');
});

test('chaque motif est une paire : la suite d’un tableau plus long était ignorée', () => {
    const motifs = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '../../../web/assets/i18n/en.json'), 'utf8')).patterns;
    assert.deepStrictEqual(motifs.filter((m) => m.length !== 2), []);
    for (const [re] of motifs) assert.doesNotThrow(() => new RegExp(re), re);
});

// Un motif large (« (.+) à jour », « Choisir (.+) ») comptait comme une
// traduction : l'écran disait « Choose une série ». Tous les textes de
// l'interface passent donc par le vrai i18n.js, et rien ne doit rester
// français dans ce qui a changé.
test('une phrase traduite l’est en entier', async () => {
    const fs = require('fs'), path = require('path');
    const { JSDOM } = require('jsdom');
    const { textesDeScript, textesDePage } = require('../../../scripts/qualite/check-i18n.js');
    const WEB = path.join(__dirname, '../../../web');
    const en = JSON.parse(fs.readFileSync(path.join(WEB, 'assets/i18n/en.json'), 'utf8'));
    const w = new JSDOM('<body></body>', { url: 'http://localhost/', runScripts: 'outside-only' }).window;
    try {
        w.fetch = async () => ({ ok: true, json: async () => JSON.parse(JSON.stringify(en)) });
        w.eval(fs.readFileSync(path.join(WEB, 'assets/js/i18n.js'), 'utf8'));
        await w.MH.setLang('en');
        assert.equal(w.MH.trText('12 séries · à jour'), '12 series · up to date', 'chaque partie séparée par « · » se traduit seule');
        const RESTE = /[àâçèêëîïôùûœ«»]|\b(les|une|des|du|et|pas|pour|dans|avec|ton|ta|tes|cette|est|sont|toutes|aucune?|que|qui|aux|sur)\b/i;
        const fichiers = [...fs.readdirSync(WEB).filter((f) => f.endsWith('.html')).map((f) => path.join(WEB, f)),
            ...fs.readdirSync(path.join(WEB, 'assets/js')).filter((f) => f.endsWith('.js')).map((f) => path.join(WEB, 'assets/js', f))];
        const moities = new Map();
        for (const f of fichiers) {
            const code = fs.readFileSync(f, 'utf8');
            for (const { texte } of f.endsWith('.js') ? textesDeScript(code) : textesDePage(code)) {
                if (en.strings[texte] !== undefined || moities.has(texte)) continue;
                const rendu = w.MH.trText(texte);
                if (rendu !== texte && RESTE.test(rendu)) moities.set(texte, `${path.basename(f)} : ${texte} → ${rendu}`);
            }
        }
        // Copié dans un signalement, toujours en français (check-i18n.js).
        assert.deepStrictEqual([...moities.values()].filter((l) => !/ : État : /.test(l)), []);
    } finally { w.close(); }
});

test('la description de chaque source fournie existe en anglais', () => {
    const fs = require('fs'), path = require('path');
    const { strings } = JSON.parse(fs.readFileSync(path.join(__dirname, '../../../web/assets/i18n/en.json'), 'utf8'));
    const DOSSIER = path.join(__dirname, '../../../extensions-community');
    const manquent = [];
    for (const id of fs.readdirSync(DOSSIER).filter((d) => fs.existsSync(path.join(DOSSIER, d, 'index.js')))) {
        const code = fs.readFileSync(path.join(DOSSIER, id, 'index.js'), 'utf8');
        const [, nom] = /\n {4}name:\s*'([^']+)'/.exec(code) || [], [, texte] = /\n {4}description:\s*'([^']+)'/.exec(code) || [];
        assert.ok(nom && texte, `${id} : nom ou description introuvable`);
        // Comme descriptionDe() de sources.js : le nom répété en tête n'est pas affiché.
        const affiche = texte.startsWith(`${nom} — `) ? texte.charAt(nom.length + 3).toUpperCase() + texte.slice(nom.length + 4) : texte;
        if (!strings[affiche]) manquent.push(`${id} : ${affiche}`);
    }
    assert.deepStrictEqual(manquent, []);
});
