// ============================================================
// premier-lancement.js — les conditions et le cadre de la visite (UXD-107)
// ------------------------------------------------------------
// Ce que voit quelqu'un qui n'a jamais ouvert Inko : les conditions, puis la
// visite (onboarding.js). Les deux partagent ce cadre : une affiche avec son
// signe d'un côté, le propos et les gestes de l'autre. Au téléphone il prend
// tout l'écran, et les gestes restent en bas quelle que soit la longueur du
// texte : ils étaient tombés hors d'atteinte sur les petits écrans.
//
// Chargé à la demande par eula.js et onboarding.js : une fois les conditions
// acceptées et la visite vue, plus personne ne le télécharge.
// ============================================================
(function () {
    'use strict';
    const MH = window.MH;

    // Chaque `padding` avec `env()` est précédé de sa valeur simple : le WebView
    // d'Android 8 jette la déclaration entière dès qu'il rencontre `env()`.
    MH.poserStyle('pl-css', `
    .pl-voile{position:fixed;z-index:99990;top:0;right:0;bottom:0;left:0;display:flex;align-items:center;justify-content:center;padding:20px;
      background:var(--bg);background:color-mix(in srgb,var(--bg) 62%,transparent);
      -webkit-backdrop-filter:blur(18px) saturate(1.4);backdrop-filter:blur(18px) saturate(1.4);transition:opacity var(--transition2)}
    .pl-voile.part{opacity:0;pointer-events:none}
    .pl-carte{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,3fr);grid-template-rows:auto minmax(0,1fr) auto;width:100%;max-width:1000px;
      height:640px;max-height:calc(100vh - 40px);overflow:hidden;border-radius:var(--r-feuille);background:var(--bg2);color:var(--text);box-shadow:var(--shadow-3)}
    .pl-carte:focus{outline:none}
    .pl-affiche{grid-column:1;grid-row:1 / -1;position:relative;overflow:hidden;isolation:isolate;padding:var(--sp-6);background:var(--bg3)}
    .pl-affiche::before{position:absolute;z-index:-1;right:-.06em;bottom:-.14em;color:var(--bg4);font:400 var(--pl-signe,360px)/1 'Yuji Boku',serif;pointer-events:none;content:attr(data-signe);content:attr(data-signe) / ""}
    @supports (color:oklch(.5 .1 20)){
      .pl-affiche{background:oklch(.915 .05 var(--genre-h))}
      .pl-affiche::before{color:oklch(.62 .15 var(--genre-h))}
      html:is([data-theme="dark"],[data-theme="amoled"]) .pl-affiche{background:oklch(.3 .065 var(--genre-h))}
      html:is([data-theme="dark"],[data-theme="amoled"]) .pl-affiche::before{color:oklch(.56 .14 var(--genre-h))}
    }
    .pl-affiche h2{max-width:11ch;margin:0;font-family:var(--font-head);font-size:3rem;font-weight:700;letter-spacing:-.02em;line-height:1.04;text-wrap:balance}
    .pl-affiche p{max-width:26ch;margin:var(--sp-3) 0 0;font-size:var(--t-l);line-height:1.5;text-wrap:pretty}
    .pl-haut{grid-column:2;display:flex;align-items:center;gap:var(--sp-1);min-height:44px;padding:var(--sp-4) var(--sp-5) 0 var(--sp-6);color:var(--text2);font-size:var(--t-s)}
    .pl-haut span{margin-right:auto;font-weight:600}
    .pl-corps{grid-column:2;grid-row:2;display:flex;min-height:0;padding:var(--sp-5) var(--sp-6);overflow-y:auto}
    .pl-corps > div{width:100%;margin:auto 0}
    .pl-faits{display:grid;gap:var(--sp-4);margin:0;padding:0;list-style:none}
    .pl-faits li{display:grid;grid-template-columns:44px minmax(0,1fr);gap:var(--sp-4)}
    .pl-ico{display:grid;place-items:center;width:44px;height:44px;border-radius:var(--r-controle);background:var(--bg4)}
    .pl-attention .pl-ico{background:var(--text);color:var(--bg)}
    .pl-faits b{display:block;font-size:var(--t-m);line-height:1.4}
    .pl-faits small{display:block;margin-top:var(--sp-0);color:var(--text2);font-size:var(--t-s);line-height:1.5}
    .pl-faits small strong{color:var(--text)}
    .pl-licences{margin:var(--sp-4) 0 0 calc(44px + var(--sp-4));color:var(--text2);font-size:var(--t-s)}
    .pl-licences a{color:var(--accent-text);text-decoration:underline;text-underline-offset:3px}
    .pl-bas{grid-column:2;grid-row:3;display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:var(--sp-3);padding:0 var(--sp-6) var(--sp-6)}
    .pl-bas .btn{min-width:112px;min-height:46px;justify-content:center}
    .pl-accord{flex:1 1 100%;display:grid;grid-template-columns:24px minmax(0,1fr);gap:var(--sp-3);padding:var(--sp-3) var(--sp-4);border-radius:var(--r-carte);background:var(--bg);font-size:var(--t-s);line-height:1.5;cursor:pointer}
    .pl-accord input{width:24px;height:24px;margin:0;accent-color:var(--accent);cursor:pointer}
    @media (max-width:860px){
      .pl-voile{padding:0;background:var(--bg)}
      .pl-carte{display:flex;flex-direction:column;height:100%;max-height:none;overflow-y:auto;-webkit-overflow-scrolling:touch;border-radius:0;background:var(--bg);box-shadow:none}
      .pl-affiche{--pl-signe:172px;flex:none;min-height:176px;padding:var(--sp-5) 38% var(--sp-5) var(--sp-4);padding-top:calc(var(--sp-5) + env(safe-area-inset-top))}
      .pl-affiche h2{max-width:none;font-size:var(--t-3xl)}
      .pl-affiche p{margin-top:var(--sp-2);font-size:var(--t-m);line-height:1.4}
      .pl-haut{padding:var(--sp-3) var(--sp-2) 0 var(--sp-4)}
      .pl-corps{display:block;flex:1 0 auto;padding:var(--sp-5) var(--sp-4);overflow:visible}
      .pl-bas{position:sticky;bottom:0;padding:var(--sp-3) var(--sp-4) var(--sp-4);padding-bottom:calc(var(--sp-4) + env(safe-area-inset-bottom));background:var(--bg)}
      .pl-bas .btn{flex:1 1 auto;min-width:0;padding-inline:var(--sp-4);white-space:nowrap}
      .pl-accord{background:var(--bg2)}
    }
    html[data-theme="contrast"] .pl-carte,html[data-encre] .pl-carte{border:1px solid var(--text);background:var(--bg)}
    html[data-theme="contrast"] .pl-affiche,html[data-encre] .pl-affiche{background:var(--bg);border-right:1px solid var(--text)}
    html[data-theme="contrast"] .pl-affiche::before,html[data-encre] .pl-affiche::before{color:var(--signe-pale)}
    html[data-theme="contrast"] .pl-accord,html[data-encre] .pl-accord{border:1px solid var(--text)}
    html[data-encre] .pl-carte{box-shadow:none}
    @media (max-width:860px){
      html[data-theme="contrast"] .pl-carte,html[data-encre] .pl-carte{border:0}
      html[data-theme="contrast"] .pl-affiche,html[data-encre] .pl-affiche{border-right:0;border-bottom:1px solid var(--text)}
    }
    @media (prefers-reduced-motion:reduce){.pl-voile{transition:none}}`);

    /** Trois ou quatre faits : une icône, l'essentiel, le détail. */
    const faits = (l) => MH.html`<ul class="pl-faits">${l.map((f) => MH.html`<li${f.attention ? MH.brut(' class="pl-attention"') : ''}>
        <span class="pl-ico">${MH.brut(MH.icon(f.ico, 20))}</span><div><b>${f.titre}</b><small>${f.texte}</small></div></li>`)}</ul>`;

    /** Ouvre le cadre, vide. `remplir` y pose une étape ; `surEchap` seulement si l'on peut remettre à plus tard. */
    function cadre({ id, classe = '', surEchap, etiquette = '' }) {
        const voile = document.createElement('div');
        voile.className = 'pl-voile ' + classe;
        if (id) voile.id = id;
        voile.innerHTML = MH.html`<div class="pl-carte" role="dialog" aria-modal="true" tabindex="-1" aria-label="${etiquette}"></div>`.toString();
        document.body.appendChild(voile);
        const carte = /** @type {HTMLElement} */ (voile.firstElementChild);
        const origine = /** @type {HTMLElement} */ (document.activeElement);
        let liberer = () => {};
        return {
            voile, carte,
            /** @param {{ signe: [string, number], titre: string, sous: string, haut?: any, corps: any, bas: any, premier?: string }} e */
            remplir(e) {
                carte.innerHTML = MH.html`<header class="pl-affiche" data-signe="${e.signe[0]}"><h2>${e.titre}</h2><p>${e.sous}</p></header>
                    ${e.haut || ''}<div class="pl-corps"><div>${e.corps}</div></div><footer class="pl-bas">${e.bas}</footer>`.toString();
                /** @type {HTMLElement} */ (carte.firstElementChild).style.setProperty('--genre-h', String(e.signe[1]));
                carte.scrollTop = 0;
                // Le contenu a changé : le piège est reposé, sinon le focus tombe sur la page derrière.
                liberer();
                /** @type {HTMLElement} */ (e.premier ? carte.querySelector(e.premier) : carte).focus?.({ preventScroll: true });
                liberer = MH.piegerFocus(carte, { surEchap, origine });
            },
            fermer() {
                liberer();
                voile.classList.add('part');
                setTimeout(() => voile.remove(), 380);
            },
        };
    }

    // ── Les conditions ──
    function conditions({ accepter, refuser }) {
        const c = cadre({ id: 'mh-eula', etiquette: 'Conditions d’utilisation' });
        c.voile.style.zIndex = '99999';
        c.remplir({
            signe: ['愛', 40], titre: 'Bienvenue dans Inko', sous: 'Quatre choses à savoir avant de commencer.',
            corps: MH.html`${faits([
                { ico: 'book', titre: 'Le projet n’héberge aucune œuvre',
                    texte: MH.html`Ni planche, ni chapitre, et aucune image de contenu côté serveur. Les extensions que tu choisis d’installer accèdent à des sites tiers : elles sont <strong>entièrement sous ta responsabilité</strong>.` },
                { ico: 'home', titre: 'Un usage strictement personnel',
                    texte: 'Jamais commercial. Avant d’installer une source, vérifie que c’est légal dans ton pays et respecte les conditions du site. Les auteurs d’Inko déclinent toute responsabilité liée à ton usage.' },
                { ico: 'alerte', attention: true, titre: 'Certaines extensions sont risquées',
                    texte: MH.html`Des extensions de la communauté accèdent à des sites qui peuvent héberger des œuvres protégées sans autorisation. T’en servir peut violer la loi de ton pays. <strong>Tu seras tenu·e seul·e responsable.</strong>` },
                { ico: 'incognito', titre: 'Personne ne te suit',
                    texte: 'Aucune télémétrie, aucune mesure d’audience, aucun traceur.' },
            ])}<p class="pl-licences">Le détail : <a href="LICENSE" target="_blank" rel="noopener">licence Apache 2.0</a> et <a href="NOTICE.md" target="_blank" rel="noopener">mentions</a>.</p>`,
            bas: MH.html`<label class="pl-accord"><input type="checkbox" id="mh-eula-check"><span>J’ai lu, je comprends et j’accepte ces conditions. Je suis majeur·e selon la loi de mon pays et je suis <strong>seul·e responsable</strong> de l’usage que je fais d’Inko et des extensions que j’installe.</span></label>
                <button type="button" class="btn btn-ghost" id="mh-eula-no">Refuser</button>
                <button type="button" class="btn btn-primary" id="mh-eula-yes" disabled>Continuer</button>`,
        });
        const oui = /** @type {HTMLButtonElement} */ (c.carte.querySelector('#mh-eula-yes'));
        const accord = /** @type {HTMLInputElement} */ (c.carte.querySelector('#mh-eula-check'));
        accord.addEventListener('change', () => { oui.disabled = !accord.checked; });
        oui.addEventListener('click', () => { c.fermer(); accepter(); });
        c.carte.querySelector('#mh-eula-no').addEventListener('click', () => { c.fermer(); refuser(); });
    }

    /** Le refus se dit dans l'application, et se reprend. */
    function refus({ revenir }) {
        const c = cadre({ id: 'mh-eula-refus', etiquette: 'Conditions refusées' });
        c.voile.style.zIndex = '99999';
        c.remplir({
            signe: ['待', 285], titre: 'Conditions refusées', sous: 'Inko reste fermé tant que ce choix n’a pas changé.',
            corps: faits([
                { ico: 'archive', titre: 'Rien n’a été supprimé', texte: 'Ta bibliothèque, ta progression et tes réglages sont intacts. Ils t’attendent si tu changes d’avis.' },
                { ico: 'refresh', titre: 'Tu peux revenir quand tu veux', texte: 'Les conditions s’affichent de nouveau, et tu choisis.' },
            ]),
            bas: MH.html`<a class="btn btn-ghost" href="https://github.com/Abdoulrazack1/Inko#readme" target="_blank" rel="noopener noreferrer">Lire les conditions</a>
                <button type="button" class="btn btn-primary" id="mh-eula-revenir">Revenir sur ma décision</button>`,
        });
        c.carte.querySelector('#mh-eula-revenir').addEventListener('click', () => { c.fermer(); revenir(); });
    }

    window.MHPremier = { cadre, conditions, refus, faits };
})();
