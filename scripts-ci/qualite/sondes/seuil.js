#!/usr/bin/env node
// ============================================================
// sondes/seuil.js — l'audit qui se rejoue chaque nuit (CI-07)
// ------------------------------------------------------------
// Un audit qui n'est pas rejoué se périme en un mois. Ce script lance les
// sondes STATIQUES (aucun serveur, aucune base, aucun navigateur : celles
// que DYNAMIQUES n'énumère pas), compte les trouvailles « critique » et
// « haute », et les compare à la référence de docs/audit/baseline.json.
//
//   node scripts-ci/qualite/sondes/seuil.js                 # échoue si le compte a monté
//   node scripts-ci/qualite/sondes/seuil.js --maj-baseline  # enregistre le compte actuel
//
// Il écrit aussi docs/audit/seuil-dernier.json (trouvailles et compte),
// publié comme artefact par le workflow nocturne.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');
const { SONDES, DYNAMIQUES, executerSondes } = require('./lancer');

const RACINE = path.join(__dirname, '..', '..', '..');
const BASELINE = path.join(RACINE, 'docs', 'audit', 'baseline.json');
const SORTIE = path.join(RACINE, 'docs', 'audit', 'seuil-dernier.json');
const GRAVES = ['critique', 'haute'];

(async () => {
    const noms = SONDES.filter((n) => !DYNAMIQUES.has(n));
    const r = await executerSondes(noms, { silencieux: true });
    const compte = Object.fromEntries(GRAVES.map((g) => [g, r.trouvailles.filter((t) => t.gravite === g).length]));
    const graves = r.trouvailles.filter((t) => GRAVES.includes(t.gravite))
        .map((t) => ({ gravite: t.gravite, id: t.id, sonde: t.sonde, titre: t.titre, fichier: t.fichier || null }));
    fs.writeFileSync(SORTIE, JSON.stringify({ date: r.date, sondes: noms, compte, graves }, null, 1) + '\n');

    if (process.argv.includes('--maj-baseline')) {
        fs.writeFileSync(BASELINE, JSON.stringify({ date: r.date, sondes: noms.length, compte }, null, 1) + '\n');
        console.log(`Référence enregistrée : ${JSON.stringify(compte)} (${noms.length} sondes statiques).`);
        return;
    }
    const ref = fs.existsSync(BASELINE) ? JSON.parse(fs.readFileSync(BASELINE, 'utf8')).compte : null;
    console.log(`Sondes statiques : ${noms.length} · critique ${compte.critique} · haute ${compte.haute}`
        + (ref ? ` (référence : critique ${ref.critique} · haute ${ref.haute})` : ' (aucune référence)'));
    for (const g of graves) console.log(`  ${g.gravite.padEnd(8)} ${g.id.padEnd(28)} ${g.titre}`);
    if (!ref) return;
    const monte = GRAVES.filter((g) => compte[g] > ref[g]);
    if (monte.length) {
        console.error(`\n✖ Plus de trouvailles graves que la référence (${monte.join(', ')}). `
            + 'Corriger, ou, si c\'est accepté, mettre la référence à jour avec --maj-baseline.');
        process.exit(1);
    }
    console.log('\n✔ Pas plus de trouvailles graves que la référence.');
})().catch((e) => { console.error(e); process.exit(2); });
