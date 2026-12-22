// options.js — où est Inko : une adresse, ou l'application de bureau.
'use strict';

const nav = globalThis.browser || globalThis.chrome;
const $ = (id) => document.getElementById(id);
const t = (cle) => nav.i18n.getMessage(cle);

document.documentElement.lang = nav.i18n.getUILanguage();
document.querySelectorAll('[data-t]').forEach((e) => { e.textContent = t(e.dataset.t) || e.textContent; });

/** « 192.168.1.20:8088/accueil.html » → « http://192.168.1.20:8088 », ou null. */
function adresse(saisie) {
    const brut = saisie.trim();
    if (!brut) return null;
    try {
        const u = new URL(/^[a-z]+:\/\//i.test(brut) ? brut : `http://${brut}`);
        return /^https?:$/.test(u.protocol) ? u.origin + u.pathname.replace(/[^/]*\.html$/, '').replace(/\/+$/, '') : null;
    } catch (e) { return null; }
}

function selonCase() { $('hub').disabled = $('application').checked; }

(async () => {
    let r = await nav.storage.local.get(['hub', 'application']);
    if (!r.hub && !r.application) {
        try { r = await (await fetch(nav.runtime.getURL('adresse.json'))).json(); } catch (e) { r = {}; }
    }
    $('hub').value = r.hub || '';
    $('application').checked = !!r.application;
    selonCase();
})();

$('application').addEventListener('change', selonCase);
$('reglage').addEventListener('submit', async (e) => {
    e.preventDefault();
    const application = $('application').checked, hub = adresse($('hub').value);
    if (!application && !hub) { $('etat').textContent = t('adresseFausse'); $('hub').focus(); return; }
    await nav.storage.local.set({ hub: hub || '', application });
    if (hub) $('hub').value = hub;
    $('etat').textContent = t('enregistre');
});
