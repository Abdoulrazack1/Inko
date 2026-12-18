// versions.js — « Quoi de neuf » (HUB-03). Le texte vient de CHANGELOG.md, via
// scripts/build/gen-versions.js : rien n'est récrit ici.
(function () {
    'use strict';
    const MH = window.MH;
    const D_ABORD = 3;

    /** Gras et code du Markdown, sur un texte DÉJÀ échappé. */
    const enrichir = (t) => MH.esc(t).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

    function corps(blocs) {
        let html = '', liste = false;
        for (const [genre, texte, legende, l, h] of blocs) {
            if (liste !== (genre === 'li')) { html += liste ? '</ul>' : genre === 'li' ? '<ul>' : ''; liste = genre === 'li'; }
            if (genre === 'li') html += `<li>${enrichir(texte)}</li>`;
            else if (genre === 'h') html += `<h3>${enrichir(texte)}</h3>`;
            else if (genre === 'code') html += `<pre tabindex="0">${MH.esc(texte)}</pre>`;
            // HUB-03 : une capture, avec ses dimensions pour que la page ne saute pas.
            else if (genre === 'img') html += `<figure class="ve-capture"><img src="${MH.esc(texte)}" alt="${MH.esc(legende)}" width="${+l}" height="${+h}" loading="lazy" decoding="async"><figcaption>${MH.esc(legende)}</figcaption></figure>`;
            else html += `<p>${enrichir(texte)}</p>`;
        }
        return html + (liste ? '</ul>' : '');
    }

    async function versionInstallee() {
        try { return (await caches.keys()).map((k) => /^inko-(\d+\.\d+\.\d+)/.exec(k)?.[1]).filter(Boolean).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop() || null; }
        catch (e) { return null; }
    }

    async function afficher() {
        const el = document.getElementById('veListe');
        let versions;
        try {
            const r = await fetch('assets/versions.json');
            if (!r.ok) throw new Error(String(r.status));
            versions = await r.json();
        } catch (e) { el.textContent = 'La liste des versions n’est pas disponible.'; return; }
        const ici = await versionInstallee();
        const peindre = (n) => {
            el.innerHTML = MH.html`${versions.slice(0, n).map((v) => MH.html`<article class="ve-version" id="v${v.v}" lang="fr"><h2>${v.v}${v.v === ici ? MH.html` <span class="ve-ici">Ta version</span>` : ''}</h2><p class="ve-titre">${v.titre}</p>${MH.brut(corps(v.blocs))}</article>`)}
                ${n < versions.length && MH.html`<button type="button" class="btn btn-secondary" id="veSuite">Voir les versions précédentes</button>`}`;
            document.getElementById('veSuite')?.addEventListener('click', () => {
                peindre(versions.length);
                const suivante = el.querySelectorAll('.ve-version')[n];
                suivante.tabIndex = -1;
                suivante.focus();
            });
        };
        peindre(D_ABORD);
    }
    document.addEventListener('DOMContentLoaded', () => { MH.initPage('versions'); afficher(); });
    window.MHVersions = { corps };
})();
