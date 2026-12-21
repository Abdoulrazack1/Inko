// palette.js — palette de commandes (Ctrl+K) et aide des raccourcis (« ? »)
//
// Sorti de global.js (ARC-01) : chargé par `MH.charger` quand on s'en sert,
// pas par les 24 pages. Remplace la porte d'entrée du même nom.
(function () {
    'use strict';
    const MH = window.MH, esc = MH.esc;

    /* ── Palette de commandes (Ctrl/Cmd+K) ──────────────── */
    window.MH.openCommandPalette = function () {
        if (document.getElementById('cmdPalette')) return;
        const I = window.MH.icon;
        const nav = [
            { label: 'Accueil', icon: I('home'), go: 'accueil.html' },
            { label: 'Catalogue', icon: I('catalogue'), go: 'catalogue.html' },
            { label: 'Ma bibliothèque', icon: I('book'), go: 'bibliotheque.html' },
            { label: 'Journal de lecture', icon: I('bookmark'), go: 'notes.html' },
            { label: 'Recherche globale', icon: I('search'), go: 'recherche.html' },
            { label: 'Historique de lecture', icon: I('book'), go: 'historique.html' },
            { label: 'Statistiques', icon: I('chart'), go: 'stats.html' },
            { label: 'Collections', icon: I('folder'), go: 'collections.html' },
            { label: 'Sources', icon: I('puzzle'), go: 'sources.html' },
            { label: 'Paramètres', icon: I('gear'), go: 'parametres.html' },
            { label: 'Quoi de neuf', icon: I('star'), go: 'versions.html' },
            { label: 'Régler Inko pas à pas', icon: I('gear'), go: 'bienvenue.html' },
            { label: 'Centre d’aide', icon: I('book'), go: 'aide.html' },
            { label: 'Lecture aléatoire', icon: I('dice'), act: () => document.getElementById('navRandom')?.click() },
            { label: 'Reprendre ma lecture', icon: I('play'), act: async () => { const t = await window.MH.lastReadTarget?.(); if (t) location.href = t.href; else MH.toast('Aucune lecture en cours'); } },
            { label: 'Télécommande', icon: I('play'), act: () => window.MH.ouvrirTelecommande() },
            // UX-05 : l'aide existait (touche ?) mais rien ne la montrait.
            { label: 'Raccourcis clavier (?)', icon: I('gear'), act: () => window.MH.executerRaccourci('aide') },
        ];
        const ov = document.createElement('div');
        ov.id = 'cmdPalette';
        ov.style.cssText = 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:10000;background:rgba(0,0,0,.55);backdrop-filter:blur(3px);display:flex;align-items:flex-start;justify-content:center;padding-top:12vh';
        ov.innerHTML = `<div style="width:560px;max-width:92vw;background:var(--bg2);border:1px solid var(--border);border-radius:14px;box-shadow:0 24px 70px rgba(0,0,0,.55);overflow:hidden">
            <input id="cmdInput" type="text" placeholder="Rechercher un manga, aller à une page…" autocomplete="off"
                style="width:100%;box-sizing:border-box;background:var(--bg3);border:none;border-bottom:1px solid var(--border);color:var(--text);font-size:15px;padding:16px 18px;outline:none">
            <div id="cmdList" style="max-height:52vh;overflow-y:auto"></div>
            <div style="padding:8px 14px;font-size:11px;color:var(--text3);border-top:1px solid var(--border);display:flex;gap:14px">
                <span><kbd>↑↓</kbd> naviguer</span><span><kbd>↵</kbd> ouvrir</span><span><kbd>Échap</kbd> fermer</span></div>
        </div>`;
        document.body.appendChild(ov);
        const input = ov.querySelector('#cmdInput');
        const list = ov.querySelector('#cmdList');
        let items = [], sel = 0, seq = 0;
        const close = () => ov.remove();
        ov.addEventListener('click', e => { if (e.target === ov) close(); });

        const rowHTML = (it, i) => `<div class="cmd-row" data-i="${i}" style="display:flex;align-items:center;gap:12px;padding:11px 16px;cursor:pointer;${i===sel?'background:var(--bg4)':''}">
            ${it.cover ? `<img src="${MH.cover(it.cover)}" style="width:30px;height:40px;object-fit:cover;border-radius:4px" data-repli="cacher">` : `<span style="width:30px;text-align:center;font-size:17px">${it.icon||'•'}</span>`}
            <span style="flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:13.5px">${esc(it.label)}</span>
            ${it.tag ? `<span style="font-size:10.5px;color:var(--text3)">${esc(it.tag)}</span>` : ''}</div>`;
        const paint = () => {
            const q = input.value.trim();
            // DS-07 : rien ici ne veut pas dire rien du tout — on propose
            // la recherche dans les sources.
            list.innerHTML = items.map(rowHTML).join('') || `<div style="padding:18px;color:var(--text3);font-size:13px;text-align:center">Aucun résultat${q
                ? `<div style="margin-top:10px"><a class="btn btn-ghost btn-sm" href="recherche.html?q=${encodeURIComponent(q)}">Chercher « ${esc(q)} » dans les sources</a></div>` : ''}</div>`;
            list.querySelectorAll('.cmd-row').forEach(r => {
                r.addEventListener('mouseenter', () => { sel = +r.dataset.i; highlight(); });
                r.addEventListener('click', () => run(items[+r.dataset.i]));
            });
        };
        const highlight = () => list.querySelectorAll('.cmd-row').forEach((r,i) => r.style.background = i===sel ? 'var(--bg4)' : '');
        const run = (it) => { if (!it) return; close(); if (it.act) it.act(); else if (it.go) location.href = it.go; };
        const filterNav = (q) => nav.filter(n => n.label.toLowerCase().includes(q.toLowerCase()));

        async function update() {
            const q = input.value.trim();
            if (!q) { items = nav.slice(); sel = 0; paint(); return; }
            items = filterNav(q); sel = 0; paint();
            const my = ++seq;
            try {
                const data = await API.mangas.search({ q, limit: 6 });
                if (my !== seq) return;
                const results = (data.results || []).map(m => ({
                    label: m.title, tag: m.author || '', cover: m.coverThumb || m.cover,
                    go: `serie.html?id=${encodeURIComponent(m.id)}&source=${encodeURIComponent(API.sources.current||'')}`,
                }));
                items = filterNav(q).concat(results); paint();
            } catch (e) { window.MH?.err?.('global.js', e); }
        }
        let t; input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(update, 220); });
        ov.addEventListener('keydown', e => {
            if (e.key === 'Escape') { e.preventDefault(); close(); }
            else if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(items.length-1, sel+1); highlight(); list.querySelector(`[data-i="${sel}"]`)?.scrollIntoView({block:'nearest'}); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel-1); highlight(); list.querySelector(`[data-i="${sel}"]`)?.scrollIntoView({block:'nearest'}); }
            else if (e.key === 'Enter') { e.preventDefault(); run(items[sel]); }
        });
        update();
        setTimeout(() => input.focus(), 30);
    };

    window.MH.aideRaccourcis = function () {
        const ex = document.getElementById('mhShortcuts');
        if (ex) { ex.remove(); return; }
        // L'aide lit la configuration REELLE : la presenter en dur la ferait
        // mentir des la premiere personnalisation.
        const rows = window.MH.raccourcis()
            .filter(r => r.touche)
            .map(r => [r.touche, r.label])
            .concat([['Ctrl+K', 'Palette de commandes'], ['Echap', 'Fermer']]);
        const ov = document.createElement('div');
        ov.id = 'mhShortcuts';
        ov.style.cssText = 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:9999;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.55);backdrop-filter:blur(2px)';
        ov.innerHTML = `<div style="background:var(--bg2);border:1px solid var(--border);border-radius:14px;padding:22px 24px;min-width:300px;max-width:90vw;box-shadow:0 20px 60px rgba(0,0,0,.5)">
            <div style="font-family:var(--font-head);font-size:17px;font-weight:700;margin-bottom:14px">Raccourcis clavier</div>
            ${rows.map(([k, l]) => `<div style="display:flex;justify-content:space-between;align-items:center;gap:24px;padding:6px 0;font-size:13.5px;color:var(--text2)"><span>${l}</span><kbd style="background:var(--bg4);border:1px solid var(--border2);border-radius:6px;padding:2px 9px;font-family:var(--font-mono);color:var(--text)">${k}</kbd></div>`).join('')}
            <div style="text-align:right;margin-top:14px"><button class="btn btn-primary btn-sm" id="mhShortcutsClose">Fermer</button></div>
        </div>`;
        ov.addEventListener('click', (e) => { if (e.target === ov) ov.remove(); });
        document.body.appendChild(ov);
        document.getElementById('mhShortcutsClose')?.addEventListener('click', () => ov.remove());
    };
})();
