// ============================================================
// notes-bulle.js — les notes de bas de page s'ouvrent en bulle (ROM-13)
// ------------------------------------------------------------
// Dans un roman ou un EPUB, un appel de note « [12] » est un lien vers le bas
// du chapitre. Le suivre fait perdre sa ligne : on saute à la note, puis il
// faut retrouver où l'on était. Ici, toucher l'appel ouvre la note dans une
// bulle, juste à côté ; Échap, un toucher ailleurs ou un défilement la ferme.
// « Aller à la note » garde l'ancien comportement pour qui le veut.
//
// Un lien est un appel de note quand il renvoie DANS le texte et qu'il en a
// l'air : marqué comme tel par le livre (epub:type="noteref",
// role="doc-noteref"), posé en exposant, ou dont le texte est un court
// repère (1, [2], (iii), *, †).
//
// La bulle ne montre que le TEXTE de la note (textContent) : un livre ne
// glisse ni lien ni balise dans l'interface. Sans dépendance à global.js,
// parce que le lecteur de fichiers locaux ne le charge pas.
// ============================================================
(function () {
    'use strict';
    if (window.MHNotesBulle) return;

    const REPERE = /^[[(]?\s*(?:\d{1,4}|[ivxlc]{1,6}|[a-z]|[*†‡§¶]{1,3})\s*[\])]?$/i;
    const MAX = 1500;

    function cibleDe(lien, racine) {
        const href = lien.getAttribute('href') || '';
        if (!href.startsWith('#') || href.length < 2) return null;
        let id = href.slice(1);
        try { id = decodeURIComponent(id); } catch (e) { /* garde tel quel */ }
        const esc = (window.CSS && CSS.escape) ? CSS.escape(id) : id.replace(/["\\]/g, '\\$&');
        const c = racine.querySelector(`[id="${esc}"]`) || racine.querySelector(`a[name="${esc}"]`);
        return c && c !== lien && !c.contains(lien) ? c : null;
    }

    /** Ce lien est-il un appel de note ? */
    function estAppel(lien, racine) {
        if (!lien || lien.tagName !== 'A' || !cibleDe(lien, racine)) return false;
        if (lien.hasAttribute('data-noteref') || lien.getAttribute('role') === 'doc-noteref') return true;
        const type = lien.getAttributeNS?.('http://www.idpf.org/2007/ops', 'type') || lien.getAttribute('epub:type') || '';
        if (/\bnoteref\b/.test(type)) return true;
        const texte = (lien.textContent || '').trim();
        if (!texte || texte.length > 8) return false;
        return REPERE.test(texte) || !!lien.closest('sup');
    }

    /** Le texte de la note : la cible, ou son paragraphe si elle n'est qu'une ancre vide. */
    function texteNote(cible, lien) {
        let bloc = cible;
        if (!(cible.textContent || '').trim() || (cible.tagName === 'A' && cible.textContent.trim().length < 6)) {
            bloc = cible.closest('p, li, aside, dd, div, section, blockquote') || cible.parentElement || cible;
        }
        const copie = bloc.cloneNode(true);
        copie.querySelectorAll('script, style').forEach((n) => n.remove());
        // Le lien de retour (« ↩ », « [1] » qui renvoie à l'appel) n'a rien à faire dans la bulle.
        const idAppel = lien.id || lien.getAttribute('name') || '';
        copie.querySelectorAll('a[href]').forEach((a) => {
            const h = a.getAttribute('href') || '';
            const t = (a.textContent || '').trim();
            if ((idAppel && h === '#' + idAppel) || /^[↩↑^]+$/.test(t) || /^(retour|back|return)$/i.test(t)) a.remove();
        });
        const t = (copie.textContent || '').replace(/\s+/g, ' ').trim()
            .replace(/^[[(]?\s*(?:\d{1,4}|[ivxlc]{1,6}|[*†‡]{1,3})\s*[\])]?[.:]?\s+/i, '');
        return t.length > MAX ? t.slice(0, MAX - 1) + '…' : t;
    }

    let ouverte = null;
    function fermer() {
        if (!ouverte) return;
        const { bulle, lien, nettoyer } = ouverte;
        ouverte = null;
        nettoyer();
        bulle.remove();
        lien.setAttribute('aria-expanded', 'false');
    }

    function ouvrir(lien, racine) {
        fermer();
        const cible = cibleDe(lien, racine);
        const texte = cible && texteNote(cible, lien);
        if (!texte) return false;
        const doc = lien.ownerDocument;
        const bulle = doc.createElement('div');
        bulle.className = 'note-bulle';
        bulle.setAttribute('role', 'dialog');
        bulle.setAttribute('aria-label', 'Note');
        bulle.id = 'noteBulle';
        const p = doc.createElement('p');
        p.className = 'note-bulle-texte';
        p.textContent = texte;
        const aller = doc.createElement('button');
        aller.type = 'button';
        aller.className = 'note-bulle-aller';
        aller.textContent = 'Aller à la note';
        aller.addEventListener('click', () => { fermer(); cible.scrollIntoView({ block: 'center' }); });
        bulle.append(p, aller);
        doc.body.appendChild(bulle);

        // Sous l'appel, ou au-dessus s'il n'y a pas la place ; jamais hors de l'écran.
        const r = lien.getBoundingClientRect();
        const l = Math.min(360, window.innerWidth - 16);
        bulle.style.width = l + 'px';
        bulle.style.left = Math.max(8, Math.min(window.innerWidth - l - 8, r.left + r.width / 2 - l / 2)) + 'px';
        const h = bulle.offsetHeight;
        const dessous = r.bottom + 8 + h <= window.innerHeight || r.top - 8 - h < 0;
        bulle.style.top = (dessous ? r.bottom + 8 : r.top - 8 - h) + 'px';

        lien.setAttribute('aria-expanded', 'true');
        lien.setAttribute('aria-controls', bulle.id);
        const surTouche = (e) => { if (e.key === 'Escape') { e.stopPropagation(); fermer(); lien.focus(); } };
        const ailleurs = (e) => { if (!bulle.contains(e.target) && e.target !== lien && !lien.contains(e.target)) fermer(); };
        // Un défilement de plus de quelques pixels : la bulle ne suit pas, elle part.
        const y0 = window.scrollY;
        const defile = () => { if (Math.abs(window.scrollY - y0) > 40) fermer(); };
        doc.addEventListener('keydown', surTouche, true);
        doc.addEventListener('pointerdown', ailleurs, true);
        window.addEventListener('scroll', defile, { passive: true });
        ouverte = {
            bulle, lien,
            nettoyer: () => {
                doc.removeEventListener('keydown', surTouche, true);
                doc.removeEventListener('pointerdown', ailleurs, true);
                window.removeEventListener('scroll', defile);
            },
        };
        aller.focus({ preventScroll: true });
        return true;
    }

    /**
     * Arme `racine` : un clic sur un appel de note ouvre la bulle. Un seul
     * écouteur par racine, quel que soit le nombre de chapitres affichés.
     * Rend le nombre d'appels trouvés dans le contenu actuel.
     */
    function armer(racine) {
        if (!racine) return 0;
        fermer();
        if (!racine.dataset.notesBulle) {
            racine.dataset.notesBulle = '1';
            racine.addEventListener('click', (e) => {
                const lien = e.target.closest?.('a[href^="#"]');
                if (!lien || !racine.contains(lien) || !estAppel(lien, racine)) return;
                if (ouverte && ouverte.lien === lien) { e.preventDefault(); fermer(); return; }
                if (ouvrir(lien, racine)) e.preventDefault();
            });
        }
        let n = 0;
        racine.querySelectorAll('a[href^="#"]').forEach((a) => {
            if (!estAppel(a, racine)) return;
            n++;
            a.classList.add('note-appel');
            a.setAttribute('aria-haspopup', 'dialog');
            a.setAttribute('aria-expanded', 'false');
        });
        return n;
    }

    window.MHNotesBulle = { armer, estAppel, texteNote, fermer, REPERE };
})();
