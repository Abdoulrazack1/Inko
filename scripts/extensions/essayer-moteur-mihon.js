#!/usr/bin/env node
// ============================================================
// essayer-moteur-mihon.js — le vrai moteur, de l'installation à l'image (SRC-13)
// ------------------------------------------------------------
// Les tests du dépôt parlent à un faux Suwayomi. Ce script télécharge le vrai,
// lui donne un dépôt, installe une extension et lit une page avec. Il tourne
// dans un dossier jetable.
//
//   DEPOT_MIHON=https://… EXTENSION_MIHON=paquet.de.l.extension RECHERCHE=titre \
//       node scripts/extensions/essayer-moteur-mihon.js
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-essai-moteur-'));
process.env.INKO_REGLAGES_DIR = path.join(TMP, 'reglages');
process.env.INKO_MOTEUR_MIHON_DIR = path.join(TMP, 'moteur');
const S = require('../../server/lib/mes-serveurs');
const M = require('../../server/lib/moteur-mihon');
const loader = require('../../server/extensions/loader');

const { DEPOT_MIHON: depot, EXTENSION_MIHON: extension, RECHERCHE: recherche = 'one' } = process.env;
const debut = Date.now();
const dire = (t) => console.log(`[${((Date.now() - debut) / 1000).toFixed(0).padStart(4)} s] ${String(t).replace(/[\r\n]+/g, ' ')}`);
async function appeler(route, params, corps, query = {}) {
    let statut = 200, r;
    await route({ params, body: corps, query }, { status(n) { statut = n; return this; }, json(x) { r = x; return this; } }, (e) => { throw e; });
    if (statut !== 200) throw new Error(`${statut} ${r.error}`);
    return r;
}

(async () => {
    M._internes.ACTIONS.installer();
    await M._internes.fini();
    const e = M.publier();
    if (e.phase !== 'pret') throw new Error(`${e.phase} : ${e.erreur}`);
    dire(`moteur ${e.version} prêt`);
    if (depot) {
        // Le site du dépôt flanche parfois un instant : trois essais, espacés.
        const ajouter = (reste) => appeler(S.extensionsDepot, { id: e.serveur }, { url: depot }).catch(async (x) => {
            if (!reste || !/ne répond pas pour l’instant/.test(x.message)) throw x;
            await new Promise((f) => { setTimeout(f, 20_000); });
            return ajouter(reste - 1);
        });
        const d = await ajouter(2);
        dire(`dépôt « ${d.depots[0].nom} » : ${d.extensions.length} extensions, ${new Set(d.extensions.map((x) => x.lang)).size} langues, dont ${d.extensions.filter((x) => x.lang === 'fr').length} en français`);
        if (d.extensions.length < 10) throw new Error('dépôt presque vide');
    }
    if (depot && extension) {
        const r = await appeler(S.extensionsAgir, { id: e.serveur }, { ids: [extension], action: 'installer', langues: ['en'] });
        dire(`installée, sources ajoutées : ${r.ajoutees.join(', ')}`);
        const src = loader.getAll().find((s) => s.id.startsWith(e.serveur + '-') && s.lang === 'en') || loader.getAll().find((s) => s.id.startsWith(e.serveur + '-'));
        const { results } = await src.search({ q: recherche, limit: 10 });
        dire(`recherche « ${recherche} » : ${results.length} séries`);
        let lue = false;
        for (const m of results) {
            const c = await src.getChapters(m.id);
            if (!c.results.length) continue;
            const p = await src.getPages(c.results[0].id);
            if (!p.pages.length) continue;
            const image = await S.telechargerImage(p.pages[0].url);
            dire(`« ${m.title} » : ${c.results.length} chapitres, ${p.pages.length} pages, première image de ${image.length} octets`);
            lue = image.length > 1000;
            break;
        }
        if (!lue) throw new Error('aucune page lue');
    }
    const gardien = M._internes.enfant();
    await M.arreter();
    if (gardien.exitCode === null && gardien.signalCode === null) throw new Error('le moteur tourne encore');
    dire('moteur arrêté');
})().catch((e) => {
    // Ces textes viennent du moteur : une ligne « ::commande:: » ne doit pas être obéie par GitHub.
    console.error('::error::' + String(e.message).replace(/\n|\r/g, ''));
    try { console.error(fs.readFileSync(path.join(process.env.INKO_MOTEUR_MIHON_DIR, 'moteur.log'), 'utf8').slice(-8000).replace(/^\s*::/gm, ' : :')); } catch (x) { /* jamais lancé */ }
    process.exitCode = 1;
}).finally(async () => {
    await M.arreter();
    fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
    process.exit();
});
