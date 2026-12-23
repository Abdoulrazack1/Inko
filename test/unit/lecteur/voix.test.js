// ============================================================
// voix.test.js — un roman lu à voix haute (FEA-11, ROM-06, ROM-07) : ce qui se
// dit, la voix choisie, la reprise au mot près, et les chapitres qui s'enchaînent
// avec le moteur du navigateur comme avec celui de l'app Android.
// ------------------------------------------------------------
'use strict';

const { test, afterEach } = require('node:test');
const assert = require('node:assert');
const { loadScripts } = require('../../helpers/dom');

const V = [
    { voiceURI: 'fr-a', name: 'Amélie', lang: 'fr-FR' },
    { voiceURI: 'fr-b', name: 'Thomas', lang: 'fr-CA', default: true },
    { voiceURI: 'en-a', name: 'Daniel', lang: 'en-GB' },
    { voiceURI: 'en-b', name: 'Samantha', lang: 'en_US' },
];
// Une page ouverte garde ses minuteries : fermée après chaque essai.
const pages = [];
afterEach(() => { pages.splice(0).forEach((w) => w.close()); });
const tour = () => new Promise((ok) => setTimeout(ok, 5));

/** Une page de roman de trois chapitres, avec l'un ou l'autre moteur. */
function page({ android = null, prefs = {}, chapitres = { c1: ['Un.', 'Deux.'], c2: ['Trois.'], c3: ['Quatre.'] } } = {}) {
    const w = loadScripts([], { html: '<!doctype html><body><button id="b"></button><div id="zone"></div></body>', url: 'http://localhost/lecture.html' });
    pages.push(w);
    const dits = [], toasts = [];
    const synth = { speaking: false, getVoices: () => V, cancel() {}, pause() {}, resume() {}, speak(u) { dits.push(u); } };
    w.eval('window.HTMLElement.prototype.scrollIntoView = function () {}');
    if (android) w.Capacitor = { Plugins: { InkoVoix: android } };
    else {
        Object.defineProperty(w, 'speechSynthesis', { value: synth, configurable: true });
        w.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
    }
    w.Storage = { getPref: (k) => prefs[k], setPref: (k, v) => { prefs[k] = v; } };
    w.MH = { toast: (t) => toasts.push(t), ecouteDeLecture() {}, gesteDeLecture() {} };
    w.eval(require('fs').readFileSync(require('path').join(__dirname, '..', '..', '..', 'web', 'assets', 'js', 'voix.js'), 'utf8'));
    const noms = Object.keys(chapitres), lus = [];
    let ici = noms[0];
    const zone = w.document.getElementById('zone');
    const afficher = (id) => { ici = id; zone.innerHTML = chapitres[id].map((t) => `<p>${t}</p>`).join(''); };
    afficher(ici);
    const voix = w.MHVoix.creer({
        zone: () => zone, bouton: 'b', langue: () => 'fr',
        chapitre: () => ({ id: ici, titre: 'Chapitre ' + ici }), livre: () => ({ titre: 'Le livre', couverture: 'x.png' }),
        apres: async (id) => { const n = noms[noms.indexOf(id) + 1]; return n ? { id: n, titre: 'Chapitre ' + n, textes: chapitres[n] } : null; },
        passerA: async (id) => { afficher(id); return true; },
        lu: () => lus.push(ici),
    });
    return { w, voix, dits, toasts, lus, prefs, ici: () => ici, texte: () => w.document.querySelector('.tts-reading')?.textContent, $: (s) => w.document.querySelector(s) };
}

test('ce qui se lit : chaque morceau une fois, les ornements jamais', () => {
    const { w } = page();
    const d = w.document.createElement('div');
    d.innerHTML = '<h1>Titre</h1><p>Un <em>beau</em> jour.</p><p>* * *</p><ul><li><p>Dans la liste.</p></li></ul><div>Un livre mal <b>découpé</b>.</div><blockquote><p>Cité.</p></blockquote><p> </p>';
    assert.deepStrictEqual([...w.MHVoix.textes(d)], ['Titre', 'Un beau jour.', 'Dans la liste.', 'Un livre mal découpé.', 'Cité.']);
});

test('la voix : la préférée si elle parle la langue, sinon celle de la langue, sinon le français', () => {
    const { choisirVoix, langueCourte } = page().w.MHVoix._;
    assert.strictEqual(langueCourte('en_US'), 'en');
    assert.strictEqual(langueCourte(''), 'fr');
    assert.strictEqual(choisirVoix(V, 'fr', 'fr-a').name, 'Amélie');
    assert.strictEqual(choisirVoix(V, 'en', 'en-b').name, 'Samantha');
    assert.strictEqual(choisirVoix(V, 'fr', 'en-b').name, 'Thomas', 'une voix anglaise retenue ne lit pas un livre français');
    assert.strictEqual(choisirVoix(V, 'fr', 'disparue').name, 'Thomas');
    assert.strictEqual(choisirVoix(V, 'ja', null).name, 'Amélie');
    assert.strictEqual(choisirVoix([], 'fr', null), null);
});

test('les voix d’Android se numérotent, les meilleures d’abord', () => {
    const { nommerVoix } = page().w.MHVoix._;
    const l = nommerVoix([
        { voiceURI: 'fr-fr-x-b', pays: 'France', localService: false, qualite: 400 },
        { voiceURI: 'fr-ca-x-a', pays: 'Canada', localService: true, qualite: 300 },
        { voiceURI: 'fr-fr-x-a', pays: 'France', localService: true, qualite: 300 },
    ]);
    assert.deepStrictEqual([...l.map((v) => v.nom)], ['Voix 1, Canada', 'Voix 2, France', 'Voix 3, France (en ligne)']);
    assert.strictEqual(nommerVoix([{ voiceURI: 'a', pays: 'France', localService: true }])[0].nom, 'Voix 1');
});

test('la reprise : au début du mot, une par chapitre, les trente dernières', () => {
    const { debutDuMot, noterReprise } = page().w.MHVoix._;
    const t = 'Il marchait sous la pluie.';
    assert.deepStrictEqual([0, 5, 3, 12, 999].map((i) => debutDuMot(t, i)), [0, 3, 3, 12, 20]);
    let m = noterReprise({}, 'c1', { idx: 4, position: 120 }, 1);
    m = noterReprise(m, 'c2', { idx: 1, position: 0 }, 2);
    assert.deepStrictEqual({ ...m.c1 }, { idx: 4, position: 120, t: 1 });
    assert.deepStrictEqual(Object.keys(noterReprise(m, 'c1', null, 3)), ['c2'], 'chapitre fini : rien à reprendre');
    let n = {};
    for (let k = 0; k < 40; k++) n = noterReprise(n, 'x' + k, { idx: 0, position: 0 }, k);
    assert.ok(Object.keys(n).length === 30 && 'x39' in n && !('x0' in n));
    assert.strictEqual(Object.keys(noterReprise('corrompu', 'c', null, 0)).length, 0);
});

test('le temps qui reste suit la vitesse et la place', () => {
    const { minutesRestantes } = page().w.MHVoix._, t = ['a'.repeat(900), 'b'.repeat(900)];
    assert.strictEqual(minutesRestantes(t, 0, 0, 1), 2);
    assert.strictEqual(minutesRestantes(t, 1, 0, 2), 0.5);
    assert.strictEqual(minutesRestantes(t, 2, 0, 1), 0);
});

test('navigateur : les chapitres s’enchaînent, la page suit, chacun est lu', async () => {
    const p = page({ prefs: { tts_vitesse: '1.5' } });
    p.voix.toggle();
    await tour();
    assert.strictEqual(p.dits.at(-1).text, 'Un.');
    assert.deepStrictEqual([p.dits.at(-1).rate, p.dits.at(-1).voice.name, p.$('#b').getAttribute('aria-pressed')], [1.5, 'Thomas', 'true']);
    assert.strictEqual(p.$('.voix-ou strong').textContent, 'Chapitre c1');
    p.dits.at(-1).onend();
    assert.strictEqual(p.texte(), 'Deux.');
    p.dits.at(-1).onend();
    await tour();
    assert.deepStrictEqual([p.ici(), p.texte(), p.dits.at(-1).text, p.lus.join()], ['c2', 'Trois.', 'Trois.', 'c1']);
    assert.strictEqual(p.$('.voix-ou strong').textContent, 'Chapitre c2');
    p.dits.at(-1).onend(); await tour();
    p.dits.at(-1).onend(); await tour();
    assert.strictEqual(p.lus.join(), 'c1,c2,c3');
    assert.ok(!p.voix.active() && !p.$('#ttsBar') && p.toasts.includes('Lecture audio terminée'));
});

test('navigateur : pause au mot près, geste d’avant, réglage entendu tout de suite', async () => {
    const p = page({ chapitres: { c1: ['Il marchait sous la pluie depuis le matin, sans parler à personne.', 'Fin.'] } });
    p.voix.toggle(); await tour();
    p.dits.at(-1).onboundary({ charIndex: 12 });
    p.$('[data-tts="jouer"]').click();
    assert.strictEqual(p.$('[data-tts="jouer"]').getAttribute('aria-label'), 'Reprendre');
    assert.deepStrictEqual(JSON.parse(p.w.localStorage.getItem('inko_tts_reprise')).c1.position, 12);
    const annule = p.dits.at(-1);
    p.$('[data-tts="jouer"]').click();
    assert.ok(p.dits.at(-1).text.startsWith('sous la pluie'));
    annule.onend();
    assert.ok(p.texte().startsWith('Il marchait'), 'un énoncé annulé ne fait pas sauter un paragraphe');
    p.$('[data-tts="reglages"]').click(); await tour();
    p.$('[data-vitesse="2"]').click();
    assert.deepStrictEqual([p.dits.at(-1).rate, p.prefs.tts_vitesse], [2, '2']);
    p.$('[data-hauteur="1.2"]').click();
    assert.deepStrictEqual([p.dits.at(-1).pitch, { ...p.prefs.tts_hauteur }], [1.2, { fr: 1.2 }]);
    p.$('#voixNom').value = 'fr-a';
    p.$('#voixNom').dispatchEvent(new p.w.Event('change'));
    assert.deepStrictEqual([p.dits.at(-1).voice.name, { ...p.prefs.tts_voix }], ['Amélie', { fr: 'fr-a' }]);
    p.$('[data-tts="apres"]').click();
    assert.strictEqual(p.texte(), 'Fin.');
    p.$('[data-tts="avant"]').click();
    assert.ok(p.texte().startsWith('Il marchait'));
    p.voix.stop();
    assert.ok(!p.$('#ttsBar') && !p.$('.tts-reading'));
});

test('navigateur : « Fin du chapitre » s’arrête au seuil du suivant ; un moteur muet ne défile pas', async () => {
    const p = page();
    p.voix.toggle(); await tour();
    p.$('[data-tts="reglages"]').click();
    p.$('[data-arret="-1"]').click();
    assert.strictEqual(p.$('.voix-ou small').textContent, 'Arrêt à la fin du chapitre');
    p.dits.at(-1).onend(); p.dits.at(-1).onend(); await tour();
    const n = p.dits.length;
    assert.deepStrictEqual([p.ici(), p.$('[data-tts="jouer"]').getAttribute('aria-label'), n], ['c2', 'Reprendre', 2]);

    const q = page({ chapitres: { c1: Array.from({ length: 50 }, (_, i) => 'Phrase ' + i) } });
    q.voix.toggle(); await tour();
    for (let i = 0; i < 10; i++) q.dits.at(-1).onerror();
    assert.strictEqual(q.dits.length, 3);
    assert.ok(q.toasts.includes('La voix de cet appareil ne répond pas'));
});

/** Le service Android, tel que la page le voit. */
function service(etat = { etat: 'arret', chapitre: '', t: 0 }) {
    const appels = [];
    let parler = () => {};
    const noter = (nom, r) => async (o) => { appels.push([nom, o]); return r; };
    return {
        appels, dire: (e) => parler({ raison: '', position: 0, ...e }), des: (nom) => appels.filter(([n]) => n === nom).map(([, o]) => o),
        greffon: { addListener: (_, f) => { parler = f; }, lire: noter('lire'), ajouter: noter('ajouter'), commande: noter('commande'), regler: noter('regler'), minuter: noter('minuter'), voix: noter('voix', { voix: [] }), etat: noter('etat', etat), installer: noter('installer') },
    };
}

test('Android : deux chapitres d’avance, la page rattrape la voix, écran éteint compris', async () => {
    const s = service(), p = page({ android: s.greffon, prefs: { tts_vitesse: '1.25', tts_voix: { fr: 'fr-x' } } });
    p.voix.toggle(); await tour();
    const [l] = s.des('lire');
    assert.deepStrictEqual([l.id, l.titre, l.livre, [...l.textes], l.vitesse, l.hauteur, l.voix, l.langue], ['c1', 'Chapitre c1', 'Le livre', ['Un.', 'Deux.'], 125, 100, 'fr-x', 'fr']);
    assert.deepStrictEqual([...s.des('ajouter').map((c) => c.id)], ['c2', 'c3'], 'les deux suivants sont déjà chez la voix');
    s.dire({ etat: 'joue', chapitre: 'c1', idx: 1 });
    s.dire({ etat: 'joue', chapitre: 'c2', idx: 0 }); await tour();
    assert.deepStrictEqual([p.ici(), p.texte(), p.lus.join()], ['c2', 'Trois.', 'c1']);
    assert.strictEqual(s.des('ajouter').at(-1).id, undefined, 'il n’y a plus rien après');
    p.$('[data-tts="jouer"]').click();
    assert.strictEqual(s.des('commande').at(-1).nom, 'pause');
    s.dire({ etat: 'arret', chapitre: 'c2', idx: 0, position: 3 });
    assert.ok(!p.voix.active());
    assert.strictEqual(JSON.parse(p.w.localStorage.getItem('inko_tts_reprise')).c2.position, 3);
});

test('Android : une page qui part arrête la voix ; ce qu’elle a lu sans la page est retrouvé', async () => {
    const s = service({ etat: 'arret', chapitre: 'c1', idx: 1, position: 2, t: 99 }), p = page({ android: s.greffon });
    await p.voix.pret();
    assert.deepStrictEqual(JSON.parse(p.w.localStorage.getItem('inko_tts_reprise')).c1, { idx: 1, position: 2, t: 99 });
    p.voix.toggle(); await tour();
    assert.deepStrictEqual([s.des('lire')[0].idx, s.des('lire')[0].position], [1, 2]);
    p.w.dispatchEvent(new p.w.Event('pagehide'));
    assert.strictEqual(s.des('commande').at(-1).nom, 'arreter');
});

test('Android : ni titre ni couverture sur l’écran verrouillé pour une lecture discrète', async () => {
    const s = service(), p = page({ android: s.greffon });
    const discret = p.w.MHVoix.creer({ zone: () => p.w.document.getElementById('zone'), bouton: 'b', langue: () => 'fr', chapitre: () => ({ id: 'c1', titre: 'Secret' }), livre: () => ({ titre: 'Secret', discret: true }), apres: async () => ({ id: 'c2', titre: 'Secret', textes: ['x'] }), passerA: async () => true });
    discret.toggle(); await tour();
    assert.ok(!JSON.stringify(s.appels).includes('Secret'));
});
