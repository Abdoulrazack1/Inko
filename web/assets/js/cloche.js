// cloche.js — le panneau des notifications, et le rendu d'une notification
//
// Sorti de global.js (ARC-01). La cloche le charge à sa première ouverture ;
// notifications.html, qui s'en sert tout de suite, le déclare elle-même.
(function () {
    'use strict';
    if (window.MH.remplirCloche) return;
    const esc = (v) => window.MH.esc(v);
    const cover = (...a) => window.MH.cover(...a);

    function notifTimeAgo(d) {
        const s = Math.floor((Date.now() - new Date(d).getTime()) / 1000);
        if (s < 60) return "à l'instant";
        const m = Math.floor(s / 60); if (m < 60) return `${m} min`;
        const h = Math.floor(m / 60); if (h < 24) return `${h} h`;
        const j = Math.floor(h / 24); if (j < 30) return `${j} j`;
        return window.MH.date(d, 'courte');
    }
    /* Rendu partagé d'une notification (audit N2) : la cloche déroulante et
       la page notifications.html dupliquaient le même gabarit (icône par
       type, image, titre, corps, horodatage) — toute évolution devait être
       répliquée aux deux endroits. Source unique désormais. */
    window.MH.notifIconName = t => ({
        reply: 'comment', mention: 'comment',
        chapter: 'book', new_chapter: 'book', badge: 'award',
        recommandation: 'heart',   // SOC-04
        recherche_alerte: 'search',   // DEC-08
    }[t] || 'bell');
    window.MH.notifItemHTML = function (n, { variant = 'page', timeAgo } = {}) {
        const ago = (timeAgo || notifTimeAgo)(n.at);
        const iconName = window.MH.notifIconName(n.type);
        /* Audit AMEL-53 : une série qui publie trois fois entre deux visites
           occupait trois lignes. Elle n'en occupe plus qu'une, et la pastille
           dit combien de parutions elle recouvre — l'information perdue par le
           regroupement est ainsi rendue, sans reprendre la place. */
        // `aria-label` et pas seulement `title` : un lecteur d'écran annoncerait
        // sinon « Nouveau chapitre 8 », qui ne veut rien dire.
        const pastille = n.count > 1
            ? `<span class="nt-count" title="${n.count} parutions regroupées" aria-label="${n.count} parutions regroupées">${n.count}</span>` : '';
        if (variant === 'dropdown') {
            return `
                <a href="${esc(n.link || '#')}" data-nid="${n.id}" style="display:flex;gap:10px;padding:11px 14px;border-bottom:1px solid var(--border);text-decoration:none;color:inherit;background:${n.read ? 'transparent' : 'rgba(255,140,66,.07)'}">
                    ${n.image
                        ? `<img class="nt-cover" src="${cover(n.image)}" alt="" loading="lazy" style="flex:0 0 auto;width:34px;height:46px;object-fit:cover;border-radius:6px;background:var(--bg3)">`
                        : `<div style="flex:0 0 auto;color:var(--accent-text, var(--accent))">${window.MH.icon(iconName, 16)}</div>`}
                    <div style="min-width:0">
                        <div style="font-size:var(--t-s);font-weight:600;line-height:1.3">${esc(n.title || '')}${pastille}</div>
                        ${n.body ? `<div style="font-size:var(--t-xs);color:var(--text2);line-height:1.35;margin-top:2px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${esc(n.body)}</div>` : ''}
                        <div style="font-size:var(--t-xs);color:var(--text3);margin-top:3px">${ago}</div>
                    </div>
                </a>`;
        }
        // variant 'page' (notifications.html)
        return `
            <a class="nt-item ${n.read ? '' : 'unread'}" href="${esc(n.link || '#')}" data-nid="${n.id}">
                ${n.image
                    ? `<img class="nt-cover" src="${cover(n.image)}" alt="" loading="lazy" style="width:38px;height:52px;object-fit:cover;border-radius:7px;background:var(--bg3);flex:0 0 auto">`
                    : `<div class="nt-ico" style="color:var(--accent-text, var(--accent))">${window.MH.icon(iconName, 18)}</div>`}
                <div class="nt-body">
                    <div class="nt-title">${esc(n.title || '')}${pastille}</div>
                    ${n.body ? `<div class="nt-text">${esc(n.body)}</div>` : ''}
                    <div class="nt-when">${ago}</div>
                </div>
            </a>`;
    };

    window.MH.remplirCloche = async function (setNotifBadge) {
        const dd = document.getElementById('notifDropdown');
        if (!dd) return;
        dd.innerHTML = `<div style="padding:18px;text-align:center;color:var(--text3);font-size:var(--t-s)">Chargement…</div>`;
        let data = { items: [], unread: 0 };
        try { data = await window.API.notifications.list(30); } catch (e) { window.MH?.err?.('cloche.js', e); }
        setNotifBadge(data.unread || 0);
        const head = `<div style="display:flex;align-items:center;justify-content:space-between;padding:12px 14px;border-bottom:1px solid var(--border)">
            <strong style="font-size:var(--t-s)">Notifications</strong>
            <span style="display:flex;gap:12px;align-items:center">
                <button id="notifRefresh" title="Actualiser" aria-label="Actualiser les notifications" style="background:none;border:none;color:var(--text3);font-size:var(--t-xs);cursor:pointer;display:inline-flex;align-items:center;gap:4px">↻ Actualiser</button>
                ${data.items.length ? `<button id="notifMarkAll" style="background:none;border:none;color:var(--accent-text, var(--orange));font-size:var(--t-xs);cursor:pointer">Tout marquer lu</button>` : ''}
                <a href="notifications.html" style="color:var(--text3);font-size:var(--t-xs);text-decoration:none">Voir tout →</a>
            </span></div>`;
        if (!data.items.length) {
            // DS-07 : dire d'où viendront les notifications, et y mener.
            dd.innerHTML = head;
            dd.appendChild(window.MH.etatVide({
                titre: 'Aucune notification',
                texte: 'Les nouveaux chapitres des séries de ta bibliothèque s’afficheront ici.',
                densite: 'compact', niveau: 3,
                actions: [{ libelle: 'Ma bibliothèque', href: 'bibliotheque.html' }],
            }));
        } else {
            dd.innerHTML = head + data.items.map(n => window.MH.notifItemHTML(n, { variant: 'dropdown' })).join('');
            dd.querySelector('#notifMarkAll')?.addEventListener('click', async (e) => {
                e.preventDefault(); e.stopPropagation();
                try { await window.API.notifications.markAll(); } catch (_) { window.MH?.err?.('cloche.js', _); }
                setNotifBadge(0); window.MH.remplirCloche(setNotifBadge);
            });
            dd.querySelectorAll('[data-nid]').forEach(a => {
                a.addEventListener('click', () => { window.API.notifications.markRead(a.dataset.nid).catch(() => {}); });
            });
        }
        // Bouton Actualiser (refonte notifications, audit G.2) — présent aussi à vide
        dd.querySelector('#notifRefresh')?.addEventListener('click', (e) => {
            e.preventDefault(); e.stopPropagation();
            window.MH.remplirCloche(setNotifBadge);
        });
    };
})();
