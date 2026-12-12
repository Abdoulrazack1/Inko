#!/usr/bin/env node
// ============================================================
// essayer-extension.js — une source essayée sans lancer Inko (FEA-32)
// ------------------------------------------------------------
//   npm run ext:essayer -- ma-source                 (extensions-community/)
//   npm run ext:essayer -- ../mes-sources/ma-source  (un dossier, un fichier)
//   npm run ext:essayer -- ma-source --recherche "one piece"
//
// Deux regards, ceux du hub : le contrat (source-interface.js) et la forme
// de chaque réponse (formes-extensions.js), pendant que le bac à sable
// déroule une œuvre, un chapitre, une page. Rien n'est installé ni écrit.
// ⚠ Le code de l'extension s'exécute ici, avec vos droits.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');
const { DOSSIER_EXT } = require('./contrats-extensions/harnais');   // pose aussi NODE_PATH
const { validateSource } = require('../server/lib/source-interface');
const { valider } = require('../server/lib/formes-extensions');
const bac = require('../server/lib/bac-a-sable');

const FORME = { popular: 'liste', latest: 'liste', search: 'liste', getManga: 'fiche', getChapters: 'chapitres', getPages: 'pages', getText: 'texte' };

function trouver(cible) {
    for (const p of [path.join(DOSSIER_EXT, cible, 'index.js'), path.resolve(cible, 'index.js'), path.resolve(cible)]) {
        if (fs.existsSync(p) && fs.statSync(p).isFile()) return p;
    }
    throw new Error(`aucune extension trouvée pour « ${cible} »`);
}

/** La même source, dont chaque réponse passe par le contrôle de forme du hub. */
function surveiller(src) {
    return new Proxy(src, {
        get(o, m) {
            const v = o[m];
            if (typeof v !== 'function' || !FORME[m]) return v;
            return async (...a) => valider(FORME[m], o.id, await v.apply(o, a));
        },
    });
}

/** @returns {Promise<{ ok: boolean, erreurs: string[], etapes: object[], verdict: string }>} */
async function essayer(src, recherche = '') {
    const c = validateSource(src);
    if (!c.ok) return { ok: false, erreurs: c.errors, etapes: [], verdict: 'contrat non respecté : Inko refuserait de charger cette extension' };
    const r = await bac.essayer(surveiller(src), recherche);
    return { ok: r.etapes.every(e => e.ok), erreurs: [], etapes: r.etapes, verdict: r.verdict };
}

if (require.main === module) {
    const args = process.argv.slice(2);
    const i = args.indexOf('--recherche');
    const recherche = i < 0 ? '' : (args[i + 1] || '');
    if (!args[0] || args[0].startsWith('--')) { console.error('Usage : npm run ext:essayer -- <id | chemin> [--recherche "…"]'); process.exit(2); }
    (async () => {
        const f = trouver(args[0]);
        const src = require(f);
        console.log(`${(src && src.name) || '?'} ${(src && src.version) || ''} — ${f}\n`);
        const r = await essayer(src, recherche);
        for (const e of r.erreurs) console.log(`  ✖ ${e}`);
        for (const e of r.etapes) console.log(`  ${e.ok ? '✔' : '✖'} ${e.etape} (${e.ms} ms) — ${e.detail || e.erreur}`);
        console.log(`\n${r.verdict}`);
        process.exit(r.ok ? 0 : 1);
    })().catch(e => { console.error('✖ ' + (e.message || e)); process.exit(1); });
}

module.exports = { essayer, trouver };
