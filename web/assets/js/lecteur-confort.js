// lecteur-confort.js — filtres de couleur, seuil de « lu », heure en plein écran,
// et réglages propres à une série.
//
// `L` est l'état du lecteur, en LECTURE SEULE : ces fonctions le consultent,
// seul chapitre.js le modifie.
window.MHLecteur = window.MHLecteur || {};
window.MHLecteur.confort = function (L) {
    'use strict';

    // ── Réglages propres à une série (FIC-09) ────────────────
    // Un webtoon se lit de gauche à droite sur fond noir, un manga de droite à
    // gauche : un seul jeu de réglages obligeait à les refaire à chaque série.
    const CLES_SERIE = ['bg', 'fit', 'direction', 'gap', 'gris', 'inverse', 'contraste', 'saturation'];
    const cleSerie = () => 'lecteur_' + L.manga?.id;
    function reglagesSerie(id = L.manga?.id) {
        const v = window.Storage?.getPref('lecteur_' + id);
        return v && typeof v === 'object' ? v : null;
    }
    /** Enregistre un réglage au bon endroit : la série si elle a les siens, sinon partout. */
    function enregistrerReglage(cle, val) {
        const propre = reglagesSerie();
        if (propre && CLES_SERIE.includes(cle)) { window.Storage?.setPref(cleSerie(), { ...propre, [cle]: val }); return; }
        window.Storage?.setPref('reader_' + cle, val);
        // Le réglage général du sens de lecture vit sous un autre nom, et
        // l'emporte à l'ouverture : sans ceci, le choix fait ici était perdu.
        if (cle === 'direction') window.Storage?.setPref('readingDir', val);
    }
    function garderPourSerie(oui) {
        window.Storage?.setPref(cleSerie(), oui ? Object.fromEntries(CLES_SERIE.map((k) => [k, L.rs[k]])) : null);
    }

    // ── Filtres de couleur (LEC-07) ──────────────────────────
    const borne = (v, def) => { const n = +v; return Number.isFinite(n) ? Math.min(200, Math.max(0, n)) : def; };
    /** La valeur CSS de `filter`, ou « none » quand rien n'est réglé. */
    function filtreCss(rs) {
        const f = [];
        if (rs.gris === '1') f.push('grayscale(1)');
        if (rs.inverse === '1') f.push('invert(1)');
        const c = borne(rs.contraste, 100), s = borne(rs.saturation, 100);
        if (c !== 100) f.push(`contrast(${c}%)`);
        if (s !== 100 && rs.gris !== '1') f.push(`saturate(${s}%)`);
        return f.join(' ') || 'none';
    }
    function appliquerFiltres() {
        document.documentElement.style.setProperty('--filtre-planche', filtreCss(L.rs));
    }

    // ── À partir de quand un chapitre compte comme lu (LEC-09) ──
    function estLu(page, total, seuil) {
        if (!total || seuil === 'manuel') return false;
        return page >= (seuil === '90' ? Math.ceil(total * 0.9) : total);
    }

    // ── Heure, batterie et reste à lire en plein écran (LEC-06) ──
    // Le plein écran cache l'horloge du téléphone : on lit une heure de plus
    // sans le voir. Rien ne s'affiche tant que l'interface est là.
    let batterie = null, minuterie = null;
    navigator.getBattery?.().then((b) => {
        batterie = b;
        b.addEventListener?.('levelchange', majHeure);
        b.addEventListener?.('chargingchange', majHeure);
    }).catch(() => {});
    function texteHeure(date, b, page, total) {
        const h = date.toLocaleTimeString(document.documentElement.lang || undefined, { hour: '2-digit', minute: '2-digit' });
        const reste = Math.max(0, total - page);
        return [h, b ? `${b.charging ? '⚡ ' : ''}${Math.round(b.level * 100)} %` : '', total ? (reste ? `${page}/${total}` : 'fin') : '']
            .filter(Boolean).join(' · ');
    }
    function majHeure() {
        const actif = L.rs.heure !== '0' && (document.body.classList.contains('reader-fullscreen') || document.body.classList.contains('reader-immersive'));
        let el = document.getElementById('lecteurHeure');
        if (!actif) { el?.remove(); clearInterval(minuterie); minuterie = null; return; }
        if (!el) {
            el = document.createElement('div');
            el.id = 'lecteurHeure';
            el.className = 'lecteur-heure';
            el.setAttribute('aria-hidden', 'true');   // l'heure de l'appareil se lit déjà
            document.body.appendChild(el);
            // Armée seulement tant que l'heure se voit.
            minuterie = setInterval(majHeure, 30 * 1000);
        }
        el.textContent = texteHeure(new Date(), batterie, L.currentPage, L.totalPages);
    }
    // La classe du corps change depuis trois endroits (bouton, touche, navigateur).
    if ('MutationObserver' in window) new MutationObserver(majHeure).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    // ── La partie du panneau de réglages ─────────────────────
    function reglagesHtml(seg) {
        const rs = L.rs, coche = (id, on, texte) => MH.html`<label class="rs-check"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><span>${texte}</span></label>`;
        const curseur = (id, cle, nom, min, max) => MH.html`<label class="rs-label" for="${id}">${nom} <span id="${id}Val">${rs[cle]}%</span></label>
            <input type="range" id="${id}" data-filtre="${cle}" min="${min}" max="${max}" step="5" value="${rs[cle]}" class="rs-range">`;
        return MH.html`${MH.brut(coche('rsSerie', !!reglagesSerie(), 'Garder fond, sens, ajustement et couleurs pour cette série seulement'))}
            <label class="rs-label">Couleurs</label>
            ${MH.brut(coche('rsGris', rs.gris === '1', 'Niveaux de gris'))}
            ${MH.brut(coche('rsInverse', rs.inverse === '1', 'Inverser (planches blanches la nuit)'))}
            ${MH.brut(curseur('rsContraste', 'contraste', 'Contraste', 50, 200))}
            ${MH.brut(curseur('rsSaturation', 'saturation', 'Saturation', 0, 200))}
            <label class="rs-label">Compter le chapitre comme lu</label>
            ${MH.brut(seg('seuilLu', [{ v: 'fin', l: 'Dernière page' }, { v: '90', l: 'À 90 %' }, { v: 'manuel', l: 'À la main' }], rs.seuilLu))}
            <label class="rs-label">Planches préparées d'avance</label>
            ${MH.brut(seg('avance', [{ v: 'auto', l: 'Auto' }, { v: '1', l: '1' }, { v: '4', l: '4' }, { v: '10', l: '10' }], rs.avance))}
            ${MH.brut(coche('rsHeure', rs.heure !== '0', 'Heure et batterie en plein écran'))}`;
    }
    /** @param {(cle: string, val: any) => void} regler */
    function brancherReglages(panneau, regler) {
        const bascule = (id, cle) => panneau.querySelector('#' + id)?.addEventListener('change', (e) => regler(cle, e.target.checked ? '1' : '0'));
        bascule('rsGris', 'gris'); bascule('rsInverse', 'inverse'); bascule('rsHeure', 'heure');
        panneau.querySelectorAll('[data-filtre]').forEach((c) => c.addEventListener('input', () => {
            document.getElementById(c.id + 'Val').textContent = c.value + '%';
            regler(c.dataset.filtre, +c.value);
        }));
        panneau.querySelector('#rsSerie')?.addEventListener('change', (e) => {
            garderPourSerie(e.target.checked);
            window.MH?.toast?.(e.target.checked ? 'Réglages gardés pour cette série' : 'Cette série reprendra les réglages généraux');
        });
    }

    return { appliquerFiltres, brancherReglages, enregistrerReglage, estLu, filtreCss, majHeure, reglagesHtml, reglagesSerie, texteHeure };
};
