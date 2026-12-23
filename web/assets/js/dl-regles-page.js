// dl-regles-page.js — les réglages de `dl-regles.js` sur la page Téléchargements.
(function () {
    'use strict';
    const ATTENTES = { wifi: 'En attente du Wi-Fi', secteur: 'En attente de la charge', plage: 'En attente de l’heure choisie', quota: 'Limite du jour atteinte. La suite part demain.', place: 'Plus assez de place sur ce téléphone' };

    function brancher(rafraichir) {
        const MH = window.MH, R = window.MHDl, el = (id) => document.getElementById(id);
        if (!R || !el('dlRegles')) return;
        const poser = (k, v) => window.Storage?.setPref?.(k, v);
        // Une règle changée se voit tout de suite : la file réessaie, les
        // chapitres manquants s'ajoutent, ceux à retirer s'en vont.
        const passage = async () => {
            R.reprendreRegles();
            const r = await MH.prechauffe?.lancer({ force: true }).catch(() => null);
            window.DlFile?.reessayer();
            MH.toast?.(r?.ajoutes ? `${r.ajoutes} chapitre(s) mis en file` : 'Enregistré');
            rafraichir();
        };

        if (window.INKO_FOND) el('dlReglesNote').textContent = 'Ces réglages ne valent que pour ce téléphone, même application fermée. Un chapitre automatique ne passe jamais par le réseau mobile.';
        el('dlAutoN').value = String(R.avance());
        el('dlAutoN').addEventListener('change', (e) => { poser('dlAutoN', e.target.value); passage(); });
        const ap = R.apresLecture();
        el('dlApresLecture').value = ap == null ? '' : String(ap);
        el('dlApresLecture').addEventListener('change', (e) => { poser('dlApresLecture', e.target.value); passage(); });

        const c = R.conditions();
        for (const [id, actif] of [['dlWifi', c.wifi], ['dlSecteur', c.secteur]]) {
            el(id).checked = actif;
            el(id).addEventListener('change', (e) => { poser(id, e.target.checked ? '1' : '0'); passage(); });
        }
        const de = el('dlPlageDe'), a = el('dlPlageA'), on = el('dlPlageOn');
        const heures = MH.html`${Array.from({ length: 24 }, (_, h) => MH.html`<option value="${h}">${h} h</option>`)}`;
        de.innerHTML = heures; a.innerHTML = heures;
        [de.value, a.value] = (c.plage || '22-7').split('-').map((h) => String(+h));
        on.checked = !!c.plage;
        const plage = () => { de.disabled = a.disabled = !on.checked; };
        plage();
        for (const x of [de, a, on]) x.addEventListener('change', () => { plage(); poser('dlPlage', on.checked ? `${de.value}-${a.value}` : ''); passage(); });

        const noter = (favs) => {
            const s = R.seriesAuto(favs);
            el('dlAutoNote').textContent = s.length
                ? s.slice(0, 5).map((f) => f.title || f.mangaId).join(', ') + (s.length > 5 ? ` + ${s.length - 5}` : '')
                : 'Aucune série choisie : active-le depuis le menu d’une série, ou coche une catégorie.';
        };
        // La page se dessine avant que le hub ait dit qui est là.
        Promise.resolve(window.API?.ready).catch(() => {}).then(() => { if (window.API?.isLoggedIn?.()) duCompte(); });

        function duCompte() {
            // CPT-15 : la limite posée par l'administrateur du hub, s'il y en a une.
            window.API.me.telechargements().then((j) => {
                if (j?.limite == null) return;
                el('dlJournee').textContent = j.limite ? `${j.faits} sur ${j.limite} chapitres téléchargés aujourd’hui, la limite de ton compte.` : 'Ce compte ne peut pas télécharger de chapitres.';
                el('dlJournee').hidden = false;
            }).catch(() => {});
            window.API.me.favorites().then((favs) => {
                const choisies = R.auto().categories, zone = el('dlCategories');
                const cats = [...new Set([...favs.map((f) => f.category).filter(Boolean), ...choisies])].sort((x, y) => x.localeCompare(y));
                zone.innerHTML = MH.html`${cats.map((k) => MH.html`<label><input type="checkbox" value="${k}"> <span>${k}</span></label>`)}`;
                zone.querySelectorAll('input').forEach((i) => { i.checked = choisies.includes(i.value); });
                zone.addEventListener('change', () => { R.choisirCategories([...zone.querySelectorAll('input:checked')].map((i) => i.value)); noter(favs); passage(); });
                noter(favs);
            }).catch(() => {});
        }
    }
    window.MHDlPage = { brancher, ATTENTES };
})();
