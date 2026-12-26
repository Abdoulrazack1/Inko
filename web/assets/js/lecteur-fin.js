// lecteur-fin.js — la fin d'un chapitre : la suite, ou ce qu'il en est de la série
//
// Une seule carte, à deux endroits : sous la dernière planche, et par-dessus
// quand on tourne la page de trop (« façon Mihon »).
//
// `L` est l'état du lecteur, en LECTURE SEULE : seul chapitre.js le modifie.
window.MHLecteur = window.MHLecteur || {};
window.MHLecteur.fin = function (L) {
    'use strict';
    const MH = window.MH, API = window.API;
    const couverture = () => MH.cover(L.manga.coverThumb, L.manga.cover, MH.placeholderCover(L.manga.id));
    const fiche = () => `serie.html?id=${encodeURIComponent(L.manga.id)}&source=${encodeURIComponent(API.sources.current)}`;

    /** La carte. `c` : quand, titre, sous, note, bouton {texte, href, id}, second, signe [idéogramme, teinte], couv. */
    function carte(c) {
        return MH.html`<div class="fin-carte affiche${c.signe ? ' fin-carte--signe' : ''}" ${c.role ? MH.brut(`role="${c.role}"`) : ''}${c.signe ? MH.html` data-signe="${c.signe[0]}"` : ''}>
            <span class="decor" aria-hidden="true"><img src="${MH.brut(c.couv || couverture())}" alt=""></span>
            <img class="fin-couv" src="${MH.brut(c.couv || couverture())}" alt="">
            <div class="fin-texte">
                <p class="fin-quand">${c.quand}</p>
                <p class="fin-titre" id="${c.idTitre || ''}">${c.titre}</p>
                ${c.sous ? MH.html`<p class="fin-sous">${c.sous}</p>` : ''}
                ${c.note ? MH.html`<p class="fin-note">${c.note}</p>` : ''}
            </div>
            <div class="fin-actions"><a class="btn btn-primary fin-lire" ${c.id ? MH.html`id="${c.id}" ` : ''}href="${c.href}">${c.lire ? MH.brut(MH.icon('play')) : ''}${c.bouton}</a></div>
        </div>`;
    }

    /** Combien il en reste après celui-là. */
    function reste(chap) {
        const vus = new Set(L.chapitresTries().map((c) => String(c.chapter)));
        const l = [...vus], n = l.length - 1 - l.indexOf(String(chap.chapter));
        return n > 1 ? `Encore ${n} chapitres après celui-là` : n === 1 ? 'Encore un chapitre après celui-là' : 'C’est le dernier paru';
    }
    const suite = (chap, plus = {}) => carte({
        quand: 'À suivre', titre: `Chapitre ${chap.chapter}`, sous: chap.title && !/^chapitre\s*[\d.,]+$/i.test(chap.title) ? chap.title : '',
        note: reste(chap), bouton: 'Lire', lire: true, href: L.urlChapitre(chap), ...plus,
    });

    // Au dernier chapitre, le bloc « À suivre » disparaissait et la flèche
    // suivante restait grisée sans un mot : on ne savait pas si la série
    // était finie, en pause, ou si le suivant manquait.
    const FINS = {
        completed: { signe: ['完', 25], quand: 'Série terminée', titre: 'Tu es au bout', note: 'C’était le dernier chapitre.' },
        cancelled: { signe: ['止', 260], quand: 'Série arrêtée', titre: 'L’histoire s’arrête ici', note: 'La publication a été arrêtée : il n’y aura pas de suite.' },
        hiatus: { signe: ['休', 200], quand: 'Série en pause', titre: 'Tu es à jour', note: 'C’est le dernier chapitre paru pour l’instant.' },
        autre: { signe: ['待', 200], quand: 'Pas encore de suite', titre: 'Tu es à jour', note: 'C’est le dernier chapitre paru pour l’instant.' },
    };
    const finDeSerie = (plus = {}) => carte({ ...(FINS[L.manga?.status] || FINS.autre), sous: L.manga.title, bouton: 'Voir la fiche', href: fiche(), ...plus });

    // ── Sous la dernière planche ────────────────────────────
    function renderNextChapter() {
        const el = document.getElementById('readerNextChapter');
        if (!el) return;
        // Même voisin que les touches N et la transition de fin : ce bloc
        // triait par `a.chapter - b.chapter`, qui rend NaN sur « Extra » ou
        // « Bonus 1 » — il pouvait annoncer un autre chapitre que celui où
        // menait la flèche.
        const next = L.neighborChapter(1);
        if (!next) { el.innerHTML = finDeSerie({ role: 'status' }).toString(); ensuiteDansLaSaga(el); return; }
        const choix = (id, texte, oui) => MH.html`<label class="fin-choix"><input type="checkbox" class="bascule" role="switch" id="${id}"${oui ? MH.brut(' checked') : ''}><span>${texte}</span></label>`;
        el.innerHTML = MH.html`${suite(next, { id: 'btnNextChapterCTA' })}
            <div class="fin-choix-liste">
                ${choix('autoNextChap', 'Enchaîner automatiquement', L.autoNextActif())}
                ${choix('sauterLus', 'Sauter les chapitres déjà lus', window.Storage?.getPref('reader_sauter_lus') === '1')}
            </div>`.toString();
        document.getElementById('sauterLus')?.addEventListener('change', (e) => {
            window.Storage?.setPref('reader_sauter_lus', e.target.checked ? '1' : '0');
            L.chargerLus();
        });
        document.getElementById('autoNextChap')?.addEventListener('change', (e) => {
            window.Storage?.setPref('reader_autonext', e.target.checked ? '1' : '0');
            if (e.target.checked) L.armerEnchainement(next);
            else L.annulerEnchainement();
        });
        if (L.autoNextActif()) L.armerEnchainement(next);
    }

    // BIB-15 : une série finie n'est pas toujours la fin de l'histoire.
    async function ensuiteDansLaSaga(el) {
        // Le dernier chapitre peut s'afficher avant que la session soit ouverte.
        await API.ready?.catch?.(() => false);
        if (!API.isLoggedIn()) return;
        try {
            const favs = await API.me.favorites();
            if (!favs.find((f) => String(f.mangaId) === String(L.manga.id))?.saga) return;
            await MH.charger('assets/js/sagas.js');
            const f = MH.sagas.suivante(favs, L.manga.id);
            if (!f || !el.querySelector('.fin-carte')) return;
            el.innerHTML = carte({ quand: `Ensuite dans ${f.saga}`, titre: MH.sagas.titreDe(f), couv: MH.cover(f.cover, MH.placeholderCover(f.mangaId)),
                bouton: 'Ouvrir', href: MH.sagas.lien(f), role: 'status' }).toString();
        } catch (e) { MH.err?.('lecteur-fin.js', e); }
    }

    // ── Par-dessus, quand on tourne la page de trop ─────────
    function showChapterTransition(delta) {
        const cible = L.neighborChapter(delta), deja = document.getElementById('chapTransition');
        if (deja) { if (cible) L.goChapter(delta); return; }   // déjà affichée → confirme
        const avance = delta > 0;
        if (avance && L.rs.seuilLu !== 'manuel' && API.isLoggedIn()) L.markChapterRead();
        const ov = document.createElement('div');
        ov.id = 'chapTransition';
        ov.className = 'fin-voile';
        ov.setAttribute('role', 'dialog');
        ov.setAttribute('aria-modal', 'true');
        ov.setAttribute('aria-labelledby', 'ctTitre');
        const base = { idTitre: 'ctTitre', id: 'ctGo' };
        ov.innerHTML = MH.html`<div class="fin-boite">
            ${!cible ? (avance ? finDeSerie(base) : carte({ ...base, quand: 'Début', titre: 'C’est le premier chapitre', sous: L.manga.title, bouton: 'Voir la fiche', href: fiche() }))
                : suite(cible, avance ? base : { ...base, quand: 'Chapitre précédent', note: '' })}
            <div class="fin-reagir" hidden></div>
            <div class="fin-bas">
                <span class="fin-aide">${cible ? MH.html`Encore <kbd>${(L.rs.direction === 'rtl') === avance ? '←' : '→'}</kbd> pour continuer` : ''}</span>
                <button type="button" class="btn btn-ghost" id="ctStay">Rester ici</button>
            </div>
        </div>`.toString();
        document.body.appendChild(ov);
        const liberer = MH.piegerFocus(ov, { surEchap: () => fermer() });
        const fermer = () => { liberer?.(); ov.remove(); };
        ov.addEventListener('click', (e) => { if (e.target === ov) fermer(); });
        ov.querySelector('#ctStay').addEventListener('click', fermer);
        if (cible) ov.querySelector('#ctGo').addEventListener('click', (e) => { if (e.ctrlKey || e.metaKey) return; e.preventDefault(); L.goChapter(delta); });
        // SOC-07 : en pages, c'est ici que se finit un chapitre.
        if (avance) L.reagir(true).then((r) => {
            const zone = ov.querySelector('.fin-reagir'), choix = r?.choix();
            if (!choix || !ov.isConnected) return;
            zone.append(choix);
            zone.hidden = false;
        });
    }

    return { renderNextChapter, showChapterTransition };
};
