// ============================================================
// rattrapage.js — revenir sur un retrait ou un changement de source (FON-05)
// ------------------------------------------------------------
// Le serveur garde 30 jours les séries retirées et 7 jours de quoi annuler un
// changement de source. Mais le seul accès était le message affiché sur le
// moment : « annulable 7 jours », et plus rien pour le faire une fois fermé.
// ============================================================
(function () {
    'use strict';

    const nombre = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;

    /** « Naruto, Bleach et 3 autres » — de quoi reconnaître un lot. */
    function resumer(apercu, total) {
        const noms = (apercu || []).slice(0, 3);
        const reste = total - noms.length;
        return noms.join(', ') + (reste > 0 ? ` et ${nombre(reste, 'autre')}` : '');
    }

    function contenu(lots, migrations, titreDe, jours) {
        const { esc, sourceName, date } = window.MH;
        const ligne = (titre, detail, attribut) => `<div class="doublons-ligne">
                <span><b class="rattr-titre">${esc(titre)}</b><br>${esc(detail)}</span>
                <button type="button" class="btn btn-secondary btn-sm" ${attribut}>Annuler</button>
            </div>`;
        const retraits = lots.map((l) => ligne(
            resumer(l.apercu, l.nombre),
            `${nombre(l.nombre, 'série')} ${l.nombre > 1 ? 'retirées' : 'retirée'} · ${date(l.supprimeLe, 'courte')}`,
            `data-lot="${esc(l.lot)}"`)).join('');
        const sources = migrations.map((m) => ligne(
            titreDe(m.id_apres) || titreDe(m.manga_id) || 'Série retirée depuis',
            `${sourceName(m.source_avant)} → ${sourceName(m.source_apres)} · ${date(m.created_at, 'courte')}`,
            `data-migration="${esc(String(m.id))}"`)).join('');
        if (!retraits && !sources) return '<p class="doublons-intro">Rien à annuler pour l’instant.</p>';
        return (retraits ? `<div class="doublons-groupe"><div class="doublons-titre">Séries retirées</div>
                <p class="doublons-intro">Gardées ${jours} jours. La progression n’a pas bougé.</p>${retraits}</div>` : '')
            + (sources ? `<div class="doublons-groupe"><div class="doublons-titre">Changements de source</div>
                <p class="doublons-intro">Annulables sept jours : la série revient comme elle était sur l’ancienne source.</p>${sources}</div>` : '');
    }

    /** La fenêtre rend son cran d'historique en se fermant (`history.back()`) :
     *  un rechargement lancé au même instant est annulé par ce retour, et les
     *  séries revenues n'apparaissaient pas. On recharge une fois le retour fait. */
    function recharger() {
        let fait = false;
        const aller = () => { if (!fait) { fait = true; location.reload(); } };
        window.addEventListener('popstate', () => setTimeout(aller, 0), { once: true });
        setTimeout(aller, 300);
    }

    /** @param {{ mangaId: string, title?: string }[]} favoris */
    async function ouvrir(favoris) {
        const { API } = window;
        const titres = new Map((favoris || []).map((f) => [String(f.mangaId), f.title]));
        let change = false;
        const { veil, fermer } = window.MH.fenetre(`<div class="mh-modal doublons-modal" role="dialog" aria-modal="true" aria-labelledby="rattrTitre">
            <div class="mh-modal-title" id="rattrTitre">Retraits et changements récents</div>
            <div data-corps aria-live="polite"><div class="spinner-inline"></div></div>
            <div class="mh-modal-actions"><button type="button" class="btn btn-ghost" data-fermer>Fermer</button></div>
        </div>`, { surFermeture: () => { if (change) recharger(); } });
        // DS-04 : focus, Échap, fond et retour tenus par la fenêtre commune.
        veil.querySelector('[data-fermer]').addEventListener('click', () => fermer());

        const corps = veil.querySelector('[data-corps]');
        // Chacun pour soi : un téléphone sans PC a une corbeille, mais pas de
        // changement de source.
        const [bac, mig] = await Promise.all([
            API.me.corbeille().catch((e) => ({ erreur: e })),
            API.migrate.annulables().catch(() => null),
        ]);
        if (bac.erreur) { corps.innerHTML = `<p class="doublons-intro">${window.MH.esc(bac.erreur.message || 'Liste indisponible')}</p>`; return; }
        corps.innerHTML = contenu(bac.lots || [], (mig && mig.migrations) || [], (id) => titres.get(String(id)), bac.dureeJours || 30);

        corps.addEventListener('click', async (e) => {
            const b = e.target.closest('[data-lot], [data-migration]');
            if (!b) return;
            b.disabled = true;
            try {
                let dit = 'Changement de source annulé';
                if (b.dataset.lot) {
                    const r = await API.me.restaurerCorbeille({ lot: b.dataset.lot });
                    dit = r.restaures ? `${nombre(r.restaures, 'série')} de retour dans ta bibliothèque` : 'Déjà dans ta bibliothèque';
                } else await API.migrate.annuler(b.dataset.migration);
                change = true;
                b.textContent = 'Annulé ✓';
                window.MH.toast?.(dit);
            } catch (err) {
                b.disabled = false;
                window.MH.toast?.(err.message || 'L’annulation a échoué');
            }
        });
    }

    window.MH = window.MH || {};
    window.MH.rattrapage = { ouvrir, resumer, contenu };
})();
