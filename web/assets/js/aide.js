// ============================================================
// aide.js — le centre d'aide (HUB-02)
// ------------------------------------------------------------
// Le texte vient de docs/guides/aide.md, via scripts/build/gen-aide.js : rien
// n'est récrit ici, et la page marche hors ligne (aide.json est précaché).
// La recherche ignore les accents et la casse, et garde un sujet seulement
// s'il contient TOUS les mots tapés.
// ============================================================
(function () {
    'use strict';
    const MH = window.MH;

    /** Gras et code du Markdown, sur un texte DÉJÀ échappé. */
    const enrichir = (t) => MH.esc(t).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

    function corps(blocs) {
        let html = '', liste = '';
        for (const [genre, texte] of blocs) {
            const voulue = genre === 'li' ? 'ul' : genre === 'ol' ? 'ol' : '';
            if (liste !== voulue) { html += (liste ? `</${liste}>` : '') + (voulue ? `<${voulue}>` : ''); liste = voulue; }
            if (voulue) html += `<li>${enrichir(texte)}</li>`;
            else if (genre === 'h') html += `<h3>${enrichir(texte)}</h3>`;
            else if (genre === 'code') html += `<pre tabindex="0">${MH.esc(texte)}</pre>`;
            else html += `<p>${enrichir(texte)}</p>`;
        }
        return html + (liste ? `</${liste}>` : '');
    }

    const norm = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    /** Les sujets qui contiennent tous les mots de `q`. */
    function filtrer(sujets, q) {
        const mots = norm(q).split(/[^a-z0-9]+/).filter((m) => m.length > 1);
        if (!mots.length) return sujets.map((s) => s.id);
        return sujets.filter((s) => {
            const texte = norm(s.titre + ' ' + s.blocs.map((b) => b[1]).join(' '));
            return mots.every((m) => texte.includes(m));
        }).map((s) => s.id);
    }

    async function afficher() {
        const liste = document.getElementById('aiListe');
        const sommaire = document.getElementById('aiSommaire');
        const champ = /** @type {HTMLInputElement} */ (document.getElementById('aiQ'));
        const compte = document.getElementById('aiCompte');
        let sujets;
        try {
            const r = await fetch('assets/aide.json');
            if (!r.ok) throw new Error(String(r.status));
            sujets = await r.json();
        } catch (e) {
            liste.removeAttribute('aria-busy');
            liste.replaceChildren(MH.etatVide({ icone: 'fileText', titre: 'L’aide n’est pas disponible', texte: 'Le fichier d’aide n’a pas pu être lu. Le diagnostic ci-dessus reste disponible.',
                actions: [{ libelle: 'Réessayer', onClick: () => location.reload() }] }));
            return;
        }
        liste.removeAttribute('aria-busy');
        liste.innerHTML = sujets.map((s) => `<article class="ai-sujet" lang="fr" id="${MH.esc(s.id)}" tabindex="-1" aria-labelledby="t-${MH.esc(s.id)}">`
            + `<h2 id="t-${MH.esc(s.id)}">${MH.esc(s.titre)}</h2>${corps(s.blocs)}</article>`).join('')
            + '<div class="ai-vide" id="aiVide" hidden></div>';
        sommaire.innerHTML = sujets.map((s) => `<li data-id="${MH.esc(s.id)}"><a href="#${MH.esc(s.id)}">${MH.esc(s.titre)}</a></li>`).join('');

        const vide = document.getElementById('aiVide');
        function appliquer() {
            const q = champ.value.trim();
            const gardes = new Set(filtrer(sujets, q));
            liste.querySelectorAll('.ai-sujet').forEach((a) => { a.hidden = !gardes.has(a.id); });
            sommaire.querySelectorAll('li').forEach((li) => { li.hidden = !gardes.has(li.dataset.id); });
            compte.textContent = q ? (gardes.size ? `${gardes.size} sujet(s) sur ${sujets.length}` : '') : '';
            vide.hidden = !!gardes.size;
            if (!gardes.size) {
                vide.replaceChildren(MH.etatVide({ icone: 'search', titre: `Rien sur « ${q} » dans l’aide`, densite: 'compact', niveau: 2,
                    texte: 'Essaie un autre mot, ou copie ton diagnostic et signale le problème.',
                    actions: [{ libelle: 'Tout afficher', onClick: () => { champ.value = ''; appliquer(); champ.focus(); } }] }));
            }
            // L'adresse garde la recherche : un lien vers l'aide peut la porter.
            try {
                const u = new URL(location.href);
                if (q) u.searchParams.set('q', q); else u.searchParams.delete('q');
                history.replaceState(history.state, '', u.pathname + u.search + u.hash);
            } catch (e) { /* adresse figée : sans effet */ }
        }
        champ.addEventListener('input', appliquer);
        document.getElementById('aiForm').addEventListener('submit', (e) => {
            e.preventDefault();
            liste.querySelector('.ai-sujet:not([hidden])')?.focus();
        });
        const q = new URLSearchParams(location.search).get('q');
        if (q) { champ.value = q; appliquer(); }
        // Un lien vers un sujet (aide.html#…) y amène une fois la page écrite.
        if (location.hash) {
            const cible = document.getElementById(decodeURIComponent(location.hash.slice(1)));
            if (cible) { cible.hidden = false; cible.scrollIntoView(); cible.focus({ preventScroll: true }); }
        }
    }

    function brancherDiagnostic() {
        const zone = document.getElementById('aiDiagSortie');
        const voir = document.getElementById('aiDiagVoir');
        document.getElementById('aiDiagCopier')?.addEventListener('click', () => MH.diagnostic?.copier({ zone, bouton: voir }));
        voir?.addEventListener('click', async () => {
            if (!zone.hidden) { zone.hidden = true; voir.setAttribute('aria-expanded', 'false'); voir.textContent = 'Voir le diagnostic'; return; }
            zone.textContent = await MH.diagnostic.construire();
            zone.hidden = false;
            voir.setAttribute('aria-expanded', 'true');
            voir.textContent = 'Masquer le diagnostic';
        });
    }

    document.addEventListener('DOMContentLoaded', () => { MH.initPage(''); brancherDiagnostic(); afficher(); });
    window.MHAide = { corps, filtrer };
})();
