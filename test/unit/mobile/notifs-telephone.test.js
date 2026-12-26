// MAJ-04 : les notifications du téléphone se règlent, se coupent, et attendent le Wi-Fi si on le veut.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts } = require('../../helpers/dom');

const HTML = `<!doctype html><body><div id="rowNotifsMobiles" hidden><p id="notifsMobilesEtat">Être prévenu.</p><input type="checkbox" id="chkNotifsMobiles"></div>
<div id="rowNotifsWifi" hidden><input type="checkbox" id="chkNotifsWifi"></div></body>`;
const tour = () => new Promise((r) => { setTimeout(r, 5); });

async function monter(natif, { push = false, hub = 'http://192.168.1.20:8088' } = {}) {
    const appels = [], toasts = [];
    const { window: w } = loadScripts([], { html: HTML, url: 'http://localhost/parametres.html' });
    if (push) w.localStorage.setItem('inko_notifs_telephone', 'push');
    w.INKO_HUB = hub;
    w.MH = { toast: (t) => toasts.push(t) };
    w.INKO_NATIF = Object.fromEntries(Object.entries(natif).map(([k, f]) => [k, async (...a) => { appels.push([k, ...a]); return f(...a); }]));
    w.eval(require('fs').readFileSync(require('path').join(__dirname, '../../../web/assets/js/notifs-telephone.js'), 'utf8'));
    await tour();
    const $ = (id) => w.document.getElementById(id);
    return { w, $, appels, toasts, noms: () => appels.map((a) => a[0]), cliquer: async (id) => { $(id).click(); await tour(); } };
}
const VEILLE = { demanderNotifications: () => ({ ok: false, raison: 'Google n’a pas délivré de jeton' }), etatVeille: () => ({ configure: false }) };

test('sans Firebase, le téléphone vérifie lui-même, et le Wi-Fi seul se règle', async () => {
    const p = await monter({ ...VEILLE, activerVeille: (o) => ({ ok: true, intervalleMinutes: 15, wifi: !!o?.wifi }) });
    assert.equal(p.$('rowNotifsMobiles').hidden, false);
    assert.equal(p.$('chkNotifsMobiles').checked, false);
    assert.equal(p.$('rowNotifsWifi').hidden, true, 'rien à régler tant que rien ne tourne');
    await p.cliquer('chkNotifsMobiles');
    assert.match(p.$('notifsMobilesEtat').textContent, /toutes les 15 minutes/);
    assert.equal(p.$('rowNotifsWifi').hidden, false);
    await p.cliquer('chkNotifsWifi');
    assert.deepEqual(JSON.parse(JSON.stringify(p.appels.at(-1))), ['activerVeille', { wifi: true }]);
    assert.match(p.$('notifsMobilesEtat').textContent, /^En Wi-Fi/);
});

test('l’état se retrouve à la réouverture, et se coupe', async () => {
    const p = await monter({ ...VEILLE, etatVeille: () => ({ configure: true, wifi: true }), arreterVeille: () => true });
    assert.equal(p.$('chkNotifsMobiles').checked, true);
    assert.equal(p.$('chkNotifsWifi').checked, true);
    await p.cliquer('chkNotifsMobiles');
    assert.ok(p.noms().includes('arreterVeille'));
    assert.equal(p.$('rowNotifsWifi').hidden, true);
    assert.equal(p.$('notifsMobilesEtat').textContent, 'Être prévenu.');
});

test('avec Firebase, rien ne tourne sur le téléphone : pas de réglage Wi-Fi', async () => {
    const p = await monter({ ...VEILLE, demanderNotifications: () => ({ ok: true }), arreterNotifications: () => true });
    await p.cliquer('chkNotifsMobiles');
    assert.equal(p.$('rowNotifsWifi').hidden, true);
    assert.equal(p.w.localStorage.getItem('inko_notifs_telephone'), 'push');
    await p.cliquer('chkNotifsMobiles');
    assert.ok(p.noms().includes('arreterNotifications'));
    assert.equal(p.w.localStorage.getItem('inko_notifs_telephone'), null);
});

test('une autorisation refusée ne lance pas la veille, et dit ce que cela change', async () => {
    const p = await monter({ ...VEILLE, demanderNotifications: () => ({ ok: false, raison: 'refusée', consequence: 'tu ne seras pas prévenu.' }), activerVeille: () => ({ ok: true }) });
    await p.cliquer('chkNotifsMobiles');
    assert.ok(!p.noms().includes('activerVeille'));
    assert.equal(p.$('chkNotifsMobiles').checked, false);
    assert.equal(p.$('notifsMobilesEtat').textContent, 'Tu ne seras pas prévenu.');
});

test('sans PC, le téléphone cherche lui-même ; un PC relié ensuite prend la suite', async () => {
    const seule = { ...VEILLE, demanderNotifications: () => ({ ok: false, raison: 'sans PC' }), activerVeille: (o) => ({ ok: true, transport: 'seule', wifi: !!o?.wifi }), arreterVeille: () => true };
    const p = await monter(seule, { hub: '' });
    await p.cliquer('chkNotifsMobiles');
    assert.match(p.$('notifsMobilesEtat').textContent, /cherche lui-même dans tes sources.*même quand Inko est fermé/);
    await p.cliquer('chkNotifsWifi');
    assert.match(p.$('notifsMobilesEtat').textContent, /^En Wi-Fi, ce téléphone cherche/);
    const apres = await monter({ ...seule, etatVeille: () => ({ configure: false, seule: true, wifi: true }), activerVeille: () => ({ ok: true, intervalleMinutes: 15, wifi: true }) });
    assert.deepEqual(apres.noms(), ['etatVeille', 'arreterVeille', 'demanderNotifications', 'activerVeille']);
    assert.match(apres.$('notifsMobilesEtat').textContent, /auprès du hub/);
});

test('un échec se voit, et l’interrupteur dit la vérité', async () => {
    let ok = true;
    const p = await monter({ ...VEILLE, etatVeille: () => ({ configure: true, wifi: false }), activerVeille: () => ({ ok }), arreterVeille: () => false });
    ok = false;
    await p.cliquer('chkNotifsWifi');
    assert.equal(p.$('chkNotifsWifi').checked, false);
    await p.cliquer('chkNotifsMobiles');
    assert.equal(p.$('chkNotifsMobiles').checked, true);
    assert.equal(p.toasts.length, 2);
});

test('Android attend un réseau non limité, et change la condition sans perdre la période', () => {
    const java = require('fs').readFileSync(require('path').join(__dirname, '../../../android/app/src/main/java/app/inko/mobile/VeillePlugin.java'), 'utf8');
    assert.match(java, /wifi \? NetworkType\.UNMETERED : NetworkType\.CONNECTED/);
    assert.match(java, /wifi == avant \? ExistingPeriodicWorkPolicy\.KEEP : ExistingPeriodicWorkPolicy\.UPDATE/);
});
