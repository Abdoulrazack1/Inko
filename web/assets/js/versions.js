// versions.js — « Quoi de neuf » (HUB-03). Le texte vient de CHANGELOG.md, via
// scripts/build/gen-versions.js : rien n'est récrit ici.
(function () {
    'use strict';
    const MH = window.MH;
    // Une couleur par lignée : 2.9, 2.8… se distinguent d'un coup d'œil.
    const TEINTES = [75, 230, 150, 295, 20, 200, 340];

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
        const nav = document.getElementById('veNav');
        const lignees = [...new Set(versions.map((v) => v.v.split('.').slice(0, 2).join('.')))];
        const teinte = (v) => TEINTES[lignees.indexOf(v.v.split('.').slice(0, 2).join('.')) % TEINTES.length];
        nav.innerHTML = MH.html`<ol>${versions.map((v) => MH.html`<li><a href="#v${v.v}"><b>${v.v}</b><small lang="fr">${v.titre}</small></a></li>`)}</ol>`.toString();

        /** Une version à la fois : celle de l'adresse, sinon la dernière. */
        function peindre(change) {
            const v = versions.find((x) => '#v' + x.v === location.hash) || versions[0];
            const avant = versions[versions.indexOf(v) + 1];
            for (const a of nav.querySelectorAll('a')) {
                const oui = a.hash === '#v' + v.v;
                if (oui) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
                // Seule la liste défile, jamais la page.
                if (oui) nav.scrollTo({ left: a.offsetLeft - (nav.clientWidth - a.offsetWidth) / 2, top: a.offsetTop - nav.clientHeight / 2, behavior: 'instant' });
            }
            el.innerHTML = MH.html`<article class="ve-version" id="v${v.v}" tabindex="-1">
                <header class="ve-affiche signe-genre" data-signe="新" style="${'--genre-h:' + teinte(v)}">${numero(v.v)}<p class="ve-titre" lang="fr">${v.titre}</p>${v.v === ici ? MH.html`<span class="ve-ici">Ta version</span>` : ''}</header>
                <div class="ve-corps" lang="fr">${MH.brut(corps(v.blocs))}</div>
                ${avant ? MH.html`<a class="ve-avant" href="#v${avant.v}"><span><small>Version précédente</small><b>${avant.v}</b><span lang="fr">${avant.titre}</span></span>${MH.brut(MH.icon('chevron', 20))}</a>` : ''}</article>`.toString();
            if (!change) return;
            scrollTo({ top: 0, behavior: 'instant' });
            /** @type {HTMLElement} */ (el.firstElementChild).focus({ preventScroll: true });
        }
        window.addEventListener('hashchange', () => peindre(true));
        peindre(false);
    }
    document.addEventListener('DOMContentLoaded', () => { MH.initPage('versions'); afficher(); });
    window.MHVersions = { corps };
})();
