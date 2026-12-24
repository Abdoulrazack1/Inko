// ============================================================
// lib/sons-gardes.js — la voix déjà faite, gardée sur le disque (ROM-15)
// ------------------------------------------------------------
// Dire une phrase demande au moteur presque autant de temps que de l'écouter
// sur un petit serveur. Une phrase faite ressert donc au lecteur qui revient,
// comme à celui qui lit le même livre. Le nom du fichier est une empreinte :
// rien n'y dit quel livre c'était. Les moins écoutés partent les premiers.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PLACE = 500 * 1024 * 1024;     // une dizaine d'heures de voix
const MENAGE = 5 * 60_000;
const dossier = () => require('./dossiers').dossierDonnees('voix', 'INKO_VOIX_DIR');
const empreinte = (...parties) => crypto.createHash('sha256').update(parties.join('\n')).digest('hex');

const enRoute = new Map();
let menage = 0;

/** Le son de cette empreinte : relu, ou fait une seule fois même demandé par deux lecteurs. */
async function prendre(cle, faire) {
    const f = path.join(dossier(), cle.slice(0, 2), cle);
    try {
        const octets = await fs.promises.readFile(f), t = new Date();
        fs.promises.utimes(f, t, t).catch(() => {});
        return octets;
    } catch (e) { /* pas encore dit */ }
    if (!enRoute.has(cle)) {
        enRoute.set(cle, faire().then(async (octets) => {
            // Un disque plein n'empêche pas d'écouter.
            try {
                await fs.promises.mkdir(path.dirname(f), { recursive: true });
                await fs.promises.writeFile(f + '.tmp', octets, { mode: 0o600 });
                await fs.promises.rename(f + '.tmp', f);
                if (Date.now() - menage > MENAGE) { menage = Date.now(); ranger().catch(() => {}); }
            } catch (e) { console.warn('[voix] son non gardé :', e.message); }
            return octets;
        }).finally(() => enRoute.delete(cle)));
    }
    return enRoute.get(cle);
}

/** Efface les moins récemment écoutés tant que l'ensemble dépasse `place`. */
async function ranger(place = PLACE) {
    const tous = [];
    for (const d of await fs.promises.readdir(dossier()).catch(() => [])) {
        for (const n of await fs.promises.readdir(path.join(dossier(), d)).catch(() => [])) {
            const f = path.join(dossier(), d, n), s = await fs.promises.stat(f).catch(() => null);
            if (s) tous.push({ f, t: s.mtimeMs, n: s.size });
        }
    }
    let total = tous.reduce((n, x) => n + x.n, 0);
    for (const x of tous.sort((a, b) => a.t - b.t)) {
        if (total <= place) break;
        await fs.promises.rm(x.f, { force: true });
        total -= x.n;
    }
}
const vider = () => fs.promises.rm(dossier(), { recursive: true, force: true });

module.exports = { prendre, ranger, vider, empreinte, dossier };
