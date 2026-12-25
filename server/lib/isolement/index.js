// ============================================================
// lib/isolement — une extension tierce tourne dans son propre processus (SRC-01)
// ------------------------------------------------------------
// Une extension installée depuis un dépôt (SRC-02) n'est plus chargée dans
// le serveur : elle tourne dans un processus Node à part, avec
//   · des droits déclarés : les hôtes réseau publiés par le dépôt (signés
//     avec son index) et montrés avant l'installation ; rien d'autre ;
//   · le modèle de permissions de Node : lecture de son dossier et des
//     modules seulement, ni écriture, ni processus, ni « worker » ;
//   · une mémoire bornée et une durée bornée par appel : un appel trop long
//     arrête le processus, relancé au besoin.
// Le serveur garde, lui, un objet qui a la forme d'une source : ses
// métadonnées, et des méthodes qui passent par messages.
//
// Une extension écrite pour une autre app (LNReader, SRC-14) se charge par un
// ADAPTATEUR : un module d'Inko, lu dans le même processus, qui lui donne la
// forme d'une source.
//
// Les extensions officielles, vérifiées par empreinte et publiées avec Inko,
// restent dans le serveur ; INKO_ISOLER_TOUTES=1 les isole aussi.
// ============================================================
'use strict';
const path = require('path');
const { fork, spawnSync } = require('child_process');

const ENFANT = path.join(__dirname, 'enfant.js');
const MODULES = path.join(__dirname, '..', '..', 'node_modules');
const MEMOIRE_MO = Math.max(64, Number(process.env.EXT_MEMOIRE_MO) || 192);
const DUREE_MS = Math.max(1000, Number(process.env.EXT_DUREE_MS) || 45000);
const HOTE_VALIDE = /^(\*\.)?([a-z0-9-]+\.)+[a-z]{2,}$/i;

/** Les hôtes déclarés, nettoyés : noms DNS seulement, 20 au plus. */
function hotesValides(liste) {
    return [...new Set((Array.isArray(liste) ? liste : []).map((h) => String(h || '').trim().toLowerCase()).filter((h) => HOTE_VALIDE.test(h) && h.length <= 120))].slice(0, 20);
}

function argumentsNode(dossier, adaptateur = null) {
    const lire = (p) => `--allow-fs-read=${path.join(p, '*')}`;
    return ['--permission', lire(dossier), lire(MODULES), `--allow-fs-read=${ENFANT}`, ...(adaptateur ? [lire(path.dirname(adaptateur))] : []), `--max-old-space-size=${MEMOIRE_MO}`];
}

/** Le proxy que l'administrateur a choisi pour chacun de ces hôtes (CNF-07). */
function proxiesPour(hotes) {
    const out = {};
    let rs = null;
    try { rs = require('../reseau-sortant'); } catch (e) { return out; }
    for (const h of hotes) {
        if (h.startsWith('*.')) continue;
        try { const d = rs.pourHote(h); out[h] = d && d.proxy ? d.proxy.toString() : null; } catch (e) { /* direct */ }
    }
    return out;
}

/**
 * Charge l'extension dans un processus éphémère pour lire sa description,
 * de façon synchrone : le chargeur des sources l'est. Le processus qui servira
 * les appels n'est lancé qu'au premier appel.
 */
function decrire(fichier, droits) {
    const code = `
        const { fork } = require('child_process');
        let fini = false;
        const dire = (m) => { if (fini) return; fini = true; process.stdout.write(JSON.stringify(m)); };
        const c = fork(${JSON.stringify(ENFANT)}, [${JSON.stringify(fichier)}, ${JSON.stringify(JSON.stringify(droits))}, ${JSON.stringify(MODULES)}], { execArgv: ${JSON.stringify(argumentsNode(path.dirname(fichier), droits.adaptateur))}, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
        const fin = setTimeout(() => { dire({ type: 'echec', erreur: 'chargement trop long' }); c.kill('SIGKILL'); }, 10000);
        c.on('message', (m) => { clearTimeout(fin); dire(m); c.kill(); });
        c.on('exit', (code) => { clearTimeout(fin); dire({ type: 'echec', erreur: 'arrêt au chargement (' + code + ')' }); });
    `;
    const r = spawnSync(process.execPath, ['-e', code], { encoding: 'utf8', timeout: 15000, maxBuffer: 2 * 1024 * 1024 });
    let m = null;
    try { m = JSON.parse(String(r.stdout || '').trim()); } catch (e) { /* plus bas */ }
    if (!m || m.type !== 'pret') throw new Error((m && m.erreur) || 'extension illisible en isolement');
    return m;
}

/**
 * @param {string} fichier chemin de index.js
 * @param {{ hotes?: string[], adaptateur?: string, infos?: object, repos?: number, description?: { meta: any, methodes: string[] } }} options
 *   adaptateur, infos : voir plus haut ; description : déjà connue, rien n'est lancé pour la lire ;
 *   repos : sans appel pendant ce temps (ms), le processus s'arrête et rend sa mémoire
 * @returns {object} un objet qui a la forme d'une source
 */
function charger(fichier, options = {}) {
    const hotes = hotesValides(options.hotes);
    const droits = () => ({ hotes, proxies: proxiesPour(hotes), ...(options.adaptateur ? { adaptateur: options.adaptateur, infos: options.infos || {} } : {}) });
    const { meta, methodes } = options.description || decrire(fichier, droits());
    let enfant = null, prochain = 1, dernierConfigure = null, sommeil = null;
    const attente = new Map();

    /** Repousse l'arrêt à chaque réponse ; un appel en cours le suspend. */
    function veiller() {
        clearTimeout(sommeil);
        if (!options.repos || attente.size) return;
        sommeil = setTimeout(() => arreter('au repos'), options.repos);
        sommeil.unref();
    }
    function arreter(raison) {
        clearTimeout(sommeil);
        if (!enfant) return;
        const c = enfant;
        enfant = null;
        try { c.kill('SIGKILL'); } catch (e) { /* déjà arrêté */ }
        for (const [, a] of attente) { clearTimeout(a.minuteur); a.rejeter(Object.assign(new Error(raison), { status: 502, upstream: true })); }
        attente.clear();
    }
    function demarrer() {
        if (enfant) return enfant;
        const c = fork(ENFANT, [fichier, JSON.stringify(droits()), MODULES], { execArgv: argumentsNode(path.dirname(fichier), options.adaptateur), stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
        enfant = c;
        c.on('message', (m) => {
            if (!m || m.type !== 'rendu') return;
            const a = attente.get(m.id);
            if (!a) return;
            attente.delete(m.id);
            clearTimeout(a.minuteur);
            veiller();
            if (m.ok) a.resoudre(m.valeur);
            else a.rejeter(Object.assign(new Error(m.erreur.message), { code: m.erreur.code, status: m.erreur.status, upstream: true }));
        });
        c.on('exit', () => { if (enfant === c) arreter(`L’extension « ${meta.id} » s’est arrêtée (mémoire ou erreur) : réessaie.`); });
        if (dernierConfigure) c.send({ type: 'appel', id: 0, methode: 'configure', args: dernierConfigure });
        return c;
    }
    function appeler(methode, args) {
        if (methode === 'configure') dernierConfigure = args;
        return new Promise((resoudre, rejeter) => {
            const c = demarrer();
            const id = prochain++;
            const minuteur = setTimeout(() => {
                attente.delete(id);
                rejeter(Object.assign(new Error(`L’extension « ${meta.id} » a mis plus de ${Math.round(DUREE_MS / 1000)} s à répondre : arrêtée.`), { status: 504, upstream: true }));
                arreter('appel abandonné');
            }, DUREE_MS);
            attente.set(id, { resoudre, rejeter, minuteur });
            clearTimeout(sommeil);
            try { c.send({ type: 'appel', id, methode, args: JSON.parse(JSON.stringify(args)) }); }
            catch (e) { clearTimeout(minuteur); attente.delete(id); rejeter(e); }
        });
    }

    const source = { ...meta, isolee: true, hotesDeclares: hotes };
    for (const nom of methodes) {
        source[nom] = nom === 'configure'
            ? (...args) => { appeler('configure', args).catch(() => {}); }
            : (...args) => appeler(nom, args);
    }
    Object.defineProperty(source, '_arreter', { value: () => arreter('arrêt demandé'), enumerable: false });
    return source;
}

module.exports = { charger, hotesValides, _ENFANT: ENFANT };
