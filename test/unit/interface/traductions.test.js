// A11-01 : tout texte affiché a son équivalent anglais dans en.json.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { loadScripts } = require('../../helpers/dom');
const { verifier, textesDeScript, messagesDuServeur, textesDePage, dictionnaire } = require('../../../scripts/qualite/check-i18n');

test('aucun texte des pages, des scripts et du serveur ne reste en français', () => {
    const { total, manque } = verifier();
    assert.ok(total > 1500, `l’extraction ne lit plus que ${total} textes`);
    assert.deepStrictEqual(manque.map((m) => `${m.fichier}:${m.ligne} ${m.texte}`), []);
});

test('un libellé reformulé se voit', () => {
    assert.strictEqual(verifier((t) => t !== 'Tout effacer').manque.some((m) => m.texte === 'Tout effacer'), true);
});

test('un script : textes sans balises, attributs, accords et choix', () => {
    const lus = [...new Set(textesDeScript(`
        (function () { document.closest('.a'); // une IIFE ne cache pas son contenu
        x.innerHTML = \`<b title="Voir la série">\${n} page\${n > 1 ? 's' : ''} pour toi</b>\`;
        y.textContent = ok ? 'C’est prêt' : 'Pas encore';
        z.title = 'Reprise dans ' + (n + 1) + ' min : ' + MH.esc(reste ? \`\${n} chapitre\${s}\` : 'rien pour toi'); })();
        console.warn('rien pour la console'); z.matches('.a:not(.pas)');`).map((t) => t.texte))];
    assert.deepStrictEqual(lus, ['Voir la série', '2 pages pour toi', '2 page pour toi', 'C’est prêt', 'Pas encore',
        'Reprise dans 2 min : 2 chapitres', 'Reprise dans 2 min : 2 chapitre', 'Reprise dans 2 min : rien pour toi']);
});

test('le serveur : les messages renvoyés, pas les autres chaînes', () => {
    const lus = messagesDuServeur(`
        const a = 'une chaîne quelconque';
        res.status(404).json({ error: 'Série introuvable' });
        throw new ErreurSource(\`\${nom} ne répond pas\`);`).map((t) => t.texte);
    assert.deepStrictEqual(lus, ['Série introuvable', '2 ne répond pas']);
});

test('une page : ni les scripts, ni les zones exclues', () => {
    const lus = textesDePage(`<p>Reprendre la lecture</p><p data-no-i18n>Texte de l’auteur</p>
        <script>const t = 'pas une page';</script><input placeholder="Chercher une série">`).map((t) => t.texte);
    assert.deepStrictEqual(lus, ['Reprendre la lecture', 'Chercher une série']);
});

test('en.json : aucun motif doublé, aucune clé écrite deux fois', () => {
    const brut = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'i18n', 'en.json'), 'utf8');
    const motifs = JSON.parse(brut).patterns.map(([m]) => m);
    assert.deepStrictEqual(motifs.filter((m, i) => motifs.indexOf(m) !== i), []);
    const cles = [...brut.split('"patterns"')[0].matchAll(/^\s*"((?:[^"\\]|\\.)*)"\s*:/gm)].map((m) => m[1]);
    assert.deepStrictEqual(cles.filter((c, i) => cles.indexOf(c) !== i), []);
});

test('« · » sépare des parties traduites chacune de leur côté, comme dans i18n.js', () => {
    const traduit = dictionnaire();
    assert.ok(traduit('12 séries · 3 jamais vérifiées · à jour'));
    assert.ok(!traduit('12 séries · une phrase que personne n’a traduite'));
});

// Le vrai i18n.js, avec le vrai dictionnaire.
async function enAnglais() {
    const window = loadScripts(['i18n.js']);
    const en = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'web', 'assets', 'i18n', 'en.json'), 'utf8'));
    window.fetch = async () => ({ json: async () => en });
    await window.MH.loadI18n('en');
    return window.MH.trText;
}

test('ce qu’un motif capture est traduit aussi, sauf entre guillemets', async () => {
    const t = await enAnglais();
    assert.strictEqual(t('Retour (Paramètres)'), 'Back (Settings)');
    assert.strictEqual(t('Tu t’es arrêté il y a 3 j'), 'You stopped 3 d ago');
    assert.strictEqual(t('12 séries · 3 jamais vérifiées'), '12 series · 3 never checked');
    assert.strictEqual(t('Rangée dans « Terminé »'), 'Filed in “Terminé”');
});

test('un texte déjà anglais ne repasse pas par le français', async () => {
    const t = await enAnglais();
    assert.strictEqual(t('Reprendre'), 'Resume');
    assert.strictEqual(t('Resume'), 'Resume'); // et non « Summary », la traduction de « Résumé »
});

// Un motif trop large (« Le (.+) » → « On $1 ») traduisait les titres des œuvres.
test('les titres français restent tels quels', async () => {
    const t = await enAnglais();
    for (const titre of ['Le Passeur de lune', 'Le Rouge et le Noir', 'Romeo et Juliette', 'Le Père Goriot', 'Le 5e élément', 'Par les champs et par les grèves',
        'Minuit à Kanda', 'Les Misérables', 'Au Bonheur des Dames', 'À la recherche du temps perdu', 'Une vie à lire', 'Sur la route', 'Un Ami disponible',
        'Deux ans de vacances', 'Trois jours et une vie', '12 hommes en colère', '20 000 lieues sous les mers', 'Pas à pas', 'Encore un printemps', 'Ma vie', 'Lecteur']) {
        assert.strictEqual(t(titre), titre);
    }
});
