// INT-09 : les lignes à coller dans Home Assistant.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { loadScripts } = require('../../helpers/dom');

const H = loadScripts(['home-assistant.js']).MHHomeAssistant;

test('l’adresse est celle du réseau, jamais celle de cet ordinateur', () => {
    const ici = { hostname: '127.0.0.1', protocol: 'http:', origin: 'http://127.0.0.1:8088' };
    assert.strictEqual(H.adresse(['http://192.168.1.20:8088/api/opds'], ici), 'http://192.168.1.20:8088/api/me/domotique');
    assert.strictEqual(H.adresse([], ici), 'http://127.0.0.1:8088/api/me/domotique');
    const loin = { hostname: 'inko.exemple.fr', protocol: 'https:', origin: 'https://inko.exemple.fr' };
    assert.strictEqual(H.adresse(['http://192.168.1.20:8088/api/opds'], loin), 'https://inko.exemple.fr/api/me/domotique');
});

test('le jeton n’est que dans le secret, et chaque capteur lit un champ que le serveur envoie', () => {
    const jeton = 'inko_pat_' + 'x'.repeat(32), url = 'http://192.168.1.20:8088/api/me/domotique';
    const yaml = H.capteurs(url);
    assert.strictEqual(H.secret(jeton), `inko_jeton: "Bearer ${jeton}"\n`);
    assert.ok(!(yaml + H.LAMPE).includes('inko_pat_'));
    assert.ok(yaml.includes(url) && yaml.includes('Authorization: !secret inko_jeton'));
    const serveur = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'server', 'controllers', 'compte', 'domotique.js'), 'utf8');
    const champs = [...yaml.matchAll(/value_json\.(\w+)/g)].map((m) => m[1]);
    assert.deepStrictEqual(champs, ['nonLus', 'minutesAujourdhui', 'joursDAffilee', 'enLecture']);
    for (const c of champs) assert.match(serveur, new RegExp(`\\b${c}:`), c);
    // Le nom du capteur donne l'identifiant dont se sert la lampe.
    assert.ok(yaml.includes('name: "Inko en lecture"'));
    assert.strictEqual(H.LAMPE.match(/binary_sensor\.inko_en_lecture/g).length, 2);
    assert.ok(!/\t/.test(yaml + H.LAMPE));
});
