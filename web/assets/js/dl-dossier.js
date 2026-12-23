// dl-dossier.js — DL-06 : où vont les chapitres, dans l'application Android
// ------------------------------------------------------------
// Chargé par la page Téléchargements, dans l'APK seulement. Sans dossier
// choisi, les chapitres vivent dans l'application. Avec un dossier — sur la
// carte mémoire, par exemple —, chacun devient un fichier CBZ que n'importe
// quelle liseuse ouvre. Côté téléphone : Rangement.java.
(function () {
    'use strict';
    const MH = window.MH;
    let deplacement = null;      // { fait, total } pendant qu'on sort les anciens

    function brancher(zone, rafraichir) {
        const fond = window.INKO_FOND, D = window.Downloads;
        if (!zone || !fond?.dossier) return;

        async function rendre() {
            const [d, reste] = await Promise.all([fond.dossier(), D.aRanger()]);
            const perdu = d.choisi && !d.nom;
            const ou = !d.choisi ? 'Dans l’application' : perdu ? 'Dossier introuvable' : d.nom;
            const note = !d.choisi ? 'Choisis un dossier, ou ta carte mémoire : chaque chapitre y devient un fichier CBZ, que d’autres applications savent ouvrir.'
                : perdu ? 'Remets la carte mémoire, ou choisis un autre dossier. En attendant, les nouveaux chapitres restent dans l’application.'
                    : 'Un fichier CBZ par chapitre, rangé par série. D’autres applications peuvent les ouvrir.';
            zone.hidden = false;
            zone.className = 'dl-dossier' + (perdu ? ' perdu' : '');
            zone.innerHTML = MH.html`
                <span class="dl-dossier-ico" aria-hidden="true">${MH.brut(MH.icon(perdu ? 'alerte' : d.choisi ? 'folder' : 'telephone', 22))}</span>
                <div class="dl-dossier-texte"><h3>Rangement des chapitres</h3>
                    <p class="dl-dossier-ou"><span>${ou}</span>${d.carte && !perdu ? MH.html` <small>sur la carte mémoire</small>` : ''}</p></div>
                <p class="dl-budget-note">${note}</p>
                ${reste.length && d.choisi && !perdu ? MH.html`<p class="dl-dossier-reste" role="status"><span>${deplacement ? `Déplacement : ${deplacement.fait} sur ${deplacement.total}` : `${reste.length} chapitre${reste.length > 1 ? 's' : ''} à déplacer`}</span>
                    ${deplacement ? '' : MH.html`<button type="button" class="btn btn-secondary btn-sm" data-geste="deplacer">Déplacer</button>`}</p>` : ''}
                <div class="dl-dossier-gestes">
                    ${d.choisi ? MH.html`<button type="button" class="btn btn-secondary btn-sm" data-geste="choisir" aria-label="Changer de dossier">Changer</button>`
                    : MH.html`<button type="button" class="btn btn-secondary btn-sm" data-geste="choisir">Choisir un dossier</button>`}
                    ${d.choisi ? MH.html`<button type="button" class="btn btn-ghost btn-sm" data-geste="renoncer">Garder dans l’application</button>` : ''}
                </div>`.toString();
        }

        async function deplacer() {
            const liste = await D.aRanger();
            let rates = 0;
            deplacement = { fait: 0, total: liste.length };
            for (const c of liste) {
                await rendre();
                // Un refus en annonce d'autres (carte pleine ou retirée) : on
                // s'arrête, chaque chapitre est entier d'un côté ou de l'autre.
                if (!await D.ranger(c).catch(() => false)) { rates = liste.length - deplacement.fait; break; }
                deplacement.fait++;
            }
            deplacement = null;
            MH.toast?.(rates ? 'Le dossier est plein ou inaccessible : le reste ne bouge pas.' : 'Chapitres déplacés');
            await rendre();
            rafraichir?.();
        }

        zone.addEventListener('click', async (e) => {
            const geste = e.target.closest('[data-geste]')?.dataset.geste;
            if (!geste || deplacement) return;
            try {
                if (geste === 'deplacer') return await deplacer();
                if (geste === 'renoncer') { await fond.renoncerDossier(); MH.toast?.('Les prochains chapitres resteront dans l’application. Les autres ne bougent pas.'); }
                if (geste === 'choisir') {
                    const d = await fond.choisirDossier();
                    if (d.annule) return;
                    MH.toast?.('Dossier enregistré');
                }
                await rendre();
                zone.querySelector(`[data-geste="${geste}"], [data-geste="choisir"]`)?.focus({ preventScroll: true });
            } catch (x) {
                const dit = { explorateur: 'Aucun explorateur de fichiers sur cet appareil', refus: 'Android a refusé l’accès à ce dossier' }[x?.code];
                if (dit) MH.toast?.(dit); else MH.toastErreur?.(x);
            }
        });
        return rendre();
    }

    MH.dlDossier = { brancher };
})();
