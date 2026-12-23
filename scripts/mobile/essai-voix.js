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
// Trois chapitres en anglais (la langue de l'émulateur) : le premier laisse le
// temps d'éteindre l'écran, le deuxième est court, le troisième dure assez pour
// qu'on y presse « pause » puis « lecture », comme depuis un casque.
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
function demanderVoix() {
    window.Capacitor.Plugins.InkoVoix.voix({ langue: 'en' }).then((r) => { window.__voixDispo = { nombre: r.voix.length }; }, (e) => { window.__voixDispo = { nombre: 0, erreur: String(e && e.message) }; });
    return true;
}
function voix() { return window.__voixDispo ? Object.assign({ web: 'speechSynthesis' in window }, window.__voixDispo) : null; }
function lancer() {
    const phrase = 'The wind rose over the plain, and the old mill turned slowly above the fields.';
    const textes = [6, 1, 40].map((n, i) => { const t = ['Chapter ' + (i + 1) + '.']; while (t.length <= n) t.push(phrase); return t; });
    const zone = document.createElement('div');
    document.body.prepend(zone);
    const j = window.__voix = { ici: 0, lus: [], etats: [] };
    const montrer = (i) => { j.ici = i; zone.innerHTML = textes[i].map((t) => '<p>' + t + '</p>').join(''); };
    montrer(0);
    window.Capacitor.Plugins.InkoVoix.addListener('voix', (e) => {
        j.dernier = e;
        j.etats.push(e.etat + (e.raison ? ':' + e.raison : ''));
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
function lire() { const j = window.__voix; return { ici: j.ici + 1, lus: j.lus, etats: j.etats.slice(-6), dernier: j.dernier, active: j.voix.active(), cache: document.hidden }; }
function arreter() { window.__voix.voix.stop(); return true; }

const eteint = () => !/mWakefulness=Awake/.test(essayer('shell', 'dumpsys', 'power'));
const service = () => /VoixService/.test(essayer('shell', 'dumpsys', 'activity', 'services', PAQUET));

// `input keyevent` donne la touche à la fenêtre affichée, et écran éteint il
// n'y en a plus. Ceci passe par où passe un vrai casque ; Android 15 n'a plus
// la commande `media`, seulement le service qu'elle appelait.
const casque = (touche) => essayer('shell', `media dispatch ${touche} 2>/dev/null || cmd media_session dispatch ${touche}`);

async function essai() {
    const c = await ouvrir('/lecture.html', pret);
    try {
        await c.evaluer(demanderVoix);
        const v = await jusqua(() => c.evaluer(voix), 'les voix de ce téléphone', 20000);
        console.log(`${v.nombre} voix anglaise(s)${v.erreur ? ` (${v.erreur})` : ''} ; synthèse vocale dans la page : ${v.web ? 'oui' : 'non'}`);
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
        const noir = await c.evaluer(lire);
        if (noir.ici === 3) throw new Error('l’écran s’est éteint trop tard pour en juger : ' + JSON.stringify(noir));
        const loin = await jusqua(async () => { const e = await c.evaluer(lire); return e.dernier.chapitre === 'c2' && e.dernier.idx > 0 ? e : null; }, 'le troisième chapitre, écran éteint', 120000);
        if (!eteint()) throw new Error('l’écran s’est rallumé');
        if (loin.ici !== 3) throw new Error('la page n’a pas suivi la voix : ' + JSON.stringify(loin));
        if (loin.lus.join() !== '1,2') throw new Error('chapitres marqués lus : ' + loin.lus.join());
        console.log('✔ écran éteint, les chapitres s’enchaînent et la page suit');

        casque('pause');
        await jusqua(async () => (await c.evaluer(lire)).dernier.etat === 'pause', '« pause » depuis le casque', 15000);
        essayer('shell', 'input', 'keyevent', 'KEYCODE_WAKEUP');
        await dormir(2000);
        capturer('voix-verrouille');
        casque('play');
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
