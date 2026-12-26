// Les extensions d'un serveur Suwayomi (SRC-13) : ses dépôts, ce qu'ils
// proposent, installer, mettre à jour, retirer. Vaut pour le moteur que le hub
// lance lui-même (moteur-mihon.js) et pour un Suwayomi déjà installé ailleurs.
'use strict';

const LENT = 180_000;      // installer convertit un programme Android : c'est long sur un petit PC
const CONTENU = { SAFE: 'sur', MIXED: 'mixte', NSFW: 'adulte' };
const EXT = 'pkgName name lang versionName iconUrl contentWarning isInstalled hasUpdate isObsolete storeIndexUrl';
const DEPOT = 'name indexUrl signingKey';
const PAQUET = /^[A-Za-z0-9_.]{3,200}$/;

const texte = (v, n) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n);

async function graphql(c, query, variables) {
    const { graphql: demander } = require('./suwayomi');
    try { return await demander(c, query, variables, LENT); }
    catch (e) {
        if (/FieldUndefined|Unknown (field|type)|is undefined|Validation error/i.test(e.message)) throw c.erreur(`${c.serveur.nom} est trop ancien pour gérer ses extensions d’ici : il faut Suwayomi 2.3 ou plus récent.`, 502);
        throw e;
    }
}

function rendre(c, extensions, depots) {
    const noms = new Map(depots.map((d) => [d.indexUrl, texte(d.name, 80)]));
    return {
        depots: depots.map((d) => ({ nom: texte(d.name, 80) || d.indexUrl, url: d.indexUrl, cle: texte(d.signingKey, 64) })),
        extensions: extensions.filter((x) => PAQUET.test(x.pkgName)).map((x) => ({
            id: x.pkgName, nom: texte(x.name, 80).replace(/^Tachiyomi: /, ''), lang: x.lang === 'all' ? 'multi' : texte(x.lang, 12), version: texte(x.versionName, 24),
            contenu: CONTENU[x.contentWarning] || 'mixte', installee: !!x.isInstalled, maj: !!x.hasUpdate, obsolete: !!x.isObsolete,
            depot: noms.get(x.storeIndexUrl) || '', icone: x.iconUrl ? c.image(x.iconUrl) : null,
        })).sort((a, b) => a.nom.localeCompare(b.nom, 'fr', { numeric: true }) || a.lang.localeCompare(b.lang)),
    };
}

/** Ce que les dépôts proposent. `frais` : les relire sur Internet. */
async function lister(c, frais) {
    if (!frais) {
        const d = await graphql(c, `query { extensions { nodes { ${EXT} } } extensionStores { nodes { ${DEPOT} } } }`);
        // La source locale de Suwayomi compte comme une extension sans dépôt.
        if (d.extensions.nodes.some((x) => x.storeIndexUrl) || !d.extensionStores.nodes.length) return rendre(c, d.extensions.nodes.filter((x) => x.storeIndexUrl || x.isInstalled && x.name !== 'Local Source fake extension'), d.extensionStores.nodes);
    }
    const { fetchExtensions: r } = await graphql(c, `mutation { fetchExtensions(input: {}) { extensions { ${EXT} } extensionStores { ${DEPOT} } } }`);
    return rendre(c, r.extensions, r.extensionStores);
}

async function agir(c, ids, action) {
    const patch = { installer: { install: true }, majour: { update: true }, retirer: { uninstall: true } }[action];
    if (!patch) throw c.erreur('Action inconnue.');
    if (!ids.length || ids.some((x) => !PAQUET.test(x))) throw c.erreur('Extension inconnue.');
    const d = await graphql(c, 'mutation ($i: UpdateExtensionsInput!) { updateExtensions(input: $i) { extensions { pkgName isInstalled hasUpdate } } }', { i: { ids, patch } });
    const vues = (d.updateExtensions && d.updateExtensions.extensions) || [];
    if (!vues.length) throw c.erreur('Extension introuvable dans tes dépôts.', 404);
    if (action === 'installer' && vues.some((x) => !x.isInstalled)) throw c.erreur('L’extension ne s’est pas installée.', 502);
}

async function ajouterDepot(c, url) {
    let u;
    try { u = new URL(String(url || '').trim()); } catch (e) { throw c.erreur('Adresse invalide. Colle l’adresse complète du dépôt, qui commence par https://.'); }
    if (u.protocol !== 'https:' || u.username || u.password) throw c.erreur('L’adresse d’un dépôt commence par https://.');
    try { await graphql(c, `mutation ($i: AddExtensionStoreInput!) { addExtensionStore(input: $i) { extensionStore { ${DEPOT} } } }`, { i: { indexUrl: u.href } }); }
    catch (e) {
        if (/trop ancien|injoignable|refuse/.test(e.message)) throw e;
        // L'adresse est peut-être bonne : c'est son site qui a flanché.
        if (/HTTP error (429|5\d\d)|timeout|timed out|resolve host|failed to connect/i.test(e.message)) throw c.erreur('Le site de ce dépôt ne répond pas pour l’instant. Réessaie dans quelques minutes.', 502);
        throw c.erreur('Aucun dépôt d’extensions Mihon à cette adresse. Vérifie-la dans Mihon : Réglages, Parcourir, Dépôts d’extensions.', 502);
    }
}
const retirerDepot = (c, url) => graphql(c, 'mutation ($i: RemoveExtensionStoreInput!) { removeExtensionStore(input: $i) { extensionStore { indexUrl } } }', { i: { indexUrl: String(url || '') } });

module.exports = { lister, agir, ajouterDepot, retirerDepot };
