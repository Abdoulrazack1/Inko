// collection-detail.js — Détail d'une liste de lecture réelle
(function () {
    'use strict';
    let list = null;
    const listId = new URLSearchParams(location.search).get('id');

    document.addEventListener('DOMContentLoaded', () => {
        MH.initPage('collections');
        load();
    });

    async function load() {
        if (!API.isLoggedIn()) return renderGuard('Connecte-toi pour voir cette liste.');
        if (!listId)          return renderGuard('Liste introuvable.');
        let lists = [];
        try { lists = await API.me.lists(); }
        catch (e) {
            ['cdHero', 'cdTabs', 'cdSidebar'].forEach((id) => { document.getElementById(id).innerHTML = ''; });
            MH.poserEtatErreur('cdContent', e, { niveau: 1, onRetry: () => load() });
            return;
        }
        list = lists.find(l => String(l.id) === String(listId));
        if (!list) return renderGuard('Liste introuvable ou supprimée.');
        document.getElementById('pageTitle').textContent = `Inko — ${list.name}`;
        render();
    }

    // Même mesure que sur `liste.html` : sur ses deux chemins qui
    // n'aboutissent pas, la page n'avait AUCUN `h1`. Ses seuls titres
    // étaient les trois colonnes du pied de page — autant dire qu'elle
    // n'existait pas pour qui navigue par titre. Elle porte le sien, et
    // ses styles quittent les attributs `style` au passage.
    function renderGuard(msg) {
        document.getElementById('cdHero').innerHTML = '';
        document.getElementById('cdTabs').innerHTML = '';
        document.getElementById('cdSidebar').innerHTML = '';
        document.getElementById('cdContent').innerHTML = `
            <div class="card cd-garde">
                <h1 class="cd-garde-titre">Liste</h1>
                <p class="cd-garde-texte">${MH.esc(msg)}</p>
                <a href="collections.html" class="btn btn-primary btn-sm">← Mes listes</a>
            </div>`;
    }

    function render() {
        renderHero();
        document.getElementById('cdTabs').innerHTML = '';
        renderContent();
        renderSidebar();
    }

    function srcOf(m) { return m.source || API.sources.current; }

    function renderHero() {
        const el = document.getElementById('cdHero');
        const items = list.items || [];
        el.innerHTML = `
        <div class="cd-hero-inner">
            <div>
                <div class="cd-breadcrumb"><a href="collections.html">Mes listes</a> / <span>${MH.esc(list.name)}</span></div>
                <div class="cd-collection-type">${list.isPublic ? 'LISTE PUBLIQUE' : 'LISTE PRIVÉE'}</div>
                <h1 class="cd-title">${MH.esc(list.name)}</h1>
                ${list.description ? `<p class="cd-desc">${MH.esc(list.description)}</p>` : ''}
                <div class="cd-stats-row">
                    <div class="cd-stat"><div class="cd-stat-num ${MH.classeChiffre(items.length)}">${items.length}</div><div class="cd-stat-label">Séries</div></div>
                </div>
                <div class="cd-actions">
                    ${items.length ? `<a href="serie.html?id=${encodeURIComponent(items[0].id)}&source=${encodeURIComponent(srcOf(items[0]))}" class="btn btn-primary">Commencer</a>` : ''}
                    ${list.smart ? '' : '<button class="btn btn-secondary" id="cdAjouter">Ajouter une série</button>'}
                    <button class="btn btn-secondary" id="cdModifier">Modifier</button>
                    <button class="btn btn-secondary" id="cdShare">Partager</button>
                    <button class="btn btn-ghost" id="cdDelete">Supprimer la liste</button>
                </div>
            </div>
        </div>`;
        document.getElementById('cdAjouter')?.addEventListener('click', () => ajouterSerie());
        document.getElementById('cdModifier')?.addEventListener('click', () => window.MHListe.modifier(list, (x) => {
            Object.assign(list, x);
            document.getElementById('pageTitle').textContent = `Inko — ${list.name}`;
            renderHero(); renderSidebar();
        }));
        document.getElementById('cdShare')?.addEventListener('click', async () => {
            // collection-detail.html?id= est authentifiée : la copier ne partage
            // rien d'ouvrable par autrui. On renvoyait donc vers le PROFIL du
            // propriétaire — un lien où la liste n'est qu'une entrée parmi
            // d'autres, et qui n'ouvre rien du tout si le profil est privé.
            //
            // Audit AMEL-36 : liste.html?id= est l'adresse de la liste
            // elle-même, ouverte à tous, servie par la route publique
            // /api/lists/:id qui existait déjà sans consommateur.
            if (!list.isPublic) {
                MH.toast?.('Cette liste est privée. Rends-la publique pour pouvoir la partager.');
                return;
            }
            // Le serveur refuse aussi une liste publique quand le PROFIL est
            // privé — c'est voulu (rendre une liste publique ne doit pas
            // contourner la confidentialité du compte). Mais sans cet
            // avertissement, on copie un lien qui affichera « cette liste
            // n'existe pas » à tout le monde, sans jamais comprendre pourquoi.
            try {
                const st = await API.me.settings();
                if (st?.privacy?.privateProfile) {
                    const ok = await MH.confirm(
                        'Ton profil est réglé sur « privé » : le lien affichera « liste introuvable » '
                        + 'pour les autres, même si la liste est publique.\n\n'
                        + 'Copier le lien quand même ?',
                        { okText: 'Copier quand même', cancelText: 'Annuler' });
                    if (!ok) return;
                }
            } catch (e) { /* réglages indisponibles : on n'empêche pas le partage */ }
            const url = `${location.origin}/liste.html?id=${encodeURIComponent(list.id)}`;
            // SOC-03 : la feuille montre le lien en QR, avec la copie et le
            // partage du système. Elle remplace la simple copie.
            try {
                if (!MH.partagerLien) await MH.charger('assets/js/partage-qr.js');
                await MH.partagerLien({ titre: 'Partager la liste', url, texte: list.name });
            } catch (e) {
                if (navigator.clipboard) navigator.clipboard.writeText(url)
                    .then(() => MH.toast?.('Lien de partage copié')).catch(() => MH.toast?.(url));
                else MH.toast?.(url);
            }
        });
        document.getElementById('cdDelete')?.addEventListener('click', async () => {
            if (!await MH.confirm(`Supprimer la liste « ${list.name} » ?`, { danger: true, okText: 'Supprimer' })) return;
            try { await API.me.deleteList(list.id); MH.toast?.('Liste supprimée'); location.href = 'collections.html'; }
            catch (e) { MH.toast?.('Erreur : ' + e.message); }
        });
    }

    function ajouterSerie() {
        window.MHListe.ajouter(list, (it) => {
            list.items = [...(list.items || []).filter(x => String(x.id) !== String(it.id)), it];
            renderHero(); renderContent();
        });
    }

    let tri = window.Storage?.getPref?.('listeTri');
    if (!window.MHListe.TRIS[tri]) tri = 'manuel';

    function renderContent() {
        const el = document.getElementById('cdContent');
        const items = list.items || [];
        if (!items.length) {
            el.innerHTML = `
                <div class="card" style="padding:40px;text-align:center;color:var(--text2)">
                    <div style="font-size:var(--t-m);font-weight:600;color:var(--text);margin-bottom:6px">Cette liste est vide</div>
                    <div style="font-size:var(--t-s)">Cherche une série ici, ou ajoute-la depuis sa page avec « Ajouter à une liste ».</div>
                    ${list.smart ? '' : '<button type="button" class="btn btn-primary btn-sm cd-vide-ajout">Ajouter une série</button>'}
                </div>`;
            el.querySelector('.cd-vide-ajout')?.addEventListener('click', ajouterSerie);
            return;
        }
        el.innerHTML = `
            <div class="cd-barre"><span><strong>${items.length}</strong> série(s)</span>
                <label><span>Trier</span> <select id="cdTri">${Object.entries(window.MHListe.TRIS).map(([v, l]) => `<option value="${MH.esc(v)}"${v === tri ? ' selected' : ''}>${MH.esc(l)}</option>`).join('')}</select></label></div>
            <div class="cd-series-grid">
                ${window.MHListe.trier(items, tri).map(m => `
                <div class="cd-serie-card" ${tri === 'manuel' ? 'draggable="true"' : ''} data-id="${MH.esc(m.id)}">
                    <a href="serie.html?id=${encodeURIComponent(m.id)}&source=${encodeURIComponent(srcOf(m))}" class="cd-serie-card-cover" tabindex="-1" aria-hidden="true">
                        ${m.cover ? `<img src="${MH.cover(m.cover)}" alt="" loading="lazy" data-repli="${MH.esc(MH.placeholderCover(m.id))}">` : `<img src="${MH.esc(MH.placeholderCover(m.id))}" alt="">`}
                    </a>
                    <div class="cd-serie-card-title">${MH.esc(m.title || 'Sans titre')}</div>
                    <div class="cd-serie-card-actions">
                        <a href="serie.html?id=${encodeURIComponent(m.id)}&source=${encodeURIComponent(srcOf(m))}" class="btn btn-secondary btn-sm" style="flex:1">Ouvrir</a>
                        <button class="list-icon-btn" data-remove="${MH.esc(m.id)}" title="Retirer de la liste">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="15" height="15"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                        </button>
                    </div>
                </div>`).join('')}
            </div>`;
        el.querySelectorAll('[data-remove]').forEach(b => b.addEventListener('click', () => removeItem(b.dataset.remove)));
        document.getElementById('cdTri').addEventListener('change', (e) => {
            tri = e.target.value;
            window.Storage?.setPref?.('listeTri', tri);
            renderContent();
            document.getElementById('cdTri').focus();
        });
        // Glisser n'a de sens que dans l'ordre qu'on range soi-même.
        if (tri === 'manuel') armerReordonnancement(el.querySelector('.cd-series-grid'));
    }

    // ── Réordonnancement (audit AMEL-37) ─────────────────────
    // `list_items.position` servait DÉJÀ au tri (ORDER BY position, added_at)
    // mais aucune route ne l'écrivait : elle valait 0 partout, si bien que
    // l'ordre affiché était en réalité l'ordre d'ajout, sans moyen de le
    // changer. On range une liste de lecture par priorité, pas par date.
    function armerReordonnancement(grille) {
        if (!grille || grille.dataset.dnd === '1') return;
        grille.dataset.dnd = '1';
        let source = null;

        grille.addEventListener('dragstart', (e) => {
            source = e.target.closest('.cd-serie-card');
            if (!source) return;
            source.classList.add('cd-dragging');
            e.dataTransfer.effectAllowed = 'move';
            // Firefox n'amorce pas le glissement sans données attachées.
            try { e.dataTransfer.setData('text/plain', source.dataset.id); } catch (err) { /* noop */ }
        });
        grille.addEventListener('dragend', () => {
            source?.classList.remove('cd-dragging');
            grille.querySelectorAll('.cd-drop-before').forEach(x => x.classList.remove('cd-drop-before'));
            source = null;
        });
        grille.addEventListener('dragover', (e) => {
            if (!source) return;
            e.preventDefault();                       // sans ça, le dépôt est refusé
            const cible = e.target.closest('.cd-serie-card');
            grille.querySelectorAll('.cd-drop-before').forEach(x => x.classList.remove('cd-drop-before'));
            if (cible && cible !== source) cible.classList.add('cd-drop-before');
        });
        grille.addEventListener('drop', async (e) => {
            if (!source) return;
            e.preventDefault();
            const cible = e.target.closest('.cd-serie-card');
            grille.querySelectorAll('.cd-drop-before').forEach(x => x.classList.remove('cd-drop-before'));
            if (!cible || cible === source) return;
            grille.insertBefore(source, cible);

            const ordre = [...grille.querySelectorAll('.cd-serie-card')].map(c => c.dataset.id);
            // L'ordre local est réaligné AVANT l'appel : un rendu ultérieur
            // repartirait sinon de l'ancien tableau et annulerait visuellement
            // le déplacement qu'on vient de faire.
            list.items = ordre.map(id => (list.items || []).find(it => String(it.id) === String(id)))
                .filter(Boolean);
            try {
                await API.me.reorderList(list.id, ordre);
            } catch (err) {
                MH.toast?.('Ordre non enregistré : ' + err.message);
            }
        });
    }

    // Retirer une œuvre d'une liste n'avait aucun retour arrière, et c'est
    // le geste le plus facile à faire par erreur : un seul clic, sur une
    // carte, au milieu d'une grille.
    //
    // On remet l'œuvre À SA PLACE, pas à la fin. `addToList` ajoute en
    // queue ; sans le `reorderList` qui suit, « annuler » déplacerait
    // l'œuvre au lieu de la rendre — une annulation qui laisse une trace
    // n'en est pas une.
    async function removeItem(mangaId) {
        const items = list.items || [];
        const i = items.findIndex(it => String(it.id) === String(mangaId));
        const retiree = i >= 0 ? items[i] : null;
        const ordreAvant = items.map(it => String(it.id));
        try {
            await API.me.removeFromList(list.id, mangaId);
            list.items = items.filter(it => String(it.id) !== String(mangaId));
            renderHero(); renderContent();
        } catch (e) { MH.toast?.('Erreur : ' + e.message); return; }

        if (!retiree) { MH.toast?.('Retiré de la liste'); return; }
        MH.annuler(`« ${retiree.title || mangaId} » retiré de la liste.`, {
            surAnnulation: async () => {
                await API.me.addToList(list.id, mangaId, {
                    source: retiree.source, title: retiree.title, cover: retiree.cover,
                });
                list.items = [...(list.items || [])];
                list.items.splice(i, 0, retiree);
                // L'ordre d'avant, tel quel : il contient déjà l'œuvre au bon rang.
                try { await API.me.reorderList(list.id, ordreAvant); }
                catch (e) { MH.err?.('collection-detail.js', e); }
                renderHero(); renderContent();
                MH.toast?.('Remis dans la liste');
            },
        });
    }

    function renderSidebar() {
        const el = document.getElementById('cdSidebar');
        el.innerHTML = `
        <div class="cd-sidebar-block">
            <div class="cd-sidebar-title">À propos</div>
            <div style="font-size:var(--t-s);color:var(--text2);line-height:1.6">
                ${list.description ? MH.esc(list.description) : 'Aucune description.'}
            </div>
            <div style="margin-top:12px;font-size:var(--t-s);color:var(--text3)">
                ${list.isPublic ? 'Visible par tous' : 'Visible par toi seulement'}
                ${list.createdAt ? ` · créée le ${MH.date(list.createdAt)}` : ''}
            </div>
        </div>
        <div class="cd-sidebar-block">
            <a href="collections.html" class="btn btn-secondary btn-sm" style="width:100%">← Toutes mes listes</a>
        </div>`;
    }
})();
