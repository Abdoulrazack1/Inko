// lecteur-nettete.js — LEC-14 : les petits scans redessinés deux fois plus grands
//
// Une planche de 600 points de large, étirée sur un grand écran, devient floue.
// Le réglage « Redessiner les petits scans » passe celles-là, et seulement
// celles-là, dans agrandir-image.js, sur cet appareil. Le menu d'une planche
// montre l'avant et l'après, même sans le réglage.
//
// `L` est l'état du lecteur, en LECTURE SEULE : seul chapitre.js le modifie.
window.MHLecteur = window.MHLecteur || {};
window.MHLecteur.nettete = function (L) {
    'use strict';
    const MH = window.MH, CLE = 'reader_net';
    const PETITE = 1300, TAILLE_REELLE = .98, GARDEES = 6;
    const faites = new Map();      // adresse d'origine → l'image redessinée, pour revenir en arrière sans attendre
    let zone = null, prevenu = false;

    const actif = () => window.Storage?.getPref?.(CLE) === '1';
    const origine = (img) => img.dataset.origine || img.src;
    /** Assez petite, et montrée au moins à sa taille : l'écran a la place d'en faire plus. « Original » demande sa vraie taille. */
    const utile = (img) => img.naturalWidth > 0 && img.naturalWidth <= PETITE && L.rs.fit !== 'original'
        && img.getBoundingClientRect().width * (window.devicePixelRatio || 1) >= img.naturalWidth * TAILLE_REELLE;

    const pret = () => MH.charger('assets/js/agrandir-image.js').then(() => window.MHAgrandir);
    async function lireOrigine(img) {
        const url = origine(img), im = new Image();
        im.src = url;
        await im.decode();
        return { url, im };
    }
    function poser(img, url, nette) {
        img.dataset.origine = url;
        img.removeAttribute('srcset');
        img.onload = null;           // le chargement de la planche est fini : il ne se compte pas deux fois
        img.src = nette;
    }
    async function redessiner(img) {
        if (!actif() || img.dataset.origine || !img.isConnected || !utile(img)) return;
        const url = img.src, encore = () => actif() && img.isConnected && img.src === url;
        if (faites.has(url)) { poser(img, url, faites.get(url)); return; }
        try {
            const A = await pret();
            if (!A.sait()) return;
            const { im } = await lireOrigine(img);
            if (!encore()) return;
            // Une page se montre au plus à sa taille : elle prend tout de suite la place
            // qu'elle aura, et le dessin net arrive sans que rien ne bouge.
            if (L.readMode !== 'scroll') { img.onload = null; img.dataset.origine = url; img.srcset = `${url} .5x`; }
            const toile = await A.agrandir(im, encore);
            if (!toile || !encore()) return;
            const b = await new Promise((r) => toile.toBlob(r, 'image/jpeg', .93));
            if (!b || !encore()) return;
            const nette = URL.createObjectURL(b);
            faites.set(url, nette);
            if (faites.size > GARDEES) { const [vieille, u] = faites.entries().next().value; faites.delete(vieille); URL.revokeObjectURL(u); }
            poser(img, url, nette);
        } catch (e) {
            MH.err?.('lecteur-nettete.js', e);
            if (encore()) img.removeAttribute('srcset');
            if (!prevenu) { prevenu = true; MH.toast('Cet appareil n’a pas réussi à redessiner la planche.'); }
        }
    }
    const planches = () => /** @type {HTMLImageElement[]} */ ([...document.querySelectorAll('#readerPagesArea img.reader-page-img')]);
    function suivre() {
        const ici = document.getElementById('readerPagesArea');
        if (ici && zone !== ici) {
            zone = ici;
            zone.addEventListener('load', (e) => {
                const t = /** @type {HTMLImageElement} */ (e.target);
                if (t.tagName !== 'IMG' || !t.classList.contains('reader-page-img')) return;
                // Déchargée puis relue, elle est de nouveau d'origine.
                if (t.dataset.origine && !t.src.startsWith('blob:') && !t.srcset) delete t.dataset.origine;
                redessiner(t);
            }, true);
        }
        planches().filter((i) => i.complete && i.naturalWidth).forEach(redessiner);
    }
    /** @returns {Promise<boolean>} faux si l'appareil n'en est pas capable */
    async function basculer(oui) {
        if (oui && !(await pret()).sait()) { MH.toast('Cet appareil ne sait pas redessiner les images.'); return false; }
        window.Storage?.setPref?.(CLE, oui ? '1' : '0');
        if (oui) suivre();
        else for (const i of planches()) if (i.dataset.origine) { i.removeAttribute('srcset'); if (i.src !== i.dataset.origine) i.src = i.dataset.origine; delete i.dataset.origine; }
        return true;
    }

    // ── Avant, après ────────────────────────────────────────
    /** Un morceau de la planche, en grand, autour du point touché. */
    async function comparer(img, point) {
        const A = await pret();
        if (!A.sait()) { MH.toast('Cet appareil ne sait pas redessiner les images.'); return; }
        if (!MH.feuille) await MH.charger('assets/js/feuille.js');
        const r = img.getBoundingClientRect(), cx = (point.x - r.left) / r.width, cy = (point.y - r.top) / r.height;
        const f = document.createElement('div');
        f.className = 'net-feuille';
        f.innerHTML = MH.html`<div class="net-scene"><canvas aria-hidden="true"></canvas><canvas class="net-apres" aria-hidden="true"></canvas><span class="net-trait" aria-hidden="true"></span><p role="status">Dessin en cours…</p></div>
            <label class="net-curseur" hidden><span aria-hidden="true">Avant</span><input type="range" min="0" max="100" value="50" aria-label="Avant, après"><span aria-hidden="true">Après</span></label>
            <label class="net-choix"><input type="checkbox" ${actif() ? 'checked' : ''}><span>Redessiner tous les petits scans</span></label>`;
        const un = (s) => /** @type {any} */ (f.querySelector(s)), scene = un('.net-scene'), curseur = un('input[type="range"]'), etat = un('p');
        let ouverte = true;
        un('.net-choix input').addEventListener('change', async (e) => { if (!(await basculer(e.target.checked))) e.target.checked = false; });
        MH.feuille({ titre: 'Avant et après', hauteur: 'edition', contenu: f, onFermeture: () => { ouverte = false; } });
        try {
            const { im } = await lireOrigine(img);
            const net = await A.agrandir(im, () => ouverte);
            if (!ouverte) return;
            if (!net) { etat.textContent = 'Cette planche est déjà assez grande.'; return; }
            const [avant, apres] = /** @type {HTMLCanvasElement[]} */ ([...f.querySelectorAll('canvas')]);
            const l = Math.min(net.width, 760), h = Math.min(net.height, Math.round(l * .75));
            const x = Math.max(0, Math.min(net.width - l, cx * net.width - l / 2)), y = Math.max(0, Math.min(net.height - h, cy * net.height - h / 2));
            for (const c of [avant, apres]) { c.width = l; c.height = h; }
            const g = avant.getContext('2d');
            g.imageSmoothingQuality = 'high';
            g.drawImage(im, x / 2, y / 2, l / 2, h / 2, 0, 0, l, h);
            apres.getContext('2d').drawImage(net, x, y, l, h, 0, 0, l, h);
            const couper = () => scene.style.setProperty('--coupe', curseur.value + '%');
            curseur.addEventListener('input', couper);
            couper();
            scene.classList.add('prete');
            etat.remove();
            un('.net-curseur').hidden = false;
        } catch (e) { if (ouverte) etat.textContent = 'Cet appareil n’a pas réussi à redessiner la planche.'; }
    }

    return { actif, basculer, comparer, suivre, utile };
};
