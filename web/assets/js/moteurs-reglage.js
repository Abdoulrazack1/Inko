// ============================================================
// moteurs-reglage.js — Paramètres → Moteurs du hub (ROM-16)
// ------------------------------------------------------------
// L'administrateur donne l'adresse d'un programme qui tourne chez lui ; le hub
// l'essaie avant de le garder, et tous les comptes s'en servent. La clé ne
// redescend jamais.
// ============================================================
(function () {
    'use strict';
    const carte = document.getElementById('cardMoteurs');
    if (!carte) return;

    const nomLangue = (c) => { try { return new Intl.DisplayNames([document.documentElement.lang || 'fr'], { type: 'language' }).of(c) || c; } catch (e) { return c; } };
    const MOTEURS = {
        traduction: {
            nom: 'Traduction', sans: 'Pas de moteur. Un lecteur peut quand même traduire si son navigateur sait le faire.',
            quoi: 'LibreTranslate est un traducteur libre qui tourne chez toi. Une fois lancé, donne son adresse.',
            commande: 'docker run -d -p 5000:5000 -e LT_LOAD_ONLY=fr,en,ja libretranslate/libretranslate',
            exemple: 'http://192.168.1.20:5000', cle: 'Clé, si ton serveur en demande une',
            relie: 'Moteur relié',
            detail: (m) => { const l = m.langues.map(nomLangue); return `${l.length} langues : ${l.slice(0, 6).join(', ')}${l.length > 6 ? '…' : ''}`; },
        },
        voix: {
            nom: 'Voix naturelles', sans: 'Pas de moteur. Les romans se lisent avec les voix de chaque appareil.',
            quoi: 'Kokoro est un moteur de voix libre qui tourne chez toi. Une fois lancé, donne son adresse.',
            commande: 'docker run -d -p 8880:8880 ghcr.io/remsky/kokoro-fastapi-cpu',
            exemple: 'http://192.168.1.20:8880', cle: 'Clé, si ton serveur en demande une',
            relie: 'Moteur relié. Les voix se choisissent pendant l’écoute d’un roman.',
            detail: (m) => `${m.voix} voix : ${m.langues.map(nomLangue).slice(0, 8).join(', ')}`,
        },
        texte: {
            nom: 'Texte des bulles', sans: 'Pas de moteur. Le texte d’une planche ne peut pas être copié ni traduit.',
            quoi: 'Tesseract lit le texte d’une image, chez toi. Une fois lancé, donne son adresse.',
            commande: 'docker run -d -p 8884:8884 hertzg/tesseract-server',
            exemple: 'http://192.168.1.20:8884', cle: 'Clé, si ton serveur en demande une',
            relie: 'Moteur relié. « Lire une bulle » est dans le menu d’une planche.',
            detail: (m) => { const l = m.langues.map(nomLangue); return `${l.length} langue${l.length > 1 ? 's' : ''} : ${l.slice(0, 6).join(', ')}${l.length > 6 ? '…' : ''}`; },
        },
        sens: {
            nom: 'Recherche par l’histoire', sans: 'Pas de moteur. La recherche se fait par titre.',
            quoi: 'Ollama compare des histoires entre elles, chez toi. Une fois lancé, ajoute-lui le modèle bge-m3, puis donne son adresse.',
            commande: 'docker run -d -p 11434:11434 --name ollama ollama/ollama\ndocker exec ollama ollama pull bge-m3',
            exemple: 'http://192.168.1.20:11434', cle: 'Clé, si ton serveur en demande une',
            relie: 'Moteur relié. Il reste à relever les résumés.',
            detail: (m) => m.modele,
        },
    };
    /** DEC-11 : où en est le relevé des résumés, et le geste qui va avec. */
    const suiteSens = () => (!sens || !regles.sens ? '' : MH.html`<div class="moteur-suite"><span role="status">${sens.enCours ? `${sens.enCours.fait} œuvres relevées, ${sens.enCours.source}…`
        : sens.echec || (sens.oeuvres ? `${sens.oeuvres} œuvres connues, relevées le ${MH.date(sens.date)}` : 'Il reste à relever les résumés des œuvres les plus suivies. Compte une demi-heure.')}</span>
        <button type="button" class="btn btn-secondary btn-sm" data-sens="${sens.enCours ? 'arreter' : 'preparer'}">${sens.enCours ? 'Arrêter' : sens.oeuvres ? 'Mettre à jour' : 'Relever'}</button></div>`);
    async function suivreSens() {
        clearTimeout(minuteur);
        if (!regles.sens || !API.sens) { sens = null; return; }
        try { sens = await API.sens.etat(); } catch (e) { return; }
        const tenu = carte.contains(document.activeElement) && /** @type {HTMLElement} */ (document.activeElement).dataset.sens;
        peindre();
        if (tenu) /** @type {HTMLElement} */ (carte.querySelector('[data-sens]'))?.focus();
        if (sens.enCours && carte.isConnected) minuteur = setTimeout(suivreSens, 3000);
    }
    let regles = {}, sens = null, minuteur = null;

    function peindre() {
        carte.querySelector('[data-moteurs]').innerHTML = MH.html`${Object.entries(MOTEURS).map(([type, t]) => {
            const m = regles[type];
            return MH.html`<div class="set-row"><div>
                <div class="set-row-label">${t.nom}</div>
                <div class="set-row-desc">${m ? MH.html`<span data-no-i18n>${m.url.replace(/^https?:\/\//, '')}</span> · <span>${t.detail(m)}</span>` : t.sans}</div>${type === 'sens' ? suiteSens() : ''}</div>
                <div class="set-row-gestes">${m ? MH.html`<button type="button" class="btn btn-ghost btn-sm" data-retirer="${type}" aria-label="${'Retirer : ' + t.nom}">Retirer</button>` : ''}
                <button type="button" class="btn btn-secondary btn-sm" data-regler="${type}" aria-label="${(m ? 'Modifier : ' : 'Relier : ') + t.nom}">${m ? 'Modifier' : 'Relier'}</button></div></div>`;
        })}`.toString();
    }
    async function charger() { regles = await API.moteurs.lister(); peindre(); suivreSens(); }

    function ouvrir(type) {
        const t = MOTEURS[type], m = regles[type], f = document.createElement('form');
        f.className = 'moteur-form';
        f.noValidate = true;
        f.innerHTML = MH.html`<p class="opds-note">${t.quoi}</p>
            <pre tabindex="0" role="region" aria-label="Commande d’installation" data-no-i18n>${t.commande}</pre>
            <label>Adresse<input class="champ" name="url" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${t.exemple}" value="${m ? m.url : ''}" required></label>
            <label>${t.cle}<input class="champ" type="password" name="cle" autocomplete="new-password" placeholder="${m?.cle ? 'Inchangée' : ''}"></label>
            <p class="champ-erreur" role="alert"></p>
            <button type="submit" hidden tabindex="-1" aria-hidden="true"></button>`;
        const champ = (n) => /** @type {HTMLInputElement} */ (f.elements.namedItem(n)), erreur = f.querySelector('.champ-erreur');
        let enCours = false;
        const valider = async () => {
            const b = /** @type {HTMLButtonElement} */ (document.querySelector('.mh-feuille-pied [data-f="0"]'));
            if (enCours) return;
            if (!champ('url').value.trim()) { champ('url').focus(); return; }
            enCours = true; erreur.textContent = '';
            b.disabled = true; b.textContent = 'Essai…';
            try {
                regles[type] = await API.moteurs.regler(type, { url: champ('url').value.trim(), cle: champ('cle').value });
                feuille.fermer();
                peindre();
                if (type === 'sens') suivreSens();
                MH.toast(t.relie);
            } catch (e) { erreur.textContent = e.data?.error || MH.messageErreur(e, { onRetry: null }).titre; }
            finally { enCours = false; b.disabled = false; b.textContent = 'Relier'; }
        };
        const feuille = MH.feuille({ titre: t.nom, hauteur: 'edition', contenu: f, actions: [
            { libelle: 'Relier', principal: true, onClick: valider }, { libelle: 'Annuler', onClick: (x) => x.fermer() },
        ] });
        f.addEventListener('submit', (e) => { e.preventDefault(); valider(); });
    }
    async function retirer(type) {
        const avant = regles[type];
        try { await API.moteurs.retirer(type); } catch (e) { MH.toastErreur(e); return; }
        delete regles[type];
        peindre();
        // La clé ne redescend pas : revenir en arrière n'est possible que sans clé.
        const annuler = avant.cle ? null : async () => { regles[type] = await API.moteurs.regler(type, { url: avant.url }); peindre(); };
        if (annuler) MH.annuler('Moteur retiré', { surAnnulation: annuler }); else MH.toast('Moteur retiré');
    }

    async function init() {
        try { await window.API?.ready; } catch (e) { return; }
        if (window.INKO_MOI_LOCAL || window.API?.user?.role !== 'admin' || !API.moteurs) return;
        try { await charger(); } catch (e) { return; }      // serveur plus ancien : pas de carte
        carte.hidden = false;
        carte.addEventListener('click', (e) => {
            const b = /** @type {HTMLElement} */ (/** @type {HTMLElement} */ (e.target).closest('[data-regler], [data-retirer], [data-sens]'));
            if (b?.dataset.sens) { API.sens[b.dataset.sens]().then(suivreSens).catch((x) => MH.toastErreur(x)); return; }
            if (b?.dataset.regler) ouvrir(b.dataset.regler); else if (b) retirer(b.dataset.retirer);
        });
    }
    init();
})();
