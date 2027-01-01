// notif-canaux.js — recevoir ses notifications ailleurs (MAJ-05)
//
// Courriel, Discord, Telegram, ntfy, Gotify ou un webhook, au choix de chaque
// compte. Relier un canal y envoie un essai : rien n'est gardé s'il n'arrive
// pas. Ensuite la ligne dit si le dernier envoi est passé.
(function () {
    'use strict';
    const { appel, lire } = API.sources;
    Object.assign(API.notifications, {
        canaux:       ()          => lire('/me/notif-canaux'),
        canalAjouter: (c)         => appel('POST', '/me/notif-canaux', c),
        canalEssai:   (id)        => appel('POST', '/me/notif-canaux/' + id + '/essai'),
        canalRegler:  (id, actif) => appel('PUT', '/me/notif-canaux/' + id, { actif: !!actif }),
        canalRetirer: (id)        => appel('DELETE', '/me/notif-canaux/' + id),
    });
    const $ = (id) => document.getElementById(id);
    const TYPES = {
        email: { nom: 'Courriel', ico: 'courriel', champs: [['adresse', 'Adresse', { type: 'email', autocomplete: 'email' }]], aide: 'Les nouveautés arrivées ensemble font un seul courriel.' },
        discord: { nom: 'Discord', ico: 'comment', champs: [['adresse', 'Lien du webhook', { placeholder: 'https://discord.com/api/webhooks/…' }]], aide: 'Dans ton salon Discord : Modifier le salon, Intégrations, Webhooks. Crée un webhook et copie son lien ici.' },
        telegram: { nom: 'Telegram', ico: 'envoi', champs: [['jeton', 'Jeton du robot', { type: 'password' }], ['conversation', 'Conversation (facultatif)', { placeholder: 'Trouvée toute seule', inputmode: 'numeric' }]], aide: 'Crée un robot avec @BotFather dans Telegram, envoie-lui un message, puis colle ici le jeton reçu.' },
        ntfy: { nom: 'ntfy', ico: 'bell', champs: [['adresse', 'Adresse du sujet', { placeholder: 'https://ntfy.sh/mon-sujet' }], ['jeton', 'Jeton (facultatif)', { type: 'password' }]], aide: 'Un sujet de ntfy.sh se lit sans mot de passe : choisis un nom difficile à deviner.' },
        gotify: { nom: 'Gotify', ico: 'bell', champs: [['adresse', 'Adresse du serveur', { placeholder: 'http://192.168.1.20:8070' }], ['jeton', 'Clé de l’application', { type: 'password' }]], aide: 'La clé se crée dans Gotify, sous Applications.' },
        webhook: { nom: 'Webhook', ico: 'lien', champs: [['adresse', 'Adresse', { placeholder: 'http://192.168.1.20:8123/api/webhook/inko' }], ['jeton', 'Jeton (facultatif)', { type: 'password' }]], aide: 'Inko envoie le titre, le texte et le lien à cette adresse, en JSON.' },
    };
    // Sans PC (canaux-seul.js), le téléphone envoie lui-même. Un courriel demande un serveur.
    const SEUL = window.INKO_AUTONOME && !window.INKO_HUB;
    if (SEUL) delete TYPES.email;
    // Le motif du serveur dit quoi corriger.
    const texteErreur = (e) => (e && e.data && e.data.error) || MH.messageErreur(e, { onRetry: null }).titre;
    let etat = { canaux: [], courriel: {}, max: 8 };

    const detail = (c) => (c.erreur ? c.erreur : c.actif ? c.cible : `${c.cible} · en pause`);
    function peindre() {
        $('ntCanauxListe').innerHTML = MH.html`${etat.canaux.map((c) => MH.html`<li class="nt-canal" data-canal="${c.id}">
            <span class="nt-canal-ico" aria-hidden="true">${MH.brut(MH.icon(TYPES[c.type].ico, 18))}</span>
            <div class="nt-canal-meta"><div class="nt-canal-nom">${c.nom}</div><div class="${'nt-canal-detail' + (c.erreur ? ' echec' : '')}">${detail(c)}</div></div>
            <input type="checkbox" class="bascule" data-actif ${c.actif ? MH.brut('checked') : ''} aria-label="Recevoir par ${c.nom}">
            <div class="nt-canal-gestes"><button type="button" class="btn btn-ghost btn-sm" data-essai aria-label="Envoyer un essai par ${c.nom}">Envoyer un essai</button><button type="button" class="btn btn-ghost btn-sm" data-retirer aria-label="Retirer ${c.nom}">Retirer</button></div>
        </li>`)}`;
        $('ntCanauxAide').hidden = etat.canaux.length > 0;
        $('ntCanalAjouter').hidden = etat.canaux.length >= etat.max;
    }
    async function charger() {
        try { etat = await API.notifications.canaux(); } catch (e) { return; }   // bloc masqué : mieux qu'un réglage inopérant
        if (!etat || !Array.isArray(etat.canaux)) return;
        $('ntCanaux').hidden = false;
        peindre();
    }
    function remplacer(c) { etat.canaux = etat.canaux.map((x) => (x.id === c.id ? c : x)); peindre(); }

    async function geste(e) {
        const li = e.target.closest('[data-canal]'); if (!li) return;
        const c = etat.canaux.find((x) => String(x.id) === li.dataset.canal);
        if (e.target.matches('[data-actif]')) {
            try { remplacer((await API.notifications.canalRegler(c.id, e.target.checked)).canal); }
            catch (err) { e.target.checked = !e.target.checked; MH.toastErreur(err); }
        } else if (e.target.closest('[data-essai]')) {
            const b = e.target.closest('button');
            b.disabled = true; b.textContent = 'Envoi…';
            try { remplacer((await API.notifications.canalEssai(c.id)).canal); MH.toast(`Essai envoyé par ${c.nom}`); }
            catch (err) { MH.toast(texteErreur(err), 6000); await charger(); }
        } else if (e.target.closest('[data-retirer]')) {
            if (!await MH.confirm(`Tu ne recevras plus rien par ${c.nom}.`, { title: `Retirer ${c.nom} ?`, okText: 'Retirer', danger: true })) return;
            try { await API.notifications.canalRetirer(c.id); etat.canaux = etat.canaux.filter((x) => x !== c); peindre(); }
            catch (err) { MH.toastErreur(err); }
        }
    }

    async function ouvrir() {
        try { await MH.charger('assets/js/feuille.js'); } catch (e) { MH.toastErreur(e); return; }
        const corps = document.createElement('form');
        corps.className = 'nt-canal-form';
        corps.noValidate = true;
        corps.innerHTML = MH.html`
            <fieldset class="nt-canal-types"><legend>Par où ?</legend>
                ${Object.entries(TYPES).map(([id, t], i) => MH.html`<label><input type="radio" name="type" value="${id}" ${i ? '' : MH.brut('checked')}><span>${MH.brut(MH.icon(t.ico, 20))}${t.nom}</span></label>`)}
            </fieldset>
            <div class="nt-canal-champs"></div>
            <p class="nt-canal-aide"></p>
            <p class="champ-erreur" role="alert"></p>
            <button type="submit" hidden tabindex="-1" aria-hidden="true"></button>`;
        const err = corps.querySelector('.champ-erreur');
        const bouton = () => document.querySelector('.mh-feuille-pied [data-f="0"]');
        const adapter = () => {
            const t = TYPES[corps.type.value], muet = corps.type.value === 'email' && !etat.courriel.possible;
            corps.querySelector('.nt-canal-champs').innerHTML = muet ? '' : MH.html`${t.champs.map(([nom, libelle, o]) => MH.html`<label>${libelle}<input class="champ" name="${nom}" type="${o.type || 'text'}" autocomplete="${o.autocomplete || (o.type === 'password' ? 'new-password' : 'off')}" autocapitalize="off" spellcheck="false" placeholder="${o.placeholder || ''}" inputmode="${o.inputmode || (nom === 'adresse' ? 'url' : 'text')}"></label>`)}`;
            corps.querySelector('.nt-canal-aide').textContent = muet ? 'Ce hub ne sait pas encore envoyer de courriels. La personne qui le gère peut l’ajouter avec un serveur SMTP.' : t.aide;
            err.textContent = '';
            const b = bouton(); if (b) b.disabled = muet;
            if (corps.type.value === 'email' && !muet) {
                corps.elements.adresse.value = etat.courriel.adresse || '';
                corps.elements.adresse.inputMode = 'email';
                corps.elements.adresse.readOnly = !etat.courriel.libre;
            }
        };
        let f = null, enCours = false;
        async function valider() {
            if (enCours) return;
            enCours = true; err.textContent = '';
            const b = bouton();
            if (b) { b.disabled = true; b.textContent = 'Envoi d’un essai…'; }
            try {
                const v = { type: corps.type.value };
                corps.querySelectorAll('.nt-canal-champs input').forEach((c) => { v[c.name] = c.value.trim(); });
                const { canal } = await API.notifications.canalAjouter(v);
                etat.canaux.push(canal);
                peindre();
                f.fermer();
                MH.toast(`${canal.nom} est relié. Un essai vient de partir.`, 5000);
            } catch (e) { err.textContent = texteErreur(e); }
            finally { enCours = false; if (b) { b.disabled = false; b.textContent = 'Relier'; } }
        }
        corps.addEventListener('submit', (e) => { e.preventDefault(); valider(); });
        corps.querySelectorAll('[name="type"]').forEach((r) => r.addEventListener('change', adapter));
        f = MH.feuille({ titre: 'Recevoir aussi par', hauteur: 'filtres', contenu: corps, actions: [{ libelle: 'Relier', principal: true, onClick: valider }] });
        adapter();
    }

    // Le navigateur ou le PC d'où l'on regarde : le premier endroit où recevoir.
    async function cetAppareil() {
        if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
        const b = $('ntEnablePush'), abonnement = async () => (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
        $('ntAppareilIco').innerHTML = MH.icon('ecran', 18);
        $('ntAppareil').hidden = false;
        try { b.checked = Notification.permission === 'granted' && !!(await abonnement()); } catch (e) { b.checked = false; }
        b.addEventListener('change', async () => {
            b.disabled = true;
            if (b.checked) b.checked = !!(await MH.enablePush());
            // Le hub oublie de lui-même un appareil qui ne répond plus.
            else try { await (await abonnement())?.unsubscribe(); MH.toast('Cet appareil ne recevra plus rien'); } catch (e) { b.checked = true; MH.toastErreur(e); }
            b.disabled = false;
        });
    }

    document.addEventListener('DOMContentLoaded', async () => {
        await (window.API?.ready || Promise.resolve());
        if (!API.isLoggedIn() || !$('ntCanaux')) return;
        if (SEUL) $('ntCanauxAide').textContent = 'Discord, Telegram, ntfy, Gotify ou un webhook peuvent recevoir aussi les nouveaux chapitres que ce téléphone trouve.';
        $('ntCanalAjouter').addEventListener('click', ouvrir);
        $('ntCanauxListe').addEventListener('click', geste);
        if (!SEUL) cetAppareil();
        await charger();
    });
})();
