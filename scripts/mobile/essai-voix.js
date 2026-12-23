#!/usr/bin/env node
// ============================================================
// essai-voix.js — la voix lit-elle vraiment, écran éteint ? (ROM-07)
// ------------------------------------------------------------
//   node scripts/mobile/essai-voix.js [dossier]   (émulateur démarré, APK de debug)
//   [dossier] : où vont les captures ; à défaut, un dossier temporaire neuf.
//
// Ce que le poste ne peut pas dire : qu'un moteur vocal répond, qu'Android
// laisse parler une application dont l'écran est éteint, que les chapitres
// s'enchaînent là, et que les boutons d'un casque arrivent jusqu'à nous.
//
// Trois chapitres très courts, en anglais (la langue de l'émulateur). On lance
// la voix depuis la page, on éteint l'écran, et on la regarde passer au
// troisième. Puis « pause » et « lecture », comme depuis un casque.
// ============================================================
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { PAQUET, adb, essayer, dormir, jusqua, ouvrir, lireEcran, capturerDans } = require('./emulateur-gestes');

const CAPTURES = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'inko-voix-'));
const capturer = capturerDans(CAPTURES);

// ── Dans la page. Syntaxe de 2017. ──────────────────────────
function pret() { return !!(window.MHVoix && window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.InkoVoix && window.Capacitor.Plugins.InkoVoix.lire); }
function voix() {
    return window.Capacitor.Plugins.InkoVoix.voix({ langue: 'en' }).then((r) => ({ nombre: r.voix.length, web: 'speechSynthesis' in window }));
}
function lancer() {
    const textes = [1, 2, 3].map((n) => ['Chapter ' + n + '.', 'The wind rose over the plain, and the old mill turned slowly above the fields.', 'Nobody spoke for a long while. Then the door opened.']);
    const zone = document.createElement('div');
    document.body.prepend(zone);
    const j = window.__voix = { ici: 0, lus: [], etats: [], caches: [] };
    const montrer = (i) => { j.ici = i; zone.innerHTML = textes[i].map((t) => '<p>' + t + '</p>').join(''); };
    montrer(0);
    window.Capacitor.Plugins.InkoVoix.addListener('voix', (e) => {
        j.dernier = e;
        j.etats.push(e.etat + (e.raison ? ':' + e.raison : ''));
        if (document.hidden) j.caches.push(e.chapitre + '/' + e.idx);
    });
    j.voix = window.MHVoix.creer({
        zone: () => zone, bouton: 'absent', langue: () => 'en',
        chapitre: () => ({ id: 'c' + j.ici, titre: 'Mill, chapter ' + (j.ici + 1) }),
        livre: () => ({ titre: 'The old mill' }),
        apres: (id) => { const i = Number(id.slice(1)) + 1; return Promise.resolve(textes[i] ? { id: 'c' + i, titre: 'Mill, chapter ' + (i + 1), textes: textes[i] } : null); },
        passerA: (id) => { montrer(Number(id.slice(1))); return Promise.resolve(true); },
        lu: () => { j.lus.push(j.ici + 1); },
    });
    j.voix.toggle();
    return true;
}
function lire() { const j = window.__voix; return { ici: j.ici + 1, lus: j.lus, etats: j.etats.slice(-6), caches: j.caches, dernier: j.dernier, active: j.voix.active(), cache: document.hidden }; }
function arreter() { window.__voix.voix.stop(); return true; }

const eteint = () => !/mWakefulness=Awake/.test(essayer('shell', 'dumpsys', 'power'));
const service = () => /VoixService/.test(essayer('shell', 'dumpsys', 'activity', 'services', PAQUET));

async function essai() {
    const c = await ouvrir('/lecture.html', pret);
    try {
        const v = await c.evaluer(voix);
        console.log(`moteur vocal : ${essayer('shell', 'settings', 'get', 'secure', 'tts_default_synth').trim() || '?'}, ${v.nombre} voix anglaise(s) ; synthèse vocale dans la page : ${v.web ? 'oui' : 'non'}`);
        await c.evaluer(lancer);
        const d = await jusqua(async () => { const e = await c.evaluer(lire); return e.dernier && (e.dernier.idx > 0 || e.dernier.etat === 'arret') ? e : null; }, 'la voix commence', 40000);
        if (d.dernier.etat === 'arret') {
            // Pas de moteur sur cette image : au moins, la page le dit et rien ne reste.
            if (!/moteur|langue/.test(d.etats.join()) || v.nombre) throw new Error('la voix s’est arrêtée sans raison : ' + JSON.stringify(d));
            console.log('::warning::aucun moteur vocal utilisable sur cette image Android : l’essai s’arrête là');
            return;
        }
        console.log('✔ la voix lit le premier chapitre');

        essayer('shell', 'cmd', 'statusbar', 'expand-notifications');
        await dormir(1500);
        const montre = lireEcran();
        capturer('voix-notification');
        essayer('shell', 'cmd', 'statusbar', 'collapse');
        if (!/Mill, chapter/.test(montre)) throw new Error('la commande n’est pas dans les notifications : ' + montre);
        console.log('✔ la notification montre le chapitre et ses commandes');

        essayer('shell', 'input', 'keyevent', 'KEYCODE_SLEEP');
        await jusqua(eteint, 'l’écran s’éteint', 15000);
        const loin = await jusqua(async () => { const e = await c.evaluer(lire); return e.ici === 3 ? e : null; }, 'le troisième chapitre, écran éteint', 90000);
        if (!eteint()) throw new Error('l’écran s’est rallumé');
        if (!loin.caches.some((x) => x.startsWith('c2'))) throw new Error('le troisième chapitre n’a pas été dit écran éteint : ' + JSON.stringify(loin));
        if (loin.lus.join() !== '1,2') throw new Error('chapitres marqués lus : ' + loin.lus.join());
        console.log('✔ écran éteint, les chapitres s’enchaînent et la page suit');

        essayer('shell', 'input', 'keyevent', 'KEYCODE_MEDIA_PAUSE');
        await jusqua(async () => (await c.evaluer(lire)).dernier.etat === 'pause', '« pause » depuis le casque', 15000);
        essayer('shell', 'input', 'keyevent', 'KEYCODE_WAKEUP');
        await dormir(2000);
        capturer('voix-verrouille');
        essayer('shell', 'input', 'keyevent', 'KEYCODE_MEDIA_PLAY');
        await jusqua(async () => { const e = await c.evaluer(lire); return e.dernier.etat === 'joue' || !e.active; }, '« lecture » depuis le casque', 15000);
        console.log('✔ les boutons du casque arrivent, écran éteint compris');

        await c.evaluer(arreter);
        await jusqua(() => !service(), 'le service s’arrête avec la voix', 15000);
        console.log('✔ la voix arrêtée ne laisse rien tourner');
    } catch (e) {
        capturer('voix-echec');
        try { console.error('  la page : ' + JSON.stringify(await c.evaluer(lire))); } catch (x) { /* la page ne répond plus */ }
        throw e;
    } finally {
        essayer('shell', 'input', 'keyevent', 'KEYCODE_WAKEUP');
        essayer('shell', 'input', 'keyevent', 'KEYCODE_MENU');
        c.fermer();
    }
}

essai().then(() => process.exit(0)).catch((e) => {
    console.error('::error::Voix : ' + e.message);
    console.error(essayer('shell', 'dumpsys', 'media_session').split('\n').slice(0, 60).join('\n'));
    console.error(adb('logcat', '-d', '-t', '800').split('\n').filter((l) => /Inko|TextToSpeech|TTS|AndroidRuntime|ForegroundService/.test(l)).slice(-40).join('\n'));
    process.exit(1);
});
