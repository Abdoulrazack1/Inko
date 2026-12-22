// EXT-10 : chaque source lit-elle encore les réponses qu'on lui a figées ?
// Aucun réseau : le harnais rejoue test/fixtures/extensions/<id>.json.gz.
// Rouge ici = le CODE ne lit plus ce qu'il lisait. Rouge seulement dans
// sources-health.yml (en direct) = c'est le SITE qui a changé ou qui est tombé.
//
// Réenregistrer une source (après un changement volontaire de l'extension),
// depuis une connexion domestique :
//     node scripts/extensions/contrats/enregistrer.js <id>
'use strict';
process.env.NODE_ENV = 'test';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const H = require('../../scripts/extensions/contrats/harnais');

// Une source sans fixture doit dire pourquoi. Une source NOUVELLE sans
// fixture ni raison fait échouer ce test : elle doit naître avec son filet.
const SANS_FIXTURE = {
    gutenberg: 'Project Gutenberg en maintenance (503) le 4 décembre 2026 : à enregistrer à son retour',
    'gutenberg-fr': 'même site que gutenberg, en maintenance le 4 décembre 2026',
    'wikisource-en': 'écrite sans accès au site le 22 décembre 2026 : à enregistrer depuis une connexion domestique',
    'gallica': 'écrite sans accès au site le 22 décembre 2026 : à enregistrer depuis une connexion domestique',
    'internet-archive': 'écrite sans accès au site le 22 décembre 2026 : à enregistrer depuis une connexion domestique',
    novelbin: 'page de vérification anti-robot : ne s’enregistre pas sans la contourner',
    royalroad: 'refuse l’accès automatisé (HTTP 403)',
};

const extensions = fs.readdirSync(H.DOSSIER_EXT, { withFileTypes: true })
    .filter(d => d.isDirectory() && fs.existsSync(path.join(H.DOSSIER_EXT, d.name, 'index.js')))
    .map(d => d.name);
const avecFixture = extensions.filter(id => fs.existsSync(H.cheminFixture(id)));

test('chaque source a sa fixture, ou une raison écrite de ne pas en avoir', () => {
    for (const id of extensions) {
        assert.ok(fs.existsSync(H.cheminFixture(id)) || SANS_FIXTURE[id],
            `${id} : aucune fixture — node scripts/extensions/contrats/enregistrer.js ${id}`);
    }
    assert.ok(avecFixture.length >= 5, 'au moins les cinq sources enregistrées le 4 décembre');
});

for (const id of avecFixture) {
    test(`${id} : le scénario rejoué hors ligne rend ce qu'il rendait`, async () => {
        const f = H.lireFixture(id);
        const rejeu = H.installer('rejouer', f.requetes, { fichiersTemp: f.fichiersTemp || {} });
        const avant = { log: console.log, warn: console.warn };
        console.log = () => {}; console.warn = () => {};
        let resume;
        try { resume = await H.scenario(H.charger(id)); }
        finally { rejeu.desinstaller(); console.log = avant.log; console.warn = avant.warn; }
        assert.deepStrictEqual(rejeu.manquantes, [],
            'le code demande une adresse qui n’a pas été figée : il a changé sa façon d’interroger le site');
        assert.deepStrictEqual(resume, f.resume);
    });

    test(`${id} : le contrat minimal d'une source est tenu`, () => {
        const r = H.lireFixture(id).resume;
        assert.ok(r.populaires.n >= 1 && r.populaires.n <= 5, 'populaires : entre 1 et la limite demandée');
        for (const [oid, titre] of r.populaires.premiers) assert.ok(oid && String(titre || '').trim(), 'chaque œuvre a un identifiant et un titre');
        assert.ok(r.fiche && String(r.fiche.titre || '').trim(), 'la fiche a un titre');
        assert.ok(r.chapitres.n >= 1, 'au moins un chapitre');
        for (const [cid] of r.chapitres.premiers) assert.ok(cid, 'chaque chapitre a un identifiant');
        if (r.pages) {
            assert.ok(r.pages.n >= 1, 'au moins une page');
            assert.match(String(r.pages.premiere), /^https?:\/\//, 'les pages sont des adresses');
        }
        if (r.texte) assert.ok(r.texte.longueur > 200, 'le texte du chapitre n’est pas vide');
        if (r.recherche) assert.ok(r.recherche.n >= 1, 'la recherche par le titre trouve quelque chose');
    });
}
