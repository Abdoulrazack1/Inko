// ============================================================
// doublons-page.js — la page des séries en double (BIB-18)
// ------------------------------------------------------------
// La bibliothèque signale qu'une série est suivie sur deux sources ; cette
// page montre chaque groupe côte à côte (couverture, source, chapitres lus,
// dernier chapitre connu, dernière lecture), laisse choisir la source à
// garder, et fusionne les groupes cochés en une fois. La fusion est la
// migration de source (XIII.1), annulable sept jours.
(function () {
    'use strict';
    const MH = window.MH;
    let groupes = [];
    let lus = {};
    let progression = {};
    const zone = () => document.getElementById('dbListe');
    const etat = (t) => { document.getElementById('dbEtat').textContent = t; };

    function carte(e, gi, ei, garde) {
        const repli = MH.placeholderCover(e.mangaId);
        const nLus = (lus[e.mangaId] || []).length;
        const p = progression[e.mangaId];
        const source = MH.sourceName?.(e.source) || e.source;
        const fait = (nom, v) => MH.html`<div><dt>${nom}</dt><dd>${v}</dd></div>`;
        return MH.html`<div class="db-carte${garde ? ' on' : ''}">
            <label class="db-garder"><input type="radio" name="db-${gi}" value="${ei}"${MH.brut(garde ? ' checked' : '')}><span class="db-source">${source}</span></label>
            <img class="db-couv" src="${MH.brut(MH.cover(e.cover, repli))}" data-repli="${MH.brut(repli)}" alt="" loading="lazy">
            <dl class="db-faits">
                ${fait('Où j’en suis', e.chapitre ? `chap. ${MH.chapNum ? MH.chapNum(e.chapitre) : e.chapitre}` : 'pas commencée')}
                ${fait('Chapitres lus', String(nLus))}
                ${fait('Dernier paru', e.lastChapter ? `chap. ${e.lastChapter}` : 'inconnu')}
                ${fait('Lu le', p?.updatedAt ? MH.date(p.updatedAt) : '—')}
            </dl>
            <a class="db-ouvrir" href="serie.html?id=${encodeURIComponent(e.mangaId)}&source=${encodeURIComponent(e.source || '')}">Voir la fiche</a>
        </div>`;
    }

    function peindre() {
        const barre = document.getElementById('dbBarre');
        document.getElementById('dbSous').hidden = !groupes.length;
        if (!groupes.length) {
            barre.hidden = true;
            MH.poserEtatVide(zone(), { signe: ['双', 262], titre: 'Aucune série suivie en double', texte: 'Chaque série n’est suivie que sur une source.', actions: [{ libelle: 'Retour à la bibliothèque', href: 'bibliotheque.html' }] });
            return;
        }
        barre.hidden = false;
        zone().innerHTML = groupes.map((g, gi) => MH.html`<section class="db-groupe" aria-labelledby="dbT${String(gi)}">
            <div class="db-tete">
                <label class="db-choix"><input type="checkbox" data-groupe="${String(gi)}"${MH.brut(g.coche ? ' checked' : '')}> <span id="dbT${String(gi)}">${g.titre}</span></label>
                <span class="db-nb">${String(g.entrees.length)} sources</span>
            </div>
            <fieldset class="db-cartes"><legend class="sr-only">Source à garder pour ${g.titre}</legend>
                ${g.entrees.map((e, ei) => carte(e, gi, ei, ei === g.garde))}
            </fieldset>
        </section>`).join('');
        zone().querySelectorAll('.db-groupe').forEach((g) => window.MHCouleur?.teinter(g, g.querySelector('.db-couv')));
        compter();
    }

    function compter() {
        const n = groupes.filter((g) => g.coche).length;
        const b = document.getElementById('dbFusionner');
        b.textContent = n ? `Fusionner ${n} série${n > 1 ? 's' : ''}` : 'Fusionner';
        b.disabled = !n;
        const tout = document.getElementById('dbTout');
        tout.checked = n === groupes.length;
        tout.indeterminate = n > 0 && n < groupes.length;
    }

    async function fusionner() {
        const choisis = groupes.filter((g) => g.coche);
        if (!choisis.length) return;
        const b = document.getElementById('dbFusionner');
        b.disabled = true;
        let faits = 0;
        const echecs = [];
        for (const g of choisis) {
            etat(`Fusion de « ${g.titre} »… (${faits + 1} sur ${choisis.length})`);
            try {
                await window.MH.doublons.fusionner(g, g.garde);
                faits++;
                g.fait = true;
            } catch (e) {
                echecs.push(`${g.titre} : ${e.message || 'échec'}`);
            }
        }
        groupes = groupes.filter((g) => !g.fait);
        peindre();
        etat(echecs.length
            ? `${faits} fusionnée${faits > 1 ? 's' : ''}. Échec pour ${echecs.join(' ; ')}`
            : `${faits} série${faits > 1 ? 's' : ''} fusionnée${faits > 1 ? 's' : ''}. Annulable pendant sept jours depuis la fiche de la série.`);
    }

    document.addEventListener('DOMContentLoaded', async () => {
        MH.initPage('doublons');
        zone().addEventListener('change', (e) => {
            const t = e.target;
            if (t.matches('input[data-groupe]')) { groupes[+t.dataset.groupe].coche = t.checked; compter(); return; }
            if (t.matches('input[type=radio]')) {
                const gi = +t.name.slice(3);
                groupes[gi].garde = +t.value;
                t.closest('.db-cartes').querySelectorAll('.db-carte').forEach((c, i) => c.classList.toggle('on', i === +t.value));
            }
        });
        document.getElementById('dbTout').addEventListener('change', (e) => {
            groupes.forEach((g) => { g.coche = e.target.checked; });
            zone().querySelectorAll('input[data-groupe]').forEach((c) => { c.checked = e.target.checked; });
            compter();
        });
        document.getElementById('dbFusionner').addEventListener('click', fusionner);
        await (window.API?.ready || Promise.resolve());
        if (!window.API.isLoggedIn()) { zone().innerHTML = MH.guestNotice(); return; }
        MH.squelette?.(zone(), { n: 2 });
        try {
            const [favoris, chapitres, prog] = await Promise.all([
                window.API.me.favorites(), window.API.me.readChapters(), window.API.me.progress(),
            ]);
            lus = chapitres || {};
            progression = prog || {};
            groupes = MH.doublons.detecterDoublons(favoris, progression).map((g) => ({ ...g, garde: 0, coche: true }));
            peindre();
        } catch (e) {
            MH.poserEtatErreur(zone(), e, { onRetry: () => location.reload() });
        }
    });
})();
