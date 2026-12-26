// C30 : les réglages qu'une extension de Mihon propose, lus et changés par Suwayomi.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { reglages } = require('../lib/serveurs/suwayomi-reglages');

function serveur() {
    const commun = { visible: true, enabled: true, summary: null };
    const etat = { envois: [], vidages: 0, prefs: [
        { __typename: 'ListPreference', key: 'qualite', title: 'Qualité', ...commun, summary: '%s', texte: 'hd', texteDefaut: 'hd', entries: ['Haute', 'Basse'], entryValues: ['hd', 'sd'] },
        { __typename: 'SwitchPreference', key: 'cache', title: 'Caché', ...commun, visible: false, oui: true, ouiDefaut: true },
        { __typename: 'MultiSelectListPreference', key: 'langues', title: 'Langues', ...commun, liste: ['fr'], listeDefaut: [], entries: ['Français', 'English'], entryValues: ['fr', 'en'] },
        { __typename: 'EditTextPreference', key: null, title: 'Adresse', ...commun, summary: 'https://a.example', texte: 'https://a.example', texteDefaut: '' },
        { __typename: 'CheckBoxPreference', key: 'nu', title: 'Sans titre', ...commun, summary: 'Explication', oui: false, ouiDefaut: false },
    ] };
    const c = {
        serveur: { nom: 'S' }, erreur: (m, status) => Object.assign(new Error(m), { status }),
        async json(_p, { data: { variables } }) {
            if (!variables.i) return { data: { source: { preferences: etat.prefs } } };
            const { position, ...valeur } = variables.i.change;
            etat.envois.push([etat.prefs[position].title, valeur]);
            // Couper la case « caché » décale tout le monde d'un rang.
            etat.prefs = etat.prefs.filter((p) => p.key !== 'cache');
            return { data: { updateSourcePreference: { preferences: etat.prefs } } };
        },
    };
    return { etat, r: reglages(c, '-42', () => { etat.vidages++; }) };
}

test('chaque sorte de réglage prend la forme d’Inko ; un réglage caché reste caché', async () => {
    const { reglages: l, valeurs } = await serveur().r.lire();
    assert.deepEqual(l.map((x) => [x.cle, x.type, x.aide]), [['x:qualite', 'select', ''], ['x:langues', 'multi', ''], ['x:n3', 'texte', ''], ['x:nu', 'toggle', 'Explication']]);
    assert.deepEqual(valeurs, { 'x:qualite': 'hd', 'x:langues': ['fr'], 'x:n3': 'https://a.example', 'x:nu': false });
    assert.deepEqual(l[0].options[1], { valeur: 'sd', libelle: 'Basse' });
});

test('seuls les réglages changés partent, chacun à sa place du moment', async () => {
    const { etat, r } = serveur();
    await r.ecrire({ 'x:qualite': 'sd', 'x:langues': ['fr'], 'x:nu': true });
    assert.deepEqual(etat.envois, [['Qualité', { listState: 'sd' }], ['Sans titre', { checkBoxState: true }]]);
    assert.equal(etat.vidages, 1);
});

test('une valeur non proposée est refusée avant tout envoi', async () => {
    const { etat, r } = serveur();
    for (const v of [{ 'x:nu': true, 'x:qualite': 'enorme' }, { 'x:langues': ['de'] }, { 'x:nu': 'oui' }]) await assert.rejects(r.ecrire(v), (e) => e.status === 400);
    assert.deepEqual(etat.envois, []);
});
