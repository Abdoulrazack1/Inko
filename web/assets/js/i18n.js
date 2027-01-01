// ============================================================
// i18n.js — Traduction runtime complète de l'interface (audit N40 v2)
// ------------------------------------------------------------
// Principe « texte source » : le FRANÇAIS est la langue du code (HTML + JS).
// En anglais, ce module traduit l'interface au vol :
//   1. dictionnaire EXACT  : texte français (trimé) → texte anglais ;
//   2. motifs (regex)      : chaînes paramétrées (« il y a 3 min », « 12 / 48… ») ;
//   3. MutationObserver    : tout contenu inséré dynamiquement (toasts, grilles,
//      modales, dropdowns) est traduit dès son insertion.
// Sécurité intrinsèque : seule une correspondance exacte (ou un motif déclaré)
// est traduite — les titres d'œuvres, noms d'utilisateurs et contenus de
// chapitres ne matchent jamais et passent intacts.
// Compatible avec l'ancien mécanisme par clés (data-i18n / data-i18n-ph).
// Fichier autonome : fonctionne aussi sur les pages sans global.js
// (localreader.html) — il fusionne dans window.MH sans l'écraser.
// ============================================================
(function () {
    'use strict';
    window.MH = window.MH || {};
    const MH = window.MH;

    const KEY = 'inko_lang';
    let dict = {};        // clés data-i18n (rétro-compat)
    let strMap = {};      // texte FR exact → EN
    // Audit AMEL-85 : index normalisé (casse, accents, apostrophes, ponctuation
    // finale). Sert de repli quand le texte a été légèrement reformulé.
    let normMap = {};
    let anglais = new Set();
    let patterns = [];    // [RegExp, remplacement]
    let active = false;   // traduction runtime active (lang !== 'fr')
    let observer = null;

    // UXD-30 : la pseudo-langue (« pseudo ») allonge chaque texte de
    // l'interface de 40 % et en accentue les lettres. Elle montre, sans
    // attendre une vraie traduction, les boutons qui débordent et les
    // textes écrits en dur. On l'ouvre par l'adresse (?langue=pseudo) ou
    // par MH.setLang('pseudo') ; elle ne touche que les textes connus du
    // dictionnaire, jamais les titres d'œuvres ni les noms.
    const PSEUDO = 'pseudo';
    const ACCENTS = { a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú', c: 'ç', n: 'ñ', y: 'ý', A: 'Á', E: 'É', I: 'Í', O: 'Ó', U: 'Ú', C: 'Ç', N: 'Ñ' };
    function pseudo(t) {
        const corps = String(t).replace(/[aeiouycnAEIOUCN]/g, (c) => ACCENTS[c]);
        const ajout = Math.max(1, Math.round(corps.length * 0.4));
        return '⟦' + corps + ' ' + '·'.repeat(Math.max(0, ajout - 3)) + '⟧';
    }
    MH.pseudo = pseudo;
    const langueAdresse = (() => {
        // « ?langue=es » : relire une traduction en cours, le temps d'une page.
        try { return (/^(pseudo|[a-z]{2})$/.exec(new URLSearchParams(location.search).get('langue') || '') || [null])[0]; } catch (e) { return null; }
    })();
    MH.lang = langueAdresse || (() => { try { return localStorage.getItem(KEY) || 'fr'; } catch (e) { return 'fr'; } })();
    MH.t = (k, fb) => dict[k] || fb || k;

    // Le WebView d'Android 8 ne sait pas nommer les langues : les menus montraient
    // « fr », « en ». Seules celles que l'app propose sont écrites ici.
    if (!Intl.DisplayNames) {
        const LANGUES = { fr: 'Français', en: 'Anglais', es: 'Espagnol', de: 'Allemand', it: 'Italien', pt: 'Portugais', ja: 'Japonais', ko: 'Coréen', zh: 'Chinois', la: 'Latin', nl: 'Néerlandais', pl: 'Polonais', ru: 'Russe' };
        /** @type {any} */ (Intl).DisplayNames = class { of(c) { const n = LANGUES[String(c).split('-')[0]]; return n ? strMap[n] || n : c; } };
    }

    // A11-02 : les autres langues vivent dans `assets/i18n/<code>.json`, au
    // même format qu'en.json. Elles peuvent être incomplètes : ce qui manque
    // s'affiche en anglais. `langues.json` dit lesquelles existent et où elles
    // en sont ; `scripts/qualite/check-langues.js` l'écrit.
    let fiche = null;                 // { nom, locale, et } de la langue chargée
    let listeLangues = null;
    const PRETE = 90;                 // en pour cent, comme dans check-langues.js
    const LANGUES_SURES = [{ code: 'fr', nom: 'Français', taux: 100 }, { code: 'en', nom: 'English', taux: 100 }];
    MH.langues = () => (listeLangues ||= fetch('/assets/i18n/langues.json').then((r) => r.json())
        .then((l) => (Array.isArray(l) ? l : LANGUES_SURES))
        .catch(() => { listeLangues = null; return LANGUES_SURES; }));
    // Les pages écrivent leurs dates avant que le dictionnaire soit lu : sans
    // cette table, elles restaient en français dans les autres langues.
    const LOCALES = { en: 'en-GB', es: 'es-ES', pt: 'pt-BR', de: 'de-DE', it: 'it-IT' };
    MH.locale = () => (fiche && fiche.locale) || LOCALES[MH.lang] || 'fr-FR';
    const ETS = { en: ' and ', es: ' y ', pt: ' e ', de: ' und ', it: ' e ' };
    /** « Alex », « Alex et Sam », « Alex, Lou et Sam ». */
    MH.enumerer = (l) => (l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ((fiche && fiche.et) || ETS[MH.lang] || ' et ') + l[l.length - 1]);

    // Audit I18N-05 : revenir au français imposait un rechargement complet —
    // « les textes déjà traduits ne peuvent pas être détraduits de façon
    // fiable ». C'était vrai tant qu'on ne gardait aucune trace de l'original.
    // On mémorise donc, pour chaque nœud traduit, sa valeur source. Le retour
    // au français devient une simple restauration, sans perdre l'état de la
    // page (position de lecture, filtres, panneaux ouverts).
    // WeakMap : aucune fuite, les nœuds retirés du DOM sont collectés.
    // On garde aussi ce qu'on a affiché : un texte que l'app a changé depuis
    // n'est ni « déjà traduit », ni à remettre dans son ancienne version.
    const original = new WeakMap();   // nœud texte → { fr, vu } (élément data-i18n → français)
    const originalAttr = new WeakMap(); // élément → { attribut: { fr, vu } }
    let titre = null;                 // { fr, vu } du titre de la page

    // « Retour (Paramètres) », « vue à l'instant » : ce qu'un motif capture est
    // parfois un texte de l'app. Entre guillemets, c'est un titre ou un nom
    // choisi par la personne : il reste comme elle l'a écrit.
    const QUAND = /^(il y a|hier|aujourd|dans \d|à l.instant)/;
    function remplir(modele, m) {
        return modele.replace(/([“„«]?)\$(\d)/g, (_, guillemet, k) => {
            const v = m[k] ?? '';
            if (guillemet) return guillemet + v;
            const mot = v.trim(), dit = strMap[mot] ?? (QUAND.test(mot) ? trText(mot) : mot);
            return v.replace(mot, () => dit);
        });
    }

    // Traduit une chaîne en préservant ses espaces de bord (fragments de nœuds)
    function trText(s) {
        if (!active || !s) return s;
        const t = String(s).replace(/\s+/g, ' ').trim();
        if (!t) return s;
        const lead = /^\s*/.exec(s)[0], tail = /\s*$/.exec(s)[0];
        const hit = strMap[t];
        if (hit !== undefined) return lead + hit + tail;
        let large = null;
        for (let i = 0; i < patterns.length; i++) {
            const m = patterns[i][0].exec(t);
            if (!m) continue;
            // « 2 séries · à jour » n'est pas « (.+) à jour » : un trou qui avale
            // un « · » laisserait sa moitié en français. On découpe d'abord.
            if (m.some((v, k) => k && v && /(^| )·( |$)/.test(v))) { large ||= [patterns[i][1], m]; continue; }
            return lead + remplir(patterns[i][1], m) + tail;
        }
        // « · il y a 2 j », seul dans sa balise après un nombre coloré.
        if (t.startsWith('· ') && t.length > 2) {
            const dit = trText(t.slice(2));
            if (dit !== t.slice(2)) return lead + '· ' + dit + tail;
        }
        // « 12 séries · à jour · 3 jamais vérifiées » : chaque partie se traduit
        // seule, au lieu d'un motif par combinaison possible.
        if (t.includes(' · ')) {
            const parts = t.split(' · '), rendues = parts.map(trText);
            if (rendues.some((r, i) => r !== parts[i])) return lead + rendues.join(' · ') + tail;
        }
        if (large) return lead + remplir(...large) + tail;
        // Audit AMEL-85 : repli sur une correspondance NORMALISEE. La cle est
        // le texte francais EXACT — remplacer une apostrophe droite par une
        // typographique, changer une majuscule ou ajouter un point suffisait a
        // perdre la traduction, en silence et sans qu'aucun test ne le voie.
        //
        // Ce repli ne remplace pas le catalogue de cles stables (le vrai
        // correctif, gros chantier) : il empeche les reformulations MINEURES
        // de casser. Une vraie reecriture reste non traduite, et c'est le
        // controle CI qui la signale.
        //
        // Un texte déjà anglais n'y passe pas : « Resume » (reprendre) se
        // normalise comme « Résumé », et le bouton affichait « Summary ».
        if (anglais.has(t)) return s;
        const n = normaliser(t);
        const approx = normMap[n];
        if (approx !== undefined) return lead + approx + tail;
        return s;
    }

    // Insensible a la casse, aux accents, aux apostrophes/guillemets typo et a
    // la ponctuation finale. Volontairement grossier : deux libelles que cette
    // normalisation confond auraient de toute facon la meme traduction.
    function normaliser(v) {
        return String(v || '')
            .toLowerCase()
            .normalize('NFD').replace(/[̀-ͯ]/g, '')
            .replace(/[‘’ʼ]/g, "'")
            .replace(/[“”]/g, '"')
            .replace(/…/g, '...')
            .replace(/[–—]/g, '-')
            .replace(/[.:!?\s]+$/, '')
            .replace(/\s+/g, ' ')
            .trim();
    }

    // Restaure tout ce qui a été traduit dans cette page (audit I18N-05)
    function restoreOriginals(root) {
        const doc = (root && root.ownerDocument) || document;
        const walker = doc.createTreeWalker(root || document.body, NodeFilter.SHOW_TEXT, null);
        let n;
        while ((n = walker.nextNode())) {
            const o = original.get(n);
            if (o && n.nodeValue === o.vu) { original.delete(n); n.nodeValue = o.fr; }
        }
        (root || document).querySelectorAll('[placeholder],[title],[aria-label],[alt]').forEach(el => {
            const saved = originalAttr.get(el);
            if (!saved) return;
            originalAttr.delete(el);
            for (const [a, o] of Object.entries(saved)) if (el.getAttribute(a) === o.vu) el.setAttribute(a, o.fr);
        });
        if (titre && document.title === titre.vu) document.title = titre.fr;
        titre = null;
    }
    MH.trText = trText;

    /* ── L'accord en nombre ────────────────────────────────
       L'app écrit « ${n} chapitre(s) » dans des centaines de phrases. À
       l'écran, « (s) » n'est ni un singulier ni un pluriel : c'est le code qui
       se montre. Le nombre est dans la phrase, juste avant ; on accorde donc
       ici, une fois, plutôt qu'à chaque endroit qui compte quelque chose.
       Sans nombre avant (« Source(s) »), le texte reste tel quel.
       Les autres langues ont leurs propres marques (« Serie(n) »), et écrivent
       les deux formes quand le mot change : « {capitolo|capitoli} ». */
    const MARQUE = /\((?:s|x|n|en|e|es|se|m)\)|\{[^{}|]+\|[^{}|]+\}/;
    const MARQUES = { fr: 's|x', en: 's|es', es: 's|es|n', de: 's|n|en|e|se', pt: 's|es|m' };
    const NOMBRE = /\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?/g;
    function accorder(texte, avant = '', langue = 'fr') {
        if (!texte || !MARQUE.test(texte)) return texte;
        const marque = new RegExp(`([a-zà-ÿœ])\\((${MARQUES[langue] || 's|x'})\\)|\\{([^{}|]+)\\|([^{}|]+)\\}`, 'gi');
        return texte.replace(marque, (tout, lettre, fin, un, plusieurs, place) => {
            const nombres = (avant + ' ' + texte.slice(0, place)).match(NOMBRE);
            if (!nombres) return plusieurs || tout;
            const n = parseFloat(nombres[nombres.length - 1].replace(/[ \u00a0\u202f]/g, '').replace(',', '.'));
            // En français et en portugais zéro est singulier, et le pluriel commence à deux.
            const pluriel = langue === 'fr' || langue === 'pt' ? n >= 2 : n !== 1;
            if (un) return pluriel ? plusieurs : un;
            return lettre + (pluriel ? fin : '');
        });
    }
    MH.accorder = accorder;

    // Le nombre est parfois dans la balise d'à côté : <b>3</b> chapitre(s).
    function avantNoeud(node) {
        let t = '';
        for (let p = node.previousSibling; p; p = p.previousSibling) t = p.textContent + ' ' + t;
        return t;
    }
    const HORS_ACCORD = 'script, style, textarea, code, [data-no-i18n], .lr-text, .novel-content, .comment-text';
    /* « Pas intéressé » se coupait entre le guillemet et le mot : un « seul en
       bout de ligne, ou un point d'interrogation seul au début de la suivante.
       L'espace devient insécable à l'affichage ; les sources gardent la leur. */
    const COUPABLE = /« | [»?!;:](?=$|[\s.,)…])/;
    const insecables = (t) => (COUPABLE.test(t) ? t.replace(/« /g, '«\u00a0').replace(/ ([»?!;:])(?=$|[\s.,)…])/g, '\u00a0$1') : t);
    function accorderNoeud(node) {
        const v = node.nodeValue, compte = MARQUE.test(v);
        if (!(compte || COUPABLE.test(v)) || node.parentElement?.closest(HORS_ACCORD)) return;
        const t = insecables(compte ? accorder(v, avantNoeud(node)) : v);
        if (t !== v) { accordes.set(node, { brut: v, rendu: t }); node.nodeValue = t; }
    }
    // Un compteur mis à jour seul dans sa balise change aussi le mot qui suit.
    const accordes = new WeakMap();
    function raccorderApres(el) {
        for (let s = el && el.nextSibling; s; s = s.nextSibling) {
            const a = accordes.get(s);
            if (!a || s.nodeValue !== a.rendu) continue;
            a.rendu = insecables(accorder(a.brut, avantNoeud(s)));
            if (s.nodeValue !== a.rendu) s.nodeValue = a.rendu;
        }
    }
    function accorderAttributs(el) {
        for (const a of ATTRS) {
            const v = el.getAttribute(a);
            if (v && MARQUE.test(v)) {
                const t = accorder(v);
                if (t !== v) el.setAttribute(a, t);
            }
        }
    }
    function accorderArbre(root) {
        if (root.nodeType === 3) { accorderNoeud(root); return; }
        if (root.nodeType !== 1) return;
        accorderAttributs(root);
        root.querySelectorAll(ATTRS.map((a) => `[${a}*="(s)"]`).join()).forEach(accorderAttributs);
        // `includes` d'abord : presque aucun ajout n'en contient, et le
        // parcours d'arbre ne coûte alors rien.
        const texte = root.textContent;
        if (!texte.includes('(s)') && !texte.includes('(x)') && !COUPABLE.test(texte)) return;
        const walker = (root.ownerDocument || document).createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
        const todo = [];
        let n; while ((n = walker.nextNode())) todo.push(n);
        todo.forEach(accorderNoeud);
    }
    // En microtâche, donc avant l'affichage : « (s) » n'est jamais peint.
    // Quand une traduction est active, c'est elle qui accorde sa phrase.
    function observerAccords() {
        accorderArbre(document.body);
        new MutationObserver((muts) => {
            if (active) return;
            for (const m of muts) {
                if (m.type === 'childList') { m.addedNodes.forEach(accorderArbre); raccorderApres(m.target); }
                else if (m.type === 'characterData') { accorderNoeud(m.target); raccorderApres(m.target.parentElement); }
                else accorderAttributs(m.target);
            }
        }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    }

    const ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];
    function trAttrs(el) {
        for (const a of ATTRS) {
            const v = el.getAttribute(a);
            const saved = originalAttr.get(el) || {};
            if (v && saved[a]?.vu !== v) {
                const t = accorder(trText(v), '', MH.lang);
                if (t !== v) {
                    // Mémorise la valeur française avant de l'écraser (I18N-05)
                    saved[a] = { fr: v, vu: t };
                    originalAttr.set(el, saved);
                    el.setAttribute(a, t);
                }
            }
        }
    }
    // Applique une traduction à un nœud texte en gardant l'original (I18N-05)
    function applyText(node) {
        const v = node.nodeValue;
        if (original.get(node)?.vu === v) return;   // déjà traduit, et pas changé depuis
        const dit = trText(v), t = MARQUE.test(dit) ? accorder(dit, avantNoeud(node), MH.lang) : dit;
        if (t === v) return;
        original.set(node, { fr: v, vu: t });
        node.nodeValue = t;
    }
    function translateTree(root) {
        if (!root) return;
        if (root.nodeType === 3) {                      // nœud texte isolé
            applyText(root);
            return;
        }
        if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
        if (root.nodeType === 1) {
            if (root.closest && root.closest('[data-no-i18n], body [lang="fr"]')) return;   // zone exclue (contenu de chapitre)
            trAttrs(root);
        }
        if (root.querySelectorAll) {
            root.querySelectorAll('[placeholder],[title],[aria-label],[alt]').forEach(trAttrs);
        }
        const doc = root.ownerDocument || document;
        const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
            acceptNode(n) {
                const p = n.parentElement;
                if (!p) return NodeFilter.FILTER_REJECT;
                const tag = p.tagName;
                if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEXTAREA' || tag === 'CODE') return NodeFilter.FILTER_REJECT;
                // `lang="fr"` : un texte qui reste français (l'aide, le quoi de neuf) ne se traduit pas à moitié.
                if (p.closest('[data-no-i18n], body [lang="fr"], .lr-text, .novel-content, .comment-text')) return NodeFilter.FILTER_REJECT;
                return n.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
            },
        });
        const todo = [];
        let n; while ((n = walker.nextNode())) todo.push(n);
        for (const node of todo) applyText(node);
    }

    // Audit I18N-04 : l'observateur traitait CHAQUE mutation individuellement,
    // en synchrone, sur tout `document.documentElement`. Sur la bibliothèque
    // (4 800 nœuds, rendue en un seul innerHTML) cela déclenchait un parcours
    // d'arbre par nœud inséré, pendant toute la session en mode anglais.
    // On regroupe désormais les mutations d'un même lot : les nœuds ajoutés
    // sont mis en file et traités une fois, à la frame suivante — un innerHTML
    // massif ne coûte plus qu'un seul passage. Les mutations d'attribut et de
    // texte, elles, restent immédiates : elles sont rares et ponctuelles.
    let pending = null;
    let flushScheduled = false;
    function scheduleFlush() {
        if (flushScheduled) return;
        flushScheduled = true;
        const run = () => {
            flushScheduled = false;
            const nodes = pending; pending = null;
            if (!active || !nodes) return;
            // Un ancêtre déjà traité couvre ses descendants : on évite les
            // doublons quand un lot insère un conteneur ET son contenu.
            for (const n of nodes) {
                if (!n.isConnected) continue;
                let covered = false;
                for (const other of nodes) {
                    if (other !== n && other.nodeType === 1 && other.contains && other.contains(n)) { covered = true; break; }
                }
                if (!covered) translateTree(n);
            }
        };
        if (window.requestAnimationFrame) requestAnimationFrame(run);
        else setTimeout(run, 0);
    }

    function startObserver() {
        if (observer) return;
        observer = new MutationObserver((muts) => {
            if (!active) return;
            for (const m of muts) {
                if (m.type === 'childList') {
                    if (m.addedNodes.length) {
                        (pending || (pending = new Set()));
                        m.addedNodes.forEach(node => pending.add(node));
                        scheduleFlush();
                    }
                } else if (m.type === 'characterData') {
                    // Notre propre écriture revient ici : applyText reconnaît le
                    // texte qu'il vient de poser, donc pas de boucle possible.
                    applyText(m.target);
                } else if (m.type === 'attributes' && m.target.nodeType === 1) {
                    trAttrs(m.target);
                }
            }
        });
        // On observe `body` et non `documentElement` : rien de traduisible ne
        // vit dans <head>, et cela évite de réagir aux <style>/<script>
        // injectés à l'exécution (thème, polices, service worker).
        observer.observe(document.body || document.documentElement, {
            childList: true, subtree: true, characterData: true,
            attributes: true, attributeFilter: ATTRS,
        });
    }

    MH.applyI18n = (root) => {
        const r = root || document;
        // Rétro-compat : traduction par clé (nav du header).
        // Audit I18N-05 : ce chemin écrivait `textContent` directement, sans
        // garder l'original — c'est lui qui laissait la navigation en anglais
        // au retour au français, alors que le reste de la page revenait bien.
        if (r.querySelectorAll) {
            r.querySelectorAll('[data-i18n]').forEach(el => {
                const v = dict[el.getAttribute('data-i18n')];
                if (active && v) {
                    if (!original.has(el)) original.set(el, el.textContent);
                    el.textContent = v;
                } else if (!active && original.has(el)) {
                    el.textContent = original.get(el);
                }
            });
            r.querySelectorAll('[data-i18n-ph]').forEach(el => {
                const v = dict[el.getAttribute('data-i18n-ph')];
                const saved = originalAttr.get(el) || {};
                if (active && v) {
                    if (saved.placeholder === undefined) { saved.placeholder = el.placeholder; originalAttr.set(el, saved); }
                    el.placeholder = v;
                } else if (!active && saved.placeholder !== undefined) {
                    el.placeholder = saved.placeholder;
                }
            });
        }
        if (active) {
            translateTree(r === document ? document.body : r);
            // Mémorise le titre français avant de le traduire (audit I18N-05)
            const v = document.title;
            const tt = titre && titre.vu === v ? v : trText(v);
            if (tt !== v) { titre = { fr: v, vu: tt }; document.title = tt; }
        }
    };

    // Un texte déjà accordé doit se traduire comme sa phrase d'origine :
    // « 3 chapitre(s) », « 3 chapitres » et « 1 chapitre » sont le même motif.
    const precision = (re) => re.source.replace(/\((?:\?:)?[^()]*\)[?*+]?/g, '').replace(/[\\^$?]/g, '').length;
    const sansMarque = (motif) => motif.replace(/\\\((s|x)\\\)/g, '(?:\\($1\\)|$1)?');

    const lireDictionnaire = async (code) => (await fetch('/assets/i18n/' + code + '.json')).json();

    /** L'anglais, puis ce que la langue choisie en a déjà traduit par-dessus. */
    async function dictionnaire(lang) {
        const en = await lireDictionnaire('en');
        if (lang === 'en' || lang === PSEUDO) return en;
        let l;
        try { l = await lireDictionnaire(lang); } catch (e) { window.MH?.err?.('i18n.js', e); return en; }
        const motifs = new Map(l.patterns || []);
        return {
            langue: l.langue,
            keys: { ...en.keys, ...l.keys },
            strings: { ...en.strings, ...l.strings },
            patterns: (en.patterns || []).map(([m, t]) => [m, motifs.get(m) ?? t]),
        };
    }

    // La page, l'en-tête et le choix de la langue demandent chacun leur
    // chargement. Le dernier choix gagne : une réponse en retard ne ramène pas
    // la langue d'avant.
    let enCharge = null;              // { lang, promesse }
    MH.loadI18n = (lang) => {
        lang = lang || MH.lang || 'fr';
        if (!/^[a-z]{2}$|^pseudo$/.test(lang)) lang = 'fr';
        if (enCharge && enCharge.lang === lang) return enCharge.promesse.then(() => { if (MH.lang === lang) MH.applyI18n(document); });
        const moi = enCharge = { lang };
        moi.promesse = charger(lang, () => enCharge === moi);
        return moi.promesse;
    };

    async function charger(lang, toujoursVoulue) {
        // D'une langue à l'autre, on repasse par le français : c'est de lui, et
        // de lui seul, que partent toutes les traductions.
        // `active` reste éteint jusqu'à l'arrivée du nouveau dictionnaire : la
        // restauration ne doit pas être retraduite avec l'ancien.
        const avant = active;
        active = false;
        if (avant) restoreOriginals(document.body);
        fiche = null;
        if (lang !== 'fr') {
            try {
                // La pseudo-langue part du dictionnaire anglais pour savoir
                // QUELS textes sont ceux de l'interface, puis les allonge.
                const data = await dictionnaire(lang);
                if (!toujoursVoulue()) return;
                fiche = data.langue || null;
                dict = data.keys || data;
                strMap = data.strings || {};
                if (lang === PSEUDO) {
                    strMap = Object.fromEntries(Object.keys(strMap).map((fr) => [fr, pseudo(fr)]));
                    dict = {};   // les clés n'ont pas de français : le texte de la page sert
                    data.patterns = [];
                }
                // Construit une seule fois : recalculer la normalisation a
                // chaque nœud texte coûterait sur des pages à 800 chaînes.
                // La première occurrence gagne — deux libellés que la
                // normalisation confond auraient la même traduction.
                normMap = {};
                anglais = new Set(Object.values(strMap));
                for (const [fr, en] of Object.entries(strMap)) {
                    const n = normaliser(fr);
                    if (normMap[n] === undefined) normMap[n] = en;
                }
                patterns = (data.patterns || []).map(p => { try { return [new RegExp(sansMarque(p[0])), p[1]]; } catch (e) { return null; } }).filter(Boolean)
                    // Le motif qui dit le plus de mots passe d'abord : « Modifier (.+) »
                    // n'attrape plus « Modifier le raccourci (.+) ».
                    .sort((a, b) => precision(b[0]) - precision(a[0]));
                active = true;
            } catch (e) {
                if (!toujoursVoulue()) return;
                enCharge = null;   // rien n'est venu : le prochain appel réessaie
                dict = {}; strMap = {}; patterns = []; normMap = {};
            }
        } else {
            dict = {}; strMap = {}; patterns = []; normMap = {};
        }
        MH.lang = lang;
        try { document.documentElement.lang = lang === PSEUDO ? 'fr-XA' : lang; } catch (e) { window.MH?.err?.('i18n.js', e); }
        MH.applyI18n(document);
        if (active) startObserver();
    }

    MH.setLang = async (lang) => {
        try { localStorage.setItem(KEY, lang); } catch (e) { window.MH?.err?.('i18n.js', e); }
        // Audit I18N-05 : plus de rechargement. Il faisait perdre l'état de la
        // page (position de lecture, filtres, panneaux ouverts) et donnait un
        // aller-retour visible pour un simple changement de langue.
        await MH.loadI18n(lang);
        window.dispatchEvent(new CustomEvent('i18n:change', { detail: { lang } }));
    };

    /* Le choix de la langue : tout `<select data-langues>` se remplit avec les
       langues prêtes, et change la page au même instant. Une langue commencée
       n'y est pas : elle laisserait l'essentiel en anglais. Qui l'avait déjà
       choisie la garde, avec la mention. */
    MH.choixLangue = async (racine = document) => {
        const listes = [...racine.querySelectorAll('select[data-langues]')];
        if (!listes.length) return;
        const langues = (await MH.langues()).filter((l) => l.taux >= PRETE || l.code === MH.lang);
        for (const s of listes) {
            s.replaceChildren(...langues.map((l) => Object.assign(document.createElement('option'),
                { value: l.code, textContent: l.taux < PRETE ? `${l.nom} · en partie` : l.nom, lang: l.code })));
            if (langues.some((l) => l.code === MH.lang)) s.value = MH.lang;
        }
    };
    document.addEventListener('change', (e) => { if (e.target.matches?.('select[data-langues]')) MH.setLang(e.target.value); });
    window.addEventListener('i18n:change', () => document.querySelectorAll('select[data-langues]').forEach((s) => { s.value = MH.lang; }));

    // Amorçage autonome : traduit dès que le DOM initial est prêt, même sur les
    // pages qui n'appellent pas MH.initPage (localreader.html).
    const boot = () => { if (window.MutationObserver) observerAccords(); if (MH.lang && MH.lang !== 'fr') MH.loadI18n(); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
})();
