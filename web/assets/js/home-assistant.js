// ============================================================
// home-assistant.js — Paramètres → Home Assistant (INT-09)
// ------------------------------------------------------------
// Un bouton crée un jeton en lecture seule et rend trois morceaux à coller :
// le secret, les capteurs, la lampe. Rien d'autre à installer : Home Assistant
// sait lire une adresse (intégration « RESTful »).
// ============================================================
(function () {
    'use strict';

    /** L'adresse du hub telle qu'un autre appareil la voit : jamais 127.0.0.1. */
    function adresse(liens, lieu = location) {
        const boucle = /^(localhost|127\.|\[?::1\]?$)/.test(lieu.hostname);
        const reseau = String((liens || [])[0] || '').replace(/\/api\/opds$/, '');
        const base = !boucle && /^https?:$/.test(lieu.protocol) ? lieu.origin : reseau || lieu.origin;
        return base + '/api/me/domotique';
    }

    const secret = (jeton) => `inko_jeton: "Bearer ${jeton}"\n`;

    const capteurs = (url) => `rest:
  - resource: "${url}"
    scan_interval: 15
    headers:
      Authorization: !secret inko_jeton
    sensor:
      - name: "Inko non lus"
        unique_id: inko_non_lus
        value_template: "{{ value_json.nonLus }}"
        unit_of_measurement: "chapitres"
        icon: "mdi:book-open-variant"
      - name: "Inko minutes lues"
        unique_id: inko_minutes_lues
        value_template: "{{ value_json.minutesAujourdhui }}"
        unit_of_measurement: "min"
        icon: "mdi:timer-outline"
      - name: "Inko jours de suite"
        unique_id: inko_jours_de_suite
        value_template: "{{ value_json.joursDAffilee }}"
        unit_of_measurement: "jours"
        icon: "mdi:fire"
    binary_sensor:
      - name: "Inko en lecture"
        unique_id: inko_en_lecture
        value_template: "{{ value_json.enLecture }}"
`;

    const LAMPE = `automation inko:
  - alias: "Inko : allumer la lampe de lecture"
    triggers:
      - trigger: state
        entity_id: binary_sensor.inko_en_lecture
        to: "on"
    conditions:
      - condition: state
        entity_id: sun.sun
        state: "below_horizon"
    actions:
      - action: light.turn_on
        target:
          entity_id: light.salon
        data:
          brightness_pct: 60
  - alias: "Inko : éteindre la lampe de lecture"
    triggers:
      - trigger: state
        entity_id: binary_sensor.inko_en_lecture
        to: "off"
        for: "00:05:00"
    actions:
      - action: light.turn_off
        target:
          entity_id: light.salon
`;

    window.MHHomeAssistant = { adresse, secret, capteurs, LAMPE };

    const carte = document.getElementById('cardHomeAssistant');
    if (!carte) return;
    const $ = (id) => document.getElementById(id);
    const NOM = 'Home Assistant';

    /** Le jeton que ce bouton a créé, s'il existe encore. */
    let existant = null;
    async function relire() {
        const l = await API.me.jetonsApi();
        existant = l.find((j) => j.nom === NOM && j.portee === 'lecture') || null;
        $('haEtat').textContent = !existant ? 'Pas encore relié' : existant.utiliseLe ? 'Relié' : 'En attente de Home Assistant';
        $('haDetail').textContent = !existant ? 'Inko crée un jeton en lecture seule et te donne les lignes à coller.'
            : existant.utiliseLe ? `Dernière lecture ${MH.relTime(existant.utiliseLe)}. Pour couper, révoque le jeton « ${NOM} » plus haut.`
                : 'Colle les lignes, redémarre Home Assistant, et reviens ici : la carte dira quand il s’est connecté.';
        $('btnHaPreparer').textContent = existant ? 'Refaire' : 'Préparer';
    }

    async function preparer() {
        const bouton = /** @type {HTMLButtonElement} */ ($('btnHaPreparer'));
        if (existant && !await MH.confirm('L’ancien jeton ne marchera plus : il faudra recoller le secret dans Home Assistant.', {
            title: 'Refaire le lien ?', okText: 'Refaire' })) return;
        bouton.disabled = true;
        try {
            const liens = (await API.me.opds().catch(() => null))?.liens;
            const ancien = existant;
            const { jeton } = await API.me.creerJetonApi({ nom: NOM, portee: 'lecture', jours: null });
            if (ancien) await API.me.revoquerJetonApi(ancien.id);
            $('haSecret').textContent = secret(jeton);
            $('haCapteurs').textContent = capteurs(adresse(liens));
            $('haLampe').textContent = LAMPE;
            await relire();
            $('haFiche').hidden = false;
            $('haFiche').focus();
            window.dispatchEvent(new CustomEvent('inko:jetons'));   // la liste des jetons, plus haut
        } catch (e) { MH.toastErreur(e); }
        finally { bouton.disabled = false; }
    }

    async function init() {
        try { await window.API?.ready; } catch (e) { return; }
        if (window.INKO_MOI_LOCAL || !window.API?.isLoggedIn?.() || !API.me.jetonsApi) return;
        try { await relire(); } catch (e) { return; }      // serveur plus ancien : pas de carte
        carte.hidden = false;
        window.addEventListener('inko:jeton-revoque', () => relire().then(() => { if (!existant) $('haFiche').hidden = true; }).catch(MH.toastErreur));
        $('btnHaPreparer').addEventListener('click', preparer);
        carte.addEventListener('click', async (e) => {
            const b = /** @type {HTMLElement} */ (e.target).closest('[data-copier-bloc]');
            if (!b) return;
            try { await navigator.clipboard.writeText($(b.dataset.copierBloc).textContent); MH.toast('Lignes copiées'); }
            catch (err) { MH.toast('Copie impossible : sélectionne le texte à la main.'); }
        });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
