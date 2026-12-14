#!/usr/bin/env node
// ============================================================
// scripts-ci/qualite/check-couvertures.js — les couvertures s'affichent-elles ? (COV-06)
// ------------------------------------------------------------
// La sonde `couvertures` mesure la bibliothèque réelle, mais elle exige le
// serveur et la base de l'utilisateur : elle ne peut pas tourner en CI. Le
// 24 novembre, 117 couvertures sur 521 étaient mortes sans que rien ne
// l'annonce — un certificat expiré chez un hôte, un CDN qui refusait.
//
// Ce contrôle prend les couvertures que les sources rendent AUJOURD'HUI
// (popular, quelques œuvres par source) et les fait passer par le même chemin
// que le proxy d'images de l'app : liste des hôtes autorisés, garde anti-SSRF,
// en-têtes par hôte, et contrôle des OCTETS (une page d'erreur servie en
// `image/jpeg` compte comme un échec). Un hôte que l'app refuserait est donc
// compté en échec, même s'il répond.
//
// Seuil : plus de 5 % d'échec en tout → code 1 et une ligne « ✖ couvertures »,
// que sources-health.yml traite comme une source en panne (issue ouverte sur
// une transition, refermée quand tout répond).
//
// Usage : EXT_DIR=extensions-community node scripts-ci/qualite/check-couvertures.js
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const RACINE = path.join(__dirname, '..', '..');
const EXT_DIR = process.env.EXT_DIR ? path.resolve(process.env.EXT_DIR) : path.join(RACINE, 'extensions-community');
const PAR_SOURCE = Number(process.env.COUV_PAR_SOURCE || 8);
const SEUIL_PCT = Number(process.env.COUV_SEUIL_PCT || 5);
const DELAI_MS = 45_000;

// Les extensions et le proxy résolvent axios/cheerio depuis server/node_modules.
const serverModules = path.join(RACINE, 'server', 'node_modules');
if (fs.existsSync(serverModules)) {
    process.env.NODE_PATH = (process.env.NODE_PATH ? process.env.NODE_PATH + path.delimiter : '') + serverModules;
    require('module').Module._initPaths();
}
// Le cache disque du proxy vit sous APPDATA : un dossier neuf, sinon une image
// déjà en cache passerait pour joignable.
process.env.APPDATA = fs.mkdtempSync(path.join(os.tmpdir(), 'inko-couv-'));

const avecDelai = (p, ms) => {
    let t;
    return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error('délai dépassé')), ms); })])
        .finally(() => clearTimeout(t));
};

function chargerSources() {
    const sources = [];
    for (const d of fs.readdirSync(EXT_DIR, { withFileTypes: true })) {
        const f = path.join(EXT_DIR, d.name, 'index.js');
        if (!d.isDirectory() || !fs.existsSync(f)) continue;
        try { sources.push({ id: d.name, src: require(f) }); }
        catch (e) { console.log(`⚠ ${d.name.padEnd(14)} chargement impossible : ${e.message}`); }
    }
    return sources;
}

/**
 * Le proxy lit la liste de ses hôtes autorisés dans le chargeur d'extensions.
 * On lui donne les sources de EXT_DIR sans passer par `loadAll()`, qui
 * installerait des copies dans server/extensions/.
 */
function proxyAvec(sources) {
    const chargeur = require.resolve(path.join(RACINE, 'server', 'extensions', 'loader'));
    require.cache[chargeur] = {
        id: chargeur, filename: chargeur, loaded: true,
        exports: { getAll: () => sources.map(s => s.src), get: (id) => (sources.find(s => s.id === id) || {}).src },
    };
    return require(path.join(RACINE, 'server', 'controllers', 'image.controller'));
}

(async () => {
    const sources = chargerSources();
    if (!sources.length) { console.error('Aucune extension trouvée dans', EXT_DIR); process.exit(1); }
    const { verifierImage } = proxyAvec(sources);

    // 1. Les couvertures que les sources rendent aujourd'hui.
    const aVerifier = [];
    for (const { id, src } of sources) {
        if (typeof src.popular !== 'function') continue;
        try {
            const r = await avecDelai(Promise.resolve(src.popular({ limit: PAR_SOURCE })), DELAI_MS);
            const avec = ((r && r.results) || []).filter(m => m && /^https?:\/\//.test(m.cover || '')).slice(0, PAR_SOURCE);
            for (const m of avec) aVerifier.push({ source: id, titre: String(m.title || m.id), url: m.cover });
            if (!avec.length) console.log(`· ${id.padEnd(14)} aucune couverture rendue (source muette ou sans images)`);
        } catch (e) {
            // une source qui refuse le runner est l'affaire de check-sources.js
            console.log(`· ${id.padEnd(14)} injoignable depuis ce runner — ${String(e.message || e).slice(0, 70)}`);
        }
    }
    if (!aVerifier.length) {
        console.log('\n⚠ Aucune couverture à vérifier : toutes les sources ont refusé ce runner. Non compté comme panne.');
        process.exit(0);
    }

    // 2. Chacune, par le chemin du proxy — trois à la fois, comme la réparation.
    const parHote = {};
    const file = aVerifier.slice();
    const travailler = async () => {
        while (file.length) {
            const c = file.shift();
            let hote;
            try { hote = new URL(c.url).hostname; } catch (e) { hote = '(adresse invalide)'; }
            const t0 = Date.now();
            const ok = await avecDelai(verifierImage(c.url), DELAI_MS).catch(() => false);
            const h = (parHote[hote] = parHote[hote] || { ok: 0, ko: 0, ms: 0, sources: new Set(), exemples: [] });
            h.sources.add(c.source);
            h.ms += Date.now() - t0;
            if (ok) h.ok++;
            else { h.ko++; if (h.exemples.length < 2) h.exemples.push(`${c.titre} [${c.source}]`); }
        }
    };
    await Promise.all([travailler(), travailler(), travailler()]);

    let total = 0, ko = 0;
    for (const [hote, h] of Object.entries(parHote).sort()) {
        const n = h.ok + h.ko;
        total += n; ko += h.ko;
        const signe = h.ko === 0 ? '✔' : '!';
        console.log(`${signe} ${hote.padEnd(34)} ${h.ok}/${n} en ${Math.round(h.ms / n)} ms moy. · ${[...h.sources].join(', ')}`
            + (h.exemples.length ? `\n    en échec : ${h.exemples.join(' ; ')}` : ''));
    }
    const pct = Math.round(1000 * ko / total) / 10;
    if (pct > SEUIL_PCT) {
        console.log(`\n✖ couvertures ${ko}/${total} en échec (${pct} %) — au-dessus du seuil de ${SEUIL_PCT} %`);
        process.exit(1);
    }
    console.log(`\n✔ couvertures ${ko}/${total} en échec (${pct} %) — sous le seuil de ${SEUIL_PCT} %`);
    process.exit(0);
})();
