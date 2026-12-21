// stats-objectifs.js — plusieurs objectifs de lecture à la fois (STA-09)
//
// L'objectif de la semaine et le défi de l'année restent à part : ils
// existent depuis longtemps et le profil les lit. Ici s'ajoutent des
// objectifs libres : une mesure (chapitres, heures, séries terminées), une
// période (semaine, mois, année) et, sauf pour les heures, un type de lecture
// (tout, mangas et webtoons, romans).
//
// Le temps de lecture est relevé sans savoir quelle série est ouverte : un
// objectif d'heures ne peut donc pas se limiter aux romans, et la feuille ne
// le propose pas.
(function () {
    'use strict';
    const MH = window.MH;
    const MAX = 6;
    const MESURES = {
        chapitres: { libelle: 'Chapitres lus', unite: (n) => (n > 1 ? 'chapitres' : 'chapitre') },
        heures: { libelle: 'Heures de lecture', unite: (n) => (n > 1 ? 'heures' : 'heure') },
        terminees: { libelle: 'Séries terminées', unite: (n) => (n > 1 ? 'séries terminées' : 'série terminée') },
    };
    const PERIODES = { semaine: 'cette semaine', mois: 'ce mois-ci', annee: 'cette année' };
    const FORMATS = { tous: '', manga: 'en mangas et webtoons', roman: 'en romans' };

    const deux = (n) => String(n).padStart(2, '0');
    const cle = (d) => `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;

    /** Du premier au dernier jour de la période en cours. La semaine commence le lundi. */
    function bornes(periode, auj = new Date()) {
        const a = auj.getFullYear(), m = auj.getMonth();
        if (periode === 'annee') return { du: `${a}-01-01`, au: `${a}-12-31` };
        if (periode === 'mois') return { du: cle(new Date(a, m, 1)), au: cle(new Date(a, m + 1, 0)) };
        const lundi = new Date(a, m, auj.getDate() - ((auj.getDay() + 6) % 7));
        return { du: cle(lundi), au: cle(new Date(lundi.getFullYear(), lundi.getMonth(), lundi.getDate() + 6)) };
    }

    /** Une entrée lisible ou rien : une liste synchronisée peut venir d'une version plus ancienne. */
    function propre(o) {
        if (!o || !MESURES[o.mesure] || !PERIODES[o.periode]) return null;
        const cible = Math.round(Number(o.cible));
        if (!(cible >= 1 && cible <= 100000)) return null;
        const format = o.mesure !== 'heures' && FORMATS[o.format] !== undefined ? o.format : 'tous';
        return { id: String(o.id || `${o.mesure}-${o.periode}-${format}`), mesure: o.mesure, periode: o.periode, format, cible };
    }
    function lire() {
        const brut = (window.UserData?.getGoal?.() || {}).liste ?? window.Storage?.getPref?.('objectifsListe');
        return (Array.isArray(brut) ? brut : []).map(propre).filter(Boolean).slice(0, MAX);
    }
    function ecrire(liste) {
        if (window.UserData?.setGoal) window.UserData.setGoal({ liste });
        else window.Storage?.setPref?.('objectifsListe', liste);
    }

    /** Où en est un objectif, d'après la réponse de /me/stats/periode. `null` : rien de mesuré. */
    function valeur(o, rep, estRoman = MH.isNovelSource) {
        if (!rep) return null;
        if (o.mesure === 'heures') return rep.secondes == null ? null : Math.floor(rep.secondes / 360) / 10;
        if (o.format === 'tous') return Number(rep[o.mesure]) || 0;
        return Object.entries(rep.parSource || {}).reduce((n, [src, v]) =>
            ((o.format === 'roman') === !!estRoman(src) ? n + (Number(v[o.mesure]) || 0) : n), 0);
    }
    function phrase(o, v) {
        const u = MESURES[o.mesure].unite(o.cible);
        const fait = v == null ? `Pas encore mesuré · objectif ${o.cible}` : `${String(v).replace('.', ',')} / ${o.cible}`;
        return [fait, u, FORMATS[o.format], PERIODES[o.periode]].filter(Boolean).join(' ');
    }

    function monter(el) {
        if (!el) return;
        let tour = 0;
        async function charger() {
            const mon = ++tour, liste = lire();
            el.innerHTML = MH.html`<div class="so-tete"><h2>Mes autres objectifs</h2>
                ${liste.length < MAX ? MH.html`<button type="button" class="btn btn-secondary btn-sm" id="soAjouter">Ajouter un objectif</button>` : ''}</div>
                <ul class="so-liste" aria-live="polite"></ul>`;
            el.querySelector('#soAjouter')?.addEventListener('click', ajouter);
            const ul = el.querySelector('.so-liste');
            if (!liste.length) {
                ul.innerHTML = MH.html`<li class="so-vide">Chapitres, heures ou séries terminées, par semaine, par mois ou par an : ajoute ce que tu veux suivre.</li>`;
                return;
            }
            const periodes = [...new Set(liste.map((o) => o.periode))];
            let reps;
            try { reps = await Promise.all(periodes.map((p) => { const b = bornes(p); return window.API.me.statsPeriode(b.du, b.au); })); }
            catch (e) { if (mon === tour) MH.poserEtatErreur(ul, e, { onRetry: charger }); return; }
            if (mon !== tour) return;
            const par = Object.fromEntries(periodes.map((p, i) => [p, reps[i]]));
            ul.innerHTML = MH.html`${liste.map((o) => {
                const v = valeur(o, par[o.periode]);
                const pct = v == null ? 0 : Math.min(100, Math.round(v / o.cible * 100));
                return MH.html`<li class="so-objectif${pct >= 100 ? ' so-atteint' : ''}" data-id="${o.id}">
                    <div class="so-ligne"><span class="so-texte">${phrase(o, v)}${pct >= 100 ? ' · atteint' : ''}</span>
                    <button type="button" class="btn btn-secondary btn-sm so-retirer" data-id="${o.id}" aria-label="${'Retirer : ' + phrase(o, v)}">Retirer</button></div>
                    <div class="so-barre" aria-hidden="true"><span style="width:${pct}%"></span></div></li>`;
            })}`;
            ul.querySelectorAll('.so-retirer').forEach((b) => b.addEventListener('click', () => retirer(b.dataset.id)));
        }

        function retirer(id) {
            const avant = lire();
            ecrire(avant.filter((o) => o.id !== id));
            charger();
            MH.bandeau?.('Objectif retiré', { action: 'Annuler', onAction: () => { ecrire(avant); charger(); } });
        }

        async function ajouter() {
            if (!MH.feuille) await MH.charger('assets/js/feuille.js');
            const form = document.createElement('form');
            form.className = 'so-form';
            const options = (o) => Object.entries(o).map(([v, t]) => MH.html`<option value="${v}">${t}</option>`);
            form.innerHTML = MH.html`
                <label>Ce que je compte<select name="mesure" class="set-input">${options(Object.fromEntries(Object.entries(MESURES).map(([k, m]) => [k, m.libelle])))}</select></label>
                <label>Sur quelle durée<select name="periode" class="set-input">${options({ semaine: 'Par semaine', mois: 'Par mois', annee: 'Par an' })}</select></label>
                <label class="so-format">Quoi<select name="format" class="set-input">${options({ tous: 'Tout ce que je lis', manga: 'Mangas et webtoons', roman: 'Romans' })}</select></label>
                <label>Combien<input name="cible" class="set-input" type="number" min="1" max="100000" required inputmode="numeric"></label>
                <p class="so-aide" hidden>Le temps de lecture ne sait pas quelle série est ouverte : il compte tout.</p>`;
            const fmt = form.querySelector('.so-format'), aide = form.querySelector('.so-aide');
            const suivre = () => { const h = form.elements.mesure.value === 'heures'; fmt.hidden = h; aide.hidden = !h; };
            form.elements.mesure.addEventListener('change', suivre);
            const valider = (f) => {
                const d = Object.fromEntries(new FormData(form));
                const o = propre({ ...d, id: `o${Date.now().toString(36)}` });
                if (!o) { form.elements.cible.focus(); form.reportValidity?.(); return; }
                const liste = lire();
                if (liste.some((x) => x.mesure === o.mesure && x.periode === o.periode && x.format === o.format)) {
                    MH.toast?.('Cet objectif existe déjà'); return;
                }
                ecrire([...liste, o].slice(0, MAX));
                f.fermer();
                charger();
            };
            const f = MH.feuille({
                titre: 'Nouvel objectif', hauteur: 'edition', contenu: form,
                actions: [{ libelle: 'Annuler', onClick: (x) => x.fermer() }, { libelle: 'Ajouter', principal: true, onClick: valider }],
            });
            form.addEventListener('submit', (e) => { e.preventDefault(); valider(f); });
            form.elements.mesure.focus();
        }
        charger();
    }

    window.MHStatsObjectifs = { monter, bornes, propre, valeur, phrase, lire };
})();
