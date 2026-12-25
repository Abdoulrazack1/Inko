// ============================================================
// ambiance-sons.js — la pluie, le feu, la mer, fabriqués sur place (LEC-22)
// ------------------------------------------------------------
// Aucun fichier, aucun flux : chaque ambiance est calculée par le navigateur
// à partir de bruit filtré et de quelques notes. Elle ne coûte pas de réseau,
// ne tourne jamais en boucle audible et marche dans un avion.
//
// Un son est une fonction `(o) => battre(t, fin)` : elle pose ce qui dure, puis
// `battre` programme ce qui arrive (une goutte, un crépitement, une cloche)
// entre deux instants. Le même code joue en direct et se rend hors ligne, ce
// qui permet de le mesurer (test/e2e/ambiance-lecteurs.spec.js).
// ============================================================
(function () {
    'use strict';
    const Contexte = window.AudioContext || /** @type {any} */ (window).webkitAudioContext;
    const entre = (a, b) => a + Math.random() * (b - a);

    // ── Le bruit ─────────────────────────────────────────────
    const DUREE = 6, RACCORD = .5;
    /** Six secondes de bruit en stéréo, dont la fin se fond dans le début : la boucle ne s'entend pas. */
    function bruit(ctx, sorte) {
        const n = Math.round(ctx.sampleRate * DUREE), r = Math.round(ctx.sampleRate * RACCORD);
        const b = ctx.createBuffer(2, n, ctx.sampleRate);
        for (let c = 0; c < 2; c++) {
            const x = new Float32Array(n + r);
            let a0 = 0, a1 = 0, a2 = 0, brun = 0;
            for (let i = 0; i < n + r; i++) {
                const w = Math.random() * 2 - 1;
                if (sorte === 'rose') {          // Paul Kellet, version courte
                    a0 = .99765 * a0 + w * .099046; a1 = .963 * a1 + w * .2965164; a2 = .57 * a2 + w * 1.0526913;
                    x[i] = (a0 + a1 + a2 + w * .1848) * .16;
                } else if (sorte === 'brun') { brun = (brun + .02 * w) / 1.02; x[i] = brun * 3.5; } else x[i] = w * .5;
            }
            const d = b.getChannelData(c);
            d.set(x.subarray(0, n));
            for (let i = 0; i < r; i++) { const p = i / r; d[i] = x[i] * Math.sqrt(p) + x[n + i] * Math.sqrt(1 - p); }
        }
        return b;
    }

    /** Les briques que les sons se partagent, pour un contexte et une sortie. */
    function atelier(ctx, sortie) {
        const bruits = {}, durables = [];
        const tampon = (sorte) => (bruits[sorte] ||= bruit(ctx, sorte));
        const gain = (v, vers = sortie) => { const g = ctx.createGain(); g.gain.value = v; g.connect(vers); return g; };
        const filtre = (type, f, q, vers) => { const x = ctx.createBiquadFilter(); x.type = type; x.frequency.value = f; x.Q.value = q; x.connect(vers); return x; };
        const cote = (p, vers = sortie) => { if (!ctx.createStereoPanner) return vers; const x = ctx.createStereoPanner(); x.pan.value = p; x.connect(vers); return x; };
        return {
            ctx, sortie, gain, filtre, cote,
            /** Un bruit qui dure, dans `vers`. */
            nappe(sorte, vers) {
                const s = ctx.createBufferSource();
                s.buffer = tampon(sorte); s.loop = true; s.connect(vers); s.start(0, entre(0, DUREE - 1));
                durables.push(s);
            },
            /** Une note tenue. */
            tenue(f, forme, vers) {
                const s = ctx.createOscillator();
                s.type = forme; s.frequency.value = f; s.connect(vers); s.start();
                durables.push(s);
                return s;
            },
            /** Un éclat de bruit de `d` secondes à l'instant `t`. */
            eclat(sorte, t, d, vers) {
                const s = ctx.createBufferSource();
                s.buffer = tampon(sorte); s.loop = true; s.connect(vers); s.start(t, entre(0, DUREE - 1)); s.stop(t + d);
            },
            /** Une note qui s'éteint : attaque, puis chute en `d` secondes. */
            note(f, t, d, v, vers, attaque = .004, fin = f) {
                const s = ctx.createOscillator(), g = gain(0, vers);
                s.frequency.setValueAtTime(f, t);
                if (fin !== f) s.frequency.exponentialRampToValueAtTime(fin, t + d);
                g.gain.setValueAtTime(0, t);
                g.gain.linearRampToValueAtTime(v, t + attaque);
                g.gain.exponentialRampToValueAtTime(.0001, t + d);
                s.connect(g); s.start(t); s.stop(t + d + .02);
            },
            /** Mène un réglage à une valeur, sans à-coup. */
            glisser(p, v, t, d) { p.setTargetAtTime(v, t, d / 3); },
            taire() { durables.forEach((s) => { try { s.stop(); } catch (e) { /* déjà tu */ } }); },
        };
    }
    /** Rend `battre` à partir d'un geste et du temps jusqu'au suivant. */
    function rythme(geste, attente, premier = attente) {
        let suivant = null;
        return (t, fin) => {
            suivant ??= t + premier();
            // Un onglet endormi se réveille en retard : on ne rattrape pas ce qui manque.
            if (suivant < t) suivant = t + premier();
            while (suivant < fin) { geste(suivant); suivant += attente(); }
        };
    }
    const ensemble = (...l) => (t, fin) => l.forEach((f) => f(t, fin));
    /** Un hasard qui a une moyenne : le temps jusqu'au prochain événement, `parSeconde` fois par seconde. */
    const hasard = (parSeconde) => () => -Math.log(1 - Math.random()) / parSeconde;

    // ── Les sons ─────────────────────────────────────────────
    function averse(o, force) {
        o.nappe('rose', o.filtre('highpass', 350, .4, o.filtre('lowpass', force > 1 ? 5200 : 7500, .3, o.gain(.55 * force))));
        const pres = o.gain(.1), f = o.filtre('bandpass', 2600, .6, pres);
        o.nappe('blanc', f);
        return ensemble(
            rythme((t) => { o.glisser(pres.gain, entre(.05, .16), t, 3); o.glisser(f.frequency, entre(1900, 3400), t, 3); }, () => entre(2, 5)),
            rythme((t) => { const h = entre(900, 3600); o.note(h, t, entre(.02, .06), entre(.01, .05), o.cote(entre(-.8, .8)), .002, h * .7); }, hasard(16 * force)),
        );
    }
    const SONS = {
        pluie: (o) => averse(o, 1),
        orage(o) {
            const tonnerre = (t) => {
                const loin = entre(0, 1), g = o.gain(0, o.cote(entre(-.6, .6))), f = o.filtre('lowpass', 500 - 300 * loin, .5, g), d = entre(4, 7);
                g.gain.setValueAtTime(0, t);
                g.gain.linearRampToValueAtTime(1.5 - .8 * loin, t + .06 + loin * .8);
                for (let k = 1; k < 5; k++) g.gain.linearRampToValueAtTime((1.5 - .8 * loin) * entre(.25, .8) / k, t + 1 + k * d / 7);
                g.gain.linearRampToValueAtTime(0, t + d);
                f.frequency.setValueAtTime(500 - 300 * loin, t);
                f.frequency.exponentialRampToValueAtTime(70, t + d);
                o.eclat('brun', t, d, f);
            };
            return ensemble(averse(o, 1.15), rythme(tonnerre, () => entre(14, 32), () => entre(2, 6)));
        },
        vent(o) {
            const large = o.gain(.9), f = o.filtre('bandpass', 380, .8, large);
            const siffle = o.gain(.05), h = o.filtre('bandpass', 820, 9, siffle);
            o.nappe('rose', f); o.nappe('rose', h);
            return rythme((t) => {
                const v = entre(0, 1), d = entre(2, 5);
                o.glisser(large.gain, .5 + v * 1.3, t, d); o.glisser(f.frequency, 240 + v * 420, t, d);
                o.glisser(siffle.gain, v > .55 ? (v - .5) * 1.6 : .03, t, d); o.glisser(h.frequency, 600 + v * 620, t, d);
            }, () => entre(1.5, 4.5), () => .1);
        },
        mer(o) {
            o.nappe('brun', o.filtre('lowpass', 320, .4, o.gain(.5)));
            const vague = (cote) => {
                const g = o.gain(.04, o.cote(cote)), f = o.filtre('lowpass', 400, .3, g);
                o.nappe('rose', f);
                return rythme((t) => {
                    const v = entre(.6, 1.15);
                    // Elle enfle, déferle, puis se retire.
                    g.gain.setValueAtTime(.05, t); g.gain.linearRampToValueAtTime(v * .55, t + 2.4); g.gain.linearRampToValueAtTime(v, t + 3);
                    f.frequency.setValueAtTime(380, t); f.frequency.exponentialRampToValueAtTime(1500 + 1500 * v, t + 3);
                    o.glisser(g.gain, .05, t + 3.1, 3.6); o.glisser(f.frequency, 380, t + 3.1, 3.4);
                }, () => entre(8.5, 13), () => entre(.2, 5));
            };
            return ensemble(vague(-.35), vague(.35));
        },
        feu(o) {
            const g = o.gain(.7), f = o.filtre('lowpass', 210, .5, g);
            o.nappe('brun', f);
            o.nappe('rose', o.filtre('bandpass', 700, .4, o.gain(.1)));
            const craque = (t) => {
                const fort = Math.pow(Math.random(), 3), d = entre(.004, .012) + fort * .03, e = o.gain(0, o.cote(entre(-.5, .5)));
                e.gain.setValueAtTime(.12 + fort * 1.6, t);
                e.gain.exponentialRampToValueAtTime(.001, t + d);
                o.eclat('blanc', t, d, o.filtre('bandpass', entre(900, 4800), 1.4, e));
            };
            return ensemble(rythme(craque, hasard(9)), rythme((t) => o.glisser(g.gain, entre(.45, .95), t, .5), () => entre(.3, .9)));
        },
        nuit(o) {
            o.nappe('rose', o.filtre('bandpass', 420, .5, o.gain(.16)));
            const grillon = (f, cote, v, repos) => {
                const s = o.cote(cote);
                return rythme((t) => { for (let k = 0; k < 4; k++) o.note(f, t + k * .034, .03, v, s, .006); }, () => repos * entre(.9, 1.15), () => entre(0, 1));
            };
            return ensemble(grillon(4350, -.6, .1, .82), grillon(4120, .5, .07, 1.07), grillon(4680, .1, .045, .61),
                rythme((t) => { const h = entre(380, 460); o.note(h, t, .5, .09, o.cote(.7), .08, h * .92); o.note(h, t + .75, .9, .1, o.cote(.7), .08, h * .9); }, () => entre(16, 34), () => entre(6, 14)));
        },
        train(o) {
            o.nappe('brun', o.filtre('lowpass', 190, .7, o.gain(1.1)));
            o.nappe('rose', o.filtre('bandpass', 520, .5, o.gain(.12)));
            const coup = (t, v) => {
                const g = o.gain(0);
                g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.001, t + .12);
                o.eclat('rose', t, .13, o.filtre('lowpass', 900, .7, g));
                o.note(92, t, .16, v * .5, o.sortie, .004, 60);
            };
            return rythme((t) => { coup(t, .75); coup(t + .17, .55); }, () => entre(1.28, 1.34), () => .4);
        },
        nappe(o) {
            const f = o.filtre('lowpass', 420, .8, o.gain(.55));
            const voix = [55, 82.41, 110.4, 164.4, 220.7].map((h, k) => {
                const g = o.gain(k < 2 ? .22 : .07, f);
                o.tenue(h, k < 2 ? 'triangle' : 'sawtooth', g); o.tenue(h * 1.004, 'sine', g);
                return g;
            });
            return ensemble(
                rythme((t) => { voix.forEach((g, k) => o.glisser(g.gain, (k < 2 ? .22 : .08) * entre(.3, 1.3), t, 6)); o.glisser(f.frequency, entre(260, 760), t, 7); }, () => entre(4, 8), () => .5),
                rythme((t) => o.note([440, 493.9, 659.3, 740, 987.8][Math.floor(entre(0, 5))], t, 6, .035, o.cote(entre(-.7, .7)), 2), () => entre(7, 15), () => entre(2, 6)),
            );
        },
        cloches(o) {
            o.nappe('rose', o.filtre('bandpass', 340, .5, o.gain(.13)));
            const GAMME = [196, 220, 261.6, 293.7, 392];
            const bol = (t) => {
                const h = GAMME[Math.floor(entre(0, GAMME.length))], s = o.cote(entre(-.5, .5)), v = entre(.14, .24);
                [[1, 8, 1], [1.006, 7, .5], [2.76, 4.5, .35], [5.4, 2.2, .14], [8.93, 1, .06]].forEach(([p, d, n]) => o.note(h * p, t, d, v * n, s, .012));
            };
            return rythme(bol, () => entre(5, 10), () => .3);
        },
    };
    /** Ce qui ramène chaque son au même niveau à l'oreille ; mesuré, pas deviné. */
    const NIVEAUX = { pluie: .5, orage: .46, vent: .68, mer: .55, feu: .85, nuit: 1.9, train: .7, nappe: .65, cloches: 1.4 };

    // ── En direct ────────────────────────────────────────────
    let ctx = null, fil = null, horloge = 0, volume = .5, baisse = false, cache = false;
    const AVANCE = 3;
    /** Rien ne doit saturer, même quand le tonnerre tombe sur l'averse. */
    function garde(c) {
        const g = c.createDynamicsCompressor();
        g.threshold.value = -14; g.ratio.value = 8; g.attack.value = .004; g.release.value = .3;
        g.connect(c.destination);
        return g;
    }
    const niveau = () => (cache ? 0 : volume * volume * (baisse ? .25 : 1));   // l'oreille entend en carré
    function doser(d) { if (fil) { fil.gain.gain.cancelScheduledValues(ctx.currentTime); fil.gain.gain.setTargetAtTime(niveau(), ctx.currentTime, d / 3); } }
    /** Quelqu'un parle : la voix de l'appareil, ou n'importe quel lecteur de la page. */
    const onParle = () => !!window.speechSynthesis?.speaking || [...document.querySelectorAll('audio, video')].some((m) => !(/** @type {HTMLMediaElement} */ (m).paused));
    function tic() {
        if (!fil) return;
        const parle = onParle();
        if (parle !== baisse) { baisse = parle; doser(1.2); }
        if (!cache && ctx.state === 'running') fil.battre(ctx.currentTime + .05, ctx.currentTime + AVANCE);
    }
    /** Le navigateur attend un geste avant de laisser sonner : le premier suffit. */
    function reveiller() {
        const c = ctx;
        c.resume().catch(() => {});
        if (c.state === 'running') return;
        const lever = () => { ['pointerdown', 'keydown'].forEach((e) => document.removeEventListener(e, lever, true)); if (ctx === c && !cache) c.resume().catch(() => {}); };
        ['pointerdown', 'keydown'].forEach((e) => document.addEventListener(e, lever, true));
    }
    function taire(d = 1.5) {
        const f = fil;
        if (!f) return;
        fil = null;
        clearInterval(horloge);
        f.gain.gain.cancelScheduledValues(ctx.currentTime);
        f.gain.gain.setTargetAtTime(0, ctx.currentTime, d / 4);
        setTimeout(() => { f.o.taire(); f.gain.disconnect(); if (!fil) ctx.suspend().catch(() => {}); }, d * 1000 + 200);
    }
    /** Joue un son, en fondu ; celui d'avant s'efface dessous. */
    function jouer(id, d = 3) {
        if (!Contexte || !Object.hasOwn(SONS, id) || fil?.id === id) return !!fil;
        if (!ctx) { ctx = new Contexte(); ctx.garde = garde(ctx); document.addEventListener('visibilitychange', surVue); }
        taire(d);
        const gain = ctx.createGain(), dose = ctx.createGain();
        gain.gain.value = 0; dose.gain.value = NIVEAUX[id];
        dose.connect(gain); gain.connect(ctx.garde);
        const o = atelier(ctx, dose);
        fil = { id, gain, o, battre: SONS[id](o) };
        cache = document.hidden;
        reveiller();
        doser(d);
        clearInterval(horloge);
        horloge = window.setInterval(tic, 1000);
        tic();
        return true;
    }
    function surVue() {
        if (!fil) return;
        cache = document.hidden;
        doser(cache ? .6 : 2);
        if (cache) setTimeout(() => { if (cache) ctx.suspend().catch(() => {}); }, 900); else reveiller();
    }
    function regler(v) { volume = Math.min(1, Math.max(0, v)); doser(.2); }

    /** Le même son sans l'écouter : `secondes` rendues d'un coup, pour le mesurer. */
    function rendre(id, secondes) {
        const c = new window.OfflineAudioContext(2, 44100 * secondes, 44100), dose = c.createGain();
        dose.gain.value = NIVEAUX[id];
        dose.connect(garde(/** @type {any} */ (c)));
        SONS[id](atelier(c, dose))(0, secondes);
        return c.startRendering();
    }

    window.MHSons = { jouer, taire, regler, rendre, possibles: Object.keys(SONS), dispo: !!Contexte, get enCours() { return fil?.id || ''; } };
})();
