// migrations-retour-arriere.test.js — une version N-1 doit pouvoir tourner
// sur le schéma laissé par la version N.
//
// C'est ce qui rend un retour arrière possible (docs/guides/exploitation.md). Les
// migrations ne s'exécutent qu'en avant : revenir à l'image précédente garde
// la base telle que la nouvelle version l'a laissée. Tant que les migrations
// AJOUTENT (tables, colonnes, index), l'ancien code ignore ce qu'il ne
// connaît pas et tout va bien. Une suppression ou un renommage, en revanche,
// casse l'ancien code au premier SELECT qui nomme la colonne disparue.
//
// Ce test ne les interdit pas : il oblige à les DÉCIDER. Toute opération
// destructive nouvelle le fait échouer, et le message dit comment procéder.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const SOURCE = fs.readFileSync(
    path.join(__dirname, '..', '..', '..', 'server', 'db', 'migrate.js'), 'utf8');

// Commentaires retirés : on juge le code, pas ce qu'il raconte.
const CODE = SOURCE
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .split(/\r?\n/).map(l => l.replace(/(^|[^:])\/\/.*$/, '$1')).join('\n');

const DESTRUCTIF = /\b(?:DROP\s+(?:TABLE|COLUMN|INDEX|CHECK|FOREIGN\s+KEY|PRIMARY\s+KEY|CONSTRAINT)|RENAME\s+(?:TABLE|COLUMN|TO|INDEX)|CHANGE\s+COLUMN|MODIFY|TRUNCATE|DELETE\s+FROM)\b[^'`\n]{0,40}/gi;

// Inventaire au 10 décembre 2026, chacune déjà déployée et examinée :
//   · MODIFY             — modifyIf() : élargit un type, l'ancien code lit
//                          toujours la colonne.
//   · DROP COLUMN rating — la note a migré vers `ratings` des versions plus tôt.
//   · DROP CHECK …       — contrainte retirée, l'ancien code n'en dépend pas.
//   · DELETE FROM sessions — purge de sessions expirées ou révoquées.
//   · DROP TABLE library — supprimée APRÈS vérification de la copie.
//   · DROP COLUMN library.rating — le libellé de la précédente (DAT-11).
//   · DROP TABLE spotify_accounts — seulement si elle est VIDE, et la 2.9.0
//                          publiée ne la lit ni ne l'écrit plus.
const CONNUES = [
    'DROP COLUMN library.rating',
    'DROP TABLE spotify_accounts',
    'MODIFY',
    'DROP COLUMN rating',
    'DROP CONSTRAINT chk_rating_range',
    'DELETE FROM sessions',
    'DROP TABLE library',
];

const normaliser = s => s.replace(/\s+/g, ' ').trim();

test('aucune opération destructive nouvelle dans les migrations', () => {
    const trouvees = [...CODE.matchAll(DESTRUCTIF)].map(m => normaliser(m[0]));
    const nouvelles = trouvees.filter(t => !CONNUES.some(c => t.startsWith(c)));
    assert.deepStrictEqual(nouvelles, [],
        'Migration destructive : la version précédente ne pourrait plus tourner '
        + 'sur ce schéma, et le retour arrière deviendrait impossible.\n'
        + 'Procéder en deux versions (docs/guides/exploitation.md, « Migrations ») : '
        + 'N cesse d\'utiliser la colonne, N+1 la supprime. Puis l\'ajouter à '
        + 'CONNUES dans ce test, avec sa justification.');
});

test('l’inventaire ne garde pas d’entrée morte', () => {
    // Une entrée qui ne correspond plus à rien couvrirait en silence la
    // prochaine opération qui lui ressemble.
    const trouvees = [...CODE.matchAll(DESTRUCTIF)].map(m => normaliser(m[0]));
    for (const c of CONNUES) {
        assert.ok(trouvees.some(t => t.startsWith(c)), `entrée sans objet dans CONNUES : « ${c} »`);
    }
});
