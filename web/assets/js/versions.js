// versions.js — « Quoi de neuf » (HUB-03). Le texte vient de CHANGELOG.md, via
// scripts/build/gen-versions.js : rien n'est récrit ici.
(function () {
    'use strict';
    const MH = window.MH;
    const D_ABORD = 3;

    /** Gras et code du Markdown, sur un texte DÉJÀ échappé. */
    const enrichir = (t) => MH.esc(t).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

    // UXD-89 : « **Ce qui change.** Le détail » se lit en deux temps. L'idée
    // en titre, le détail dessous : on parcourt les titres sans tout lire.
    function deuxTemps(t) {
        const m = /^\*\*([^*]+?)\.?\*\*\s*[:,—]?\s*(.*)$/s.exec(t);
        return m && `<b>${MH.esc(m[1])}</b>${enrichir(m[2].charAt(0).toUpperCase() + m[2].slice(1))}`;
    }

    // HUB-03 : une capture, avec ses dimensions pour que la page ne saute pas.
    const figure = ([, src, legende, l, h]) => `<figure class="ve-capture"><img src="${MH.esc(src)}" alt="${MH.esc(legende)}" width="${+l}" height="${+h}" loading="lazy" decoding="async"><figcaption>${MH.esc(legende)}</figcaption></figure>`;

    function liste(points) {
        const riches = points.filter((p) => deuxTemps(p.texte)).length;
        return `<ul${riches * 2 > points.length ? ' class="ve-points"' : ''}>${points.map((p) => `<li${p.images ? ' class="ve-montre"' : ''}>${p.images ? `<div>${deuxTemps(p.texte) || enrichir(p.texte)}</div>${p.images}` : deuxTemps(p.texte) || enrichir(p.texte)}</li>`).join('')}</ul>`;
    }

    function corps(blocs) {
        let html = '', points = [];
        for (const b of blocs) {
            const [genre, texte] = b;
            if (genre === 'li') { points.push({ texte, images: '' }); continue; }
            // Une capture montre le point qu'elle suit : elle reste avec lui.
            if (genre === 'img' && points.length) { points[points.length - 1].images += figure(b); continue; }
            if (points.length) { html += liste(points); points = []; }
            if (genre === 'h') html += `<h3>${enrichir(texte)}</h3>`;
            else if (genre === 'code') html += `<pre tabindex="0">${MH.esc(texte)}</pre>`;
            else if (genre === 'img') html += figure(b);
            else { const d = deuxTemps(texte); html += d ? `<p class="ve-partie">${d}</p>` : `<p>${enrichir(texte)}</p>`; }
        }
        return html + (points.length ? liste(points) : '');
    }

    /** « 2.9.0 » : la version d'un coup d'œil, la correction en plus petit. */
    const numero = (v) => { const [a, b, c] = v.split('.'); return MH.html`<h2>${a}.${b}${c ? MH.html`<small>.${c}</small>` : ''}</h2>`; };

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
        } catch (e) { MH.poserEtatErreur(el, e, { onRetry: afficher }); return; }
        const ici = await versionInstallee();
        const peindre = (n) => {
            el.innerHTML = MH.html`${versions.slice(0, n).map((v) => MH.html`<article class="ve-version" id="v${v.v}" lang="fr"><div class="ve-cote">${numero(v.v)}${v.v === ici ? MH.html`<span class="ve-ici">Ta version</span>` : ''}</div>
                <div class="ve-corps"><p class="ve-titre">${v.titre}</p>${MH.brut(corps(v.blocs))}</div></article>`)}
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
