// ============================================================
// assets/js/retro-image.js — FEA-23 : la rétrospective de l'année en image
// ------------------------------------------------------------
// La rétrospective (audit AMEL-58) se copiait en texte. Une année de lecture
// se partage mieux en image : une carte 1080 × 1350 (le format portrait des
// réseaux), dessinée ici dans un <canvas>, puis enregistrée en PNG.
//
// Rien ne part nulle part : le fichier est enregistré sur l'appareil, comme
// l'export du journal. Le publier reste le geste de l'utilisateur.
//
// L'image suit le thème de l'interface — mêmes fonds, même encre, même
// accent, même dégradé de la carte d'activité — lus dans les variables CSS
// au moment du dessin.
// ============================================================
(function () {
    'use strict';
    const LARGEUR = 1080, HAUTEUR = 1350, MARGE = 90;

    /** Secondes de lecture MESURÉES cette année (GET /me/temps-lecture). */
    function secondesAnnee(parJour, annee) {
        return (parJour || [])
            .filter(j => String(j.jour || '').startsWith(String(annee)))
            .reduce((n, j) => n + (Number(j.secondes) || 0), 0);
    }
    /** « 42 min », « 7,5 h », « 126 h ». */
    function libelleDuree(sec) {
        const h = sec / 3600;
        if (h < 1) return Math.max(1, Math.round(sec / 60)) + ' min';
        return (h < 10 ? h.toFixed(1).replace('.', ',').replace(',0', '') : String(Math.round(h))) + ' h';
    }
    /**
     * La carte d'activité de l'année : 53 colonnes (semaines, lundi en haut),
     * chaque case à un niveau 0–4 relatif au meilleur jour — comme la carte
     * de la page Statistiques. `null` pour les cases hors de l'année.
     */
    function grilleAnnee(heatmap, annee) {
        const hm = heatmap || {};
        const premier = new Date(Date.UTC(annee, 0, 1));
        const decalage = (premier.getUTCDay() + 6) % 7;       // lundi = 0
        const max = Math.max(0, ...Object.entries(hm).filter(([k]) => k.startsWith(String(annee))).map(([, v]) => v));
        const colonnes = [];
        for (let s = 0; s < 53; s++) {
            const col = [];
            for (let j = 0; j < 7; j++) {
                const d = new Date(Date.UTC(annee, 0, 1 + s * 7 + j - decalage));
                if (d.getUTCFullYear() !== annee) { col.push(null); continue; }
                const n = hm[d.toISOString().slice(0, 10)] || 0;
                col.push(!n || !max ? 0 : Math.min(4, Math.ceil((n / max) * 4)));
            }
            colonnes.push(col);
        }
        return colonnes;
    }

    function couleurs() {
        const cs = getComputedStyle(document.documentElement);
        const v = (nom, defaut) => (cs.getPropertyValue(nom) || '').trim() || defaut;
        return {
            fond: v('--bg', '#111113'), carte: v('--bg3', '#1e1e23'),
            encre: v('--text', '#eeece6'), discret: v('--text3', '#8a8a90'),
            accent: v('--accent', '#c1531b'),
            niveaux: [v('--hm0', '#26262b'), v('--hm1', '#6d3b1a'), v('--hm2', '#934a1a'), v('--hm3', '#be672d'), v('--hm4', '#e07b39')],
            police: getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif',
        };
    }
    /** Coupe un texte trop long pour `largeur` et finit par « … ». */
    function ajuster(ctx, texte, largeur) {
        let t = String(texte);
        if (ctx.measureText(t).width <= largeur) return t;
        while (t.length > 1 && ctx.measureText(t + '…').width > largeur) t = t.slice(0, -1);
        return t.trimEnd() + '…';
    }

    /**
     * d = { annee, chapitres, cases: [[libellé, valeur] ×4], top: [{ titre, n }], heatmap }
     */
    function dessiner(canvas, d) {
        canvas.width = LARGEUR; canvas.height = HAUTEUR;
        const ctx = canvas.getContext('2d');
        const c = couleurs();
        const T = (k) => (window.MH?.trText ? MH.trText(String(k)) : String(k));   // libellés ET valeurs (motifs)
        const police = (taille, graisse = 400) => `${graisse} ${taille}px ${c.police}`;
        const utile = LARGEUR - 2 * MARGE;

        ctx.fillStyle = c.fond; ctx.fillRect(0, 0, LARGEUR, HAUTEUR);
        ctx.textBaseline = 'alphabetic';

        // En-tête
        ctx.fillStyle = c.accent; ctx.font = police(30, 700);
        ctx.fillText('INKO', MARGE, 140);
        ctx.fillStyle = c.encre; ctx.font = police(68, 700);
        ctx.fillText(T(`Rétrospective ${d.annee}`), MARGE, 225);

        // Le chiffre de l'année
        ctx.fillStyle = c.accent; ctx.font = police(190, 800);
        ctx.fillText(Number(d.chapitres).toLocaleString(window.MH?.lang === 'en' ? 'en-GB' : 'fr-FR'), MARGE - 6, 440);
        ctx.fillStyle = c.discret; ctx.font = police(38);
        ctx.fillText(T('chapitres lus cette année'), MARGE, 500);

        // Quatre cases
        const lc = (utile - 30) / 2, hc = 130;
        (d.cases || []).slice(0, 4).forEach(([lib, val], i) => {
            const x = MARGE + (i % 2) * (lc + 30), y = 560 + Math.floor(i / 2) * (hc + 24);
            ctx.fillStyle = c.carte;
            if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(x, y, lc, hc, 22); ctx.fill(); } else ctx.fillRect(x, y, lc, hc);
            ctx.fillStyle = c.discret; ctx.font = police(27);
            ctx.fillText(ajuster(ctx, T(lib), lc - 56), x + 28, y + 50);
            // Une valeur longue (« 4 janvier 2026 · 11 chapitres ») rapetisse
            // avant d'être coupée : la couper perdrait justement le chiffre.
            const v = T(val);
            let taille = 38;
            ctx.font = police(taille, 700);
            while (taille > 26 && ctx.measureText(v).width > lc - 56) ctx.font = police(taille -= 2, 700);
            ctx.fillStyle = c.encre;
            ctx.fillText(ajuster(ctx, v, lc - 56), x + 28, y + 100);
        });

        // Les séries de l'année
        let y = 905;
        if ((d.top || []).length) {
            ctx.fillStyle = c.discret; ctx.font = police(27);
            ctx.fillText(T('Tes séries de l’année'), MARGE, y);
            d.top.slice(0, 3).forEach((s, i) => {
                y += 56;
                ctx.fillStyle = c.accent; ctx.font = police(38, 800);
                ctx.fillText(String(i + 1), MARGE, y);
                const n = ` · ${s.n}`;
                ctx.font = police(36, 600);
                const ln = ctx.measureText(n).width;
                ctx.fillStyle = c.encre;
                const titre = ajuster(ctx, s.titre, utile - 56 - ln);
                ctx.fillText(titre, MARGE + 56, y);
                ctx.fillStyle = c.discret;
                ctx.fillText(n, MARGE + 56 + ctx.measureText(titre).width, y);
            });
        }

        // La carte d'activité, en pied
        const grille = grilleAnnee(d.heatmap, d.annee);
        const pas = utile / 53, cote = pas - 3, y0 = 1140;
        grille.forEach((col, s) => col.forEach((niv, j) => {
            if (niv === null) return;
            ctx.fillStyle = c.niveaux[niv];
            ctx.fillRect(MARGE + s * pas, y0 + j * pas, cote, cote);
        }));
        ctx.fillStyle = c.discret; ctx.font = police(24);
        ctx.fillText(T('Lu avec Inko'), MARGE, HAUTEUR - 50);
        return canvas;
    }

    /** Dessine puis enregistre le PNG sur l'appareil. */
    async function enregistrer(d) {
        const canvas = dessiner(document.createElement('canvas'), d);
        const blob = await new Promise(r => canvas.toBlob(r, 'image/png'));
        if (!blob) throw new Error('image non produite');
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `inko-retrospective-${d.annee}.png`;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        return blob;
    }

    window.MH = window.MH || {};
    window.MH.retroImage = { secondesAnnee, libelleDuree, grilleAnnee, dessiner, enregistrer, LARGEUR, HAUTEUR };
})();
