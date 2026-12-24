// ============================================================
// export-mal.js — emporter sa liste vers MyAnimeList ou Kitsu (FEA-17)
// ------------------------------------------------------------
// Une synchronisation directe demanderait le mot de passe Kitsu du lecteur, ou
// une clé d'application MyAnimeList. Les deux sites acceptent en revanche le
// même fichier d'import, sans rien confier à Inko.
//
// Ils reconnaissent une série à son numéro MyAnimeList, jamais à son titre.
// On le demande à AniList, et seulement pour un rapprochement EXACT : une
// série mal rapprochée irait fausser la liste du lecteur sur un autre site.
(function () {
    'use strict';

    const STATUT = { reading: 'Reading', completed: 'Completed', paused: 'On-Hold', dropped: 'Dropped', planned: 'Plan to Read' };
    const entier = (v) => Math.max(0, Math.floor(Number(v) || 0));
    // Caractères interdits en XML retirés ; « ]]> » fermerait le bloc.
    const cdata = (t) => '<![CDATA[' + String(t).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/]]>/g, ']]]]><![CDATA[>') + ']]>';

    /**
     * @param {{ idMal: number, titre: string, statut?: string, chapitres?: number, note?: number }[]} entrees
     * @returns {string} le fichier d'import
     */
    function composer(entrees) {
        // La même œuvre suivie sur deux sources n'est qu'une ligne : la plus avancée.
        const parId = new Map();
        for (const e of entrees) {
            const deja = parId.get(e.idMal);
            if (!deja || entier(e.chapitres) > entier(deja.chapitres)) {
                parId.set(e.idMal, { ...e, note: e.note || deja?.note });
            } else if (!deja.note) deja.note = e.note;
        }
        const lignes = [...parId.values()].map(e => `  <manga>
    <manga_mangadb_id>${entier(e.idMal)}</manga_mangadb_id>
    <manga_title>${cdata(e.titre)}</manga_title>
    <my_read_volumes>0</my_read_volumes>
    <my_read_chapters>${entier(e.chapitres)}</my_read_chapters>
    <my_score>${Math.min(10, Math.round(Number(e.note) || 0))}</my_score>
    <my_status>${STATUT[e.statut] || (entier(e.chapitres) ? 'Reading' : 'Plan to Read')}</my_status>
    <my_times_read>0</my_times_read>
    <update_on_import>1</update_on_import>
  </manga>`);
        return `<?xml version="1.0" encoding="UTF-8" ?>
<myanimelist>
  <myinfo><user_export_type>2</user_export_type></myinfo>
${lignes.join('\n')}
</myanimelist>
`;
    }

    const attendre = (ms) => new Promise(r => setTimeout(r, ms));
    /** Rejoue une fois quand AniList demande d'attendre. */
    async function patient(fn, surPause) {
        try { return await fn(); } catch (e) {
            if (e.status !== 429) throw e;
            const s = Math.min(120, e.retryAfter || 60);
            surPause?.(s);
            await attendre(s * 1000);
            return fn();
        }
    }

    /** Rassemble la bibliothèque et ses numéros MyAnimeList. */
    async function rassembler(/** @type {any} */ { onProgress, onPause } = {}) {
        const [favs, prog, notes] = await Promise.all([
            window.API.me.favorites(), window.API.me.progress(), window.API.me.myRatings().catch(() => [])]);
        const noteDe = new Map((notes || []).map(n => [n.mangaId, n.rating]));
        const trouves = [], sansNumero = [];
        let faits = 0;
        for (const f of favs) {
            const lien = await patient(() => window.AniList.lienExact(f.titreSource || f.title), onPause);
            if (lien) trouves.push({ f, anilist: lien }); else sansNumero.push(f.title || f.mangaId);
            onProgress?.(++faits, favs.length);
        }
        const mal = {};
        const ids = [...new Set(trouves.map(t => t.anilist))];
        for (let i = 0; i < ids.length; i += 50) {
            Object.assign(mal, await patient(() => window.AniList.numerosMal(ids.slice(i, i + 50)), onPause));
        }
        const entrees = [];
        for (const { f, anilist } of trouves) {
            if (!mal[anilist]) { sansNumero.push(f.title); continue; }
            entrees.push({ idMal: mal[anilist], titre: f.title, statut: f.status, chapitres: prog[f.mangaId]?.chapter, note: noteDe.get(f.mangaId) });
        }
        return { entrees, sansNumero };
    }

    function brancher() {
        const btn = document.getElementById('btnExportMal');
        const zone = document.getElementById('exportMalZone');
        if (!btn || !zone) return;
        btn.addEventListener('click', async () => {
            if (!window.API.isLoggedIn()) { window.MH.toast('Connecte-toi pour exporter'); return; }
            btn.disabled = true; zone.hidden = false; zone.textContent = 'Recherche des séries…';
            try {
                const { entrees, sansNumero } = await rassembler({
                    onProgress: (n, total) => { zone.textContent = `Recherche des séries : ${n} / ${total}`; },
                    onPause: (s) => { zone.textContent = `AniList demande une pause de ${s} s…`; },
                });
                if (entrees.length) {
                    const url = URL.createObjectURL(new Blob([composer(entrees)], { type: 'application/xml' }));
                    const a = document.createElement('a');
                    a.href = url; a.download = `inko-myanimelist-${new Date().toISOString().slice(0, 10)}.xml`;
                    document.body.appendChild(a); a.click(); a.remove();
                    URL.revokeObjectURL(url);
                }
                zone.innerHTML = `<p>${entrees.length ? `<strong>${entrees.length}</strong> série(s) dans le fichier.` : 'Aucune série reconnue : pas de fichier.'}</p>`
                    + (sansNumero.length ? `<details><summary>${sansNumero.length} série(s) laissée(s) de côté, faute de correspondance sûre</summary><ul>${sansNumero.map(t => `<li>${window.MH.esc(t)}</li>`).join('')}</ul></details>` : '');
            } catch (e) { zone.textContent = e.message; }
            finally { btn.disabled = false; }
        });
    }

    (window.MH ??= {}).exportMal = { composer, rassembler };
    if (typeof document !== 'undefined') {
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', brancher); else brancher();
    }
})();
