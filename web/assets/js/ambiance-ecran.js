// ============================================================
// ambiance-ecran.js — la feuille « Ambiance » des lecteurs (LEC-22)
// ------------------------------------------------------------
// Un interrupteur, les sons en vignettes, le volume, et les stations de
// musique pour qui préfère. Tout s'entend aussitôt : on choisit à l'oreille.
// ============================================================
(function () {
    'use strict';
    const MH = window.MH;
    /** id → [nom, signe au pinceau, teinte] */
    const SONS = {
        pluie: ['Pluie', '雨', 245], orage: ['Orage', '竜', 285], vent: ['Vent', '旅', 200],
        mer: ['Mer', '蒼', 225], feu: ['Feu de bois', '燃', 45], nuit: ['Nuit d’été', '夜', 130],
        train: ['Train', '移', 70], nappe: ['Espace', '宙', 310], cloches: ['Cloches', '鈴', 95],
    };

    /**
     * @param {{
     *   lire: () => { active: boolean, volume: number },
     *   ecrire: (quoi: object) => void,
     *   choix: () => string, auto: () => { son: string, genre: string }, manuel: () => boolean,
     *   choisir: (quoi: string) => Promise<void>, appliquer: () => Promise<void>,
     * }} o
     */
    function ouvrir(o) {
        const { html, brut } = MH;
        // La pluie est déjà au-dessus, et sans Internet.
        const stations = (window.Music?.stations?.() || []).filter((s) => s.id !== 'rain');
        const corps = document.createElement('div');
        corps.className = 'ambiance';
        const nomDe = (c) => (c === 'rien' ? 'Aucun son' : c.startsWith('station:') ? stations.find((s) => 'station:' + s.id === c)?.name || 'Station' : SONS[c]?.[0] || '');
        function peindre() {
            const p = o.lire(), c = o.choix(), { son, genre } = o.auto();
            const pris = document.activeElement?.closest?.('.ambiance [data-choix]')?.getAttribute('data-choix');
            corps.innerHTML = html`
                <label class="ambiance-ligne"><span>Un son de fond pendant la lecture</span><input type="checkbox" role="switch" class="bascule" data-active${brut(p.active ? ' checked' : '')}></label>
                <label class="ambiance-ligne"><span>Volume</span><input type="range" class="rs-range" min="0" max="1" step="0.02" data-volume></label>
                <div class="ambiance-serie"><h3>Pour cette série</h3>
                    <p><b>${nomDe(o.manuel() ? c : son)}</b> ${o.manuel() ? 'choisi par toi.' : genre ? `d’après le genre « ${genre} ».` : 'par défaut : cette série n’a pas de genre.'}${o.manuel() ? html` <button type="button" class="lien" data-auto>Revenir au choix d’Inko</button>` : ''}</p></div>
                <div class="ambiance-sons" role="group" aria-label="Son de cette série">${Object.entries(SONS).map(([id, [nom, signe, teinte]]) =>
                    html`<button type="button" data-choix="${id}" data-signe="${signe}" data-teinte="${teinte}" aria-pressed="${String(p.active && c === id)}">${nom}</button>`)}</div>
                <button type="button" class="puce" data-choix="rien" aria-pressed="${String(p.active && c === 'rien')}">Aucun son pour cette série</button>
                ${stations.length ? html`<div class="ambiance-serie"><h3>Ou une station de musique</h3><p>Elle vient d’Internet et s’arrête quand tu quittes le lecteur.</p></div>
                <div class="ambiance-stations" role="group" aria-label="Station de cette série">${stations.map((s) => html`<button type="button" class="puce" data-choix="${'station:' + s.id}" aria-pressed="${String(p.active && c === 'station:' + s.id)}">${s.name}</button>`)}</div>` : ''}`;
            corps.querySelectorAll('[data-teinte]').forEach((b) => /** @type {HTMLElement} */ (b).style.setProperty('--teinte', /** @type {HTMLElement} */ (b).dataset.teinte || ''));
            /** @type {HTMLInputElement} */ (corps.querySelector('[data-volume]')).value = String(p.volume);
            if (pris) /** @type {HTMLElement|null} */ (corps.querySelector(`[data-choix="${pris}"]`))?.focus({ preventScroll: true });
        }
        const faire = (suite) => suite.then(peindre).catch((e) => MH.toastErreur(e));
        corps.addEventListener('click', (e) => {
            const b = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('button'));
            if (!b) return;
            if ('auto' in b.dataset) faire(o.choisir('')); else if (b.dataset.choix) faire(o.choisir(b.dataset.choix));
        });
        corps.addEventListener('change', (e) => {
            const c = /** @type {HTMLInputElement} */ (e.target);
            if ('active' in c.dataset) { o.ecrire({ active: c.checked }); faire(o.appliquer().then(() => {})); }
        });
        corps.addEventListener('input', (e) => {
            const c = /** @type {HTMLInputElement} */ (e.target);
            if ('volume' in c.dataset) { o.ecrire({ volume: Number(c.value) }); window.MHSons.regler(Number(c.value)); }
        });
        peindre();
        MH.feuille({ titre: 'Ambiance', hauteur: 'filtres', contenu: corps });
    }

    window.MHAmbianceEcran = { ouvrir, SONS };
})();
