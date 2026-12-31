// ============================================================
// test/unit/mobile/android-config.test.js — MOB-01, MOB-02, MOB-03
// ------------------------------------------------------------
// La page Confidentialité affirme que la configuration réseau d'Android
// « interdit nommément le trafic en clair » vers les domaines contactés en
// mode autonome. Elle en citait quinze ; la configuration en couvrait trois.
// Une promesse écrite qui ne tient pas est pire que pas de promesse : ce
// test les garde alignées.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const RACINE = path.join(__dirname, '..', '..', '..');
const lire = (...p) => fs.readFileSync(path.join(RACINE, ...p), 'utf8');

/** Retire les commentaires XML en découpant sur leurs bornes (pas de
 *  remplacement par motif, qu'un commentaire imbriqué pourrait déjouer). */
function sansCommentaires(xml) {
    let sortie = '', i = 0;
    for (;;) {
        const debut = xml.indexOf('<!--', i);
        if (debut < 0) return sortie + xml.slice(i);
        sortie += xml.slice(i, debut);
        const fin = xml.indexOf('-->', debut + 4);
        if (fin < 0) return sortie;            // commentaire non fermé : le reste est ignoré
        i = fin + 3;
    }
}

function domainesInterditsEnClair() {
    const xml = sansCommentaires(lire('android', 'app', 'src', 'main', 'res', 'xml', 'network_security_config.xml'));
    const bloc = [null, [...xml.matchAll(/<domain-config cleartextTrafficPermitted="false">([\s\S]*?)<\/domain-config>/g)].map((m) => m[1]).join('')];
    return [...bloc[1].matchAll(/<domain[^>]*>([^<]+)<\/domain>/g)].map((m) => m[1].trim());
}

test('MOB-02 : chaque domaine annoncé par la page Confidentialité est couvert', () => {
    const page = lire('web', 'confidentialite.html');
    const section = /Domaines contactés directement<\/strong>([\s\S]*?)<\/li>/.exec(page);
    assert.ok(section, 'la liste des domaines du mode autonome');
    const annonces = [...section[1].matchAll(/<code>([^<]+)<\/code>/g)].map((m) => m[1].trim());
    assert.ok(annonces.length >= 10, 'la liste a été lue');
    const couverts = domainesInterditsEnClair();
    const nus = annonces.filter((h) => !couverts.some((d) => h === d || h.endsWith('.' + d)));
    assert.deepEqual(nus, [], 'annoncés mais non couverts : ' + nus.join(', '));
});

test('MOB-01 : aucune sauvegarde ni transfert d’appareil n’emporte la session', () => {
    const manifeste = lire('android', 'app', 'src', 'main', 'AndroidManifest.xml');
    assert.match(manifeste, /android:allowBackup="false"/);
    assert.match(manifeste, /android:dataExtractionRules="@xml\/data_extraction_rules"/);
    const regles = lire('android', 'app', 'src', 'main', 'res', 'xml', 'data_extraction_rules.xml');
    for (const partie of ['cloud-backup', 'device-transfer']) {
        const bloc = new RegExp('<' + partie + '>([\\s\\S]*?)</' + partie + '>').exec(regles);
        assert.ok(bloc, partie);
        for (const domaine of ['root', 'file', 'database', 'sharedpref']) {
            assert.match(bloc[1], new RegExp('<exclude domain="' + domaine + '" path="\\." />'), partie + ' / ' + domaine);
        }
    }
});

test('MOB-03 : plus de contenu mixte autorisé (la page est servie en http://)', () => {
    const conf = JSON.parse(lire('capacitor.config.json'));
    assert.ok(!(conf.android && conf.android.allowMixedContent), 'allowMixedContent retiré');
});

test('gutenberg.org : l’autorité ajoutée pour Android 8 est celle de Mozilla, et ne vaut que pour ce site (C51)', () => {
    const { X509Certificate } = require('crypto');
    const res = path.join(__dirname, '..', '..', '..', 'android', 'app', 'src', 'main', 'res');
    const c = new X509Certificate(fs.readFileSync(path.join(res, 'raw', 'ssl_com_tls_rsa_2022.pem')));
    assert.ok(require('tls').rootCertificates.some((p) => new X509Certificate(p).fingerprint256 === c.fingerprint256));
    const blocs = fs.readFileSync(path.join(res, 'xml', 'network_security_config.xml'), 'utf8').match(/<(base|domain)-config[\s\S]*?<\/\1-config>/g).filter((b) => b.includes('@raw/'));
    assert.equal(blocs.length, 1);
    assert.deepEqual([...blocs[0].matchAll(/<domain [^>]*>([^<]+)</g)].map((m) => m[1]), ['gutenberg.org']);
});
