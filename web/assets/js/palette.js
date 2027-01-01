// palette.js — palette de commandes (Ctrl+K) et aide des raccourcis (« ? »)
//
// Sorti de global.js (ARC-01) : chargé par `MH.charger` quand on s'en sert,
// pas par les 24 pages. Remplace la porte d'entrée du même nom.
(function () {
    'use strict';
    const MH = window.MH, esc = MH.esc;

    MH.poserStyle('paletteStyles', `
        .mh-modal.palette{display:flex;flex-direction:column;width:min(640px,94vw);max-height:min(640px,84vh);padding:0;overflow:hidden}
        .mh-modal.palette::after{display:none}
        .mh-modal-veil:has(>.palette){align-items:flex-start;padding-top:10vh}
        .pal-champ{flex:none;display:flex;align-items:center;gap:var(--sp-3);height:64px;padding:0 var(--sp-3) 0 var(--sp-5);color:var(--text2)}
        .pal-champ input{flex:1;min-width:0;height:100%;padding:0;border:0;background:none;color:var(--text);font:inherit;font-size:var(--t-l);outline-offset:-2px}
        .pal-champ input:focus{outline-color:transparent;box-shadow:none}
        .pal-champ input::placeholder{color:var(--text3)}
        .pal-liste{flex:1;min-height:0;padding:0 var(--sp-2) var(--sp-3);overflow-y:auto;overscroll-behavior:contain}
        .pal-groupe+.pal-groupe{margin-top:var(--sp-3)}
        .pal-titre{margin:0;padding:var(--sp-2) var(--sp-4) var(--sp-1);color:var(--text2);font-family:var(--font-body);font-size:var(--t-s);font-weight:500}
        .cmd-row{display:flex;align-items:center;gap:var(--sp-3);min-height:48px;padding:var(--sp-1) var(--sp-4);border-radius:var(--r-controle);color:var(--text);text-decoration:none;cursor:pointer}
        .cmd-row[aria-selected="true"]{background:var(--bg4)}
        .cmd-row>svg{flex:none;width:20px;height:20px;color:var(--text2)}
        .cmd-row[aria-selected="true"]>svg{color:var(--accent-text)}
        .cmd-row img{flex:none;width:36px;aspect-ratio:var(--carte-ratio);border-radius:var(--r-trait);object-fit:cover;background:var(--bg4)}
        .cmd-row>span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
        .cmd-row small{flex:none;max-width:40%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text2);font-size:var(--t-s)}
        .cmd-row.serie{min-height:64px}
        .pal-rien{padding:var(--sp-6) var(--sp-5);color:var(--text2);text-align:center}
        .pal-rien .btn{margin-top:var(--sp-4)}
        .pal-aide{flex:none;display:flex;gap:var(--sp-5);padding:var(--sp-3) var(--sp-5);background:var(--bg3);color:var(--text2);font-size:var(--t-s)}
        .pal-touche{display:inline-grid;place-items:center;box-sizing:border-box;min-width:24px;height:24px;padding:0 var(--sp-2);border-radius:var(--r-trait);background:var(--bg4);color:var(--text);font-family:var(--font-body);font-size:var(--t-s);font-weight:600}
        html[data-encre] .cmd-row[aria-selected="true"],html[data-theme="contrast"] .cmd-row[aria-selected="true"]{outline:2px solid var(--text);outline-offset:-2px}
        html[data-encre] .pal-touche,html[data-theme="contrast"] .pal-touche{border:1px solid var(--text)}
        .mh-modal.touches{width:min(760px,94vw)}
        .touches-listes{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(280px,100%),1fr));gap:var(--sp-5) var(--sp-7);margin-top:var(--sp-4)}
        .touches h3{margin:0 0 var(--sp-2);color:var(--text2);font-family:var(--font-body);font-size:var(--t-s);font-weight:500}
        .touches ul{margin:0;padding:0;list-style:none}
        .touches li{display:flex;align-items:center;justify-content:space-between;gap:var(--sp-4);min-height:36px}
        .touches li>span:last-child{flex:none;display:flex;gap:var(--sp-1)}
        @media (max-width:640px){
          .mh-modal-veil:has(>.palette){align-items:flex-end;padding:calc(40px + var(--zone-haut)) 0 0}
          .mh-modal-veil>.mh-modal.palette.palette{height:100%;max-height:none}
          .pal-aide{display:none}
          .pal-liste{padding:0 var(--page-cote) calc(var(--sp-5) + var(--zone-bas))}
          .pal-titre{padding:var(--sp-3) 0 var(--sp-2)}
          .cmd-row{padding:var(--sp-1) var(--sp-2)}
          .cmd-row[aria-selected="true"]:not(:focus-visible){background:none}
          .cmd-row:active{background:var(--bg4)}
          .cmd-row[aria-selected="true"]>svg{color:var(--text2)}
          .pal-tuiles{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--sp-2)}
          .pal-tuiles>.pal-titre{grid-column:1/-1}
          .pal-tuiles>.cmd-row{flex-direction:column;justify-content:center;gap:var(--sp-2);min-height:92px;padding:var(--sp-3) 0;border-radius:var(--r-carte);background:var(--bg3);font-size:var(--t-s);line-height:1.25;text-align:center;hyphens:auto}
          .pal-tuiles>.cmd-row[aria-selected="true"]:not(:focus-visible){background:var(--bg3)}
          .pal-tuiles>.cmd-row>span{flex:none;max-width:100%;white-space:normal}
          .pal-tuiles>.cmd-row>svg{width:24px;height:24px;color:var(--text)}
        }`);

    const GROUPES = { pages: 'Aller à', actions: 'Actions', miennes: 'Ta bibliothèque', sources: 'Dans les sources' };
    const plat = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const telephone = () => window.matchMedia?.('(max-width: 640px)').matches;

    function destinations() {
        const I = MH.icon;
        const pages = [
            { label: 'Accueil', icon: I('home'), go: 'accueil.html', barre: true },
            { label: 'Catalogue', icon: I('catalogue'), go: 'catalogue.html', barre: true },
            { label: 'Ma bibliothèque', icon: I('book'), go: 'bibliotheque.html', barre: true },
            { label: 'Journal de lecture', icon: I('bookmark'), go: 'notes.html' },
            { label: 'Recherche globale', icon: I('search'), go: 'recherche.html', barre: true },
            { label: 'Calendrier des sorties', icon: I('calendar'), go: 'calendrier.html' },
            { label: 'Tendances', icon: I('flame'), go: 'tendances.html' },
            { label: 'Parcours de lecture', icon: I('target'), go: 'parcours.html' },
            { label: 'Clubs de lecture', icon: I('comment'), go: 'clubs.html' },
            { label: 'Collection papier', icon: I('layers'), go: 'tomes.html' },
            { label: 'Historique de lecture', icon: I('horloge'), go: 'historique.html' },
            { label: 'Statistiques', icon: I('chart'), go: 'stats.html' },
            { label: 'Collections', icon: I('folder'), go: 'collections.html' },
            { label: 'Sources', icon: I('puzzle'), go: 'sources.html' },
            { label: 'Téléchargements', icon: I('download'), go: 'downloads.html' },
            { label: 'Paramètres', icon: I('gear'), go: 'parametres.html' },
            { label: 'Quoi de neuf', icon: I('star'), go: 'versions.html' },
            { label: 'Régler Inko pas à pas', icon: I('coches'), go: 'bienvenue.html' },
            { label: 'Centre d’aide', icon: I('fileText'), go: 'aide.html' },
        ];
        const tele = document.documentElement.hasAttribute('data-tele');
        const theme = document.documentElement.getAttribute('data-theme'), sombre = theme === 'dark' || theme === 'amoled';
        const actions = [
            { label: 'Reprendre ma lecture', icon: I('play'), act: async () => { const t = await MH.lastReadTarget?.(); if (t) location.href = t.href; else MH.toast('Aucune lecture en cours'); } },
            { label: 'Lecture aléatoire', icon: I('dice'), act: () => document.getElementById('navRandom')?.click() },
            { label: 'Vérifier les nouveaux chapitres', icon: I('refresh'), act: () => MH.checkUpdates({ force: true }) },
            { label: 'Lecture privée', icon: I('incognito'), tag: MH.isIncognito() ? 'Activée' : '', act: () => MH.toggleIncognito() },
            // Le contraste élevé est un choix de confort : on n'en sort pas d'un appui.
            ...(theme === 'contrast' ? [] : [{ label: sombre ? 'Passer en thème clair' : 'Passer en thème sombre', icon: I(sombre ? 'soleil' : 'moon'), act: () => window.Theme.set(sombre ? 'light' : 'dark') }]),
            { label: 'Mode télévision', icon: I('ecran'), tag: tele ? 'Activé' : '', act: () => {
                try { localStorage.setItem('inko_tele', tele ? '0' : '1'); location.reload(); } catch (e) { MH.toast('Le stockage de ce navigateur est bloqué.'); }
            } },
            { label: 'Télécommande', icon: I('telephone'), act: () => MH.ouvrirTelecommande() },
            // L'application Android n'a pas d'impression.
            ...(window.Capacitor ? [] : [{ label: 'Imprimer cette page', icon: I('fileText'), act: () => window.print() }]),
            // UX-05 : l'aide existait (touche ?) mais rien ne la montrait.
            { label: 'Raccourcis clavier (?)', icon: I('zap'), act: () => MH.executerRaccourci('aide') },
        ];
        return pages.map((p) => ({ ...p, groupe: 'pages' })).concat(actions.map((a) => ({ ...a, groupe: 'actions' })));
    }

    /* ── Palette de commandes (Ctrl/Cmd+K) ──────────────── */
    window.MH.openCommandPalette = function () {
        if (document.getElementById('cmdPalette')) return;
        const nav = destinations();
        const { boite, fermer } = MH.fenetre(`
            <div class="pal-champ">
                ${MH.icon('search', 20)}
                <input id="cmdInput" type="text" role="combobox" aria-expanded="true" aria-controls="cmdList" aria-autocomplete="list"
                    aria-label="Chercher une série, une page ou une action" placeholder="Série, page ou action" autocomplete="off" spellcheck="false">
                <button type="button" class="header-icon-btn" id="cmdFermer" aria-label="Fermer">${MH.icon('fermer', 20)}</button>
            </div>
            <div class="pal-liste" id="cmdList" role="listbox" aria-label="Résultats"></div>
            <div class="pal-aide" aria-hidden="true">
                <span><kbd class="pal-touche">↑</kbd> <kbd class="pal-touche">↓</kbd> choisir</span>
                <span><kbd class="pal-touche">Entrée</kbd> ouvrir</span>
                <span><kbd class="pal-touche">Échap</kbd> fermer</span>
            </div>`, { classe: 'palette', titre: 'Aller à une page ou chercher une série', surFermeture: () => boite.removeAttribute('id') });
        boite.id = 'cmdPalette';
        const input = boite.querySelector('#cmdInput');
        const list = boite.querySelector('#cmdList');
        let items = [], sel = 0, seq = 0;
        boite.querySelector('#cmdFermer').addEventListener('click', () => fermer());

        const rangee = (it, i) => {
            const dedans = `${it.cover ? `<img src="${MH.cover(it.cover)}" alt="" data-repli="cacher">` : it.icon}<span>${esc(it.label)}</span>${it.tag ? `<small>${esc(it.tag)}</small>` : ''}`;
            const balise = it.go ? 'a' : 'div';
            return `<${balise} class="cmd-row${it.cover ? ' serie' : ''}" role="option" id="cmd-${i}" data-i="${i}" tabindex="-1" aria-selected="false"${it.go ? ` href="${esc(it.go)}"` : ''}>${dedans}</${balise}>`;
        };
        const choisir = (i, suivre) => {
            sel = Math.max(0, Math.min(items.length - 1, i));
            list.querySelector('[aria-selected="true"]')?.setAttribute('aria-selected', 'false');
            const r = list.querySelector(`[data-i="${sel}"]`);
            if (!r) { input.removeAttribute('aria-activedescendant'); return; }
            r.setAttribute('aria-selected', 'true');
            input.setAttribute('aria-activedescendant', r.id);
            // Au premier rang, on montre aussi le titre du groupe.
            if (suivre) { if (sel === 0) list.scrollTop = 0; else r.scrollIntoView({ block: 'nearest' }); }
        };
        const paint = () => {
            const q = input.value.trim();
            const groupes = [...new Set(items.map((it) => it.groupe))];
            // DS-07 : rien ici ne veut pas dire rien du tout — on propose
            // la recherche dans les sources.
            list.innerHTML = groupes.map((g) => `<div class="pal-groupe${g === 'pages' && !q ? ' pal-tuiles' : ''}" role="group" aria-labelledby="pal-${g}">
                    <h2 class="pal-titre" id="pal-${g}">${GROUPES[g]}</h2>${items.map((it, i) => (it.groupe === g ? rangee(it, i) : '')).join('')}</div>`).join('')
                || `<div class="pal-rien">Aucun résultat<br><a class="btn btn-ghost btn-sm" href="recherche.html?q=${encodeURIComponent(q)}">Chercher « ${esc(q)} » dans les sources</a></div>`;
            choisir(sel);
        };
        list.addEventListener('mousemove', (e) => { const r = e.target.closest('.cmd-row'); if (r && +r.dataset.i !== sel) choisir(+r.dataset.i); });
        list.addEventListener('click', (e) => {
            const r = e.target.closest('.cmd-row');
            if (!r || (r.href && (e.ctrlKey || e.metaKey || e.shiftKey))) return;
            e.preventDefault();
            run(items[+r.dataset.i]);
        });
        const run = (it) => {
            if (!it) return;
            // La fenêtre a posé une entrée d'historique (bouton retour) : la page
            // choisie prend sa place, et « retour » ramène ici du premier coup.
            const posee = !!window.history.state?.mhSurcouche;
            if (it.go) { if (posee) location.replace(it.go); else location.href = it.go; return; }
            // Agir pendant que l'historique revient annulerait une navigation.
            if (posee) window.addEventListener('popstate', () => setTimeout(it.act), { once: true });
            fermer();
            if (!posee) it.act();
        };
        const chercherIci = (q) => { const mots = plat(q).split(/\s+/); return nav.filter((n) => mots.every((m) => plat(n.label).includes(m))); };

        function deLaBiblio(q) {
            const mots = plat(q).split(/\s+/).filter(Boolean);
            return (window.Storage?.getCachedLibrary?.()?.favs || [])
                .filter(f => { const t = plat(f.title); return mots.every(m => t.includes(m)); }).slice(0, 6)
                .map(f => ({ groupe: 'miennes', label: f.title, cover: f.cover, icon: MH.icon('book'),
                    go: `serie.html?id=${encodeURIComponent(f.mangaId)}&source=${encodeURIComponent(f.source || 'mangadex')}` }));
        }

        // Ce qu'on a ici se filtre à chaque lettre : une frappe rapide suivie
        // d'Entrée ouvrait la première ligne d'avant. Seules les sources attendent.
        let t, miennes = [];
        function filtrer() {
            const q = input.value.trim();
            clearTimeout(t); seq++; sel = 0;
            // Au téléphone, la barre du bas mène déjà à ses cinq pages.
            if (!q) { items = telephone() ? nav.filter((n) => !n.barre) : nav.slice(); paint(); return; }
            // Les séries qu'on a déjà passent avant tout le reste, sans attendre le réseau.
            miennes = deLaBiblio(q);
            items = miennes.concat(chercherIci(q)); paint();
            t = setTimeout(() => chercherAilleurs(q, seq), 220);
        }
        async function chercherAilleurs(q, my) {
            const ids = new Set(miennes.map(m => m.go));
            try {
                const data = await API.mangas.search({ q, limit: 6 });
                if (my !== seq) return;
                const results = (data.results || []).map(m => ({
                    groupe: 'sources', label: m.title, tag: m.author || '', cover: m.coverThumb || m.cover, icon: MH.icon('book'),
                    go: `serie.html?id=${encodeURIComponent(m.id)}&source=${encodeURIComponent(API.sources.current||'')}`,
                }));
                items = miennes.concat(chercherIci(q), results.filter(r => !ids.has(r.go))); paint();
            } catch (e) { window.MH?.err?.('palette.js', e); }
        }
        input.addEventListener('input', filtrer);
        input.addEventListener('keydown', e => {
            if (e.key === 'ArrowDown') { e.preventDefault(); choisir(sel + 1, true); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); choisir(sel - 1, true); }
            else if (e.key === 'Enter') { e.preventDefault(); run(items[sel]); }
        });
        filtrer();
        // Au doigt, la liste d'abord : le clavier en cacherait la moitié.
        if (window.matchMedia?.('(pointer: coarse)').matches) boite.focus({ preventScroll: true });
        else input.focus();
    };

    let aide = null;
    window.MH.aideRaccourcis = async function () {
        await MH.charger('assets/js/touches-lecteur.js').catch(e => MH.err('palette.js', e));
        if (aide) { aide.fermer(); return; }
        // L'aide lit la configuration REELLE : la presenter en dur la ferait
        // mentir des la premiere personnalisation.
        const partout = window.MH.raccourcis()
            .filter(r => r.touche)
            .map(r => [r.touche, r.label])
            .concat([['Ctrl+K', 'Palette de commandes'], ['Ctrl+Z', 'Annuler la dernière action'], ['Échap', 'Fermer']])
            .concat(window.__TAURI__ ? [['F11', 'Plein écran'], ['Ctrl++', 'Agrandir l’interface'], ['Ctrl+-', 'Réduire l’interface'], ['Ctrl+0', 'Taille normale']] : []);
        const deLecture = (window.MHTouches?.liste() || []).filter(r => r.touche)
            .map(r => [r.touche, r.label + (r.ou.length === 2 ? '' : r.ou[0] === 'images' ? ' (mangas)' : ' (romans)')]);
        const touches = (k) => (k.length > 1 ? k.split(/\+(?=.)/) : [k]).map((x) => `<kbd class="pal-touche">${esc(x)}</kbd>`).join('');
        const liste = (titre, l) => (l.length ? `<section><h3>${titre}</h3><ul>${l.map(([k, t]) => `<li><span>${esc(t)}</span><span>${touches(k)}</span></li>`).join('')}</ul></section>` : '');
        aide = MH.fenetre(`
            <div class="mh-modal-title">Raccourcis clavier</div>
            <div class="touches-listes">${liste('Partout', partout)}${liste('Dans les lecteurs', deLecture)}</div>
            <div class="mh-modal-actions">
                <a class="btn btn-ghost" href="parametres.html#shortcutsCard">Modifier</a>
                <button type="button" class="btn btn-secondary" id="mhShortcutsClose">Fermer</button>
            </div>`, { classe: 'touches', surFermeture: () => { aide.boite.removeAttribute('id'); aide = null; } });
        aide.boite.id = 'mhShortcuts';
        const bouton = aide.boite.querySelector('#mhShortcutsClose');
        bouton.addEventListener('click', () => aide?.fermer());
        bouton.focus({ preventScroll: true });
    };
})();
