// lecture-tables.js — le sommaire d'un chapitre de roman, et la table des chapitres avec ce qui est lu
window.MHRoman = window.MHRoman || {};
window.MHRoman.tables = function (L) {
    'use strict';
    const MH = window.MH, API = window.API;

    // ── Sommaire du texte (audit AMEL-20) ────────────────────
    // Gutenberg renvoie le LIVRE ENTIER comme un seul « chapitre » (Moby Dick :
    // 19 222 nœuds, id `2701:full`). Le sommaire existe pourtant dans le
    // contenu, sous forme de titres — il n'était simplement pas exploité, si
    // bien qu'un défilement de bout en bout était la seule navigation possible.
    //
    // On ne DÉCOUPE pas le document en chapitres séparés : cela casserait la
    // progression déjà enregistrée (un pourcentage de défilement sur le tout),
    // la recherche du navigateur et la synthèse vocale. On l'INDEXE, ce qui
    // donne la même navigation sans rien invalider.
    let sections = [];

    // Reconnaît un intitulé de chapitre : « CHAPTER 12. », « Chapitre IV — »,
    // « Chapitre 3 : ... ». Volontairement strict — un faux positif place une
    // entrée absurde dans le sommaire, ce qui décrédibilise l'ensemble.
    const RE_CHAPITRE = /^(chapter|chapitre|chap\.)\s+([0-9]{1,4}|[ivxlcdm]{1,7})\b/i;

    function indexerSections(root) {
        sections = [];
        const bouton = document.getElementById('btnNovelToc');
        const masquer = () => { if (bouton) bouton.hidden = true; };

        // 1) Vrais titres, quand la source en fournit (certaines le font).
        let candidats = [...root.querySelectorAll('h1, h2, h3')]
            .filter(h => !h.classList.contains('novel-chap-title'))
            .map(h => ({ el: h, texte: (h.textContent || '').replace(/\s+/g, ' ').trim(),
                niveau: +h.tagName.slice(1) }));

        // 2) Sinon — cas de Gutenberg, qui ne renvoie QUE des <p> et des <br> —
        //    on lit les intitulés dans le texte des paragraphes.
        if (candidats.length < 3) {
            const paras = [...root.querySelectorAll('p')];
            const correspond = (p) => RE_CHAPITRE.test((p.textContent || '').trim());
            // Le livre commence par sa TABLE DES MATIÈRES, qui liste les mêmes
            // intitulés : sans filtre, chaque chapitre apparaîtrait deux fois
            // et le premier lien mènerait au sommaire, pas au texte.
            //
            // Règle retenue : garder la DERNIÈRE occurrence de chaque intitulé.
            // Le sommaire précède toujours le corps du livre, donc la dernière
            // occurrence est le vrai début de chapitre. Une règle plus fine —
            // « un intitulé suivi d'un autre intitulé appartient au sommaire » —
            // a été essayée et laissait passer la DERNIÈRE ligne du sommaire,
            // qui est suivie de prose : le sommaire s'ouvrait alors sur
            // « CHAPTER 135 » en première position.
            // Sans table des matières, chaque intitulé n'apparaît qu'une fois
            // et la règle est sans effet.
            const derniere = new Map();
            paras.forEach(p => {
                if (!correspond(p)) return;
                derniere.set((p.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase(), p);
            });
            candidats = [...derniere.values()]
                .map(p => ({ el: p, texte: (p.textContent || '').replace(/\s+/g, ' ').trim(), niveau: 2 }));
        }

        // Sous 3 entrées, un sommaire n'apporte rien et encombre la barre.
        if (candidats.length < 3) { masquer(); return; }

        candidats.forEach((c, i) => {
            if (!c.texte || c.texte.length > 120) return;
            if (!c.el.id) c.el.id = 'sec-' + i;
            sections.push({ id: c.el.id, texte: c.texte, niveau: c.niveau });
        });
        if (sections.length < 3) { masquer(); return; }
        if (bouton) {
            bouton.hidden = false;
            bouton.title = `Sommaire — ${sections.length} sections`;
            if (bouton.dataset.arme !== '1') {
                bouton.dataset.arme = '1';
                bouton.addEventListener('click', basculerSommaire);
            }
        }
    }

    function basculerSommaire() {
        const ex = document.getElementById('novelToc');
        if (ex) { ex.remove(); return; }
        const pop = document.createElement('div');
        pop.id = 'novelToc';
        pop.className = 'novel-toc-pop';
        pop.innerHTML = `<div class="rs-tete"><h2>Sommaire · ${sections.length} sections</h2>
            <button type="button" class="rs-close" id="tocClose" aria-label="Fermer le sommaire">${MH.icon('fermer')}</button></div>
            <div class="novel-toc-list">${sections.map(s =>
        `<button class="novel-toc-item lvl${s.niveau}" data-sec="${MH.esc(s.id)}">${MH.esc(s.texte)}</button>`).join('')}</div>`;
        document.body.appendChild(pop);
        pop.querySelector('#tocClose').addEventListener('click', () => pop.remove());
        pop.querySelectorAll('[data-sec]').forEach(b => b.addEventListener('click', () => {
            document.getElementById(b.dataset.sec)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            pop.remove();
        }));
    }

    // ── Table des chapitres avec avancement (ROM-09) ─────────
    //
    // Le sélecteur de chapitre disait les titres, pas où l'on en est. Le
    // panneau latéral montre, pour chaque chapitre, s'il est lu, téléchargé
    // sur cet appareil, annoté — les trois questions qu'on se pose avant de
    // sauter ailleurs dans un roman de plusieurs centaines de chapitres.
    /**
     * @param {{id:string, chapter:any, title?:string}[]} liste
     * @param {Set<string>} lus  @param {Set<string>} telecharges
     * @param {Map<string, number>} annotes  @param {string} courant
     */
    function etatsChapitres(liste, lus, telecharges, annotes, courant) {
        return [...liste].sort((a, b) => (parseFloat(a.chapter) || 0) - (parseFloat(b.chapter) || 0)).map(c => ({
            id: String(c.id),
            titre: c.title || ('Chapitre ' + c.chapter),
            lu: lus.has(String(c.id)),
            dl: telecharges.has(String(c.id)),
            notes: annotes.get(String(c.id)) || 0,
            courant: String(c.id) === String(courant),
        }));
    }
    function fermerTableChapitres() {
        document.getElementById('novelChapitres')?.remove();
        document.getElementById('btnNovelChapitres')?.setAttribute('aria-expanded', 'false');
    }
    async function basculerTableChapitres() {
        if (document.getElementById('novelChapitres')) { fermerTableChapitres(); return; }
        const panneau = document.createElement('aside');
        panneau.id = 'novelChapitres';
        panneau.className = 'novel-chap-panel';
        panneau.setAttribute('aria-label', 'Table des chapitres');
        panneau.innerHTML = MH.html`<div class="rs-tete"><h2 id="ncTitre">Chapitres · ${L.chapters.length}</h2>
            <button type="button" class="rs-close" id="ncFermer" aria-label="Fermer la table des chapitres">${MH.brut(MH.icon('fermer'))}</button></div>
            <div class="novel-chap-list" id="ncListe"><div class="spinner-inline"></div></div>`;
        document.body.appendChild(panneau);
        document.getElementById('btnNovelChapitres')?.setAttribute('aria-expanded', 'true');
        panneau.querySelector('#ncFermer').addEventListener('click', fermerTableChapitres);

        // Les trois sources se lisent en parallèle, et une qui échoue (hors
        // ligne, non connecté) laisse simplement sa marque absente.
        // Ouverte avant la fin de la connexion, elle annonçait « 0 lu » pour de bon.
        if (!window.API?.isLoggedIn?.()) await window.API?.ready;
        const connecte = window.API?.isLoggedIn?.();
        const [lusR, dlR, notesR] = await Promise.allSettled([
            connecte ? API.me.readChapters() : Promise.resolve({}),
            window.Downloads ? window.Downloads.list() : Promise.resolve([]),
            connecte ? API.me.notes({ manga: L.manga.id }) : Promise.resolve({ notes: [] }),
        ]);
        if (!panneau.isConnected) return;
        const lus = new Set(((lusR.status === 'fulfilled' && lusR.value && lusR.value[L.manga.id]) || []).map(x => String(x.chapterId)));
        const telecharges = new Set((dlR.status === 'fulfilled' ? dlR.value : []).filter(d => String(d.mangaId) === String(L.manga.id)).map(d => String(d.chapterId)));
        const annotes = new Map();
        ((notesR.status === 'fulfilled' && notesR.value && notesR.value.notes) || []).forEach(n => {
            if (n.chapterId) annotes.set(String(n.chapterId), (annotes.get(String(n.chapterId)) || 0) + 1);
        });
        const etats = etatsChapitres(L.chapters, lus, telecharges, annotes, L.currentChap.id);
        const nLus = etats.filter(e => e.lu).length;
        panneau.querySelector('#ncTitre').textContent = `Chapitres · ${nLus} lu${nLus > 1 ? 's' : ''} sur ${etats.length}`;
        const liste = panneau.querySelector('#ncListe');
        liste.innerHTML = etats.map(e => MH.html`<a class="novel-chap-item${e.lu ? ' lu' : ''}${e.courant ? ' courant' : ''}"
                href="${L.chapURL(e.id)}" data-chap="${e.id}"${e.courant ? MH.brut(' aria-current="true"') : ''}>
                <span class="nc-titre">${e.titre}</span>
                <span class="nc-marques">${MH.brut([
                    e.lu ? '<span class="nc-marque" title="Lu" aria-label="lu">' + MH.icon('check', 14) + '</span>' : '',
                    e.dl ? '<span class="nc-marque" title="Téléchargé sur cet appareil" aria-label="téléchargé">' + MH.icon('download', 14) + '</span>' : '',
                    e.notes ? `<span class="nc-marque" title="${e.notes} note${e.notes > 1 ? 's' : ''}" aria-label="${e.notes} note${e.notes > 1 ? 's' : ''}">✎${e.notes > 1 ? e.notes : ''}</span>` : '',
                ].join(''))}</span></a>`).join('');
        liste.querySelector('.courant')?.scrollIntoView({ block: 'center' });
        (liste.querySelector('.courant') || liste.querySelector('a'))?.focus({ preventScroll: true });
    }

    return { basculerTableChapitres, fermerTableChapitres, indexerSections };
};
