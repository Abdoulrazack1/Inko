// serie-dates.js — « Mes dates » : début, fin et relectures d'une série (FIC-14)
//
// Rangé avec la note et l'avis, dans la même carte. La lecture sait déjà
// quand on a lu le premier chapitre et quand la série est passée à
// « Terminée » : on le propose d'un clic, sans rien remplir d'office.
(function () {
    'use strict';
    const MH = window.MH;

    /** Ce qui manque et que la lecture peut proposer, ou null. */
    function aProposer(d) {
        const s = (d && d.suggestion) || {};
        const debut = !d.debut && s.debut ? s.debut : null;
        const fin = !d.fin && s.fin && (d.debut || s.debut || '') <= s.fin ? s.fin : null;
        return debut || fin ? { debut, fin } : null;
    }
    /** Vérifie la saisie ; rend un message d'erreur, ou null. */
    function erreur(v, auj) {
        if (v.debut && v.debut > auj) return 'La date de début est dans le futur.';
        if (v.fin && v.fin > auj) return 'La date de fin est dans le futur.';
        if (v.debut && v.fin && v.debut > v.fin) return 'La fin doit suivre le début.';
        if (!(Number.isInteger(v.relectures) && v.relectures >= 0 && v.relectures <= 999)) return 'Relectures : un nombre entre 0 et 999.';
        return null;
    }
    const jour = (j) => MH.date(new Date(j + 'T12:00:00'));
    function phraseProposition(p) {
        return [p.debut && `commencée le ${jour(p.debut)}`, p.fin && `finie le ${jour(p.fin)}`].filter(Boolean).join(', ');
    }
    const aujourdhui = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

    async function monter(el, mangaId) {
        if (!el) return;
        let d;
        try { d = await window.API.me.datesLecture(mangaId); } catch (e) { el.hidden = true; return; }
        el.hidden = false;
        const p = aProposer(d);
        el.innerHTML = MH.html`<h3 class="md-titre">Mes dates</h3>
            <div class="md-champs">
                <label>Commencée le<input type="date" name="debut" value="${d.debut || ''}" max="${aujourdhui()}"></label>
                <label>Finie le<input type="date" name="fin" value="${d.fin || ''}" max="${aujourdhui()}"></label>
                <label>Relectures<input type="number" name="relectures" min="0" max="999" inputmode="numeric" value="${d.relectures || 0}"></label>
            </div>
            ${p ? MH.html`<p class="md-proposition">D’après tes lectures : ${phraseProposition(p)}. <button type="button" class="md-reprendre">Reprendre</button></p>` : ''}
            <p class="md-erreur" role="alert" hidden></p>
            <div class="md-actions"><button type="button" class="btn btn-secondary btn-sm md-enregistrer">Enregistrer mes dates</button></div>`;
        const champ = (n) => el.querySelector(`[name="${n}"]`), err = el.querySelector('.md-erreur');
        el.querySelector('.md-reprendre')?.addEventListener('click', (e) => {
            if (p.debut) champ('debut').value = p.debut;
            if (p.fin) champ('fin').value = p.fin;
            e.currentTarget.closest('.md-proposition').remove();
            champ('debut').focus();
        });
        el.querySelector('.md-enregistrer').addEventListener('click', async (e) => {
            const v = { debut: champ('debut').value || null, fin: champ('fin').value || null, relectures: Number(champ('relectures').value || 0) };
            const m = erreur(v, aujourdhui());
            err.textContent = m || ''; err.hidden = !m;
            if (m) return;
            const b = e.currentTarget;
            b.disabled = true;
            try {
                await window.API.me.setDatesLecture(mangaId, v);
                MH.toast(v.debut || v.fin || v.relectures ? 'Tes dates sont enregistrées' : 'Dates effacées');
            } catch (x) { MH.toastErreur(x); }
            finally { b.disabled = false; }
        });
    }

    window.MHSerieDates = { monter, aProposer, erreur, phraseProposition };
})();
