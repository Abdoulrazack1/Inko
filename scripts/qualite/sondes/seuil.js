#!/usr/bin/env node
// ============================================================
// sondes/seuil.js — aucune trouvaille grave nouvelle (CI-07, ING-01)
// ------------------------------------------------------------
// Lance les sondes STATIQUES (aucun serveur, aucune base, aucun navigateur)
// et compare leurs trouvailles « critique » et « haute » à la liste de
// docs/audit/acceptees.json. Chacune y est nommée, avec la raison pour
// laquelle elle reste. Une trouvaille absente de la liste fait échouer ; une
// ligne de la liste que plus aucune sonde ne trouve aussi, pour qu'elle ne
// couvre pas un jour autre chose.
//
//   node scripts/qualite/sondes/seuil.js                      # sondes statiques
//   node scripts/qualite/sondes/seuil.js --avec=securite-dyn  # et celles-ci (serveur jetable, DB_*)
//
// Avant, seul le NOMBRE de trouvailles était comparé : une nouvelle passait
// sans bruit dès qu'une ancienne disparaissait. Joué à chaque demande de
// fusion et chaque nuit ; le relevé va dans docs/audit/seuil-dernier.json.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');
const { SONDES, DYNAMIQUES, executerSondes } = require('./lancer');

const RACINE = path.join(__dirname, '..', '..', '..');
const ACCEPTEES = path.join(RACINE, 'docs', 'audit', 'acceptees.json');
const SORTIE = path.join(RACINE, 'docs', 'audit', 'seuil-dernier.json');
const GRAVES = ['critique', 'haute'];
// Une faille publiée dans une dépendance a son propre job (npm-audit, securite.yml).
const AILLEURS = new Set(['SEC-NPM-AUDIT']);

/** Ce qui fait qu'une trouvaille est LA MÊME d'un jour à l'autre : ni la ligne ni un compte de lignes. */
const cle = (t) => [t.id, t.fichier || '', String(t.titre).replace(/\d+/g, '#')].join(' | ');

/**
 * Compare des trouvailles à la liste acceptée.
 * @returns {{nouvelles: object[], perimees: object[], muettes: object[]}}
 */
function comparer(trouvailles, acceptees, sondes) {
    const graves = trouvailles.filter((t) => GRAVES.includes(t.gravite) && !AILLEURS.has(t.id));
    const connues = new Set(acceptees.map(cle));
    const vues = new Set(graves.map(cle));
    return {
        nouvelles: graves.filter((t) => !connues.has(cle(t))),
        perimees: acceptees.filter((a) => sondes.includes(a.sonde) && !vues.has(cle(a))),
        // Une sonde qui a planté ou s'est sautée ne dit pas « tout va bien ».
        muettes: trouvailles.filter((t) => t.id === 'SONDE-PLANTEE' || /-SKIP$/.test(t.id)),
    };
}

async function principal() {
    const avec = (process.argv.find((a) => a.startsWith('--avec=')) || '').slice(7).split(',').filter(Boolean);
    const inconnues = avec.filter((n) => !SONDES.includes(n));
    if (inconnues.length) throw new Error('sonde inconnue : ' + inconnues.join(', '));
    const noms = [...SONDES.filter((n) => !DYNAMIQUES.has(n)), ...avec.filter((n) => DYNAMIQUES.has(n))];
    const r = await executerSondes(noms, { silencieux: true });
    const acceptees = JSON.parse(fs.readFileSync(ACCEPTEES, 'utf8'));
    const { nouvelles, perimees, muettes } = comparer(r.trouvailles, acceptees, noms);
    const decrire = (t) => ({ sonde: t.sonde, id: t.id, fichier: t.fichier || '', titre: t.titre });
    fs.writeFileSync(SORTIE, JSON.stringify({ date: r.date, sondes: noms, nouvelles: nouvelles.map(decrire), perimees, muettes: muettes.map(decrire) }, null, 1) + '\n');

    console.log(`${noms.length} sondes · ${acceptees.length} trouvailles graves acceptées, chacune avec sa raison · ${nouvelles.length} nouvelle(s)`);
    for (const t of nouvelles) {
        console.error(`\n✖ ${t.gravite} · ${t.titre}\n  ${t.fichier || ''}${t.ligne ? ':' + t.ligne : ''}${t.detail ? '\n  ' + String(t.detail).split('\n').slice(0, 4).join('\n  ') : ''}${t.correctif ? '\n  → ' + t.correctif : ''}`);
        console.error('  Si elle doit rester, dans docs/audit/acceptees.json : ' + JSON.stringify({ ...decrire(t), titre: t.titre.replace(/\d+/g, '#'), raison: '…' }));
    }
    for (const a of perimees) console.error(`\n✖ Plus trouvée, à retirer de docs/audit/acceptees.json : ${cle(a)}`);
    for (const t of muettes) console.error(`\n✖ Sonde « ${t.sonde} » sans réponse : ${t.titre}`);
    if (nouvelles.length || perimees.length || muettes.length) process.exitCode = 1;
    else console.log('✔ Aucune trouvaille grave nouvelle.');
}

module.exports = { comparer, cle };

if (require.main === module) principal().catch((e) => { console.error(e); process.exitCode = 2; });
