// fond.js — le bouton, le raccourci et le clic droit mènent tous à la même chose :
// un onglet d'Inko sur la page Recherche, qui reconnaît l'adresse d'une série
// (et ouvre sa fiche) ou cherche le titre lu sur la page.
//
// L'extension ne lit une page qu'au moment où on touche son bouton, sur cet
// onglet seulement (`activeTab`) : elle ne demande l'accès à aucun site.
'use strict';

const nav = globalThis.browser || globalThis.chrome;

/** { hub, application } : ce qu'on a réglé, sinon ce qu'Inko a écrit dans l'archive. */
async function reglages() {
    const r = await nav.storage.local.get(['hub', 'application']);
    if (r.hub || r.application) return r;
    try { return await (await fetch(nav.runtime.getURL('adresse.json'))).json(); } catch (e) { return {}; }
}

/** L'adresse à ouvrir, ou null si l'on ne sait pas encore où est Inko. */
function adresseInko({ hub, application }, { url, titre, q }) {
    const p = new URLSearchParams();
    if (url) p.set('url', url);
    if (titre) p.set('titre', titre);
    if (q) p.set('q', q);
    if (application) return `inko://recherche?${p}`;
    return hub ? `${hub.replace(/\/+$/, '')}/recherche.html?${p}` : null;
}

async function ouvrir(quoi, onglet) {
    const cible = adresseInko(await reglages(), quoi);
    if (!cible) { nav.runtime.openOptionsPage(); return; }
    // Un lien inko:// lance l'application : pas d'onglet vide derrière lui.
    if (cible.startsWith('inko:')) { nav.tabs.update(onglet.id, { url: cible }); return; }
    nav.tabs.create({ url: cible, index: onglet.index + 1, openerTabId: onglet.id });
}

nav.action.onClicked.addListener(async (onglet) => {
    let page = null;
    try { page = (await nav.scripting.executeScript({ target: { tabId: onglet.id }, files: ['page.js'] }))[0].result; }
    catch (e) { /* page protégée du navigateur (PDF, boutique d'extensions) : l'onglet suffit */ }
    ouvrir(page || { url: onglet.url, titre: onglet.title }, onglet);
});

nav.runtime.onInstalled.addListener(() => {
    nav.contextMenus.create({ id: 'lien', contexts: ['link'], title: nav.i18n.getMessage('lien') });
    nav.contextMenus.create({ id: 'selection', contexts: ['selection'], title: nav.i18n.getMessage('selection') });
});
nav.contextMenus.onClicked.addListener((info, onglet) => {
    if (info.menuItemId === 'lien') ouvrir({ url: info.linkUrl, titre: info.selectionText || info.linkText || '' }, onglet);
    else ouvrir({ q: String(info.selectionText || '').trim().slice(0, 150) }, onglet);
});
