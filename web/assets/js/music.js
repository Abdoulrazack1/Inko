// ============================================================
// music.js — Lecteur de musique intégré (dock en bas de page)
// ============================================================
// Barre persistante + panneau dépliable. Stations un-clic
// (YouTube IFrame API) et fichiers locaux (audio natif)
// (embed). Injecté sur toutes les pages par global.js.
// État conservé dans localStorage → reprend en changeant de page.
// Expose window.Music.
// ============================================================
(function () {
    'use strict';
    if (window.Music) return;

    const SKEY = 'inko_music_v2';
    const ICON = {
        play:  '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
        pause: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>',
        prev:  '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 6h2v12H6zM9.5 12l8.5 6V6z"/></svg>',
        next:  '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M16 6h2v12h-2zM6 6v12l8.5-6z"/></svg>',
        vol:   '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3a4.5 4.5 0 0 0-2.5-4.03v8.05A4.5 4.5 0 0 0 16.5 12z"/></svg>',
        chevron:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>',
        minus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M5 18h14"/></svg>',
        close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg>',
        note:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
        folder:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"/></svg>',
        youtube:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.5 12 3.5 12 3.5s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2C0 8.1 0 12 0 12s0 3.9.5 5.8a3 3 0 0 0 2.1 2.1c1.9.6 9.4.6 9.4.6s7.5 0 9.4-.6a3 3 0 0 0 2.1-2.1C24 15.9 24 12 24 12s0-3.9-.5-5.8zM9.5 15.6V8.4l6.3 3.6-6.3 3.6z"/></svg>',
        radio: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.9 19.1A10 10 0 0 1 4.9 4.9M19.1 4.9a10 10 0 0 1 0 14.2M7.8 16.2a6 6 0 0 1 0-8.4M16.2 7.8a6 6 0 0 1 0 8.4"/><circle cx="12" cy="12" r="2"/></svg>',
        timer: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2"/><path d="M9 2h6"/></svg>',
        shuffle:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 3h5v5"/><path d="M4 20 21 3"/><path d="M21 16v5h-5"/><path d="m15 15 6 6"/><path d="M4 4l5 5"/></svg>',
        repeat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg>',
    };

    // Stations (live, un clic) — YouTube IFrame API.
    // Chaque station joue un FLUX AUDIO DIRECT (radios web vérifiées), et
    // YouTube ne sert plus que de secours. Les directs YouTube de Lofi Girl
    // (lofi, anime, piano) refusent désormais la lecture intégrée (erreur 150) :
    // la moitié des stations jouaient une autre ambiance que celle choisie, ou
    // rien. Un flux Icecast/MP3 ne dépend d'aucune règle d'intégration et
    // s'écoute avec le même élément <audio> que la radio.
    const STATIONS = [
        { id: 'lofi',  name: 'Lofi Hip-Hop', sub: 'Détente & lecture', g: ['#fc5c7d', '#6a82fb'], flux: 'https://listen.reyfm.de/lofi_320kbps.mp3', yt: 'lTRiuFIWV54', alt: ['5yx6BWlEVcY'] },
        { id: 'anime', name: 'Anime & J-pop', sub: 'Vibes japonaises',  g: ['#f857a6', '#ff5858'], flux: 'https://listen.moe/stream', yt: '4xDzrJKXOOY', alt: [] },
        { id: 'chill', name: 'Chillhop',     sub: 'Jazzy beats',       g: ['#43cea2', '#185a9d'], flux: 'https://ilm.stream12.radiohost.de/ilm_ilovechillhop_mp3-192', yt: '5yx6BWlEVcY', alt: [] },
        { id: 'jazz',  name: 'Jazz Café',    sub: 'Piano lent',        g: ['#c79081', '#dfa579'], flux: 'https://jazz-wr04.ice.infomaniak.ch/jazz-wr04-128.mp3', yt: 'Dx5qFachd3A', alt: [] },
        { id: 'synth', name: 'Synthwave',    sub: 'Rétro nocturne',    g: ['#7028e4', '#e5b2ca'], flux: 'https://stream.nightride.fm/nightride.mp3', yt: '4xDzrJKXOOY', alt: [] },
        { id: 'rain',  name: 'Pluie',        sub: 'Ambiance nature',   g: ['#2c3e50', '#3f5efb'], flux: 'https://maggie.torontocast.com:2020/stream/natureradiorain', yt: 'yIQd2Ya0Ziw', alt: [] },
        { id: 'focus', name: 'Deep Focus',   sub: 'Chillsynth sans paroles', g: ['#11998e', '#38ef7d'], flux: 'https://stream.nightride.fm/chillsynth.mp3', yt: 'lTRiuFIWV54', alt: [] },
        { id: 'piano', name: 'Piano',        sub: 'Piano paisible',    g: ['#2c3e50', '#4ca1af'], flux: 'https://stream.epic-piano.com/chillout-piano', yt: 'Dx5qFachd3A', alt: [] },
    ];

    // Lance une station : flux direct d'abord, YouTube si le flux échoue.
    function playStation(st) {
        if (!st) return;
        if (!st.flux) return playYouTube(st.yt, st.name, 'Station · ' + st.sub, st.g);
        playRadio({ name: st.name, url_resolved: st.flux, stationId: st.id, sous: 'Station · ' + st.sub, g: st.g });
    }

    // ── État ──
    let S = { mode: null, ytId: null, spId: null, label: '', sub: '', art: null, vol: 0.7, expanded: false, tab: 'stations', visible: false, min: false, repeat: 'off' };
    try { Object.assign(S, JSON.parse(localStorage.getItem(SKEY) || '{}')); } catch (e) { window.MH?.err?.('music.js', e); }
    S.expanded = false; // toujours replié au chargement
    function save() { try { localStorage.setItem(SKEY, JSON.stringify(S)); } catch (e) { window.MH?.err?.('music.js', e); } }

    let root, ytPlayer, ytReadyCb = [], localAudio, localQueue = [], localIdx = -1, playing = false;

    // ══════════════════════ STYLES ══════════════════════

    function injectCSS() { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'assets/css/music.css'; document.head.appendChild(l); }

    // ══════════════════════ DOM ══════════════════════
    function build() {
        root = document.createElement('div');
        root.id = 'inko-music';
        root.innerHTML = `
            <div class="im-panel">
                <!-- Quatre onglets qui n'en étaient pas.
                     Sans « role=tablist », un lecteur d'écran annonce quatre
                     boutons quelconques : ni qu'ils forment un groupe, ni
                     lequel est ouvert. « aria-selected » porte l'état actif,
                     que la classe « .on » ne disait qu'à l'œil. -->
                <div class="im-tabs" role="tablist" aria-label="Sources de musique">
                    <button class="im-tab" role="tab" aria-selected="false" data-tab="stations">${ICON.radio}<span>Stations</span></button>
                    <button class="im-tab" role="tab" aria-selected="false" data-tab="radio">${ICON.radio}<span>Radio</span></button>
                    <button class="im-tab" role="tab" aria-selected="false" data-tab="youtube">${ICON.youtube}<span>YouTube</span></button>
                    <button class="im-tab" role="tab" aria-selected="false" data-tab="local">${ICON.folder}<span>Fichiers</span></button>
                </div>
                <div class="im-content" id="im-content"></div>
            </div>
            <div class="im-bar">
                <div class="im-art" id="im-art">${ICON.note}</div>
                <div class="im-meta"><div class="t" id="im-t">Choisis une ambiance</div><div class="s" id="im-s">Lecteur Inko</div></div>
                <div class="im-ctr">
                    <button class="im-ico" id="im-prev" title="Précédent" aria-label="Piste ou station précédente">${ICON.prev}</button>
                    <button class="im-ico pp" id="im-pp" title="Lecture/Pause" aria-label="Lecture / pause">${ICON.play}</button>
                    <button class="im-ico" id="im-next" title="Suivant" aria-label="Piste ou station suivante">${ICON.next}</button>
                </div>
                <!-- L'icône de volume était un ORNEMENT : un haut-parleur
                     dessiné à côté d'une glissière, sur quoi on clique
                     naturellement, et qui ne faisait rien.
                     Elle coupe le son maintenant — et c'est le seul réglage de
                     volume qui reste sur téléphone, où « .im-vol » est masquée
                     sous 640 px. Sans elle, aucun moyen de faire taire la
                     musique sans fermer le lecteur. -->
                <button class="im-ico im-mute" id="im-mute" title="Couper le son" aria-label="Couper le son" aria-pressed="false">${ICON.vol}</button>
                <div class="im-vol"><input type="range" id="im-vol" min="0" max="1" step="0.01" value="${S.vol}" aria-label="Volume"></div>
                <button class="im-ico" id="im-repeat" title="Répéter" aria-label="Mode répétition">${ICON.repeat}</button>
                <button class="im-ico" id="im-timer" title="Minuterie de sommeil" aria-label="Minuterie de sommeil">${ICON.timer}</button>
                <button class="im-ico im-chev" id="im-exp" title="Agrandir" aria-label="Agrandir le lecteur" aria-expanded="false" aria-controls="im-content">${ICON.chevron}</button>
                <button class="im-ico" id="im-min" title="Réduire en pastille" aria-label="Réduire le lecteur en pastille">${ICON.minus}</button>
                <button class="im-ico im-x" id="im-close" title="Fermer et arrêter" aria-label="Fermer le lecteur et arrêter la musique">${ICON.close}</button>
                <div class="im-progress" id="im-prog" style="display:none"><i></i></div>
            </div>
            <button class="im-pill" id="im-pill" title="Rouvrir le lecteur" aria-label="Rouvrir le lecteur musique">${ICON.note}<span class="peq" style="display:none"><i></i><i></i><i></i></span></button>`;
        document.body.appendChild(root);
        // `.im-bar`, `.im-panel` et l'hote media etaient captures ici dans
        // trois variables que personne ne relisait ensuite : le lecteur
        // retrouve ses noeuds par selecteur au moment ou il en a besoin.

        root.querySelector('#im-exp').onclick = () => setExpanded(!root.classList.contains('open'));
        root.querySelector('#im-min').onclick = minimize;
        root.querySelector('#im-pill').onclick = restore;
        root.querySelector('#im-close').onclick = close;
        root.querySelector('#im-pp').onclick = togglePlay;
        root.querySelector('#im-prev').onclick = () => skip(-1);
        root.querySelector('#im-next').onclick = () => skip(1);
        root.querySelector('#im-vol').oninput = e => setVolume(+e.target.value);
        root.querySelector('#im-mute').onclick = basculerMuet;
        root.querySelector('#im-timer').onclick = cycleSleep;
        root.querySelector('#im-repeat').onclick = cycleRepeat;
        root.querySelectorAll('.im-tab').forEach(t => t.onclick = () => { S.tab = t.dataset.tab; save(); renderContent(); });
        // Échap referme le panneau — comme partout ailleurs dans l'application.
        // La musique CONTINUE : on replie une vue, on n'arrête pas la lecture.
        // Fermer pour de bon reste le rôle de la croix, qui, elle, coupe le son.
        document.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape' || !root.classList.contains('open')) return;
            e.preventDefault();
            setExpanded(false);
            root.querySelector('#im-exp')?.focus();
        });
        updateRepeatBtn();
        localAudio = new Audio(); localAudio.volume = S.vol;
        localAudio.addEventListener('timeupdate', updateProgress);
        localAudio.addEventListener('ended', onTrackEnded);
        localAudio.addEventListener('play', () => setPlaying(true));
        localAudio.addEventListener('pause', () => setPlaying(false));
        // Flux d'une station qui tombe : on passe sur son secours YouTube
        // plutôt que de laisser un lecteur muet.
        localAudio.addEventListener('error', () => {
            if (S.mode !== 'radio' || !S.radio?.stationId) return;
            const st = STATIONS.find(x => x.id === S.radio.stationId);
            if (!st?.yt) return;
            window.MH?.toast?.('Flux indisponible — bascule sur le secours');
            playYouTube(st.yt, st.name, 'Station · ' + st.sub, st.g);
        });
    }

    // ══════════════════════ AFFICHAGE ══════════════════════
    function setExpanded(v) {
        root.classList.toggle('open', v);
        const b = root.querySelector('#im-exp');
        b.title = v ? 'Réduire' : 'Agrandir';
        // Le libellé ET l'état : `aria-expanded` seul laisserait « Agrandir »
        // sur un panneau déjà ouvert.
        b.setAttribute('aria-label', v ? 'Réduire le lecteur' : 'Agrandir le lecteur');
        b.setAttribute('aria-expanded', String(!!v));
        if (v) renderContent();
    }
    // Réserve la place du dock sous le contenu (audit A15 : le dock fixe
    // cachait le bas de page, surtout en mobile).
    // UX-07 : la réserve était fixée à 84 px — la barre seule. Ouvert, le
    // panneau monte à 460 px et couvrait le bas de la page ; et le retour en
    // haut et les astuces se posaient dessus. La hauteur RÉELLE du dock est
    // publiée dans --mh-dock-h, que la réserve de la page et les éléments
    // flottants utilisent (global.css, onboarding.js), et suivie à chaque
    // changement de taille.
    let roDock = null;
    function setBodyPad(on) {
        try {
            const poser = () => {
                const visible = on && root && root.style.display !== 'none' && !root.classList.contains('min');
                document.documentElement.style.setProperty('--mh-dock-h', (visible ? Math.ceil(root.getBoundingClientRect().height) : 0) + 'px');
            };
            poser();
            if (on && !roDock && window.ResizeObserver && root) { roDock = new ResizeObserver(poser); roDock.observe(root); }
            if (!on && roDock) { roDock.disconnect(); roDock = null; }
        } catch (e) { window.MH?.err?.('music.js', e); }
    }
    // ══════════════════════ Construction a la demande ══════════════════
    //
    // `music.js` est injecte sur TOUTES les pages par `global.js`, et
    // construisait son dock complet a chaque chargement — puis le masquait
    // quand le lecteur n'avait jamais ete ouvert. Une feuille de style
    // demandee et un panneau entier bati, sur chaque page, pour quelqu'un qui
    // n'ecoute pas de musique.
    //
    // Le report est CONDITIONNEL, et il doit l'etre : le lecteur porte la
    // reprise inter-pages. Si de la musique jouait, le dock doit revenir tout
    // seul sur la page suivante — `init()` construit alors immediatement.
    // Ce n'est que lorsque rien n'est visible qu'on ne batit rien.
    let construit = false;
    function assurerConstruit() {
        if (construit) return;
        construit = true;
        injectCSS(); build(); brancherSession();
        // `init()` posait l'affichage juste apres `build()`. Une construction
        // tardive doit laisser le dock dans le MEME etat, sinon
        // `root.style.display` vaut '' au lieu de 'none' : `toggle()` ne voit
        // pas « ferme », expose le panneau sans jamais poser `S.visible`, et
        // le lecteur disparait au changement de page. Defaut introduit par ce
        // commit, vu en naviguant, corrige ici.
        if (!S.visible) root.style.display = 'none';
    }

    function open()  { S.visible = true; S.min = false; root.classList.remove('min'); root.style.display = 'flex'; setExpanded(true); setBodyPad(true); save(); }
    function show()  { S.visible = true; if (!S.min) root.style.display = 'flex'; save(); }
    function close() { stopAll(); S.visible = false; S.min = false; root.classList.remove('min'); root.style.display = 'none'; setBodyPad(false); save(); }
    function toggle() { if (root.style.display === 'none') open(); else if (root.classList.contains('min')) restore(); else setExpanded(!root.classList.contains('open')); }
    // Réduit en pastille (la musique continue) ↔ rouvre la barre
    function minimize() { root.classList.add('min'); root.classList.remove('open'); S.min = true; updatePill(); setBodyPad(false); save(); }
    function restore()  { root.classList.remove('min'); S.min = false; S.visible = true; root.style.display = 'flex'; setBodyPad(true); save(); }
    function updatePill() { const eq = root.querySelector('#im-pill .peq'); if (eq) eq.style.display = playing ? 'flex' : 'none'; }

    function setMeta(t, s, artHtml) {
        root.querySelector('#im-t').textContent = t || '';
        root.querySelector('#im-s').textContent = s || '';
        const art = root.querySelector('#im-art');
        if (artHtml) art.innerHTML = artHtml;
        majSession();   // l'ecran verrouille doit annoncer la meme chose que la barre
    }
    function setPlaying(v) {
        playing = v;
        const pp = root.querySelector('#im-pp');
        pp.innerHTML = v ? ICON.pause : ICON.play;
        // Un bouton qui bascule doit dire dans quel état il est : l'icône seule
        // ne le dit qu'à l'œil, et « Lecture / pause » ne dit ni l'un ni l'autre.
        pp.setAttribute('aria-label', v ? 'Mettre en pause' : 'Reprendre la lecture');
        pp.title = v ? 'Pause' : 'Lecture';
        markStation(); updatePill(); majSession();
    }
    function markStation() {
        document.querySelectorAll('.im-station').forEach(el => {
            const on = (S.mode === 'yt' && el.dataset.yt === S.ytId)
                || (S.mode === 'radio' && S.radio?.stationId && S.radio.stationId === el.dataset.id);
            el.classList.toggle('on', !!on);
            const eq = el.querySelector('.eq');
            if (eq) eq.style.display = on && playing ? 'flex' : 'none';
        });
    }
    function updateProgress() {
        const prog = root.querySelector('#im-prog');
        if (S.mode === 'local' && localAudio.duration) {
            prog.style.display = ''; prog.querySelector('i').style.width = (localAudio.currentTime / localAudio.duration * 100) + '%';
        } else { prog.style.display = 'none'; }
    }

    // ══════════════════════ CONTENU (onglets) ══════════════════════
    function renderContent() {
        const c = root.querySelector('#im-content');
        root.querySelectorAll('.im-tab').forEach(t => {
            const actif = t.dataset.tab === S.tab;
            t.classList.toggle('on', actif);
            t.setAttribute('aria-selected', String(actif));   // la classe ne parle qu'à l'œil
        });
        if (S.tab === 'stations') return renderStations(c);
        if (S.tab === 'radio')    return renderRadio(c);
        if (S.tab === 'youtube')  return renderYouTube(c);
        if (S.tab === 'local')    return renderLocal(c);
    }

    // ══════════════════════ RADIO — Radio Browser API ══════════════════════
    // Audit §5 : la bibliothèque était limitée à 8 flux YouTube codés en dur.
    // Radio Browser (radio-browser.info) = annuaire communautaire libre, zéro
    // inscription/clé — identifié comme la meilleure option depuis la v2.1.0.
    // Flux https uniquement (compatibles CSP media-src en production).
    const RB_BASE = 'https://all.api.radio-browser.info/json';
    // Étiquettes choisies en COMPTANT ce que l'annuaire rend, pas au jugé.
    //
    // Relevé sur Radio Browser (stations vivantes, en HTTPS) :
    //   anime 61 · jpop 36 · game music 33 · japanese 30 · chiptune 24 ·
    //   j-pop 21 · vocaloid 10
    //
    // `ost` a été ÉCARTÉ malgré ses 100 stations : l'échantillon rendait du
    // jazz, du rock alternatif et des radios généralistes. Une étiquette qui
    // ramène surtout autre chose est un bouton qui ment.
    //
    // Rappel de ce que ces boutons sont, et ne sont pas : des radios sous
    // licence, diffusées par leurs opérateurs. Aucune API ne distribue
    // légalement et gratuitement des bandes originales d'anime en flux ; ce
    // que l'on peut offrir, ce sont les stations qui en programment.
    const RB_TAGS = ['lofi', 'jazz', 'chill', 'classical', 'electronic', 'ambient',
        'anime', 'jpop', 'j-pop', 'vocaloid', 'game music', 'chiptune'];
    let radioResults = [];   // derniers résultats (pour next/prev)

    async function rbSearch(params) {
        if (window.MH?.modeStrict?.()) throw new Error('Mode strict : l’annuaire Radio Browser part directement de cet appareil, il est désactivé.');
        const qs = new URLSearchParams(Object.assign({
            limit: '24', hidebroken: 'true', order: 'clickcount', reverse: 'true', is_https: 'true',
        }, params));
        const r = await fetch(`${RB_BASE}/stations/search?${qs}`, { headers: { 'User-Agent': 'Inko' } });
        if (!r.ok) throw new Error('Radio Browser indisponible (' + r.status + ')');
        return r.json();
    }

    // ── Les stations qu'on garde ────────────────────────────
    //
    // Radio Browser en propose des milliers, et on retrouvait la sienne en
    // retapant la même recherche à chaque fois. Une station écoutée deux fois
    // mérite un bouton.
    //
    // On enregistre l'ADRESSE DU FLUX avec le nom : une favorite qui ne
    // garderait qu'un identifiant obligerait à réinterroger l'annuaire pour
    // s'afficher — donc pas de favorites hors ligne, ni quand l'annuaire
    // tombe, c'est-à-dire précisément quand on veut sa station habituelle.
    function favoris() { return Array.isArray(S.favs) ? S.favs : (S.favs = []); }
    function estFavorite(st) {
        const u = st.url_resolved || st.url;
        return favoris().some(f => f.url === u);
    }
    function basculerFavorite(st) {
        const u = st.url_resolved || st.url;
        if (!u) return;
        const l = favoris();
        const i = l.findIndex(f => f.url === u);
        if (i >= 0) { l.splice(i, 1); window.MH?.toast?.('Station retirée'); }
        else {
            l.unshift({ name: st.name || 'Station', url: u, country: st.country || '', tags: st.tags || '' });
            l.splice(20);   // au-delà, ce n'est plus une sélection
            window.MH?.toast?.('Station gardée');
        }
        save(); renderContent();
    }

    function renderRadio(c) {
        const favs = favoris();
        c.innerHTML = `
            <div class="im-row"><input class="im-input" id="im-rbq" placeholder="Rechercher une radio (nom)…"><button class="im-btn" id="im-rbgo">Chercher</button></div>
            ${favs.length ? `<div class="im-hint" style="margin:8px 0 4px">Mes stations</div>
            <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px">
                ${favs.map((f, i) => `<button class="im-btn" data-fav="${i}" style="padding:4px 10px;font-size:var(--t-xs)"
                    title="${esc([f.country, f.tags].filter(Boolean).join(' · '))}">${esc(f.name)}</button>`).join('')}
            </div>` : ''}
            <div style="display:flex;flex-wrap:wrap;gap:6px;margin:8px 0">
                ${RB_TAGS.map(t => `<button class="im-btn" data-rbtag="${t}" style="padding:4px 10px;font-size:var(--t-xs)">${t}</button>`).join('')}
            </div>
            <div id="im-rblist"><div class="im-hint">Choisis un genre ou cherche une radio — annuaire libre Radio Browser, des milliers de stations.</div></div>`;

        c.querySelectorAll('[data-fav]').forEach(b => b.onclick = () => playRadio(favoris()[+b.dataset.fav]));

        const listEl = c.querySelector('#im-rblist');
        const paint = () => {
            if (!radioResults.length) { listEl.innerHTML = '<div class="im-hint">Aucune station trouvée.</div>'; return; }
            listEl.innerHTML = radioResults.map((st, i) => {
                const gardee = estFavorite(st);
                return `
                <div style="display:flex;align-items:stretch;gap:4px;margin-bottom:5px">
                    <button class="im-station im-rb" data-rbi="${i}" style="flex:1;text-align:left">
                        <span style="font-weight:600">${MH.esc(st.name || 'Sans nom')}</span>
                        <span style="font-size:var(--t-xs);color:var(--text3);display:block">${MH.esc([st.country, (st.tags || '').split(',').slice(0, 3).join(', ')].filter(Boolean).join(' · '))}</span>
                    </button>
                    <button class="im-btn im-fav${gardee ? ' on' : ''}" data-rbfav="${i}" aria-pressed="${gardee}"
                            title="${gardee ? 'Retirer de mes stations' : 'Garder cette station'}"
                            aria-label="${gardee ? 'Retirer' : 'Garder'} ${MH.esc(st.name || 'cette station')}"
                            style="flex:0 0 auto;padding:0 11px">${gardee ? '★' : '☆'}</button>
                </div>`;
            }).join('');
            listEl.querySelectorAll('[data-rbi]').forEach(b => b.onclick = () => playRadio(radioResults[+b.dataset.rbi]));
            listEl.querySelectorAll('[data-rbfav]').forEach(b => b.onclick = () => basculerFavorite(radioResults[+b.dataset.rbfav]));
        };
        const search = async (params) => {
            listEl.innerHTML = '<div class="im-hint">Recherche…</div>';
            try { radioResults = await rbSearch(params); paint(); }
            catch (e) { listEl.innerHTML = `<div class="im-hint" style="color:#ef4444">${MH.esc(e.message)}</div>`; }
        };
        c.querySelector('#im-rbgo').onclick = () => { const q = c.querySelector('#im-rbq').value.trim(); if (q) search({ name: q }); };
        c.querySelector('#im-rbq').onkeydown = e => { if (e.key === 'Enter') c.querySelector('#im-rbgo').click(); };
        c.querySelectorAll('[data-rbtag]').forEach(b => b.onclick = () => search({ tag: b.dataset.rbtag }));
        if (radioResults.length) paint();   // restaure la dernière recherche
    }

    function playRadio(st) {
        if (!st || !(st.url_resolved || st.url)) return;
        if (window.MH?.sortieDirecte && !window.MH.sortieDirecte('la radio')) return;
        stopYouTube();
        S.mode = 'radio'; S.label = st.name || 'Radio'; S.sub = st.sous || ('Radio · ' + (st.country || 'Radio Browser'));
        S.radio = { name: st.name, url_resolved: st.url_resolved, url: st.url, country: st.country, stationId: st.stationId || null, sous: st.sous, g: st.g };
        S.enPause = false; save();
        localAudio.src = st.url_resolved || st.url;
        localAudio.volume = S.vol;
        localAudio.play().catch((e) => {
            // Autoplay refusé (changement de page sans clic) : le flux va bien,
            // il attend juste un geste. Le dire, au lieu de « flux injoignable ».
            if (e && e.name === 'NotAllowedError') { signalerBlocage(); return; }
            window.MH?.toast?.('Flux injoignable — essaie une autre station');
        });
        setMeta(S.label, S.sub, ICON.radio);
        root.querySelector('#im-art').style.background = st.g
            ? `linear-gradient(135deg,${st.g[0]},${st.g[1]})` : 'linear-gradient(135deg,#134e5e,#71b280)';
        markStation();
        show();
    }

    function renderStations(c) {
        c.innerHTML = `<div class="im-grid">` + STATIONS.map(st => `
            <button class="im-station" data-id="${st.id}" ${st.yt ? `data-yt="${st.yt}"` : ''}
                style="background:linear-gradient(135deg,${st.g[0]},${st.g[1]})">
                <span class="rd">${ICON.radio}</span>
                <span class="eq" style="display:none"><i></i><i></i><i></i></span>
                <span class="nm">${st.name}</span><span class="sb">${st.sub}</span>
            </button>`).join('') + `</div>`;
        c.querySelectorAll('.im-station').forEach(el => el.onclick = () => {
            playStation(STATIONS.find(s => s.id === el.dataset.id));
        });
        markStation();
    }

    function renderYouTube(c) {
        c.innerHTML = `
            <div class="im-hint">Colle un lien YouTube (vidéo ou live) ou choisis une station dans l'onglet Stations.</div>
            <div class="im-row"><input class="im-input" id="im-yturl" placeholder="https://youtube.com/watch?v=..."><button class="im-btn" id="im-ytgo">Lire</button></div>`;
        const go = () => { const id = parseYT(c.querySelector('#im-yturl').value); if (id) playYouTube(id, 'YouTube', 'Lien personnalisé', ['#ff0000', '#8b0000']); };
        c.querySelector('#im-ytgo').onclick = go;
        c.querySelector('#im-yturl').onkeydown = e => { if (e.key === 'Enter') go(); };
    }

    function renderLocal(c) {
        c.innerHTML = `
            <div class="im-row">
                <button class="im-btn" id="im-pick" style="flex:1">${ICON.folder} Choisir des fichiers audio</button>
                <button class="im-btn" id="im-shuffle" title="Mélanger" style="background:rgba(255,255,255,.1)">${ICON.shuffle}</button>
            </div>
            <input type="file" id="im-file" accept="audio/*" multiple style="display:none">
            <div class="im-list" id="im-queue"></div>`;
        c.querySelector('#im-pick').onclick = () => c.querySelector('#im-file').click();
        c.querySelector('#im-file').onchange = e => {
            const files = [...e.target.files]; if (!files.length) return;
            // Libère les blob URLs de l'ancienne file avant d'en créer une
            // nouvelle (audit F.2 : fuite mémoire cumulative à chaque import)
            localQueue.forEach(t => { try { URL.revokeObjectURL(t.url); } catch (err) { window.MH?.err?.('music.js', err); } });
            localQueue = files.map(f => ({ name: f.name.replace(/\.[^.]+$/, ''), url: URL.createObjectURL(f) }));
            playLocal(0); renderQueue();
        };
        c.querySelector('#im-shuffle').onclick = () => {
            if (!localQueue.length) { window.MH?.toast?.('Aucun fichier à mélanger'); return; }
            const cur = localQueue[localIdx];
            for (let i = localQueue.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [localQueue[i], localQueue[j]] = [localQueue[j], localQueue[i]]; }
            localIdx = cur ? localQueue.indexOf(cur) : -1;
            renderQueue(); window.MH?.toast?.('File mélangée');
        };
        renderQueue();
    }
    function renderQueue() {
        const q = root.querySelector('#im-queue'); if (!q) return;
        q.innerHTML = localQueue.length ? localQueue.map((t, i) =>
            `<div class="im-li ${i === localIdx ? 'cur' : ''}" data-i="${i}">${ICON.note}<span class="n">${esc(t.name)}</span></div>`).join('')
            : `<div class="im-hint">Aucun fichier. Tes morceaux locaux restent privés (rien n'est envoyé).</div>`;
        q.querySelectorAll('.im-li').forEach(el => el.onclick = () => playLocal(+el.dataset.i));
    }

    // ══════════════════════ LECTURE — YouTube (IFrame API) ══════════════════════
    function ensureYT(cb) {
        if (window.YT && window.YT.Player) return cb();
        ytReadyCb.push(cb);
        if (!document.getElementById('im-ytapi')) {
            window.onYouTubeIframeAPIReady = () => { const q = ytReadyCb.slice(); ytReadyCb = []; q.forEach(f => f()); };
            const s = document.createElement('script'); s.id = 'im-ytapi'; s.src = 'https://www.youtube.com/iframe_api'; document.head.appendChild(s);
        }
    }
    function mediaContainer() {
        // un hôte média persistant, hors-flux mais vivant quand replié
        let h = document.getElementById('im-media');
        if (!h) {
            h = document.createElement('div'); h.id = 'im-media';
            h.style.cssText = 'position:fixed;left:-9999px;bottom:0;width:1px;height:1px;overflow:hidden';
            // Ce conteneur est HORS ÉCRAN, pas hors du parcours au clavier.
            //
            // `overflow:hidden` et `left:-9999px` ne retirent rien de l'ordre
            // de tabulation — seuls `display:none` et `visibility:hidden` le
            // font. L'iframe YouTube qu'il héberge restait donc focalisable :
            // l'audit clavier l'a relevée sur DIX-HUIT pages, « focalisée sans
            // rien de visible ». On tabule, le focus part à -9999px, et rien
            // ne bouge à l'écran — puis on continue à l'aveugle dans les
            // commandes propres à l'embarqué YouTube.
            //
            // Le lecteur a ses propres boutons, dans la page : cette iframe
            // n'a aucune raison d'être atteinte au clavier.
            h.setAttribute('aria-hidden', 'true');
            document.body.appendChild(h);
        }
        return h;
    }
    function playYouTube(id, label, sub, g) {
        if (window.MH?.sortieDirecte && !window.MH.sortieDirecte('YouTube')) return;
        stopLocal();
        if (S.ytId !== id) S.ytT = 0;
        S.mode = 'yt'; S.ytId = id; S.label = label; S.sub = sub; S.enPause = false; save();
        setMeta(label, sub, ICON.youtube);
        if (g) root.querySelector('#im-art').style.background = `linear-gradient(135deg,${g[0]},${g[1]})`;
        ensureYT(() => {
            const host = mediaContainer();
            let mount = document.getElementById('im-yt'); if (!mount) { mount = document.createElement('div'); mount.id = 'im-yt'; host.appendChild(mount); }
            if (ytPlayer && ytPlayer.loadVideoById) { ytPlayer.loadVideoById(id); ytPlayer.setVolume(S.vol * 100); }
            else {
                ytPlayer = new YT.Player('im-yt', {
                    width: '320', height: '180', videoId: id,
                    playerVars: { autoplay: 1, playsinline: 1 },
                    events: {
                        onReady: e => {
                            e.target.setVolume(S.vol * 100);
                            // Vidéo (pas un direct) : on reprend où l'on en était
                            // sur la page précédente, pas au début.
                            try {
                                const d = e.target.getDuration?.() || 0;
                                if (S.ytT > 5 && d > 0 && S.ytT < d - 5 && S.ytId === id) e.target.seekTo(S.ytT, true);
                            } catch (err) { window.MH?.err?.('music.js', err); }
                            e.target.playVideo();
                            // Toujours pas en lecture 2,5 s plus tard : le
                            // navigateur a refusé la lecture automatique.
                            setTimeout(() => { try { if (e.target.getPlayerState?.() !== 1) signalerBlocage(); } catch (err) { /* lecteur détruit */ } }, 2500);
                            // `aria-hidden` sur le conteneur cache l'iframe aux
                            // lecteurs d'écran ; il ne la retire PAS de la
                            // tabulation. C'est `tabindex="-1"`, posé sur
                            // l'iframe elle-même, qui la sort du parcours — et
                            // elle n'existe qu'une fois le lecteur construit.
                            try { e.target.getIframe()?.setAttribute('tabindex', '-1'); }
                            catch (err) { window.MH?.err?.('music.js', err); }
                        },
                        onStateChange: e => setPlaying(e.data === 1),
                        // Audit AMEL-95 : sans ce gestionnaire, un flux mort
                        // laissait le lecteur affiche « en lecture » sans un
                        // son — et rien ne l'indiquait.
                        onError: () => basculerSecours(),
                    },
                });
            }
        });
        show();
    }

    // Audit AMEL-95 : bascule sur le flux de secours de la station courante,
    // puis sur celui de la suivante. On garde la trace des identifiants deja
    // essayes : sans elle, deux stations qui se citent mutuellement
    // boucleraient a l'infini.
    let secoursEssayes = new Set();
    function basculerSecours() {
        const st = STATIONS.find(x => x.yt === S.ytId)
            || STATIONS.find(x => (x.alt || []).includes(S.ytId));
        secoursEssayes.add(S.ytId);
        const candidats = st ? [st.yt, ...(st.alt || [])] : STATIONS.map(x => x.yt);
        const suivant = candidats.find(id => id && !secoursEssayes.has(id));
        if (!suivant) {
            secoursEssayes.clear();
            setPlaying(false);
            window.MH?.toast?.('Ce flux est indisponible — essaie une autre station');
            return;
        }
        window.MH?.toast?.('Flux indisponible, bascule sur un autre');
        playYouTube(suivant, S.label, S.sub);
    }

    // ══════════════════════ LECTURE — Fichiers locaux ══════════════════════
    function playLocal(i) {
        if (i < 0 || i >= localQueue.length) return;
        stopYouTube();
        S.mode = 'local'; localIdx = i; save();
        localAudio.src = localQueue[i].url; localAudio.volume = S.vol; localAudio.play().catch(() => {});
        setMeta(localQueue[i].name, `${i + 1} / ${localQueue.length} · fichier local`, ICON.note);
        root.querySelector('#im-art').style.background = 'linear-gradient(135deg,#ff6b1a,#ff9a3c)';
        renderQueue(); show();
    }

    // ══════════════════════ CONTRÔLES UNIFIÉS ══════════════════════
    function togglePlay() {
        S.enPause = !!playing; save();
        root?.classList.remove('im-attente');
        if (S.mode === 'local' || S.mode === 'radio') { localAudio.paused ? localAudio.play() : localAudio.pause(); }
        else if (S.mode === 'yt' && ytPlayer) { playing ? ytPlayer.pauseVideo() : ytPlayer.playVideo(); }
        else if (!S.mode) { S.tab = 'stations'; open(); }
    }
    function skip(d) {
        if (S.mode === 'local') { if (localQueue.length) playLocal((localIdx + d + localQueue.length) % localQueue.length); return; }
        if (S.mode === 'radio') {
            // radio : navigue dans les derniers résultats Radio Browser
            if (!radioResults.length) return;
            let idx = radioResults.findIndex(st => (st.url_resolved || st.url) === localAudio.src);
            if (idx < 0) idx = 0;
            playRadio(radioResults[(idx + d + radioResults.length) % radioResults.length]);
            return;
        }
        // stations : passe à la station suivante/précédente
        const list = STATIONS;
        let idx = list.findIndex(s => s.yt === S.ytId);
        if (idx < 0) idx = 0; const st = list[(idx + d + list.length) % list.length];
        playYouTube(st.yt, st.name, 'Station · ' + st.sub, st.g);
    }
    function setVolume(v) {
        S.vol = v; save(); localAudio.volume = v;
        if (ytPlayer && ytPlayer.setVolume) ytPlayer.setVolume(v * 100);
        const sl = root.querySelector('#im-vol'); if (sl && +sl.value !== v) sl.value = v;
        // Bouger la glissière, c'est vouloir entendre : on sort du muet plutôt
        // que de laisser un curseur à mi-course sans un son, qui passerait pour
        // une panne.
        if (volAvantMuet !== null && v > 0) { volAvantMuet = null; majBoutonMuet(); }
    }

    // ══════════════════════ Muet ══════════════════════
    //
    // Le volume mémorisé, pas remis à zéro : couper puis rétablir doit rendre
    // le niveau qu'on avait choisi, pas un niveau par défaut.
    let volAvantMuet = null;
    function basculerMuet() {
        if (volAvantMuet === null) { volAvantMuet = S.vol || 0.7; setVolume(0); }
        else { const v = volAvantMuet; volAvantMuet = null; setVolume(v); }
        majBoutonMuet();
    }
    function majBoutonMuet() {
        const b = root?.querySelector('#im-mute'); if (!b) return;
        const muet = volAvantMuet !== null;
        b.classList.toggle('on', muet);
        b.setAttribute('aria-pressed', String(muet));
        b.title = muet ? 'Rétablir le son' : 'Couper le son';
        b.setAttribute('aria-label', b.title);
    }
    function stopYouTube() { try { if (ytPlayer) ytPlayer.stopVideo?.(); } catch (e) { window.MH?.err?.('music.js', e); } }
    function stopLocal()   { try { localAudio.pause(); } catch (e) { window.MH?.err?.('music.js', e); } }
    function stopAll() { stopYouTube(); stopLocal(); setPlaying(false); }

    // ══════════════════════ Minuterie de sommeil ══════════════════════
    // Le temps restant, LISIBLE, et une extinction en fondu.
    //
    // Deux défauts d'une minuterie qu'on règle avant de s'endormir :
    //   · le décompte ne vivait que dans l'infobulle du bouton. Il fallait
    //     viser une icône à la souris pour savoir combien de temps il restait —
    //     donc impossible à connaître au doigt, et invisible sur téléphone ;
    //   · l'arrêt était NET. Une coupure sèche réveille ; c'est précisément ce
    //     qu'une minuterie de sommeil doit éviter.
    let sleepMin = 0, sleepHandle = null, sleepFin = 0, sleepTick = null;
    function tempsRestant() {
        if (!sleepFin) return 0;
        return Math.max(0, Math.ceil((sleepFin - Date.now()) / 60000));
    }
    function updateTimerBtn() {
        const btn = root.querySelector('#im-timer'); if (!btn) return;
        const actif = sleepMin > 0;
        btn.classList.toggle('on', actif);
        const reste = tempsRestant();
        btn.title = actif ? `Minuterie : arrêt dans ${reste} min (cliquer pour changer)` : 'Minuterie de sommeil';
        btn.setAttribute('aria-label', btn.title);
        // Le décompte s'écrit SUR le bouton : lisible sans survol, au doigt
        // comme à l'œil.
        btn.innerHTML = ICON.timer + (actif ? `<span class="im-rep1">${reste}</span>` : '');
    }
    function arreterMinuterie() {
        if (sleepHandle) { clearTimeout(sleepHandle); sleepHandle = null; }
        if (sleepTick) { clearInterval(sleepTick); sleepTick = null; }
        sleepMin = 0; sleepFin = 0;
    }
    // Vingt secondes de descente, puis l'arrêt. Le volume choisi est rendu tel
    // quel ensuite : la minuterie ne doit pas laisser le lecteur à zéro pour la
    // prochaine fois.
    function extinctionEnFondu() {
        const depart = S.vol;
        const pas = depart / 20;
        let v = depart;
        const t = setInterval(() => {
            v = Math.max(0, v - pas);
            appliquerVolume(v);
            if (v > 0) return;
            clearInterval(t);
            stopAll();
            appliquerVolume(depart);            // on rend le niveau choisi
            arreterMinuterie(); updateTimerBtn();
            window.MH?.toast?.('Musique arrêtée (minuterie)');
        }, 1000);
    }
    function cycleSleep() {
        const steps = [0, 15, 30, 60, 90];
        sleepMin = steps[(steps.indexOf(sleepMin) + 1) % steps.length];
        const suivant = sleepMin;
        arreterMinuterie();
        sleepMin = suivant;
        if (sleepMin > 0) {
            sleepFin = Date.now() + sleepMin * 60000;
            sleepHandle = setTimeout(extinctionEnFondu, sleepMin * 60000);
            sleepTick = setInterval(updateTimerBtn, 30000);   // le décompte suit
            window.MH?.toast?.(`Minuterie : arrêt dans ${sleepMin} min`);
        } else { window.MH?.toast?.('Minuterie désactivée'); }
        updateTimerBtn();
    }

    // ══════════════════════ Répétition ══════════════════════
    function cycleRepeat() {
        const modes = ['off', 'all', 'one'];
        S.repeat = modes[(modes.indexOf(S.repeat) + 1) % modes.length]; save();
        updateRepeatBtn();
        window.MH?.toast?.(S.repeat === 'off' ? 'Répétition désactivée' : S.repeat === 'all' ? 'Répéter tout' : 'Répéter le titre');
    }
    function updateRepeatBtn() {
        const b = root.querySelector('#im-repeat'); if (!b) return;
        b.classList.toggle('on', S.repeat !== 'off');
        b.innerHTML = ICON.repeat + (S.repeat === 'one' ? '<span class="im-rep1">1</span>' : '');
        b.title = S.repeat === 'off' ? 'Répéter' : S.repeat === 'all' ? 'Répéter tout' : 'Répéter le titre';
    }
    function onTrackEnded() {
        if (S.mode !== 'local') return;
        if (S.repeat === 'one') { localAudio.currentTime = 0; localAudio.play().catch(() => {}); return; }
        if (localIdx + 1 >= localQueue.length && S.repeat !== 'all') { setPlaying(false); return; }
        if (localQueue.length) playLocal((localIdx + 1) % localQueue.length);
    }

    // ══════════════════════ Utilitaires ══════════════════════
    function parseYT(url) { const m = (url || '').match(/[?&]v=([A-Za-z0-9_-]{11})/) || (url || '').match(/youtu\.be\/([A-Za-z0-9_-]{11})/) || (url || '').match(/^([A-Za-z0-9_-]{11})$/); return m ? m[1] : null; }
    // Audit SEC-01 : plus de copie locale de l'échappement (celle-ci n'échappait
    // ni " ni ') — point de vérité unique dans global.js. Repli complet au cas
    // où music.js serait chargé seul.
    const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    function esc(s) {
        if (window.MH && window.MH.esc) return window.MH.esc(s);
        return (s == null ? '' : String(s)).replace(/[&<>"']/g, c => ESC_MAP[c]);
    }

    // ══════════════════════ Commandes du système ══════════════════════
    //
    // Sans `mediaSession`, la musique n'existe que dans l'onglet.
    //
    // C'est le manque le plus coûteux du lecteur, et il ne se voit pas en
    // regardant la page : sur téléphone, l'écran verrouillé n'affiche rien, le
    // bouton du casque ne met pas en pause, et la notification média d'Android
    // ne montre pas ce qui joue. On lit d'une main, l'appareil dans la poche —
    // c'est exactement là que ces commandes servent.
    //
    // L'API est ignorée là où elle n'existe pas : aucun repli à écrire.
    function majSession() {
        if (!('mediaSession' in navigator)) return;
        try {
            const MM = window.MediaMetadata;
            if (MM) {
                navigator.mediaSession.metadata = new MM({
                    title: S.label || 'Inko',
                    artist: S.sub || 'Lecteur Inko',
                    album: 'Inko',
                });
            }
            navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
        } catch (e) { window.MH?.err?.('music.js', e); }
    }
    function brancherSession() {
        if (!('mediaSession' in navigator)) return;
        const poser = (action, fn) => {
            try { navigator.mediaSession.setActionHandler(action, fn); }
            catch (e) { /* action non gérée par ce navigateur : sans conséquence */ }
        };
        poser('play', () => { if (!playing) togglePlay(); });
        poser('pause', () => { if (playing) togglePlay(); });
        poser('stop', () => stopAll());
        poser('previoustrack', () => skip(-1));
        poser('nexttrack', () => skip(1));
    }

    // ══════════════════════ Init ══════════════════════
    // L'app change de page à chaque clic : la musique s'arrête donc à chaque
    // navigation et doit reprendre sur la page suivante. On retient où l'on en
    // était (position d'une vidéo, flux radio) et si l'utilisateur avait mis
    // en pause — une pause voulue ne doit pas se lever toute seule.
    function memoriserPosition() {
        try {
            if (S.mode === 'yt' && ytPlayer?.getCurrentTime) S.ytT = Math.floor(ytPlayer.getCurrentTime() || 0);
            save();
        } catch (e) { /* lecteur pas prêt */ }
    }

    let blocageSignale = false;
    function signalerBlocage() {
        setPlaying(false);
        root?.classList.add('im-attente');
        if (blocageSignale) return;
        blocageSignale = true;
        window.MH?.toast?.('Musique en pause — clique ▶ pour la reprendre');
        // Le premier geste sur la page suffit à débloquer : on relance alors
        // tout seul, sans obliger à viser le bouton.
        const relancer = () => {
            root?.classList.remove('im-attente');
            if (S.enPause) return;
            if (S.mode === 'yt' && ytPlayer?.playVideo) ytPlayer.playVideo();
            else if (S.mode === 'radio' && localAudio?.src) localAudio.play().catch(() => {});
        };
        document.addEventListener('pointerdown', relancer, { once: true, capture: true });
        document.addEventListener('keydown', relancer, { once: true, capture: true });
    }

    function init() {
        // Ne depend pas du DOM du lecteur : pose avant toute construction.
        window.addEventListener('pagehide', memoriserPosition);
        // Lecteur jamais ouvert, ou ferme : rien a construire. L'etat est
        // conserve, et la premiere ouverture batira le dock.
        if (!S.visible) return;
        assurerConstruit();
        root.style.display = 'flex';
        if (S.min) root.classList.add('min');
        if (S.enPause) return;
        // Reprise inter-pages : station YouTube ou flux radio.
        if (S.mode === 'yt' && S.ytId) playYouTube(S.ytId, S.label, S.sub);
        else if (S.mode === 'radio' && S.radio) playRadio(S.radio);
    }

    // ══════════════════════ Baisse automatique (audit AMEL-97) ══════════════
    // Deux sources audio simultanees etaient possibles : la musique continuait
    // a plein volume pendant qu'une video demarrait ailleurs dans la page. On
    // baisse au lieu de couper — couper obligerait a relancer manuellement,
    // alors que la musique de fond a vocation a rester.
    let volAvantBaisse = null;
    function baisserVolume() {
        if (volAvantBaisse !== null) return;              // deja baisse
        volAvantBaisse = S.vol;
        appliquerVolume(Math.min(S.vol, 0.15));
        marquerBaisse(true);
    }
    function retablirVolume() {
        if (volAvantBaisse === null) return;
        appliquerVolume(volAvantBaisse);
        volAvantBaisse = null;
        marquerBaisse(false);
    }
    // Sans retour visible, une musique qui devient inaudible ressemble a une
    // panne : on cherche le bouton pause, on remonte le curseur a la main.
    // Le curseur, lui, n'est PAS bouge — il porte le volume choisi, qui sera
    // rendu tel quel.
    function marquerBaisse(on) {
        root?.classList.toggle('im-ducked', !!on);
        const el = root?.querySelector('#im-s');
        if (!el) return;
        if (on) { el.dataset.avant = el.textContent; el.textContent = 'Volume baisse — une autre source audio joue'; }
        else if (el.dataset.avant !== undefined) { el.textContent = el.dataset.avant; delete el.dataset.avant; }
    }
    function appliquerVolume(v) {
        if (ytPlayer && ytPlayer.setVolume) ytPlayer.setVolume(v * 100);
        if (localAudio) localAudio.volume = v;
    }
    function surveillerMediasTiers() {
        // Capture : les evenements `play` ne remontent pas, ils doivent etre
        // interceptes a la descente. Et on ignore NOTRE propre lecteur, sinon
        // la musique se baisserait elle-meme.
        document.addEventListener('play', (e) => {
            const el = e.target;
            if (!el || typeof el.pause !== 'function') return;   // pas un media
            if (el === localAudio || el.closest?.('#im-media')) return;
            baisserVolume();
        }, true);
        ['pause', 'ended'].forEach(ev => document.addEventListener(ev, (e) => {
            const el = e.target;
            if (!el || typeof el.pause !== 'function') return;   // pas un media
            if (el === localAudio || el.closest?.('#im-media')) return;
            // On ne retablit que si PLUS AUCUN media tiers ne joue : sur une
            // page qui en contient deux, en mettre un en pause ne doit pas
            // remonter le son par-dessus l'autre.
            const encore = [...document.querySelectorAll('audio,video')]
                .some(m => m !== localAudio && !m.closest?.('#im-media') && !m.paused && !m.ended);
            if (!encore) retablirVolume();
        }, true));
    }
    surveillerMediasTiers();

    // ══════════════════════ Ambiance selon l'oeuvre (audit AMEL-96) ═════════
    // Les tags sont deja cote client : on peut proposer une station qui colle
    // a ce qu'on lit, au lieu de laisser choisir dans une liste de huit sans
    // rapport avec la page.
    //
    // La correspondance est volontairement GROSSIERE et ne s'impose jamais :
    // elle suggere. Deviner l'ambiance d'une oeuvre est subjectif — se tromper
    // en imposant serait pire que ne rien proposer.
    const AMBIANCES = [
        { station: 'rain',  tags: ['horror', 'horreur', 'mystery', 'mystere', 'psychological', 'psychologique', 'thriller', 'drama', 'drame'] },
        { station: 'synth', tags: ['sci-fi', 'science fiction', 'mecha', 'cyberpunk', 'action'] },
        { station: 'jazz',  tags: ['romance', 'slice of life', 'tranche de vie', 'josei', 'seinen'] },
        { station: 'anime', tags: ['shounen', 'shonen', 'adventure', 'aventure', 'fantasy', 'fantastique'] },
        { station: 'focus', tags: ['historical', 'historique', 'philosophical', 'medical', 'mystery'] },
        { station: 'piano', tags: ['music', 'musique', 'school life', 'shoujo'] },
    ];
    function stationPourTags(tags) {
        const norm = (tags || []).map(t => String(t).toLowerCase());
        if (!norm.length) return null;
        for (const a of AMBIANCES) {
            if (a.tags.some(t => norm.some(n => n.includes(t)))) return STATIONS.find(s => s.id === a.station) || null;
        }
        return null;
    }

    // Chaque entree publique qui touche le DOM le fait exister d'abord.
    // Enrober ici plutot qu'au debut de chaque fonction : les appels INTERNES
    // n'ont lieu qu'apres construction, et une garde par fonction se serait
    // fait oublier au prochain ajout.
    const avecDOM = (fn) => function () { assurerConstruit(); return fn.apply(null, arguments); };
    window.Music = {
        open: avecDOM(open), close: avecDOM(close), toggle: avecDOM(toggle), show: avecDOM(show),
        playStationId: avecDOM(id => playStation(STATIONS.find(x => x.id === id))),
        // Renvoie la station suggeree sans rien lancer : c'est a l'appelant de
        // proposer, jamais a la musique de demarrer toute seule.
        suggestionPourTags: (tags) => {
            const st = stationPourTags(tags);
            return st ? { id: st.id, name: st.name, sub: st.sub } : null;
        },
        duck: baisserVolume,
        unduck: retablirVolume,
        isDucked: () => volAvantBaisse !== null,
    };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
