// ============================================================
// aide.js — le centre d'aide (HUB-02)
// ------------------------------------------------------------
// Le texte vient de docs/guides/aide.md, via scripts/build/gen-aide.js : rien
// n'est récrit ici, et la page marche hors ligne (aide.json est précaché). Il
// existe aussi en anglais (aide.en.json), avec les mêmes ancres : les autres
// langues de l'interface le lisent, faute du leur.
// Une vue à la fois : les thèmes, un thème, les réponses à une recherche, ou
// un sujet seul. L'adresse dit laquelle, Retour ramène à la précédente.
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
        const t = textes.find((x) => mots.some((m) => contient(norm(x), m))) || textes.join(' ');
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
    const THEMES = [
        { nom: 'Lire', ancre: 'theme-lire', signe: ['読', 20] },
        { nom: 'Romans', ancre: 'theme-romans', signe: ['文', 295] },
        { nom: 'Bibliothèque et listes', ancre: 'theme-bibliotheque', signe: ['棚', 230] },
        { nom: 'Journal et statistiques', ancre: 'theme-journal', signe: ['記', 150] },
        { nom: 'Fichiers et hors ligne', ancre: 'theme-fichiers', signe: ['箱', 85] },
        { nom: 'Services et autres applications', ancre: 'theme-services', signe: ['繋', 265] },
        { nom: 'Comptes et foyer', ancre: 'theme-foyer', signe: ['家', 55] },
        { nom: 'Appareils et sauvegardes', ancre: 'theme-appareils', signe: ['守', 175] },
        { nom: 'Dépannage', ancre: 'theme-depannage', signe: ['直', 350] },
    ];
    const DEBUT = [
        { id: 'connecter-mon-telephone-au-pc', phrase: 'Un code à scanner, et ta bibliothèque te suit.', signe: ['話', 230] },
        { id: 'lire-mes-propres-fichiers', phrase: 'CBZ, EPUB, PDF, Kindle : un par un ou un dossier entier.', signe: ['本', 85] },
        { id: 'sauvegarder-et-restaurer', phrase: 'Ce qui est gardé, où, et comment tout reprendre.', signe: ['守', 150] },
        { id: 'une-source-ne-repond-plus', phrase: 'Savoir si c’est le site ou Inko, et lire ailleurs.', signe: ['泉', 20] },
    ];
    /** Sur l'accueil de l'aide, un thème montre ses premiers sujets. */
    const APERCU = 4;
    const encre = (signe) => MH.brut(`data-signe="${signe[0]}" style="--genre-h:${signe[1]}"`);
    // La langue du texte d'aide : l'interface la dit, sauf dans une langue sans aide à elle.
    let langue = 'fr';
    /** Sur chaque texte d'aide : sa langue, et la traduction de l'interface n'y touche pas. */
    const parle = () => MH.brut(`lang="${langue}" data-no-i18n`);
    async function charger() {
        const lire = async (nom) => { const r = await fetch('assets/' + nom); if (!r.ok) throw new Error(String(r.status)); return r.json(); };
        if (MH.lang && MH.lang !== 'fr') {
            try {
                const sujets = await lire('aide.en.json');
                langue = 'en';
                return sujets;
            } catch (e) { /* jamais ouverte avec du réseau : le français, gardé d'avance */ }
        }
        return lire('aide.json');
    }
    const lien = (s, courant) => MH.html`<li><a href="#${s.id}" ${parle()}${courant ? MH.brut(' aria-current="page"') : ''}>${s.titre}</a></li>`;

    async function afficher() {
        const vue = document.getElementById('aiVue');
        const champ = /** @type {HTMLInputElement} */ (document.getElementById('aiQ'));
        const compte = document.getElementById('aiCompte');
        const page = /** @type {HTMLElement} */ (vue.closest('.ai-page'));
        const titrePage = document.title;
        let sujets;
        try {
            sujets = await charger();
        } catch (e) {
            vue.removeAttribute('aria-busy');
            vue.replaceChildren(MH.etatVide({ icone: 'fileText', titre: 'L’aide n’est pas disponible', texte: 'Le fichier d’aide n’a pas pu être lu. Le diagnostic ci-dessous reste disponible.',
                actions: [{ libelle: 'Réessayer', onClick: () => location.reload() }] }));
            return;
        }
        vue.removeAttribute('aria-busy');
        const parId = new Map(sujets.map((s) => [s.id, s]));
        const themes = THEMES.map((t) => ({ ...t, sujets: sujets.filter((s) => s.theme === t.nom) })).filter((t) => t.sujets.length);
        const nombre = (t) => `${t.sujets.length} sujet${t.sujets.length > 1 ? 's' : ''}`;

        function vueThemes() {
            const debut = MH.html`<ul class="ai-debut">${DEBUT.filter((d) => parId.has(d.id)).map((d) => MH.html`<li><a class="signe-genre" ${encre(d.signe)} href="#${d.id}"><b ${parle()}>${parId.get(d.id).titre}</b><small>${d.phrase}</small></a></li>`)}</ul>`;
            // Un thème : son signe et son nom, qui l'ouvrent, puis ses premiers sujets.
            const liste = themes.map((t) => MH.html`<section class="ai-theme">
                <a class="ai-theme-tete" href="#${t.ancre}"><i class="signe-genre" ${encre(t.signe)}></i><div><h2>${t.nom}</h2><small>${nombre(t)}</small></div>${MH.brut(MH.icon('chevron', 18))}</a>
                <ul class="ai-liens">${t.sujets.slice(0, APERCU).map((s) => lien(s))}</ul>
                ${t.sujets.length > APERCU ? MH.html`<a class="ai-tout" href="#${t.ancre}">Voir les ${t.sujets.length} sujets</a>` : ''}</section>`);
            vue.innerHTML = MH.html`${debut}<div class="ai-themes">${liste}</div>`.toString();
        }
        /** La tête colorée d'un thème, ou d'un sujet de ce thème. */
        const affiche = (t, dessus, titre, dessous) => MH.html`<header class="ai-affiche signe-genre" ${encre(t.signe)}>${dessus}<h2 id="aiTitre" tabindex="-1"${titre.aide ? MH.html` ${parle()}` : ''}>${titre.texte}</h2>${dessous}</header>`;
        function vueTheme(t) {
            vue.innerHTML = MH.html`${affiche(t, '', { texte: t.nom }, MH.html`<p>${nombre(t)}</p>`)}
                <ol class="ai-reponses" ${parle()}>${t.sujets.map((s) => MH.html`<li><a href="#${s.id}"><b>${s.titre}</b><p>${MH.brut(extrait(s, ''))}</p></a></li>`)}</ol>`.toString();
        }
        function vueReponses(q) {
            const ids = filtrer(sujets, q);
            compte.textContent = ids.length ? `${ids.length} sujet${ids.length > 1 ? 's' : ''} pour « ${q} »` : '';
            if (ids.length) {
                vue.innerHTML = MH.html`<ol class="ai-reponses" ${parle()}>${ids.map((id) => MH.html`<li><a href="#${id}"><b>${parId.get(id).titre}</b><p>${MH.brut(extrait(parId.get(id), q))}</p></a></li>`)}</ol>`.toString();
                return;
            }
            vue.replaceChildren(MH.etatVide({ icone: 'search', titre: `Rien sur « ${q} » dans l’aide`, densite: 'compact', niveau: 2,
                texte: 'Essaie un autre mot, ou copie ton diagnostic et signale le problème.',
                actions: [{ libelle: 'Tout afficher', onClick: () => { champ.value = ''; chercher(); champ.focus(); } }] }));
        }
        function vueSujet(s) {
            const t = themes.find((x) => x.nom === s.theme);
            const suivant = t.sujets[t.sujets.indexOf(s) + 1];
            vue.innerHTML = MH.html`<article class="ai-sujet" data-sujet="${s.id}" aria-labelledby="aiTitre" style="${'--genre-h:' + t.signe[1]}">
                ${affiche(t, MH.html`<a class="ai-du-theme" href="#${t.ancre}">${t.nom}</a>`, { texte: s.titre, aide: true }, '')}
                <div class="ai-lecture"><div class="ai-texte" ${parle()}>${MH.brut(corps(s.blocs))}</div>
                    ${suivant ? MH.html`<a class="ai-suivant" href="#${suivant.id}"><span><small>Sujet suivant</small><b ${parle()}>${suivant.titre}</b></span>${MH.brut(MH.icon('chevron', 20))}</a>` : ''}
                    <nav class="ai-voisins" aria-label="Autres sujets"><h2>Dans ce thème</h2><ul class="ai-liens">${t.sujets.map((x) => lien(x, x === s))}</ul></nav></div></article>`.toString();
        }
        /** Ce que dit l'adresse : un sujet ou un thème (#…), une recherche (?q=…), ou tous les thèmes. */
        function peindre(change) {
            let id = '';
            try { id = decodeURIComponent(location.hash.slice(1)); } catch (e) { /* ancre illisible : les thèmes */ }
            const s = parId.get(id), t = s ? null : themes.find((x) => x.ancre === id), q = champ.value.trim();
            compte.textContent = '';
            document.title = s || t ? `Inko — ${s ? s.titre : t.nom}` : titrePage;
            page.dataset.vue = s ? 'sujet' : t ? 'theme' : q ? 'reponses' : 'themes';
            // La tête ne change pas de taille pendant qu'on tape : le champ bougerait sous les doigts.
            if (s || t) page.dataset.tete = 'petite'; else if (!q) delete page.dataset.tete;
            if (s) vueSujet(s); else if (t) vueTheme(t); else if (q) vueReponses(q); else vueThemes();
            if (!(s || t) || !change) return;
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
        page.querySelector('[data-tous]').addEventListener('click', (e) => {
            e.preventDefault();
            champ.value = '';
            history.pushState(null, '', location.pathname);
            peindre(true);
            scrollTo({ top: 0, behavior: 'instant' });
            champ.focus({ preventScroll: true });
        });
        window.addEventListener('popstate', () => { champ.value = new URLSearchParams(location.search).get('q') || ''; peindre(true); });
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
