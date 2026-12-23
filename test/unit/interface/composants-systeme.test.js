'use strict';
// DS-12 : la page « Système de style » montre les composants réels. Une classe
// inventée pour elle, ou un bouton qu'elle oublierait, la rendrait fausse.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const WEB = path.join(__dirname, '..', '..', '..', 'web');
const lire = (...p) => fs.readFileSync(path.join(WEB, ...p), 'utf8');
const REGISTRE = lire('assets', 'js', 'systeme-composants.js');
const COMMUNES = ['global', 'blocs', 'coquille', 'eventail'].map((f) => lire('assets', 'css', f + '.css')).join('\n');

const classes = [...new Set([...REGISTRE.matchAll(/class="([a-zA-Z][^"$]*)"/g)].flatMap((m) => m[1].trim().split(/\s+/)))];
const montrees = classes.filter((c) => !c.startsWith('sy-'));

test('chaque classe montrée vient d’une feuille commune', () => {
    assert.ok(montrees.length > 20, `trop peu de classes lues : ${montrees.length}`);
    const absentes = montrees.filter((c) => !new RegExp('\\.' + c + '(?![\\w-])').test(COMMUNES));
    assert.deepEqual(absentes, []);
});

test('chaque classe montrée sert ailleurs dans l’application', () => {
    const js = path.join(WEB, 'assets', 'js');
    const reste = [...fs.readdirSync(js).filter((f) => f.endsWith('.js') && !f.startsWith('systeme')).map((f) => fs.readFileSync(path.join(js, f), 'utf8')),
        ...fs.readdirSync(WEB).filter((f) => f.endsWith('.html') && f !== 'systeme.html').map((f) => lire(f))].join('\n');
    const seules = montrees.filter((c) => !new RegExp('(?<![\\w-])' + c + '(?![\\w-])').test(reste));
    assert.deepEqual(seules, [], 'un composant montré que personne n’emploie');
});

test('chaque degré de bouton de la feuille commune est montré', () => {
    const degres = [...new Set([...COMMUNES.matchAll(/^\.(btn-[a-z]+)/gm)].map((m) => m[1]))].sort();
    assert.deepEqual(degres.filter((d) => !montrees.includes(d)), []);
});

test('les icônes viennent de la table, pas d’une liste recopiée', () => {
    assert.match(REGISTRE, /MH\.nomsIcones\(\)/);
});
