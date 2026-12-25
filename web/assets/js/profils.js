// ============================================================
// profils.js — « Qui lit ? » sur un appareil partagé (CPT-08)
// ------------------------------------------------------------
// Plusieurs comptes restent ouverts sur l'appareil ; on choisit le sien à
// l'ouverture, sans retaper de mot de passe. Les jetons des autres profils
// restent hors de portée de la page (cookie httpOnly, voir
// profils.controller.js).
// ============================================================
(function () {
    'use strict';
    const $ = (id) => document.getElementById(id);
    const param = (k) => new URLSearchParams(location.search).get(k);

    // Retour : seulement une page de l'application, jamais une autre adresse.
    function destination() {
        const r = param('retour') || '';
        return /^[a-z0-9-]+\.html(\?[^#]*)?$/i.test(r) && !/^(profils|connexion)\.html/i.test(r) ? './' + r : './accueil.html';
    }
    const entrer = () => {
        try { sessionStorage.setItem('inko_profil_ok', '1'); } catch (e) { /* noop */ }
        location.replace(destination());
    };

    let profils = [], gerer = false, localMode = false;
    // MOB-32 : sans PC, le téléphone tient les profils ; il n'y a ni compte ni mot de passe.
    const seul = () => !!window.InkoLecteurSeul && !window.INKO_HUB;

    function erreur(e) {
        const p = $('pfErreur');
        const msg = !e ? '' : e.network ? 'Le serveur ne répond pas. Vérifie que le hub est allumé.'
            : (e.data && e.data.error) || e.message || 'Une erreur est survenue.';
        p.textContent = msg;
        p.hidden = !msg;
    }

    // Sept couleurs bien séparées ; la même personne garde toujours la sienne.
    const TEINTES = [40, 240, 150, 295, 85, 200, 15];
    /** La photo, l'emoji ou la lettre, en grand dans l'angle de la carte. */
    const avatar = (p) => {
        const a = String(p.avatar || '').trim() || (p.username || '?')[0].toUpperCase();
        const image = p.photo || /[\u2190-\u{1FAFF}]/u.test(a);
        // La lettre est un décor, le nom la dit déjà : la feuille de style la pose.
        if (!image) return MH.html`<span class="pf-avatar${a.length > 1 ? ' pf-avatar--deux' : ''}" data-lettre="${a}" aria-hidden="true"></span>`;
        return MH.html`<span class="pf-avatar pf-avatar--image" aria-hidden="true">${p.photo ? MH.html`<img src="${API.auth.photoDe(p.photo)}" alt="" data-repli="cacher">` : a}</span>`;
    };

    function peindre() {
        const liste = $('pfListe');
        liste.innerHTML = MH.html`${profils.map((p) => MH.html`<li>
            <button type="button" class="pf-profil" style="${`--pf-h:${TEINTES[p.id % TEINTES.length]}`}" data-id="${p.id}" aria-current="${p.actuel ? 'true' : 'false'}" ${gerer ? 'disabled' : ''}>
                ${avatar(p)}
                <span class="pf-nom${/\S{12}/.test(p.username) ? ' pf-nom--long' : ''}">${p.username}</span>
                ${p.enfant ? MH.html`<span class="pf-enfant">Profil enfant</span>` : ''}
                ${p.actuel ? MH.html`<span class="pf-actuel">Profil ouvert</span>` : ''}
            </button>
            ${gerer && seul() && !p.actuel ? MH.html`<button type="button" class="btn btn-ghost btn-sm pf-oublier" data-enfant="${p.id}">${p.enfant ? 'Régler les limites' : 'Faire un profil enfant'}</button>` : ''}
            ${gerer && !(seul() && p.actuel) ? MH.html`<button type="button" class="btn btn-ghost btn-sm pf-oublier" data-oublier="${p.id}">${p.actuel ? 'Se déconnecter' : seul() ? 'Retirer' : 'Retirer de cet appareil'}</button>` : ''}
        </li>`)}`;
        liste.querySelectorAll('[data-id]').forEach((b) => b.addEventListener('click', () => choisir(Number(b.dataset.id))));
        liste.querySelectorAll('[data-oublier]').forEach((b) => b.addEventListener('click', () => oublier(Number(b.dataset.oublier))));
        liste.querySelectorAll('[data-enfant]').forEach((b) => b.addEventListener('click', () => limiter(Number(b.dataset.enfant))));
        // Depuis un profil enfant du téléphone, on ne peut que changer de profil.
        const enfantOuvert = seul() && profils.some((p) => p.actuel && p.enfant);
        const fige = localMode || enfantOuvert;
        $('pfGerer').hidden = !profils.length || fige || (seul() && profils.length < 2);
        $('pfGerer').setAttribute('aria-pressed', String(gerer));
        $('pfGerer').textContent = gerer ? 'Terminé' : 'Gérer';
        $('pfAjouter').hidden = fige;
        // À cinq cartes, elles s'affinent pour tenir sur une rangée ; au téléphone,
        // un nombre pair laisserait « Ajouter » seul devant un vide.
        const grille = liste.parentElement;
        grille.classList.toggle('pf-grille--serree', profils.length + Number(!fige) > 4);
        grille.classList.toggle('pf-grille--paire', profils.length % 2 === 0);
        $('pfLocal').hidden = !localMode;
        $('pfDemanderLigne').hidden = profils.length < 2 || enfantOuvert;
        $('pfDemander').checked = API.profils.local().demander !== false;
    }

    /** Le code et les limites d'un enfant : chargés quand on y touche. */
    const parental = () => MH.charger('assets/js/parental.js');

    async function charger({ garderErreur = false } = {}) {
        if (!garderErreur) erreur(null);
        const panne = $('pfPanne');
        panne.hidden = true;
        try {
            const r = await API.profils.liste();
            profils = r.profils || [];
            localMode = !!r.localMode;
        } catch (e) {
            // Rien à choisir : l'écran le dit en grand, avec de quoi réessayer.
            if (!profils.length) { panne.hidden = false; MH.poserEtatErreur(panne, e, { onRetry: () => charger() }); } else erreur(e);
            return;
        }
        if (!profils.length && !localMode) {
            location.replace('connexion.html?retour=' + encodeURIComponent(param('retour') || 'accueil.html'));
            return;
        }
        peindre();
        document.querySelector('.pf-profil[aria-current="true"]')?.focus();
    }

    async function choisir(id) {
        const p = profils.find((x) => x.id === id);
        if (!p) return;
        if (p.actuel) { entrer(); return; }
        erreur(null);
        let code;
        for (;;) {
            try { await API.profils.choisir(id, code); entrer(); return; }
            catch (e) {
                // CPT-11 : sortir d'un profil enfant demande son code.
                if (e && e.data && e.data.code === 'CODE_PARENTAL') {
                    await parental();
                    const actuel = profils.find((x) => x.actuel && x.enfant);
                    code = await MH.parental.demanderCode(actuel ? actuel.username : '',
                        code ? 'Code incorrect. Réessaie.' : (actuel ? '' : 'Un profil enfant a été ouvert sur cet appareil : son code est demandé.'));
                    if (code) continue;
                    return;
                }
                erreur(e);
                if (e && e.data && e.data.code === 'PROFIL_ABSENT') charger({ garderErreur: true });
                return;
            }
        }
    }

    async function oublier(id) {
        const p = profils.find((x) => x.id === id);
        if (!p) return;
        const ok = await MH.confirm(p.actuel
            ? `Se déconnecter de « ${p.username} » sur cet appareil ?`
            : seul() ? `Retirer « ${p.username} » ? Sa bibliothèque et sa progression seront effacées de ce téléphone.`
                : `Retirer « ${p.username} » de cet appareil ? Il faudra se reconnecter avec son mot de passe.`,
        { okText: p.actuel ? 'Se déconnecter' : 'Retirer', title: p.actuel ? 'Se déconnecter' : 'Retirer le profil' });
        if (!ok) return;
        try {
            if (p.actuel) await API.auth.logout();
            else {
                try { await API.profils.oublier(id); }
                catch (e) {
                    if (!(e && e.data && e.data.code === 'CODE_PARENTAL')) throw e;
                    await parental();
                    const code = await MH.parental.demanderCode('', 'Un profil enfant est ouvert : son code est demandé pour retirer un profil.');
                    if (!code) return;
                    await API.profils.oublier(id, code);
                }
            }
        } catch (e) { erreur(e); return; }
        if (profils.length === 2) gerer = false;   // il ne reste que le sien : plus rien à gérer
        await charger();
    }

    const limiter = async (id) => {
        const p = profils.find((x) => x.id === id);
        await parental();
        return MH.parental.regler({ id, nom: p.username, apres: () => charger() });
    };

    /** Sans PC : un nom suffit, et « Profil enfant » ouvre ses limites dans la foulée. */
    async function creer() {
        await MH.charger('assets/js/profils-seul.js');
        const form = document.createElement('form');
        form.className = 'pc';
        form.noValidate = true;
        form.innerHTML = MH.html`
            <label class="pc-groupe pc-code"><span>Son nom</span>
                <input name="nom" class="set-input" type="text" maxlength="50" autocomplete="off" autocapitalize="words"></label>
            <label class="pc-choix"><input type="checkbox" name="enfant">
                <span><strong>Profil enfant</strong><small>Sources, âge et heures de lecture limités. Un code est demandé pour en sortir.</small></span></label>
            <p class="pc-erreur" role="alert" hidden></p>`;
        let envoi = false;
        const envoyer = async (f) => {
            if (envoi) return;
            envoi = true;
            const d = new FormData(form), p = form.querySelector('.pc-erreur');
            try {
                const cree = await window.InkoProfilsSeul.creer(d.get('nom'));
                f.fermer();
                await charger();
                if (d.get('enfant')) limiter(cree.id);
            } catch (e) { p.textContent = e.message; p.hidden = false; } finally { envoi = false; }
        };
        const f = MH.feuille({ titre: 'Ajouter un profil', hauteur: 'edition', contenu: form,
            actions: [{ libelle: 'Annuler', onClick: (x) => x.fermer() }, { libelle: 'Ajouter', principal: true, onClick: envoyer }] });
        form.addEventListener('submit', (e) => { e.preventDefault(); envoyer(f); });
        form.querySelector('input').focus();
    }

    async function ajouter() {
        erreur(null);
        if (seul()) { creer().catch(erreur); return; }
        const retour = encodeURIComponent(param('retour') || 'accueil.html');
        try {
            if (profils.some((p) => p.actuel)) await API.profils.garder();
        } catch (e) { erreur(e); return; }
        location.href = 'connexion.html?ajout=1&retour=' + retour;
    }

    document.addEventListener('DOMContentLoaded', async () => {
        document.querySelector('[data-icone]').innerHTML = MH.icon('plus', 24);
        if (param('reserve')) $('pfChapeau').textContent = 'Les réglages et les sources se changent depuis un autre profil.';
        $('pfAjouter').addEventListener('click', ajouter);
        $('pfGerer').addEventListener('click', () => { gerer = !gerer; peindre(); });
        $('pfDemander').addEventListener('change', (e) => API.profils.demander(e.target.checked));
        await (window.API?.ready || Promise.resolve());
        charger();
    });
})();
