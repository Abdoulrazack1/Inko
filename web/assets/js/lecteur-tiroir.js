// lecteur-tiroir.js — tiroir des chapitres du lecteur d’images (LEC-04)
//
// La liste déroulante de la barre montre des titres, rien d’autre : ni ce
// qui est lu, ni ce qui est téléchargé, et sur une série de mille chapitres
// on la fait défiler longtemps. Le tiroir s’ouvre sur le côté sans quitter
// la page, place le chapitre en cours au milieu, et se filtre par numéro ou
// par titre. `L` est l’état du lecteur, en lecture seule.
window.MHLecteur = window.MHLecteur || {};

/**
 * Les lignes du tiroir, dans l’ordre voulu, après le filtre.
 *
 * Un filtre fait de chiffres cherche le début du numéro (« 12 » trouve 12,
 * 120 et 12.5) ; sinon, il cherche dans le titre et le numéro, sans tenir
 * compte des accents ni des majuscules.
 * @param {{id:any, chapter:any, title?:string, volume?:any, versions?:any[]}[]} chapitres
 * @param {{lus?:Set<string>, dl?:Set<string>, courant?:any, filtre?:string, ordre?:'asc'|'desc'}} [options]
 */
window.MHLecteur.tiroirEntrees = function (chapitres, options) {
    'use strict';
    const o = options || {};
    const lus = o.lus || new Set(), dl = o.dl || new Set();
    const plat = s => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    const num = c => { const n = parseFloat(c.chapter); return Number.isFinite(n) ? n : null; };
    // Les chapitres sans numéro (« Extra ») restent à la fin dans les deux sens.
    const sens = o.ordre === 'asc' ? 1 : -1;
    const tries = [...(chapitres || [])].sort((a, b) => {
        const na = num(a), nb = num(b);
        if (na !== null && nb !== null) return (na - nb) * sens;
        if (na === null && nb === null) return 0;
        return na === null ? 1 : -1;
    });
    const f = plat(o.filtre);
    const chiffres = /^\d+([.,]\d*)?$/.test(f) ? f.replace(',', '.') : null;
    return tries.filter(c => {
        if (!f) return true;
        if (chiffres !== null) return String(c.chapter == null ? '' : c.chapter).startsWith(chiffres);
        return plat(c.chapter + ' ' + (c.title || '')).includes(f);
    }).map(c => ({
        id: String(c.id),
        numero: c.chapter == null ? '' : String(c.chapter),
        titre: c.title || '',
        volume: c.volume == null || c.volume === '' ? '' : String(c.volume),
        // Lu ou téléchargé dans une autre version compte aussi (FIC-04).
        lu: [c, ...(c.versions || [])].some(v => lus.has(String(v.id))),
        dl: [c, ...(c.versions || [])].some(v => dl.has(String(v.id))),
        courant: String(c.id) === String(o.courant),
    }));
};

window.MHLecteur.tiroir = function (L) {
    'use strict';
    const PREF_ORDRE = 'reader_tiroir_ordre';
    let fermerTiroir = () => {};
    let etat = null;   // { lus, dl } une fois lus

    const urlDe = id => `chapitre.html?manga=${encodeURIComponent(L.manga.id)}&chapter=${encodeURIComponent(id)}&source=${encodeURIComponent(API.sources.current)}`;
    const ordre = () => (window.Storage?.getPref(PREF_ORDRE) === 'asc' ? 'asc' : 'desc');

    async function lireEtats() {
        const connecte = window.API?.isLoggedIn?.();
        const [lusR, dlR] = await Promise.allSettled([
            connecte ? API.me.readChapters() : Promise.resolve({}),
            window.Downloads ? window.Downloads.list() : Promise.resolve([]),
        ]);
        const lus = new Set(((lusR.status === 'fulfilled' && lusR.value && lusR.value[L.manga.id]) || []).map(x => String(x.chapterId)));
        const dl = new Set((dlR.status === 'fulfilled' ? dlR.value || [] : [])
            .filter(d => String(d.mangaId) === String(L.manga.id)).map(d => String(d.chapterId)));
        return { lus, dl };
    }

    function rendre(panneau) {
        const liste = panneau.querySelector('#rtListe');
        const filtre = panneau.querySelector('#rtFiltre').value;
        const e = window.MHLecteur.tiroirEntrees(L.chapters, { ...etat, courant: L.currentChap?.id, filtre, ordre: ordre() });
        const unite = MH.unitLabel(API.sources.current, { short: true });
        const btnOrdre = panneau.querySelector('#rtOrdre');
        btnOrdre.textContent = ordre() === 'asc' ? 'Du premier au dernier' : 'Du dernier au premier';
        if (!e.length) {
            liste.innerHTML = MH.html`<p class="reader-tiroir-vide">Aucun chapitre ne correspond à « ${filtre} ».</p>`;
            return;
        }
        liste.innerHTML = e.map(x => MH.html`<a class="reader-tiroir-item${MH.brut(x.lu ? ' lu' : '')}${MH.brut(x.courant ? ' courant' : '')}"
            href="${urlDe(x.id)}"${MH.brut(x.courant ? ' aria-current="page"' : '')}>
            <span class="rt-num">${unite} ${x.numero}</span>
            <span class="rt-titre">${x.titre}${x.volume ? MH.html`<span class="rt-vol"> · vol. ${x.volume}</span>` : ''}</span>
            <span class="rt-marques">${MH.brut([
                x.lu ? '<span title="Lu" aria-label="lu">' + MH.icon('check', 14) + '</span>' : '',
                x.dl ? '<span title="Téléchargé sur cet appareil" aria-label="téléchargé">' + MH.icon('download', 14) + '</span>' : '',
            ].join(''))}</span></a>`).join('');
    }

    function centrer(panneau) {
        const c = panneau.querySelector('.reader-tiroir-item.courant');
        c?.scrollIntoView({ block: 'center' });
    }

    async function ouvrir() {
        const panneau = document.createElement('aside');
        panneau.id = 'readerTiroir';
        panneau.className = 'reader-tiroir';
        panneau.setAttribute('role', 'dialog');
        panneau.setAttribute('aria-label', 'Chapitres');
        panneau.innerHTML = MH.html`<div class="reader-tiroir-tete">
                <span class="reader-tiroir-titre" id="rtTitre">Chapitres · ${L.chapters.length}</span>
                <button class="reader-icon-btn" id="rtFermer" aria-label="Fermer la liste des chapitres">${MH.brut(MH.icon('fermer', 16))}</button>
            </div>
            <div class="reader-tiroir-outils">
                <input type="search" class="set-input" id="rtFiltre" placeholder="Numéro ou titre" aria-label="Chercher un chapitre" autocomplete="off">
                <button class="btn-ghost btn-sm" id="rtOrdre" type="button"></button>
            </div>
            <nav class="reader-tiroir-liste" id="rtListe" aria-label="Liste des chapitres"><div class="spinner-inline"></div></nav>`;
        document.body.appendChild(panneau);
        document.getElementById('btnChapTiroir')?.setAttribute('aria-expanded', 'true');

        const fermerReel = () => {
            document.getElementById('readerTiroir')?.remove();
            const b = document.getElementById('btnChapTiroir');
            b?.setAttribute('aria-expanded', 'false');
            b?.focus({ preventScroll: true });
        };
        fermerTiroir = window.MH?.surcouche ? MH.surcouche(fermerReel) : fermerReel;
        panneau.querySelector('#rtFermer').addEventListener('click', () => fermerTiroir());
        panneau.addEventListener('keydown', ev => {
            if (ev.key !== 'Escape') return;
            ev.preventDefault();
            ev.stopImmediatePropagation();
            fermerTiroir();
        });
        // Les touches du lecteur (flèches, N, P…) ne doivent pas partir
        // pendant qu’on tape un numéro dans le tiroir.
        panneau.addEventListener('keydown', ev => ev.stopPropagation());
        const filtre = panneau.querySelector('#rtFiltre');
        filtre.addEventListener('input', () => rendre(panneau));
        filtre.addEventListener('keydown', ev => {
            if (ev.key !== 'Enter') return;
            const premier = panneau.querySelector('.reader-tiroir-item');
            if (premier) location.href = premier.getAttribute('href');
        });
        panneau.querySelector('#rtOrdre').addEventListener('click', () => {
            window.Storage?.setPref(PREF_ORDRE, ordre() === 'asc' ? 'desc' : 'asc');
            rendre(panneau);
            centrer(panneau);
        });

        if (!etat) etat = await lireEtats();
        if (!panneau.isConnected) return;
        const nLus = L.chapters.filter(c => etat.lus.has(String(c.id))).length;
        panneau.querySelector('#rtTitre').textContent = `Chapitres · ${nLus} lu${nLus > 1 ? 's' : ''} sur ${L.chapters.length}`;
        rendre(panneau);
        centrer(panneau);
        filtre.focus({ preventScroll: true });
    }

    function basculerTiroir() {
        if (document.getElementById('readerTiroir')) { fermerTiroir(); return; }
        ouvrir();
    }

    return { basculerTiroir, fermerTiroir: () => fermerTiroir() };
};
