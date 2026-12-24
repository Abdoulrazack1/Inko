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
        cle_acces: 'cle',   // CPT-13
        recherche_alerte: 'search',   // DEC-08
        liste_partagee: 'folder', liste_ajout: 'folder',   // SOC-05
        club_invitation: 'comment', club_message: 'comment', club_etape: 'check',   // SOC-09
    }[t] || 'bell');
    /**
     * UXD-63 : la série d'abord, ce qui lui arrive dessous. Le hub écrit
     * « Nouveau chapitre » en titre et « Série · Chap. 12 » en texte : dix
     * lignes de suite commençaient par les mêmes mots.
     */
    function mots(n) {
        const titre = String(n.title || ''), corps = String(n.body || '');
        if (n.type !== 'new_chapter') return { titre, sous: corps };
        const retour = /^(.+) reprend : (chap\. .+)$/.exec(corps);
        if (retour) return { titre: retour[1], sous: `${titre} · ${retour[2]}` };
        const k = corps.lastIndexOf(' · ');
        if (k < 1) return { titre, sous: corps };
        const reste = corps.slice(k + 3), reprise = /\(reprends au (.+)\)$/.exec(reste);
        return { titre: corps.slice(0, k), sous: reprise ? `${titre} · reprends au ${reprise[1]}` : titre === 'Nouveau chapitre' ? reste : `${titre} · ${reste}` };
    }
    window.MH._motsNotif = mots;
    window.MH.notifItemHTML = function (n, /** @type {any} */ { timeAgo } = {}) {
        const m = mots(n);
        /* Audit AMEL-53 : plusieurs parutions d'une même série tiennent sur une
           ligne. Le texte dit d'ordinaire combien ; sinon, la pastille. */
        const pastille = n.count > 1 && !/\d/.test(n.title || '')
            ? `<span class="nt-count" title="${n.count} parutions regroupées" aria-label="${n.count} parutions regroupées">${n.count}</span>` : '';
        return `
            <a class="nt-item${n.read ? '' : ' unread'}" href="${esc(n.link || '#')}" data-nid="${n.id}">
                ${n.image
                    ? `<img class="nt-cover" src="${cover(n.image)}" alt="" loading="lazy">`
                    : `<span class="nt-ico">${window.MH.icon(window.MH.notifIconName(n.type), 20)}</span>`}
                <span class="nt-body">
                    <span class="nt-title">${n.read ? '' : '<span class="sr-only">Non lue</span>'}${esc(m.titre)}${pastille}</span>
                    ${m.sous ? `<span class="nt-text">${esc(m.sous)}</span>` : ''}
                </span>
                <span class="nt-when">${(timeAgo || notifTimeAgo)(n.at)}</span>
            </a>`;
    };

    window.MH.remplirCloche = async function (setNotifBadge) {
        const dd = document.getElementById('notifDropdown');
        if (!dd) return;
        dd.innerHTML = '<p class="nt-cloche-attente">Chargement…</p>';
        let data = { items: [], unread: 0 };
        try { data = await window.API.notifications.list(30); } catch (e) { window.MH?.err?.('cloche.js', e); }
        setNotifBadge(data.unread || 0);
        const nonLues = data.items.some((n) => !n.read);
        const head = `<div class="nt-cloche-tete"><strong>Notifications</strong>
                <button type="button" class="nt-geste" id="notifRefresh" title="Actualiser" aria-label="Actualiser les notifications">${window.MH.icon('refresh', 16)}</button>
                ${nonLues ? `<button type="button" class="nt-geste" id="notifMarkAll" title="Tout marquer lu" aria-label="Tout marquer lu">${window.MH.icon('check', 18)}</button>` : ''}
            </div>`;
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
            dd.innerHTML = head + data.items.map(n => window.MH.notifItemHTML(n)).join('') + '<a class="nt-cloche-tout" href="notifications.html">Voir toutes les notifications</a>';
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
