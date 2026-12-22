// lecteur-panneau.js — les réglages du lecteur, en quatre volets (UXD-96)
//
// Vingt-cinq réglages tenaient dans une seule colonne, chacun son étiquette
// grise et son bouton orange. Ils sont rangés par question : la page, l'image,
// les gestes, la lecture. Ce qui se regarde se choisit sur un dessin.
//
// `L` est l'état du lecteur ; `R` porte les gestes qui l'écrivent
// (lecteur-reglages.js).
window.MHLecteur = window.MHLecteur || {};
window.MHLecteur.panneau = function (L, R) {
    'use strict';
    const MH = window.MH;
    const VOLETS = [['page', 'Page'], ['image', 'Image'], ['gestes', 'Gestes'], ['lecture', 'Lecture']];
    let volet = 'page', rendre = null;

    // ── Les pièces ──────────────────────────────────────────
    const coche = (oui) => MH.brut(oui ? ' checked' : '');
    /** Un choix parmi quelques-uns. `dessin` : un petit dessin au-dessus du mot. */
    function choix(cle, nom, options, actuel, classe = '') {
        return MH.html`<div class="rs-rubrique"><span class="rs-nom" id="rsNom-${cle}">${nom}</span>
            <div class="rs-seg ${classe}" data-key="${cle}" role="group" aria-labelledby="rsNom-${cle}">${options.map((o) => MH.html`
                <button type="button" data-val="${o.v}" aria-pressed="${String(String(actuel) === o.v)}" class="${String(actuel) === o.v ? 'on' : ''}">${o.dessin ? MH.brut(o.dessin) : ''}<span>${o.l}</span></button>`)}</div></div>`;
    }
    const bascule = (id, oui, nom, aide = '') => MH.html`<label class="rs-ligne"><span>${nom}${aide ? MH.html`<small>${aide}</small>` : ''}</span><input type="checkbox" class="bascule" role="switch" id="${id}"${coche(oui)}></label>`;
    function curseur(id, nom, min, max, pas, val, unite, filtre = '') {
        return MH.html`<div class="rs-curseur"><label for="${id}">${nom}</label><output id="${id}Val" for="${id}">${val}${unite}</output>
            <input type="range" class="rs-range" id="${id}" min="${min}" max="${max}" step="${pas}" value="${val}"${filtre ? MH.html` data-filtre="${filtre}"` : ''}></div>`;
    }
    const groupe = (titre, contenu) => MH.html`<section class="rs-groupe"><h3>${titre}</h3>${contenu}</section>`;

    // ── Les dessins ─────────────────────────────────────────
    const svg = (corps, l = 44, h = 32) => `<svg viewBox="0 0 ${l} ${h}" width="${l}" height="${h}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${corps}</svg>`;
    const SENS = {
        rtl: svg('<rect x="3" y="3" width="17" height="26" rx="2"/><rect x="24" y="3" width="17" height="26" rx="2"/><path d="M36 16H9m5-5-5 5 5 5"/>'),
        ltr: svg('<rect x="3" y="3" width="17" height="26" rx="2"/><rect x="24" y="3" width="17" height="26" rx="2"/><path d="M8 16h27m-5-5 5 5-5 5"/>'),
    };
    const MODES = {
        page: svg('<rect x="13" y="2" width="18" height="28" rx="2"/>'),
        scroll: svg('<path d="M13 1v5a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V1M13 31v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5"/><path d="M22 11v9m-4-4 4 4 4-4"/>'),
        double: svg('<rect x="3" y="3" width="19" height="26" rx="2"/><rect x="22" y="3" width="19" height="26" rx="2"/>'),
    };
    const cadre = '<rect x="2" y="3" width="40" height="26" rx="3" stroke-dasharray="2 3" opacity=".55"/>';
    const AJUSTEMENTS = {
        original: svg(cadre + '<rect x="16" y="9" width="12" height="16" rx="1"/>'),
        width: svg(cadre + '<path d="M2 9h40M2 23h40M8 16h28M12 12l-4 4 4 4M32 12l4 4-4 4"/>'),
        height: svg(cadre + '<path d="M13 3v26M31 3v26M22 7v18M18 11l4-4 4 4M18 21l4 4 4-4"/>'),
    };
    const pastille = (c) => `<i class="rs-teinte" style="background:${c}"></i>`;
    const plan = (z) => `<span class="rs-plan" data-plan="${z}">${R.planHtml(z)}</span>`;

    // ── Les volets ──────────────────────────────────────────
    const deuxPages = () => groupe('Planches doubles', MH.html`
        ${bascule('rsAutoDouble', L.rs.autoDouble === '1', 'Double page automatique', 'Quand deux planches tiennent à l’écran')}
        ${bascule('rsDecal', L.decalDouble, 'Décaler d’une planche', 'Pour cette série, si les paires tombent mal')}
        ${bascule('rsDecouper', L.rs.decouper === '1', 'Découper en deux pages', 'Une planche double se lit en deux fois')}
        ${bascule('rsPivoter', L.rs.pivoter === '1', 'Pivoter les planches paysage', 'Sur un écran en portrait')}`);

    const CORPS = {
        page: () => MH.html`
            <div class="rs-telephone">${choix('mode', 'Mode de lecture', [{ v: 'page', l: 'Page', dessin: MODES.page }, { v: 'scroll', l: 'Défilement', dessin: MODES.scroll }, { v: 'double', l: 'Double', dessin: MODES.double }], L.readMode, 'rs-seg--dessin')}</div>
            ${choix('direction', 'Sens de lecture', [{ v: 'rtl', l: 'Droite à gauche', dessin: SENS.rtl }, { v: 'ltr', l: 'Gauche à droite', dessin: SENS.ltr }], L.rs.direction, 'rs-seg--dessin')}
            ${choix('fit', 'Ajustement', [{ v: 'height', l: 'Hauteur', dessin: AJUSTEMENTS.height }, { v: 'width', l: 'Largeur', dessin: AJUSTEMENTS.width }, { v: 'original', l: 'Original', dessin: AJUSTEMENTS.original }], L.rs.fit, 'rs-seg--dessin')}
            ${curseur('rsGap', 'Écart entre pages', 0, 40, 1, L.rs.gap, ' px')}
            ${bascule('rsAutoCrop', L.autoCropActif(), 'Rogner les bordures', 'Les marges blanches des scans')}
            ${window.INKO_NATIF ? choix('orientation', 'Orientation de l’écran', [{ v: 'libre', l: 'Libre' }, { v: 'portrait', l: 'Portrait' }, { v: 'landscape', l: 'Paysage' }], L.rs.orientation) : ''}
            ${deuxPages()}`,
        image: () => MH.html`
            ${choix('bg', 'Fond', [['dark', 'Sombre'], ['black', 'Noir'], ['gray', 'Gris'], ['sepia', 'Sépia'], ['light', 'Clair']].map(([v, l]) => ({ v, l, dessin: pastille(L.READER_BG[v]) })), L.rs.bg, 'rs-seg--teintes')}
            ${curseur('rsBright', 'Luminosité', 40, 100, 1, L.rs.brightness, ' %')}
            ${curseur('rsWarm', 'Lumière chaude', 0, 100, 1, L.rs.warm || 0, ' %')}
            ${bascule('rsNuitAuto', L.rs.nuitAuto === '1', 'Nuit progressive', 'Plus chaud et plus sombre à partir de 20 h')}
            <p class="rs-note" id="rsNuitNote" aria-live="polite"></p>
            ${groupe('Couleurs', MH.html`
                ${curseur('rsContraste', 'Contraste', 50, 200, 5, L.rs.contraste, ' %', 'contraste')}
                ${curseur('rsSaturation', 'Saturation', 0, 200, 5, L.rs.saturation, ' %', 'saturation')}
                ${bascule('rsGris', L.rs.gris === '1', 'Niveaux de gris')}
                ${bascule('rsInverse', L.rs.inverse === '1', 'Inverser les couleurs', 'Des planches noires la nuit')}`)}
            ${choix('quality', 'Qualité des images', [{ v: 'high', l: 'Haute' }, { v: 'saver', l: 'Économe' }], window.Storage?.getPref('quality') || 'high')}`,
        gestes: () => MH.html`
            ${choix('zones', 'Où toucher pour tourner la page', [['cotes', 'Côtés'], ['l', 'En L'], ['liseuse', 'Liseuse'], ['bords', 'Bords'], ['aucune', 'Aucune']].map(([v, l]) => ({ v, l, dessin: plan(v) })), L.rs.zones, 'rs-seg--plans')}
            <p class="rs-note rs-legende"><i class="est-suite"></i><span>Suivante</span><i class="est-retour"></i><span>Précédente</span><i></i><span>Affiche la barre</span></p>
            ${bascule('rsZonesInverse', L.rs.zonesInverse === '1', 'Inverser les zones')}
            ${choix('transition', 'D’une page à l’autre', [{ v: 'aucune', l: 'Direct' }, { v: 'glisser', l: 'Glisser' }, { v: 'fondu', l: 'Fondu' }], L.rs.transition)}
            ${curseur('rsAuto', 'Défilement automatique', 0.4, 6, 0.2, (+L.rs.autospeed || 1.4).toFixed(1), ' ×')}
            <section class="rs-groupe rs-touches"><h3>Au clavier</h3><dl>${[['← →', 'Pages'], ['N P', 'Chapitre suivant, précédent'], ['F', 'Plein écran'], ['I', 'Immersif'], ['B', 'Signet'], ['G', 'Toutes les planches'], ['A', 'Défilement automatique'], ['S', 'Ces réglages']].map(([k, n]) => MH.html`<div><dt>${k.split(' ').map((x) => MH.html`<kbd>${x}</kbd>`)}</dt><dd>${n}</dd></div>`)}</dl></section>`,
        lecture: () => MH.html`
            ${choix('seuilLu', 'Compter le chapitre comme lu', [{ v: 'fin', l: 'Dernière page' }, { v: '90', l: 'À 90 %' }, { v: 'manuel', l: 'À la main' }], L.rs.seuilLu)}
            <div class="rs-rubrique"><span class="rs-nom" id="rsNom-sleep">Me rappeler d’arrêter après (minutes)</span>
                <div class="rs-seg" id="rsSleep" role="group" aria-labelledby="rsNom-sleep">${[0, 10, 20, 30, 45, 60].map((m) => MH.html`
                    <button type="button" data-sleep="${m}" aria-pressed="${String(L.sleepMins === m)}" class="${L.sleepMins === m ? 'on' : ''}"><span>${m || 'Jamais'}</span></button>`)}</div></div>
            ${bascule('rsContinu', L.rs.continu === '1', 'Enchaîner les chapitres', 'En défilement, le suivant arrive sans coupure')}
            ${bascule('rsHeure', L.rs.heure !== '0', 'Heure et batterie', 'En plein écran')}
            ${choix('avance', 'Planches préparées d’avance', [{ v: 'auto', l: 'Auto' }, { v: '1', l: '1' }, { v: '4', l: '4' }, { v: '10', l: '10' }], L.rs.avance)}
            ${groupe('Ce chapitre', MH.html`<div class="rs-actions">
                <a class="rs-action" id="rsComparer" href="${comparer()}">${MH.brut(MH.icon('layers'))}<span>Comparer avec une autre source</span></a>
                <a class="rs-action" id="rsNette" href="${comparer()}&nette=1">${MH.brut(MH.icon('zap'))}<span>Chercher des images plus nettes</span></a>
                <button type="button" class="rs-action" id="rsMarkAll">${MH.brut(MH.icon('coches'))}<span>Marquer toute la série comme lue</span></button></div>`)}`,
    };
    const comparer = () => `comparer.html?manga=${encodeURIComponent(L.manga.id)}&chapter=${encodeURIComponent(L.currentChap.id)}&source=${encodeURIComponent(window.API.sources.current)}`;

    // UX-10 : le panneau passe par `MH.surcouche`, comme le menu du lecteur.
    // Sans elle, le bouton Retour du téléphone quittait le chapitre en
    // laissant les réglages ouverts.
    function toggleReaderSettings() {
        const ex = document.getElementById('readerSettings');
        if (ex) {
            if (rendre) { const r = rendre; rendre = null; r(); }
            else ex.remove();
            return;
        }
        const panneau = document.createElement('div');
        const fermerReel = () => { rendre = null; panneau.remove(); };
        rendre = MH.surcouche ? MH.surcouche(fermerReel) : fermerReel;
        panneau.id = 'readerSettings';
        panneau.className = 'reader-settings-pop';
        panneau.setAttribute('role', 'dialog');
        panneau.setAttribute('aria-labelledby', 'rsTitre');
        panneau.innerHTML = MH.html`
            <div class="rs-tete">
                <h2 id="rsTitre">Réglages du lecteur</h2>
                <button type="button" class="rs-close" id="rsClose" aria-label="Fermer les réglages de lecture">${MH.brut(MH.icon('fermer'))}</button>
                <div class="rs-onglets" role="tablist" aria-label="Réglages">${VOLETS.map(([id, nom]) => MH.html`
                    <button type="button" role="tab" id="rsOnglet-${id}" data-volet="${id}" aria-controls="rsVolet-${id}">${nom}</button>`)}</div>
            </div>
            <div class="rs-corps">${VOLETS.map(([id]) => MH.html`
                <div class="rs-volet" role="tabpanel" id="rsVolet-${id}" aria-labelledby="rsOnglet-${id}">${CORPS[id]()}</div>`)}</div>
            <div class="rs-pied">${bascule('rsSerie', !!R.reglagesSerie(), 'Pour cette série seulement', 'Fond, sens, ajustement et couleurs')}</div>`.toString();
        document.body.appendChild(panneau);
        montrer(panneau, volet);
        panneau.querySelectorAll('input[type="range"]').forEach((r) => window.MHBarre?.jauge(r));
        R.applyReaderSettings();   // remplit la note de la nuit progressive
        brancher(panneau);
    }

    function montrer(panneau, id, focus) {
        volet = id;
        for (const b of panneau.querySelectorAll('[data-volet]')) {
            const oui = b.dataset.volet === id;
            b.setAttribute('aria-selected', String(oui));
            b.tabIndex = oui ? 0 : -1;
            if (oui && focus) b.focus();
        }
        for (const v of panneau.querySelectorAll('.rs-volet')) v.hidden = v.id !== 'rsVolet-' + id;
        panneau.querySelector('.rs-corps').scrollTop = 0;
    }

    function brancher(panneau) {
        const $ = (id) => panneau.querySelector('#' + id);
        const regler = (cle, val, redessiner = false) => R.saveReaderSetting(cle, val, redessiner);
        const quand = (id, evt, fn) => $(id)?.addEventListener(evt, (e) => fn(e.target));
        const interrupteur = (id, cle, apres) => quand(id, 'change', (c) => { regler(cle, c.checked ? '1' : '0'); apres?.(); });

        const onglets = panneau.querySelector('.rs-onglets');
        onglets.addEventListener('click', (e) => { const b = e.target.closest('[data-volet]'); if (b) montrer(panneau, b.dataset.volet); });
        onglets.addEventListener('keydown', (e) => {
            const pas = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
            if (!pas) return;
            e.preventDefault();
            e.stopPropagation();   // les flèches tournent la page, partout ailleurs
            const i = VOLETS.findIndex(([id]) => id === volet);
            montrer(panneau, VOLETS[(i + pas + VOLETS.length) % VOLETS.length][0], true);
        });

        const refairePlans = () => panneau.querySelectorAll('[data-plan]').forEach((p) => { p.innerHTML = R.planHtml(p.dataset.plan); });
        panneau.querySelectorAll('.rs-seg').forEach((groupeSeg) => groupeSeg.addEventListener('click', (e) => {
            const b = e.target.closest('button');
            if (!b) return;
            groupeSeg.querySelectorAll('button').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
            const cle = groupeSeg.dataset.key, val = b.dataset.val;
            if (b.dataset.sleep) { R.setSleepTimer(+b.dataset.sleep); return; }
            if (cle === 'mode') { document.querySelector(`#readerModebar [data-mode="${val}"]`)?.click(); return; }
            if (cle === 'quality') { window.Storage?.setPref('quality', val); L.rerender(); L.renderThumbnails(); return; }
            regler(cle, val, ['fit', 'direction'].includes(cle));
            if (cle === 'direction') refairePlans();
            if (cle === 'zones' && L.readMode !== 'scroll') L.rerender();
        }));

        // Découper : on repart de la planche entière.
        interrupteur('rsDecouper', 'decouper', () => { L.demi = null; L.rerender(); });
        // Reprise immédiate : cocher la case en paysage doit basculer tout de
        // suite, sinon le réglage a l'air sans effet et on le décoche.
        interrupteur('rsAutoDouble', 'autoDouble', () => { L.autoDoubleDesarme = false; R.surRotation(); });
        interrupteur('rsPivoter', 'pivoter', () => L.appliquerPivot());
        interrupteur('rsContinu', 'continu');
        interrupteur('rsNuitAuto', 'nuitAuto');
        interrupteur('rsGris', 'gris');
        interrupteur('rsInverse', 'inverse');
        interrupteur('rsHeure', 'heure');
        interrupteur('rsZonesInverse', 'zonesInverse', () => { refairePlans(); if (L.readMode !== 'scroll') L.rerender(); });
        quand('rsDecal', 'change', () => L.decalerDouble());
        // Audit AMEL-17 : le cache de mesures est vidé à chaque changement, sinon
        // désactiver puis réactiver resservirait des marges calculées pour
        // d'autres pages.
        quand('rsAutoCrop', 'change', (c) => {
            window.Storage?.setPref(L.CROP_KEY, c.checked ? '1' : '0');
            L.cropCache.clear();
            document.querySelectorAll('.reader-page-img').forEach((im) => { im.style.clipPath = ''; im.style.marginTop = ''; im.style.marginBottom = ''; });
            L.rerender();
        });
        const curseurs = { rsGap: ['gap', ' px'], rsBright: ['brightness', ' %'], rsWarm: ['warm', ' %'], rsContraste: ['contraste', ' %'], rsSaturation: ['saturation', ' %'], rsAuto: ['autospeed', ' ×'] };
        for (const [id, [cle, unite]] of Object.entries(curseurs)) quand(id, 'input', (c) => {
            $(id + 'Val').textContent = (cle === 'autospeed' ? (+c.value).toFixed(1) : c.value) + unite;
            regler(cle, +c.value, cle === 'gap');
        });
        quand('rsSerie', 'change', (c) => {
            R.garderPourSerie(c.checked);
            MH.toast?.(c.checked ? 'Réglages gardés pour cette série' : 'Cette série reprendra les réglages généraux');
        });
        $('rsClose').addEventListener('click', toggleReaderSettings);
        $('rsMarkAll').addEventListener('click', L.markAllManga);
    }

    return { toggleReaderSettings };
};
