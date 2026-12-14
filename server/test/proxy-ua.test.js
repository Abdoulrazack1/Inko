// COV-06 : le proxy d'images s'annonce comme Inko auprès de MangaDex, qui
// renvoie tout UA de navigateur vers son défi anti-robot. Les autres hôtes
// gardent l'UA de navigateur dont dépendent leurs protections anti-hotlink.
'use strict';
process.env.NODE_ENV = 'test';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { _uaPour } = require('../controllers/image.controller');

test('les hôtes d’images MangaDex reçoivent un UA qui identifie le client', () => {
    for (const h of ['uploads.mangadex.org', 'mangadex.org', 'cmdxd98sb0x3yprd.mangadex.network']) {
        assert.match(_uaPour(h), /^Inko\/\d+\.\d+\.\d+ \(\+https:\/\/github\.com\//, h);
    }
});

test('curl reçoit l’UA choisi pour l’hôte', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'controllers', 'image.controller.js'), 'utf8');
    assert.match(src, /args\[args\.indexOf\('-A'\) \+ 1\] = uaPour\(host\);/);
});

test('les autres hôtes gardent l’UA de navigateur', () => {
    for (const h of ['sushiscan.net', 'temp.compsci88.com', 'faux-mangadex.org.exemple', 'mangadex.org.pirate.test']) {
        assert.match(_uaPour(h), /^Mozilla\/5\.0 /, h);
    }
});

test('le contrôle CI des couvertures est branché dans sources-health.yml', () => {
    const wf = fs.readFileSync(path.join(__dirname, '..', '..', '.github', 'workflows', 'sources-health.yml'), 'utf8');
    assert.match(wf, /node scripts\/qualite\/check-couvertures\.js/);
    assert.match(wf, /grep -v '\^\\\['/, 'le filtre des journaux d’extension doit rester une expression valide');
    const script = fs.readFileSync(path.join(__dirname, '..', '..', 'scripts', 'qualite', 'check-couvertures.js'), 'utf8');
    assert.match(script, /COUV_SEUIL_PCT \|\| 5\)/, 'seuil d’alerte à 5 %');
});

// Les livres viennent de wikisource.org, leurs couvertures de wikimedia.org :
// l'hôte était refusé (403), puis un faux navigateur y recevait 429.
test('les couvertures de Wikisource sont permises, et demandées sous notre nom', () => {
    const { hostAllowed } = require('../controllers/image.controller')._internes;
    for (const h of ['upload.wikimedia.org', 'thumb.wikimedia.org']) {
        assert.equal(hostAllowed(h), true, h);
        assert.match(_uaPour(h), /^Inko\//, h);
    }
    assert.equal(hostAllowed('wikimedia.org.pirate.test'), false);
});
