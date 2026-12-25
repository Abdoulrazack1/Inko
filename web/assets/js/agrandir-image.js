// ============================================================
// agrandir-image.js — LEC-14 : une planche trop petite, agrandie deux fois
// ------------------------------------------------------------
// Un réseau de neurones formé sur des images dessinées (Anime4K, dans
// vendor/anime4k) redessine les traits et efface les carrés du JPEG. Il tourne
// sur la carte graphique, en WebGL 2 : WebGPU n'existe pas sur une page servie
// en http, ce qui est le cas d'un hub à la maison.
//
// L'image passe par bandes : la mémoire ne dépend pas de sa hauteur. Deux
// bandes se recouvrent de ce que le réseau regarde autour d'un point.
// ============================================================
(function () {
    'use strict';
    if (window.MHAgrandir) return;
    const BANDE = 384, BORD = 10, REPOS = 30000, LARGEUR_MAX = 2000;
    const COUCHES = 7;                 // sept convolutions de deux textures, puis trois de sortie
    const TETE = '#version 300 es\nprecision highp float;\nprecision highp sampler2D;\nout vec4 o;\n';
    const nb = (x) => { const s = String(x); return /[.e]/.test(s) ? s : s + '.'; };
    const m4 = (w, i) => `mat4(${Array.from(w.subarray(i, i + 16), nb).join()})`;
    const v4 = (w, i) => `vec4(${Array.from(w.subarray(i, i + 4), nb).join()})`;

    function poids() {
        const b = atob(window.INKO_ANIME4K_X2), o = new Uint8Array(b.length);
        for (let i = 0; i < b.length; i++) o[i] = b.charCodeAt(i);
        return new Float32Array(o.buffer);
    }
    /** Les 18 programmes, dans l'ordre. Chacun dit les textures qu'il lit et celle qu'il écrit. */
    function etapes(w) {
        const l = [];
        let i = 0;
        const autour = (k) => `P + ivec2(${Math.floor(k / 3) - 1}, ${k % 3 - 1})`;
        const lire = (t, p) => `texelFetch(t${t}, clamp(${p}, ivec2(0), M), 0)`;
        const corps = (lit, lignes) => TETE + lit.map((_, k) => `uniform sampler2D t${k};\n`).join('')
            + `void main() {\nivec2 P = ivec2(gl_FragCoord.xy), M = textureSize(t0, 0) - 1;\nvec4 s = vec4(0.), a;\n${lignes.join('\n')}\no = s;\n}`;
        for (let n = 0; n < COUCHES * 2; n++) {
            const lit = n < 2 ? [0] : [2 * Math.floor(n / 2) - 1, 2 * Math.floor(n / 2)], lignes = [];
            const groupes = n < 2 ? 1 : 4, debut = i;
            for (let t = 0; t < lit.length; t++) for (let k = 0; k < 9; k++) {
                lignes.push(`a = ${lire(t, autour(k))};`);
                if (groupes === 1) lignes.push(`s += ${m4(w, debut + k * 16)} * a;`);
                else lignes.push(`s += ${m4(w, debut + (t * 9 + k) * 16)} * max(a, 0.) + ${m4(w, debut + ((t + 2) * 9 + k) * 16)} * max(-a, 0.);`);
            }
            i += groupes * 9 * 16;
            lignes.push(`s += ${v4(w, i)};`);
            i += 4;
            l.push({ lit, ecrit: n + 1, code: corps(lit, lignes) });
        }
        const tout = Array.from({ length: COUCHES * 2 }, (_, k) => k + 1);
        for (let n = 0; n < 3; n++) {
            const lignes = [];
            for (let c = 0; c < COUCHES; c++) for (let t = 0; t < 2; t++) {
                const j = i + (c * 4 + t) * 16;
                lignes.push(`a = ${lire(c * 2 + t, 'P')};`, `s += ${m4(w, j)} * max(a, 0.) + ${m4(w, j + 32)} * max(-a, 0.);`);
            }
            i += COUCHES * 4 * 16;
            lignes.push(`s += ${v4(w, i)};`);
            i += 4;
            l.push({ lit: tout, ecrit: COUCHES * 2 + 1 + n, code: corps(tout, lignes) });
        }
        // Chaque canal porte quatre points voisins : on les range, et on ajoute l'image agrandie simplement.
        l.push({ lit: [0, 15, 16, 17], ecrit: null, code: TETE + `uniform sampler2D t0, t1, t2, t3; uniform float H;
void main() { ivec2 D = ivec2(int(gl_FragCoord.x), int(H) - 1 - int(gl_FragCoord.y)), P = D / 2; int c = (D.y % 2) * 2 + D.x % 2;
vec3 d = vec3(texelFetch(t1, P, 0)[c], texelFetch(t2, P, 0)[c], texelFetch(t3, P, 0)[c]);
o = vec4(clamp(texture(t0, (vec2(D) + .5) / vec2(textureSize(t0, 0) * 2)).rgb + d, 0., 1.), 1.); }` });
        return l;
    }

    // ── La carte graphique ──────────────────────────────────
    let atelier = null, minuteur = null, file = Promise.resolve();
    function fermer() { atelier?.gl.getExtension('WEBGL_lose_context')?.loseContext(); atelier = null; }
    function contexte() {
        const toile = document.createElement('canvas');
        const gl = toile.getContext('webgl2', { alpha: false, antialias: false, depth: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
        if (!gl || !(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))) return null;
        return { toile, gl };
    }
    let possible = null;
    /** Cet appareil sait-il le faire ? Une fois su, c'est su. */
    function sait() {
        if (possible === null) { const c = contexte(); possible = !!c; c?.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
        return possible;
    }
    async function ouvrir() {
        if (atelier && !atelier.gl.isContextLost()) return atelier;
        if (!window.INKO_ANIME4K_X2) await window.MH.charger('assets/vendor/anime4k/x2-debruite.js');
        const c = contexte();
        if (!c) throw new Error('Cet appareil ne sait pas agrandir les images.');
        const { gl } = c, creer = (type, code) => { const s = gl.createShader(type); gl.shaderSource(s, code); gl.compileShader(s); return s; };
        const plein = creer(gl.VERTEX_SHADER, '#version 300 es\nvoid main() { gl_Position = vec4(vec2(gl_VertexID % 2, gl_VertexID / 2) * 4. - 1., 0., 1.); }');
        const lies = etapes(poids()).map((e) => {
            const p = gl.createProgram();
            gl.attachShader(p, plein); gl.attachShader(p, creer(gl.FRAGMENT_SHADER, e.code)); gl.linkProgram(p);
            return { lit: e.lit, ecrit: e.ecrit, p, h: null };
        });
        // Lancés tous ensemble, les programmes se préparent en parallèle ; on ne regarde qu'après.
        for (const e of lies) {
            if (!gl.getProgramParameter(e.p, gl.LINK_STATUS)) throw new Error('Cet appareil ne sait pas agrandir les images.');
            gl.useProgram(e.p);
            e.lit.forEach((_, k) => gl.uniform1i(gl.getUniformLocation(e.p, 't' + k), k));
            e.h = gl.getUniformLocation(e.p, 'H');
            await new Promise((r) => setTimeout(r));
        }
        atelier = { ...c, lies, textures: [], cadre: gl.createFramebuffer(), l: 0, h: 0 };
        return atelier;
    }
    function dimensionner(a, l, h) {
        if (a.l === l && a.h === h) return;
        const { gl } = a;
        a.textures.forEach((t) => gl.deleteTexture(t));
        a.textures = Array.from({ length: COUCHES * 2 + 4 }, (_, k) => {
            const t = gl.createTexture();
            gl.bindTexture(gl.TEXTURE_2D, t);
            gl.texStorage2D(gl.TEXTURE_2D, 1, k ? gl.RGBA16F : gl.RGBA8, l, h);
            const f = k ? gl.NEAREST : gl.LINEAR;
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
            return t;
        });
        a.l = l; a.h = h;
        a.toile.width = l * 2; a.toile.height = h * 2;
    }
    function passer(a, bande) {
        const { gl } = a;
        gl.bindTexture(gl.TEXTURE_2D, a.textures[0]);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, bande);
        for (const e of a.lies) {
            gl.useProgram(e.p);
            e.lit.forEach((t, k) => { gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture(gl.TEXTURE_2D, a.textures[t]); });
            gl.activeTexture(gl.TEXTURE0);
            gl.bindFramebuffer(gl.FRAMEBUFFER, e.ecrit === null ? null : a.cadre);
            if (e.ecrit === null) { gl.viewport(0, 0, a.l * 2, a.h * 2); gl.uniform1f(e.h, a.h * 2); }
            else { gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, a.textures[e.ecrit], 0); gl.viewport(0, 0, a.l, a.h); }
            gl.drawArrays(gl.TRIANGLES, 0, 3);
        }
        if (gl.isContextLost() || gl.getError()) throw new Error('La carte graphique a manqué de mémoire.');
    }

    async function traiter(im, continuer) {
        const L = im.naturalWidth || im.width, H = im.naturalHeight || im.height;
        if (L > LARGEUR_MAX) return null;
        clearTimeout(minuteur);
        try {
            const a = await ouvrir(), h = Math.min(BANDE, H);
            dimensionner(a, L, h);
            const bande = document.createElement('canvas'), sortie = document.createElement('canvas');
            bande.width = L; bande.height = h; sortie.width = L * 2; sortie.height = H * 2;
            const b = bande.getContext('2d'), s = sortie.getContext('2d');
            for (let fait = 0; fait < H;) {
                if (!continuer()) return null;
                const y = Math.min(Math.max(0, fait - BORD), H - h), fin = y + h >= H ? H : y + h - BORD;
                b.fillStyle = '#fff'; b.fillRect(0, 0, L, h);
                b.drawImage(im, 0, y, L, h, 0, 0, L, h);
                passer(a, bande);
                s.drawImage(a.toile, 0, (fait - y) * 2, L * 2, (fin - fait) * 2, 0, fait * 2, L * 2, (fin - fait) * 2);
                fait = fin;
                await new Promise((r) => setTimeout(r));      // la page reste fluide
            }
            return sortie;
        } catch (e) { fermer(); throw e; } finally { minuteur = setTimeout(fermer, REPOS); }
    }
    /**
     * L'image deux fois plus grande, ou null si elle est déjà bien assez large
     * ou si `continuer()` dit non. Une à la fois.
     * @param {HTMLImageElement | HTMLCanvasElement} im
     * @returns {Promise<HTMLCanvasElement | null>}
     */
    function agrandir(im, continuer = () => true) {
        const suite = file.then(() => (continuer() ? traiter(im, continuer) : null));
        file = suite.then(() => {}, () => { /* dite à celui qui l'a demandée */ });
        return suite;
    }

    window.MHAgrandir = { sait, agrandir, LARGEUR_MAX };
})();
