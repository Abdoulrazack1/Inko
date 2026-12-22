// ============================================================
// aide.js — le centre d'aide (HUB-02)
// ------------------------------------------------------------
// Le texte vient de docs/guides/aide.md, via scripts/build/gen-aide.js : rien
// n'est récrit ici, et la page marche hors ligne (aide.json est précaché).
// Une vue à la fois : les thèmes, les réponses à une recherche, ou un sujet
// seul. L'adresse dit laquelle, le bouton Retour ramène à la précédente.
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
    const motsDe = (q) => norm(q).split(/[^a-z0-9]+/).filter((m) => m.length > 1);
    // Un mot court (« pc », « cbz ») doit commencer un mot : sinon il est partout.
    const contient = (texte, m) => (m.length > 3 ? texte.includes(m) : new RegExp('(^|[^a-z0-9])' + m).test(texte));
    /** Les sujets qui contiennent tous les mots de `q` ; ceux dont le titre répond d'abord. */
    function filtrer(sujets, q) {
        const mots = motsDe(q);
        if (!mots.length) return sujets.map((s) => s.id);
        const dansTitre = (s) => mots.filter((m) => contient(norm(s.titre), m)).length;
        return sujets.filter((s) => {
            const texte = norm(s.titre + ' ' + s.blocs.map((b) => b[1]).join(' '));
            return mots.every((m) => contient(texte, m));
        }).sort((x, y) => dansTitre(y) - dansTitre(x)).map((s) => s.id);
    }

    const nu = (t) => String(t).replace(/\*\*|`/g, '');
    /** La phrase où la recherche a trouvé, avec ses mots en gras. Texte échappé. */
    function extrait(sujet, q) {
        const mots = motsDe(q), textes = sujet.blocs.filter((b) => b[0] !== 'code' && b[0] !== 'h').map((b) => nu(b[1]).normalize('NFC'));
        const t = textes.find((x) => mots.some((m) => contient(norm(x), m))) || textes[0] || '';
        const n = norm(t), premier = Math.max(0, Math.min(...mots.map((m) => { const i = n.indexOf(m); return i < 0 ? Infinity : i; }).concat(t.length)));
        const debut = premier > 90 && premier < t.length ? t.indexOf(' ', premier - 60) + 1 : 0;
        const bout = t.slice(debut, debut + 180), bn = n.slice(debut, debut + 180);
        // Sans correspondance lettre à lettre (« œ »), pas de gras plutôt qu'un gras décalé.
        const marques = n.length === t.length ? mots.flatMap((m) => { const l = []; for (let i = bn.indexOf(m); i >= 0; i = bn.indexOf(m, i + m.length)) l.push([i, i + m.length]); return l; }).sort((x, y) => x[0] - y[0]) : [];
        let html = '', fin = 0;
        for (const [i, j] of marques) { if (i < fin) continue; html += MH.esc(bout.slice(fin, i)) + '<mark>' + MH.esc(bout.slice(i, j)) + '</mark>'; fin = j; }
        return (debut ? '… ' : '') + html + MH.esc(bout.slice(fin)) + (debut + 180 < t.length ? '…' : '');
    }

    // L'ordre des thèmes : lire d'abord, dépanner à la fin.
    const THEMES = ['Lire', 'Romans', 'Bibliothèque et listes', 'Journal et statistiques', 'Fichiers et hors ligne', 'Services et autres applications', 'Comptes et foyer', 'Appareils et sauvegardes', 'Dépannage'];
    const DEBUT = [
        ['connecter-mon-telephone-au-pc', 'Un code à scanner, et ta bibliothèque te suit.'],
        ['lire-mes-propres-fichiers', 'CBZ, EPUB, PDF, Kindle : un par un ou un dossier entier.'],
        ['sauvegarder-et-restaurer', 'Ce qui est gardé, où, et comment tout reprendre.'],
        ['une-source-ne-repond-plus', 'Savoir si c’est le site ou Inko, et lire ailleurs.'],
    ];
    const lien = (s, courant) => MH.html`<li><a href="#${s.id}" lang="fr"${courant ? MH.brut(' aria-current="page"') : ''}>${s.titre}</a></li>`;

    async function afficher() {
        const vue = document.getElementById('aiVue');
        const champ = /** @type {HTMLInputElement} */ (document.getElementById('aiQ'));
        const compte = document.getElementById('aiCompte');
        const etroit = matchMedia('(max-width: 640px)');
        const titrePage = document.title;
        let sujets;
        try {
            const r = await fetch('assets/aide.json');
            if (!r.ok) throw new Error(String(r.status));
            sujets = await r.json();
        } catch (e) {
            vue.removeAttribute('aria-busy');
            vue.replaceChildren(MH.etatVide({ icone: 'fileText', titre: 'L’aide n’est pas disponible', texte: 'Le fichier d’aide n’a pas pu être lu. Le diagnostic ci-dessous reste disponible.',
                actions: [{ libelle: 'Réessayer', onClick: () => location.reload() }] }));
            return;
        }
        vue.removeAttribute('aria-busy');
        const parId = new Map(sujets.map((s) => [s.id, s]));
        const themes = THEMES.map((nom) => ({ nom, sujets: sujets.filter((s) => s.theme === nom) })).filter((t) => t.sujets.length);

        function vueThemes() {
            const debut = MH.html`<ul class="ai-debut">${DEBUT.filter(([id]) => parId.has(id)).map(([id, phrase]) => MH.html`<li><a href="#${id}"><span lang="fr">${parId.get(id).titre}</span><small>${phrase}</small></a></li>`)}</ul>`;
            const liste = themes.map((t) => (etroit.matches
                ? MH.html`<details class="ai-theme"><summary><span>${t.nom}</span><small>${t.sujets.length}</small>${MH.brut(MH.icon('chevron', 18))}</summary><ul class="ai-liens">${t.sujets.map((s) => lien(s))}</ul></details>`
                : MH.html`<section class="ai-theme"><h2>${t.nom}</h2><ul class="ai-liens">${t.sujets.map((s) => lien(s))}</ul></section>`));
            vue.innerHTML = MH.html`${debut}<div class="ai-themes">${liste}</div>`.toString();
        }
        function vueReponses(q) {
            const ids = filtrer(sujets, q);
            compte.textContent = ids.length ? `${ids.length} sujet${ids.length > 1 ? 's' : ''} pour « ${q} »` : '';
            if (ids.length) {
                vue.innerHTML = MH.html`<ol class="ai-reponses" lang="fr">${ids.map((id) => MH.html`<li><a href="#${id}"><b>${parId.get(id).titre}</b><p>${MH.brut(extrait(parId.get(id), q))}</p></a></li>`)}</ol>`.toString();
                return;
            }
            vue.replaceChildren(MH.etatVide({ icone: 'search', titre: `Rien sur « ${q} » dans l’aide`, densite: 'compact', niveau: 2,
                texte: 'Essaie un autre mot, ou copie ton diagnostic et signale le problème.',
                actions: [{ libelle: 'Tout afficher', onClick: () => { champ.value = ''; chercher(); champ.focus(); } }] }));
        }
        function vueSujet(s) {
            const voisins = themes.find((t) => t.nom === s.theme) || { nom: '', sujets: [] };
            vue.innerHTML = MH.html`<div class="ai-lecture">
                <nav class="ai-voisins" aria-label="Autres sujets"><a class="ai-retour" href="aide.html" data-tous>${MH.brut(MH.icon('chevron', 16))}Tous les sujets</a>
                    <h2>${voisins.nom}</h2><ul class="ai-liens">${voisins.sujets.map((x) => lien(x, x === s))}</ul></nav>
                <article class="ai-sujet" lang="fr" data-sujet="${s.id}" aria-labelledby="aiTitre"><h2 id="aiTitre" tabindex="-1">${s.titre}</h2>${MH.brut(corps(s.blocs))}</article></div>`.toString();
        }
        /** Ce que dit l'adresse : un sujet (#…), une recherche (?q=…), ou les thèmes. */
        function peindre(change) {
            let id = '';
            try { id = decodeURIComponent(location.hash.slice(1)); } catch (e) { /* ancre illisible : les thèmes */ }
            const s = parId.get(id), q = champ.value.trim();
            compte.textContent = '';
            document.title = s ? `Inko — ${s.titre}` : titrePage;
            if (s) vueSujet(s); else if (q) vueReponses(q); else vueThemes();
            if (!s || !change) return;
            scrollTo({ top: 0, behavior: 'instant' });
            document.getElementById('aiTitre').focus({ preventScroll: true });
        }
        function chercher() {
            // L'adresse garde la recherche : un lien vers l'aide peut la porter.
            const u = new URL(location.href), q = champ.value.trim();
            if (q) u.searchParams.set('q', q); else u.searchParams.delete('q');
            try { history.replaceState(history.state, '', u.pathname + u.search); } catch (e) { /* adresse figée : sans effet */ }
            peindre(false);
        }
        champ.addEventListener('input', chercher);
        document.getElementById('aiForm').addEventListener('submit', (e) => { e.preventDefault(); /** @type {HTMLElement} */ (vue.querySelector('.ai-reponses a'))?.click(); });
        vue.addEventListener('click', (e) => {
            if (!(/** @type {Element} */ (e.target)).closest('[data-tous]')) return;
            e.preventDefault();
            champ.value = '';
            history.pushState(null, '', location.pathname);
            peindre(true);
            scrollTo({ top: 0, behavior: 'instant' });
            champ.focus({ preventScroll: true });
        });
        window.addEventListener('popstate', () => { champ.value = new URLSearchParams(location.search).get('q') || ''; peindre(true); });
        etroit.addEventListener('change', () => peindre(false));
        champ.value = new URLSearchParams(location.search).get('q') || '';
        peindre(false);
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
    window.MHAide = { corps, filtrer, extrait };
})();
