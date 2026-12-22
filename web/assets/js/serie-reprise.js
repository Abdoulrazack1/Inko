// ============================================================
// serie-reprise.js — « Où en étais-tu ? » (FIC-16)
// ------------------------------------------------------------
// On rouvre une série laissée il y a trois semaines et on ne sait plus ce qui
// s'y passait. La fiche montre alors les dernières planches vues (ou, pour un
// roman, les dernières phrases lues) et la dernière note qu'on a prise.
//
// Rien ne vient d'un résumé écrit ailleurs, et rien ne dépasse l'endroit où
// l'on s'est arrêté : ni une page plus loin, ni la note d'un chapitre suivant.
//
// Chargé par serie.js quand la dernière lecture date de plus de deux semaines,
// ou quand on le demande dans « ⋯ ».
// ============================================================
(function () {
    'use strict';

    const PLANCHES = 5;
    const EXTRAIT = 340;
    const CLE = 'mh_reprise_masquee';

    const nombre = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };

    /** Le chapitre juste avant celui de numéro `n`, ou `null`. */
    function precedent(chapitres, n) {
        if (n == null) return null;
        return chapitres.filter((c) => nombre(c.chapter) != null && nombre(c.chapter) < n)
            .sort((a, b) => nombre(b.chapter) - nombre(a.chapter))[0] || null;
    }

    /**
     * Les dernières phrases avant `pct` % du texte, jamais au-delà.
     * Coupées au début d'une phrase quand il y en a un, sinon à un mot.
     */
    function extrait(texte, pct) {
        const lu = texte.slice(0, Math.floor(texte.length * Math.min(100, Math.max(0, pct)) / 100));
        // La phrase entamée ne se termine pas : on s'arrête à la dernière finie.
        const fin = Math.max(...['. ', '! ', '? ', '… ', '.\n', '!\n', '?\n', '…\n', '»\n'].map((s) => lu.lastIndexOf(s)));
        const jusque = (fin > lu.length / 2 ? lu.slice(0, fin + 1) : lu).trim();
        if (jusque.length <= EXTRAIT) return jusque;
        const bout = jusque.slice(-EXTRAIT);
        const debut = bout.search(/[.!?…»]\s+\S/);
        return debut >= 0 && debut < EXTRAIT / 2 ? bout.slice(debut + 1).trim() : '…' + bout.slice(bout.indexOf(' ') + 1);
    }

    /** La note la plus récente parmi celles prises jusqu'au chapitre `n`. */
    function derniereNote(notes, n) {
        return (notes || []).filter((x) => String(x?.body || '').trim() && nombre(x.chapterNum) != null && (n == null || nombre(x.chapterNum) <= n))
            .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0] || null;
    }

    const lireMasquees = () => { try { return JSON.parse(localStorage.getItem(CLE) || '{}'); } catch (e) { return {}; } };
    /** Masquée pour CETTE pause : après une nouvelle lecture, elle peut revenir (serie.js relit la clé). */
    function masquer(id, progress) {
        const restes = Object.entries(lireMasquees()).filter(([k]) => k !== id).slice(-49);
        try { localStorage.setItem(CLE, JSON.stringify(Object.fromEntries([...restes, [id, String(progress.updatedAt)]]))); } catch (e) { /* stockage plein : elle reviendra */ }
    }

    /** Le texte d'un chapitre de roman, sans ses balises. */
    function enTexte(html) {
        const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
        doc.querySelectorAll('script, style, rt, rp').forEach((e) => e.remove());
        doc.querySelectorAll('br').forEach((e) => e.replaceWith('\n'));
        const blocs = [...doc.body.querySelectorAll('p, li, blockquote, h1, h2, h3, h4')].filter((e) => !e.querySelector('p, li'));
        return (blocs.length ? blocs.map((e) => e.textContent) : [doc.body.textContent]).map((t) => t.replace(/[ \t\u00a0]+/g, ' ').trim()).filter(Boolean).join('\n');
    }

    /**
     * @param {HTMLElement} zone
     * @param {{ mangaId: string, source: string, progress: any, chapitres: () => Promise<any[]>, demande: boolean }} o
     */
    async function poser(zone, { mangaId, source, progress, chapitres, demande }) {
        const { MH, API } = window;
        const roman = MH.isNovelSource(source), n = nombre(progress.chapter);
        const unite = MH.unitLabel(source);
        const page = Number(progress.page) || 0;
        // À peine entamé : ce dont on a besoin, c'est de la fin du précédent.
        const avant = page <= (roman ? 5 : 2) ? precedent(await chapitres().catch(() => []), n) : null;
        const montre = avant ? { id: avant.id, chapter: avant.chapter } : { id: progress.chapterId, chapter: progress.chapter };

        const [contenu, notes] = await Promise.all([
            (roman ? API.mangas.text(montre.id) : API.mangas.pages(montre.id)).catch(() => null),
            API.me.notes({ manga: mangaId, limit: 200 }).then((r) => r?.notes || []).catch(() => []),
        ]);
        const toutes = (!roman && contenu?.pages) || [];
        const fin = avant ? toutes.length : Math.min(page || 1, toutes.length);
        const planches = toutes.slice(Math.max(0, fin - PLANCHES), fin).map((p, i) => ({ url: p.urlSaver || p.url, n: Math.max(0, fin - PLANCHES) + i + 1 }));
        const texte = roman && contenu?.content ? extrait(enTexte(contenu.content), avant ? 100 : page) : '';
        const note = derniereNote(notes, n);
        // Rien à rappeler : le bloc ne reste que si on l'a demandé.
        if (!planches.length && !texte && !note && !demande) { zone.remove(); return; }

        const lieu = `${unite} ${MH.chapNum(progress.chapter)}${roman ? (page ? `, à ${page} %` : '') : (page ? `, page ${page}` : '')}`;
        const lien = (id, p) => MH.readerHref(mangaId, id, source, p);
        // « il y a 3 sem » tient dans une liste ; ici, on écrit le mot.
        const quand = MH.relTime(progress.updatedAt).replace(/(\d+) sem$/, (m, q) => `${q} semaine${q > 1 ? 's' : ''}`);
        const quoi = avant ? `La fin du chapitre ${MH.chapNum(avant.chapter)}` : (roman ? 'Les dernières phrases que tu as lues' : 'Les dernières pages que tu as vues');
        zone.innerHTML = MH.html`
            <div class="ser-titres"><h2 id="serTitre">Où en étais-tu ?</h2><p>${lieu}</p><p>${quand}</p></div>
            ${planches.length ? MH.html`<div class="ser-suite"><p class="ser-legende">${quoi}</p>
                <ol class="ser-planches">${planches.map((p) => MH.html`<li><a href="${lien(montre.id, p.n)}" aria-label="Rouvrir la page ${p.n}"><img src="${MH.proxify(p.url)}" alt="" loading="lazy" decoding="async" data-repli="cacher"><span aria-hidden="true">${p.n}</span></a></li>`)}</ol></div>` : ''}
            ${texte ? MH.html`<div class="ser-suite"><p class="ser-legende">${quoi}</p><blockquote class="ser-extrait">${texte}</blockquote></div>` : ''}
            ${note ? MH.html`<div class="ser-note"><p class="ser-legende">Ta dernière note, <a href="${note.chapterId ? lien(note.chapterId, note.page) : 'notes.html'}">chapitre ${MH.chapNum(note.chapterNum)}</a></p><p>${note.body}</p></div>` : ''}
            ${!planches.length && !texte && !note ? MH.html`<p class="ser-legende">La source ne rend pas ce chapitre pour l’instant, et tu n’as pas pris de note.</p>` : ''}
            <button type="button" class="df-plus ser-fermer" aria-label="Masquer ce rappel">${MH.brut(MH.icon('fermer', 18))}</button>`.toString();
        zone.removeAttribute('aria-busy');
        zone.setAttribute('aria-labelledby', 'serTitre');
        // La plus récente est au bout de la file : c'est elle qu'on voit d'abord.
        const file = zone.querySelector('.ser-planches');
        if (file) file.scrollLeft = file.scrollWidth;
        zone.querySelector('.ser-fermer').addEventListener('click', () => { masquer(mangaId, progress); zone.remove(); document.querySelector('#btnResume')?.focus(); });
        if (demande) { zone.tabIndex = -1; zone.focus({ preventScroll: true }); zone.scrollIntoView({ block: 'nearest' }); }
    }

    window.MHSerieReprise = { poser, precedent, extrait, derniereNote };
})();
