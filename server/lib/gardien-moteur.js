// lib/gardien-moteur.js — le moteur ne survit pas à Inko (SRC-13)
// ------------------------------------------------------------
// Sous Windows, quitter Inko tue Node sans exécuter une ligne de plus : un
// programme lancé par lui resterait en mémoire. Ce petit processus se tient
// donc entre les deux. Le canal ouvert avec Inko se ferme avec lui, de quelque
// façon qu'il s'arrête ; le gardien arrête alors le moteur.
//
// Lancé par moteur-mihon.js : node gardien-moteur.js <java> <arguments…>
'use strict';
const { spawn } = require('child_process');

const [commande, ...args] = process.argv.slice(2);
const moteur = spawn(commande, args, { stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true });
const DELAI_ARRET = 8000;
let fini = false;

function arreter() {
    if (fini) return;
    fini = true;
    moteur.kill();
    setTimeout(() => moteur.kill('SIGKILL'), DELAI_ARRET).unref();
}
moteur.on('error', (e) => { console.error(`[moteur] lancement impossible : ${e.message}`); process.exit(127); });
moteur.on('exit', (code) => process.exit(code === null ? 1 : code));
process.on('disconnect', arreter);
process.on('message', (m) => { if (m === 'arret') arreter(); });
for (const s of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(s, arreter);
