// journal-ailleurs.js — le journal se tient à jour dans Obsidian ou Readwise (STA-07)
// ------------------------------------------------------------
// Une feuille, deux destinations. Reliée, une destination reçoit chaque note
// peu après qu'elle est écrite : l'envoi se fait sur le hub
// (server/lib/journal-ailleurs.js), même quand cette page est fermée.
(function () {
    'use strict';
    const MH = window.MH;
    const DESTINATIONS = {
        dossier: {
            nom: 'Obsidian, ou un dossier', ico: 'folder',
            aide: 'Un fichier Markdown par série, dans un sous-dossier Inko. Ce que tu écris autour reste en place.',
            champ: { nom: 'chemin', libelle: 'Dossier sur l’ordinateur qui héberge Inko', attributs: 'placeholder="C:\\Users\\moi\\Documents\\Coffre" spellcheck="false" autocapitalize="off"' },
        },
        readwise: {
            nom: 'Readwise', ico: 'envoi',
            aide: 'Tes passages surlignés et tes notes rejoignent tes autres lectures. Une note supprimée ici reste là-bas.',
            champ: { nom: 'jeton', libelle: 'Jeton Readwise', attributs: 'type="password"' },
            lien: ['https://readwise.io/access_token', 'Trouver mon jeton'],
        },
    };
    const texteErreur = (e) => (e && e.data && e.data.error) || MH.messageErreur(e, { onRetry: null }).titre;
    const combien = (n) => `${MH.nombre(n)} note${n > 1 ? 's' : ''}`;

    function bloc(type, etat) {
        const d = DESTINATIONS[type], relie = etat[type], possible = type !== 'dossier' || etat.possible;
        const corps = relie
            ? MH.html`${relie.chemin ? MH.html`<code class="ja-chemin">${relie.chemin}</code>` : ''}
                <p class="${'ja-etat' + (relie.erreur ? ' ja-echec' : '')}">${relie.erreur || [combien(relie.notes), ', ', MH.relTime(relie.envoyeLe)]}</p>
                <div class="ja-gestes"><button type="button" class="btn btn-secondary btn-sm" data-envoyer>Envoyer maintenant</button>
                <button type="button" class="btn btn-ghost btn-sm" data-arreter>Arrêter</button></div>`
            : possible
                ? MH.html`<label>${d.champ.libelle}<input class="champ" name="${d.champ.nom}" autocomplete="off" required ${MH.brut(d.champ.attributs)}></label>
                    <p class="champ-erreur" role="alert"></p>
                    <div class="ja-gestes"><button type="submit" class="btn btn-secondary btn-sm">Relier</button>
                    ${d.lien ? MH.html`<a href="${d.lien[0]}" target="_blank" rel="noopener noreferrer">${d.lien[1]}</a>` : ''}</div>`
                : MH.html`<p class="ja-etat">À relier sur l’ordinateur qui héberge Inko, avec le compte qui le gère.</p>`;
        return MH.html`<form class="ja-dest" data-type="${type}" novalidate aria-labelledby="${'ja-' + type}">
            <h3 id="${'ja-' + type}">${MH.brut(MH.icon(d.ico, 20))}<span>${d.nom}</span>${relie ? MH.html`<small>Relié</small>` : ''}</h3>
            <p class="ja-aide">${d.aide}</p>${corps}</form>`;
    }

    async function ouvrir() {
        let etat;
        try {
            await MH.charger('assets/js/feuille.js');
            etat = await window.API.me.journalAilleurs();
        } catch (e) { MH.toastErreur(e); return; }
        const corps = document.createElement('div');
        corps.className = 'ja-corps';
        const peindre = (type) => {
            corps.innerHTML = MH.html`${Object.keys(DESTINATIONS).map((t) => bloc(t, etat))}`;
            // Le focus reste sur la destination qu'on vient de changer.
            if (type) corps.querySelector(`[data-type="${type}"] input, [data-type="${type}"] button`)?.focus();
        };
        /** Un geste à la fois : le bouton dit ce qui se passe, l'erreur se lit sur place. */
        async function faire(form, bouton, enCours, appel, fini) {
            const texte = bouton.textContent;
            bouton.disabled = true; bouton.textContent = enCours;
            try { etat = { ...etat, ...await appel() }; peindre(form.dataset.type); MH.toast(fini(etat[form.dataset.type])); }
            catch (e) {
                bouton.disabled = false; bouton.textContent = texte;
                const zone = form.querySelector('.champ-erreur');
                if (zone) { zone.textContent = texteErreur(e); form.querySelector('input').focus(); }
                else { MH.toast(texteErreur(e), 6000); try { etat = await window.API.me.journalAilleurs(); peindre(form.dataset.type); } catch (x) { /* l'état affiché suffit */ } }
            }
        }
        corps.addEventListener('submit', (e) => {
            e.preventDefault();
            const form = /** @type {HTMLFormElement} */ (e.target), type = form.dataset.type, champ = form.querySelector('input');
            if (!champ) return;
            if (!champ.value.trim()) { form.querySelector('.champ-erreur').textContent = type === 'dossier' ? 'Indique le dossier.' : 'Colle ton jeton.'; champ.focus(); return; }
            faire(form, form.querySelector('[type="submit"]'), 'Premier envoi…', () => window.API.me.journalRelier(type, champ.value.trim()),
                (d) => `${combien(d.notes)} dans ${type === 'dossier' ? 'ton dossier' : 'Readwise'}. La suite part toute seule.`);
        });
        corps.addEventListener('click', async (e) => {
            const b = /** @type {HTMLButtonElement} */ (e.target.closest('[data-envoyer], [data-arreter]'));
            if (!b) return;
            const form = /** @type {HTMLFormElement} */ (b.closest('form')), type = form.dataset.type;
            if (b.matches('[data-envoyer]')) { faire(form, b, 'Envoi…', () => window.API.me.journalEnvoyer(type), () => 'Ton journal est à jour'); return; }
            faire(form, b, 'Arrêt…', () => window.API.me.journalDelier(type), () => (type === 'dossier' ? 'Envoi arrêté. Tes fichiers restent dans le dossier.' : 'Envoi arrêté. Tes passages restent dans Readwise.'));
        });
        peindre();
        MH.feuille({ titre: 'Ton journal ailleurs', hauteur: 'filtres', contenu: corps });
    }

    MH.journalAilleurs = ouvrir;
})();
