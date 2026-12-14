// lib/reparation-instance.js — « Vérifier et réparer » (HUB-06, PAGE-19)
//
// Uniquement des gestes sans risque : relire la base, faire la sauvegarde qui
// manque, relancer la recherche de couvertures, redonner leur chance aux
// sources mises de côté. Rien n'est effacé. Ce qui demande une décision
// (restaurer, faire de la place) est dit, jamais fait.
'use strict';

const ATTENTE_SOURCE = 20000;

function borner(promesse, ms) {
    let t;
    return Promise.race([promesse, new Promise((_, non) => { t = setTimeout(() => non(new Error('délai dépassé')), ms); })])
        .finally(() => clearTimeout(t));
}

/** Pourquoi une source ne répond pas, en une cause que la page sait dire. */
function causeSource(e) {
    const m = `${(e && e.code) || ''} ${(e && e.message) || e || ''}`;
    if (/cert|ssl|tls/i.test(m)) return 'certificat';
    if (/ENOTFOUND|EAI_AGAIN|domaine/i.test(m)) return 'domaine';
    if (/429|limite/i.test(m)) return 'limite';
    if (/403|cloudflare|refus/i.test(m)) return 'refus';
    if (/timeout|délai|ETIMEDOUT|504/i.test(m)) return 'lenteur';
    return 'panne';
}

const depsReelles = () => ({
    integrite: require('./integrite-base'),
    sauvegarde: require('./backup'),
    couvertures: require('./reparation-couvertures'),
    extensions: require('../extensions/loader'),
    sante: require('./source-health'),
});

/**
 * @returns {Promise<Array<{id: string, etat: 'ok'|'repare'|'attention'|'panne'}>>}
 */
async function verifierEtReparer(deps = depsReelles(), { maintenant = Date.now(), attente = ATTENTE_SOURCE } = {}) {
    const etape = async (id, fn) => {
        try { return { id, ...(await fn()) }; }
        catch (e) { console.warn(`[santé] ${id} :`, e.message); return { id, etat: 'panne' }; }
    };
    const base = await etape('base', async () => {
        const r = await deps.integrite.verifier();
        return r.abimees.length ? { etat: 'panne', tables: r.abimees.map((a) => a.table) } : { etat: 'ok' };
    });
    const suite = await Promise.all([
        etape('sauvegarde', async () => {
            const derniere = deps.sauvegarde.listerSauvegardes().find((b) => !b.avant);
            if (derniere && maintenant - new Date(derniere.at).getTime() < 2 * 86400000) return { etat: 'ok' };
            // Une base abîmée ne doit pas remplacer la dernière bonne copie.
            if (base.etat !== 'ok') return { etat: 'attention', raison: 'base' };
            const r = await deps.sauvegarde.runBackup();
            return { etat: 'repare', comptes: r.accounts };
        }),
        etape('couvertures', async () => {
            // La recherche peut durer : elle continue seule, la page n'attend pas.
            Promise.resolve(deps.couvertures.lancerPasse()).catch(() => {});
            return { etat: 'ok' };
        }),
        etape('sources', async () => {
            const malades = deps.sante.snapshot().filter((h) => h.streak >= deps.sante.SEUIL_PAUSE || h.pauseMs);
            const noms = new Map(deps.extensions.manifest().map((s) => [s.id, s.name]));
            const essais = await Promise.all(malades.filter((h) => noms.has(h.id)).map(async (h) => {
                try { await borner(deps.sante.test(deps.extensions.get(h.id)), attente); return { nom: noms.get(h.id), ok: true }; }
                catch (e) { return { nom: noms.get(h.id), ok: false, cause: causeSource(e) }; }
            }));
            const revenues = essais.filter((x) => x.ok).map((x) => x.nom), muettes = essais.filter((x) => !x.ok).map(({ nom, cause }) => ({ nom, cause }));
            return { etat: muettes.length ? 'attention' : revenues.length ? 'repare' : 'ok', revenues, muettes };
        }),
    ]);
    return [base, ...suite];
}

let enCours = null;
async function servir(_req, res, next) {
    // Deux appuis rapprochés partagent la même passe.
    enCours = enCours || verifierEtReparer().finally(() => { enCours = null; });
    try { res.json({ etapes: await enCours }); } catch (e) { next(e); }
}

module.exports = { verifierEtReparer, causeSource, servir };
