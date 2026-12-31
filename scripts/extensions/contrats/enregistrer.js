#!/usr/bin/env node
// ============================================================
// Enregistre la fixture d'une ou plusieurs sources (EXT-10).
//
//   node scripts/extensions/contrats/enregistrer.js weebcentral mangadex
//
// Joue le scénario contre le VRAI site, puis le rejoue aussitôt hors ligne
// pour vérifier que la fixture se suffit : une requête dépendant de l'heure
// ou du hasard ferait échouer le rejeu ici, et non plus tard en CI.
// À relancer quand une source change volontairement (nouvelle version de
// l'extension), depuis une connexion domestique : plusieurs sites refusent
// les adresses de centres de données.
// ============================================================
'use strict';
const H = require('./harnais');

async function enregistrer(id) {
    const enr = H.installer('enregistrer');
    let resume, fichiersTemp = {};
    try { resume = await H.scenario(H.charger(id)); fichiersTemp = enr.lireFichiersTemp(); }
    finally { enr.desinstaller(); }
    if (!resume.populaires || !resume.populaires.n) throw new Error('aucune œuvre populaire : rien à figer (site bloqué ou cassé ?)');

    // Le rejeu doit retrouver exactement le même résumé, sans réseau.
    // Les caches que l'extension s'est écrits (l'index adulte de SushiScan :
    // une quarantaine de pages de genres) sont figés tels quels, et seules
    // les réponses que le rejeu consomme vraiment sont gardées.
    const rej = H.installer('rejouer', enr.requetes, { fichiersTemp });
    let resumeRejoue;
    try { resumeRejoue = await H.scenario(H.charger(id)); }
    finally { rej.desinstaller(); }
    if (rej.manquantes.length) throw new Error('rejeu incomplet, requêtes non figées : ' + rej.manquantes.slice(0, 3).join(' | '));
    if (JSON.stringify(resumeRejoue) !== JSON.stringify(resume)) throw new Error('le rejeu ne rend pas le même résumé');

    const version = require(H.DOSSIER_EXT + '/' + id + '/index.js').version || null;
    const requetes = Object.fromEntries(Object.entries(enr.requetes).filter(([k]) => rej.consommees.has(k)));
    // Une extension peut taire un refus (une couverture en moins) : figé, il deviendrait la norme.
    const refus = Object.entries(requetes).filter(([, r]) => r.statut === 429 || r.statut >= 500);
    if (refus.length) throw new Error(`le site a refusé ${refus.length} demande(s) (HTTP ${refus[0][1].statut}) : attends quelques minutes, puis recommence`);
    H.ecrireFixture(id, { id, version, enregistreLe: new Date().toISOString().slice(0, 10), resume, fichiersTemp, requetes });
    const taille = require('fs').statSync(H.cheminFixture(id)).size;
    console.log(`✔ ${id.padEnd(13)} ${Object.keys(requetes).length} réponse(s) figée(s), ${Math.round(taille / 1024)} Ko — ${JSON.stringify(resume)}`);
}

(async () => {
    const ids = process.argv.slice(2);
    if (!ids.length) { console.error('Usage : enregistrer.js <id> [<id>…]'); process.exit(2); }
    let echecs = 0;
    for (const id of ids) {
        try { await enregistrer(id); }
        catch (e) { echecs++; console.log(`✖ ${id.padEnd(13)} ${String(e.message || e).slice(0, 200)}`); }
    }
    process.exit(echecs ? 1 : 0);
})();
