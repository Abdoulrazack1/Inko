// surlignages.js — ROM-01 : surligner un passage, l'annoter, le retrouver, l'emporter
//
// Le même outil pour les romans en ligne (lecture.js) et les EPUB importés
// (localreader.js, qui se passe de global.js : rien ici n'en dépend).
//
// Un passage est une note du journal, de type « citation » : « « extrait » »
// en tête du texte, puis l'annotation. Il suit donc le compte, le hors-ligne,
// l'export et le journal sans rien de plus.
//
// Il se dessine par la Custom Highlight API, pas en enveloppant le texte dans
// des balises : le DOM du chapitre ne bouge pas, la recherche (F), la synthèse
// vocale et le sommaire continuent de s'y repérer. Sans cette API (vieille
// WebView), rien ne se colore, mais la liste des passages reste entière.
(function () {
    'use strict';

    const PRES = ['carnet', 'definir', 'traduire'];   // les actions du lecteur qui ne se cachent pas sous « ⋯ »
    const COULEURS = [['jaune', 'Jaune'], ['vert', 'Vert'], ['bleu', 'Bleu'], ['rose', 'Rose']];
    const CITATION_MIN = 12;
    const CITATION_MAX = 600;
    const ATTACHE_CITATION = 60;      // on cherche le début, pas tout le passage

    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const dire = (texte) => window.MH?.toast?.(texte);
    const dispo = () => !!(window.CSS && CSS.highlights && typeof window.Highlight === 'function');

    // La comparaison ignore la casse ET les accents, CARACTÈRE PAR CARACTÈRE, à
    // longueur constante : une normalisation NFD décalerait les positions et
    // surlignerait à côté.
    const ACCENTS_PLIES = {
        'à': 'a', 'á': 'a', 'â': 'a', 'ä': 'a', 'ã': 'a', 'å': 'a',
        'è': 'e', 'é': 'e', 'ê': 'e', 'ë': 'e',
        'ì': 'i', 'í': 'i', 'î': 'i', 'ï': 'i',
        'ò': 'o', 'ó': 'o', 'ô': 'o', 'ö': 'o', 'õ': 'o',
        'ù': 'u', 'ú': 'u', 'û': 'u', 'ü': 'u',
        'ç': 'c', 'ñ': 'n', 'ý': 'y', 'ÿ': 'y',
        '’': "'", '‘': "'", '“': '"', '”': '"',
    };
    function plier(s) {
        let out = '';
        for (const c of String(s).toLowerCase()) out += ACCENTS_PLIES[c] || c;
        return out;
    }

    /**
     * L'extrait et l'annotation d'une note, ou `null` si elle ne cite rien.
     * @param {string} corps
     * @returns {{ extrait: string, annotation: string } | null}
     */
    function lire(corps) {
        const m = /^«\s*([\s\S]+?)\s*»([\s\S]*)$/.exec(String(corps || '').trim());
        return m ? { extrait: m[1].replace(/\s+/g, ' ').trim(), annotation: m[2].trim() } : null;
    }
    const ecrire = (extrait, annotation) => `« ${extrait} »${annotation ? '\n\n' + annotation : ''}`;
    const couper = (texte) => (texte.length > CITATION_MAX ? texte.slice(0, CITATION_MAX) + '…' : texte);

    /** Les passages cités dans les notes de CE chapitre. */
    function citationsDe(notes, chapterId) {
        const out = [];
        for (const n of notes || []) {
            if (String(n.chapterId) !== String(chapterId)) continue;
            const t = lire(n.body)?.extrait.replace(/…$/, '').trim() || '';
            if (t.length >= CITATION_MIN) out.push({ note: n, texte: t });
        }
        return out;
    }

    /** Texte d'un bloc, espaces écrasés, et pour chaque caractère son nœud et sa position. */
    function texteAplati(bloc) {
        const carte = [];
        let texte = '';
        const it = document.createTreeWalker(bloc, NodeFilter.SHOW_TEXT);
        let n;
        while ((n = it.nextNode())) {
            const v = n.nodeValue || '';
            for (let k = 0; k < v.length; k++) {
                const blanc = /\s/.test(v[k]);
                if (blanc && (!texte.length || texte[texte.length - 1] === ' ')) continue;
                texte += blanc ? ' ' : v[k];
                carte.push([n, k]);
            }
        }
        if (texte.endsWith(' ')) { texte = texte.slice(0, -1); carte.pop(); }   // retour à la ligne final
        return { texte: plier(texte), carte };
    }

    /**
     * Les plages (Range) de chaque citation dans `zone`, une liste par citation :
     * vide si le texte a changé à la source. Un passage à cheval sur plusieurs
     * paragraphes est suivi d'un paragraphe au suivant.
     */
    function plagesCitees(zone, citations) {
        const blocs = [...zone.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, blockquote, pre')]
            .filter((b) => !b.querySelector('p, li') && !b.classList.contains('nv-trad'));
        const aplatis = blocs.map(texteAplati).filter((a) => a.texte.length);
        // Les blocs mis bout à bout, séparés d'un espace — exactement comme la
        // sélection les avait aplatis. On cherche là-dedans, puis on découpe.
        const debuts = [];
        let tout = '';
        for (const a of aplatis) { if (tout) tout += ' '; debuts.push(tout.length); tout += a.texte; }
        return citations.map((c) => {
            const cible = plier(c);
            const at = tout.indexOf(cible.slice(0, ATTACHE_CITATION));
            if (at < 0) return [];
            const fin = Math.min(tout.length, at + cible.length);
            const plages = [];
            aplatis.forEach((a, k) => {
                const i = Math.max(at, debuts[k]) - debuts[k];
                const j = Math.min(fin, debuts[k] + a.texte.length) - debuts[k];
                if (j <= i) return;
                const r = document.createRange();
                r.setStart(a.carte[i][0], a.carte[i][1]);
                r.setEnd(a.carte[j - 1][0], a.carte[j - 1][1] + 1);
                plages.push(r);
            });
            return plages;
        });
    }

    // STA-10 : un mot, ou une courte expression, se garde pour le revoir plus tard.
    const MOT_MAX = 40;
    const motDe = (texte) => (texte.length <= MOT_MAX && texte.split(' ').length <= 3 ? texte.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '') : '');
    /**
     * La phrase où se trouve la sélection : celle qui rappellera le mot.
     * @param {Range} plage
     */
    function phraseAutour(plage) {
        const noeud = plage.startContainer;
        const bloc = (noeud instanceof Element ? noeud : noeud.parentElement)?.closest('p, h1, h2, h3, h4, h5, h6, li, blockquote, pre, div');
        if (!bloc) return '';
        const avant = document.createRange();
        avant.selectNodeContents(bloc);
        avant.setEnd(plage.startContainer, plage.startOffset);
        const place = avant.toString().length, texte = bloc.textContent || '';
        // Une phrase finit par un point suivi d'un blanc, guillemet ou tiret fermant compris.
        let debut = 0;
        for (const m of texte.matchAll(/[.!?…。！？]+[»”"’)\]]*(?=\s|$)|[。！？]/g)) {
            const fin = m.index + m[0].length;
            if (fin > place) return texte.slice(debut, fin).replace(/\s+/g, ' ').trim().slice(0, 400);
            debut = fin;
        }
        return texte.slice(debut).replace(/\s+/g, ' ').trim().slice(0, 400);
    }

    /** Dans l'ordre du livre : par chapitre, puis par place dans le chapitre. */
    function ranger(notes) {
        const num = (n) => (n.chapterNum == null ? Infinity : Number(n.chapterNum));
        return notes.filter((n) => lire(n.body)).sort((a, b) => num(a) - num(b)
            || (a.page || 0) - (b.page || 0) || String(a.createdAt).localeCompare(String(b.createdAt)));
    }
    const pastille = (c) => (COULEURS.some(([k]) => k === c) ? c : COULEURS[0][0]);

    /** Les passages d'un livre en Markdown : un titre par chapitre, une citation par passage. */
    function enMarkdown(titre, notes, nomDe) {
        const lignes = [`# ${titre}`];
        let chapitre = null;
        for (const n of ranger(notes)) {
            const nom = nomDe(n);
            if (nom !== chapitre) { lignes.push('', `## ${nom}`); chapitre = nom; }
            const { extrait, annotation } = lire(n.body);
            lignes.push('', `> ${extrait}`);
            if (annotation) lignes.push('', annotation);
        }
        return lignes.join('\n') + '\n';
    }

    const ICONES = {
        plus: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
        croix: '<path d="M18 6 6 18M6 6l12 12"/>',
        sortir: '<path d="M12 3v12M7 10l5 5 5-5M4 20h16"/>',
        copier: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
    };
    const icone = (n, t = 18) => `<svg viewBox="0 0 24 24" width="${t}" height="${t}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONES[n]}</svg>`;

    /**
     * @param {{
     *   zone: () => HTMLElement|null,
     *   contexte: () => { mangaId: string, source: string|null, mangaTitle: string, cover?: string|null, chapterId: string, chapterNum: number|null, page: number },
     *   nomDe: (note: any) => string,
     *   ouvrir: (note: any) => void,
     *   actions?: (texte: string) => (false|null|undefined|[string, string, () => void])[],
     *   defiler?: (plage: Range) => void,
     *   sens?: (mot: string) => Promise<string>,
     * }} o
     */
    function creer(o) {
        let notes = [];          // celles de tout le livre
        let dessinees = [];      // [{ note, plages }] dans le chapitre affiché
        let barre = null, annotant = false;

        const connecte = () => !!window.API?.isLoggedIn?.();
        const derniere = () => pastille(window.Storage?.getPref?.('surlignage_couleur'));
        const reference = () => `${o.contexte().mangaTitle}, ${o.nomDe(o.contexte())}`;

        // ── Dessiner ──────────────────────────────────────────
        function dessiner() {
            dessinees = [];
            const zone = o.zone();
            if (zone && notes.length) {
                const citees = citationsDe(notes, o.contexte().chapterId);
                plagesCitees(zone, citees.map((c) => c.texte)).forEach((plages, i) => { if (plages.length) dessinees.push({ note: citees[i].note, plages }); });
            }
            if (!dispo()) return;
            const poser = (nom, liste) => {
                const plages = liste.flatMap((d) => d.plages);
                if (plages.length) CSS.highlights.set(nom, new window.Highlight(...plages)); else CSS.highlights.delete(nom);
            };
            for (const [c] of COULEURS) poser('inko-cite-' + c, dessinees.filter((d) => pastille(d.note.couleur) === c));
            poser('inko-cite-note', dessinees.filter((d) => lire(d.note.body).annotation));
        }
        async function charger() {
            if (!connecte()) return;
            try { notes = (await API.me.notes({ manga: o.contexte().mangaId, limit: 1000 })).notes || []; } catch (e) { return; }
            dessiner();
        }
        /** Montre un instant un passage qui n'est pas (ou pas encore) surligné. */
        function cibler(plages) {
            if (!dispo()) return;
            if (plages && plages.length) CSS.highlights.set('inko-cible', new window.Highlight(...plages));
            else CSS.highlights.delete('inko-cible');
        }

        // ── Enregistrer ───────────────────────────────────────
        const changees = () => { dessiner(); window.dispatchEvent(new CustomEvent('notes:change', { detail: { surlignages: true } })); };
        const erreur = (e) => window.MH.toastErreur(e);

        async function surligner(texte, couleur, annotation = '') {
            try {
                const envoi = Object.assign({}, o.contexte(), { body: ecrire(couper(texte), annotation), kind: 'citation', couleur });
                const r = await API.me.addNote(envoi);
                // Hors ligne, la note part plus tard : le passage se voit tout de suite.
                notes.unshift(r?.note || Object.assign(envoi, { id: null, createdAt: new Date().toISOString() }));
                window.Storage?.setPref?.('surlignage_couleur', couleur);
                window.getSelection()?.removeAllRanges();
                changees();
                dire(r && r.enAttente ? 'Surlignage gardé : il partira au retour du réseau' : 'Passage surligné');
                return true;
            } catch (e) { erreur(e); return false; }
        }
        async function modifier(note, champs) {
            const avant = { body: note.body, couleur: note.couleur };
            Object.assign(note, champs);
            dessiner();
            if (champs.couleur) window.Storage?.setPref?.('surlignage_couleur', champs.couleur);
            try { await API.me.updateNote(note.id, champs); changees(); return true; } catch (e) { Object.assign(note, avant); dessiner(); erreur(e); return false; }
        }
        async function effacer(note) {
            try {
                const r = await API.me.removeNote(note.id);
                notes = notes.filter((n) => n !== note);
                changees();
                window.MH.annuler('Passage effacé', { surAnnulation: async () => {
                    const ajout = await API.me.addNote(Object.assign({}, note, { id: undefined, image: r?.image }));
                    notes.unshift(ajout?.note || note);
                    changees();
                } });
                return true;
            } catch (e) { erreur(e); return false; }
        }
        async function copier(texte, message, annoncer = dire) {
            try { await navigator.clipboard.writeText(texte); annoncer(message); }
            catch (e) { dire('Copie refusée par le navigateur : Ctrl+C sur la sélection'); }
        }
        const citer = (texte) => copier(`« ${texte} »\n— ${reference()}`, 'Citation copiée');
        async function partager(texte) {
            if (navigator.share) {
                try { await navigator.share({ text: `« ${texte} »\n— ${reference()}` }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
            }
            citer(texte);
        }

        // ── La barre : sur une sélection, ou sur un passage déjà surligné ──
        function fermerBarre() { barre?.remove(); barre = null; annotant = false; cibler(null); }
        function poserBarre(rect, html, nom) {
            fermerBarre();
            barre = document.createElement('div');
            barre.id = 'novelSelBar';
            barre.className = 'novel-sel-bar';
            barre.setAttribute('role', 'toolbar');
            barre.setAttribute('aria-label', nom);
            barre.innerHTML = html;
            document.body.appendChild(barre);
            placer(rect);
            // `mousedown` empêché : un clic sur la barre ne doit pas défaire la sélection avant l'action.
            barre.addEventListener('mousedown', (e) => { if (!e.target.closest('textarea')) e.preventDefault(); });
            return barre;
        }
        function placer(rect) {
            const h = barre.offsetHeight, l = barre.offsetWidth;
            // Au téléphone : sous le pouce, en bas, loin du menu de sélection du
            // système. En haut seulement quand le passage lui-même est en bas.
            if (window.matchMedia('(max-width: 640px)').matches) { barre.classList.toggle('en-haut', rect.bottom > window.innerHeight - h - 24 && rect.top > h + 24); return; }
            const dessus = rect.top - h - 10;
            barre.style.top = Math.max(8, Math.min(window.innerHeight - h - 8, dessus < 64 ? rect.bottom + 10 : dessus)) + 'px';
            barre.style.left = Math.min(window.innerWidth - l - 8, Math.max(8, rect.left + rect.width / 2 - l / 2)) + 'px';
        }
        const boutonsCouleur = (choisie) => `<span class="sel-couleurs" role="group" aria-label="Surligner">${COULEURS.map(([k, nom]) =>
            `<button type="button" data-couleur="${k}" title="${nom}" aria-label="Surligner en ${nom.toLowerCase()}"${choisie ? ` aria-pressed="${k === choisie}"` : ''}></button>`).join('')}</span>`;
        const boutonsActions = (l) => l.map(([k, libelle]) => `<button type="button" data-sel="${k}">${esc(libelle)}</button>`).join('');

        /** La barre devient un petit formulaire ; `plages` reste montré dans le texte. Rend son champ. */
        function ecrireDans(b, plages) {
            annotant = true;
            cibler(plages);
            b.addEventListener('click', (e) => { if (e.target.closest('[data-annuler]')) fermerBarre(); });
            b.addEventListener('keydown', (e) => {
                e.stopPropagation();   // « s », « c », les flèches : du texte, pas des raccourcis
                if (e.key === 'Escape') fermerBarre();
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) b.querySelector('form').requestSubmit();
            });
            return b.querySelector('textarea');
        }

        /** Le champ d'annotation, à la place des boutons. `valider(annotation, couleur)`. */
        function annoter(rect, plages, extrait, avant, couleur, valider) {
            const b = poserBarre(rect, `<form class="sel-note">
                <p class="sel-extrait">${esc(extrait)}</p>
                <textarea class="champ" rows="3" maxlength="4000" aria-label="Annotation" placeholder="Ce que ce passage t’inspire…"></textarea>
                <span class="sel-note-bas">${boutonsCouleur(couleur)}<button type="button" data-annuler>Annuler</button><button type="submit">Enregistrer</button></span>
            </form>`, 'Annoter le passage');
            const champ = ecrireDans(b, plages);
            champ.value = avant;
            b.addEventListener('click', (e) => {
                const c = e.target.closest('[data-couleur]');
                if (c) { couleur = c.dataset.couleur; b.querySelectorAll('[data-couleur]').forEach((x) => x.setAttribute('aria-pressed', String(x === c))); }
            });
            b.querySelector('form').addEventListener('submit', async (e) => {
                e.preventDefault();
                if (await valider(champ.value.trim(), couleur)) fermerBarre();
            });
            placer(rect);
            champ.focus({ preventScroll: true });
        }

        /** Une fiche à côté d'un passage (LEC-17) ; un toucher ailleurs ou Échap la referme. */
        function fiche(plage, contenu, nom) {
            const rect = (plage || document.body).getBoundingClientRect();
            const b = poserBarre(rect, '', nom);
            b.setAttribute('role', 'dialog');
            b.classList.add('dico-bulle');
            b.dataset.passage = 'mot';
            b.tabIndex = -1;
            b.append(contenu);
            cibler(plage && [plage]);
            placer(rect);
            b.focus({ preventScroll: true });
            return { fermer: fermerBarre };
        }

        /** STA-10 : garder un mot avec sa phrase ; le sens s'écrit tout de suite ou plus tard. */
        async function enregistrerMot(mot, phrase, definition, ecrite = '') {
            const c = o.contexte();
            // En tête de phrase, la majuscule n'appartient pas au mot (sauf en allemand).
            const langue = ecrite || (o.zone()?.closest('[lang]:not([lang=""])')?.lang || 'fr').slice(0, 2).toLowerCase();
            const nom = langue !== 'de' && phrase.replace(/^[^\p{L}\p{N}]+/u, '').startsWith(mot) && mot.slice(1) === mot.slice(1).toLowerCase() ? mot[0].toLowerCase() + mot.slice(1) : mot;
            try {
                const r = await API.me.garderMot({ mot: nom, langue, phrase, definition, mangaId: c.mangaId, source: c.source, titre: c.mangaTitle, chapterId: c.chapterId, chapitre: c.chapterNum });
                window.getSelection()?.removeAllRanges();
                dire(r?.deja ? `« ${nom} » était déjà gardé` : `« ${nom} » gardé. Il reviendra demain dans Journal › Mots.`);
                return true;
            } catch (e) { erreur(e); return false; }
        }
        function garderMot(rect, plage, mot) {
            const phrase = phraseAutour(plage);
            const b = poserBarre(rect, `<form class="sel-note">
                <p class="sel-mot">${esc(mot)}</p>
                ${phrase && phrase !== mot ? `<p class="sel-extrait">${esc(phrase)}</p>` : ''}
                <textarea class="champ" rows="2" maxlength="2000" aria-label="Son sens" placeholder="Son sens, si tu veux"></textarea>
                <span class="sel-note-bas"><button type="button" data-annuler>Annuler</button><button type="submit">Garder</button></span>
            </form>`, 'Garder ce mot');
            const champ = ecrireDans(b, [plage]);
            // Un dictionnaire de l'appareil propose un sens, jamais par-dessus ce qu'on tape.
            o.sens?.(mot).then((s) => { if (s && !champ.value && champ.isConnected) champ.value = s.slice(0, 2000); }).catch(() => {});
            b.querySelector('form').addEventListener('submit', async (e) => {
                e.preventDefault();
                if (await enregistrerMot(mot, phrase, champ.value.trim())) fermerBarre();
            });
            placer(rect);
            champ.focus({ preventScroll: true });
        }

        function surSelection() {
            if (annotant) return;
            const sel = window.getSelection();
            const zone = o.zone();
            const texte = String(sel || '').replace(/\s+/g, ' ').trim();
            // La sélection doit être DANS le texte du chapitre : sélectionner le
            // titre de la page ou un bouton n'a rien d'une citation.
            if (!zone || !texte || (texte.length < 2 && !/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7a3]/.test(texte)) || !sel.rangeCount || !zone.contains(sel.anchorNode)) {
                if (barre && !barre.dataset.passage) fermerBarre();
                return;
            }
            const plage = sel.getRangeAt(0).cloneRange(), rect = plage.getBoundingClientRect();
            if (rect.bottom < 0 || rect.top > window.innerHeight) return;   // la sélection est hors de l'écran
            const long = texte.length >= CITATION_MIN && connecte();
            const suppl = (o.actions?.(texte) || []).filter(Boolean), mot = connecte() && motDe(texte);
            const devant = [
                mot && ['garder', 'Garder ce mot', () => garderMot(rect, plage, mot)],
                long && ['annoter', 'Annoter', () => annoter(rect, [plage], couper(texte), '', derniere(), (note, c) => surligner(texte, c, note))],
                texte.length >= CITATION_MIN && ['citer', 'Copier', () => citer(couper(texte))],
                ...suppl.filter(([k]) => PRES.includes(k)),
            ].filter(Boolean);
            const derriere = [
                texte.length >= CITATION_MIN && ['partager', 'Partager', () => partager(couper(texte))],
                ...suppl.filter(([k]) => !PRES.includes(k)),
            ].filter(Boolean);
            const b = poserBarre(rect, `${long ? boutonsCouleur() : ''}${boutonsActions(devant)}
                ${derriere.length ? `<button type="button" class="sel-plus" aria-label="Autres actions" aria-expanded="false">${icone('plus')}</button><span class="sel-suite" hidden>${boutonsActions(derriere)}</span>` : ''}`,
            'Actions sur le passage sélectionné');
            b.addEventListener('click', (e) => {
                const plus = e.target.closest('.sel-plus');
                if (plus) {
                    const suite = b.querySelector('.sel-suite');
                    suite.hidden = !suite.hidden;
                    plus.setAttribute('aria-expanded', String(!suite.hidden));
                    placer(rect);
                    return;
                }
                const c = e.target.closest('[data-couleur]');
                if (c) { fermerBarre(); surligner(texte, c.dataset.couleur); return; }
                const a = [...devant, ...derriere].find(([k]) => k === e.target.closest('[data-sel]')?.dataset.sel);
                if (!a) return;
                fermerBarre();
                a[2]();
            });
        }

        function surPassage({ note, plages }, rect) {
            const { extrait, annotation } = lire(note.body);
            const b = poserBarre(rect, `${annotation ? `<p class="sel-annotation">${esc(annotation)}</p>` : ''}${boutonsCouleur(pastille(note.couleur))}
                ${boutonsActions([['annoter', annotation ? 'Modifier la note' : 'Annoter'], ['citer', 'Copier'], ['effacer', 'Effacer']])}`, 'Passage surligné');
            b.dataset.passage = String(note.id);
            b.addEventListener('click', (e) => {
                const c = e.target.closest('[data-couleur]')?.dataset.couleur;
                if (c) { fermerBarre(); if (c !== note.couleur) modifier(note, { couleur: c }); return; }
                const k = e.target.closest('[data-sel]')?.dataset.sel;
                if (k === 'annoter') annoter(rect, plages, extrait, annotation, pastille(note.couleur), (texte, couleur) => modifier(note, { body: ecrire(extrait, texte), couleur }));
                else if (k === 'citer') { fermerBarre(); citer(extrait); }
                else if (k === 'effacer') { fermerBarre(); effacer(note); }
            });
        }
        /** Le passage surligné sous ce point, s'il y en a un. */
        function sousLePoint(x, y) {
            for (const d of dessinees) for (const p of d.plages) for (const r of p.getClientRects()) {
                if (x >= r.left && x <= r.right && y >= r.top - 2 && y <= r.bottom + 2) return { d, r };
            }
            return null;
        }

        let attente = 0;
        // `selectionchange` plutôt que `mouseup` : couvre aussi la sélection au
        // clavier (Maj+flèches) et au toucher, où `mouseup` n'existe pas.
        document.addEventListener('selectionchange', () => { clearTimeout(attente); attente = window.setTimeout(surSelection, 180); });
        // Le défilement écarte la barre ; elle revient à l'arrêt si la sélection tient toujours.
        window.addEventListener('scroll', () => {
            if (annotant) return;
            if (barre) fermerBarre();
            clearTimeout(attente);
            if (window.getSelection()?.isCollapsed === false) attente = window.setTimeout(surSelection, 180);
        }, { passive: true });
        document.addEventListener('click', (e) => {
            const el = /** @type {HTMLElement} */ (e.target);
            if (el.closest?.('.novel-sel-bar')) return;
            const zone = o.zone();
            if (zone?.contains(el) && !el.closest('a, button, input, select') && window.getSelection()?.isCollapsed !== false) {
                const t = sousLePoint(e.clientX, e.clientY);
                // Le toucher tourne la page ou range les barres : pas quand il vise un passage.
                if (t) { e.preventDefault(); e.stopPropagation(); surPassage(t.d, t.r); return; }
            }
            if (barre?.dataset.passage) fermerBarre();
        }, true);
        // Une feuille ouverte depuis la barre passe d'abord : Échap la ferme, elle.
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && barre) { if (!document.querySelector('.mh-feuille')) e.stopPropagation(); fermerBarre(); } }, true);

        // ── Retrouver ─────────────────────────────────────────
        /** Va au passage `id` : dans ce chapitre, ou dans le sien. */
        function montrer(id) {
            const note = notes.find((n) => String(n.id) === String(id));
            if (!note) return false;
            if (String(note.chapterId) !== String(o.contexte().chapterId)) { o.ouvrir(note); return true; }
            const d = dessinees.find((x) => x.note === note);
            if (!d) { dire('Ce passage n’est plus dans le texte de ce chapitre'); return false; }
            if (o.defiler) o.defiler(d.plages[0]);
            else window.scrollTo({ top: window.scrollY + d.plages[0].getBoundingClientRect().top - window.innerHeight * 0.3, behavior: 'instant' });
            cibler(d.plages);
            setTimeout(() => { if (!annotant) cibler(null); }, 1600);
            return true;
        }

        /** Tous les passages du livre, à côté du texte (en bas au téléphone). */
        async function ouvrirListe() {
            document.getElementById('passages')?.remove();
            const d = document.createElement('dialog');
            d.id = 'passages';
            d.className = 'passages';
            d.setAttribute('aria-labelledby', 'passagesTitre');
            d.innerHTML = '<div class="passages-tete"></div><div class="passages-filtres sel-couleurs" role="group" aria-label="Filtrer par couleur"></div><div class="passages-liste"></div>';
            let filtre = '';
            const peindre = () => {
                const tous = ranger(notes);
                const vus = tous.filter((n) => !filtre || pastille(n.couleur) === filtre);
                const presentes = COULEURS.filter(([k]) => tous.some((n) => pastille(n.couleur) === k));
                let chapitre = null;
                const tete = `<h2 id="passagesTitre">Passages</h2><span role="status">${tous.length || ''}</span>
                    ${tous.length ? `<button type="button" data-copier aria-label="Copier tous les passages" title="Copier">${icone('copier')}</button><button type="button" data-exporter aria-label="Exporter en Markdown" title="Exporter en Markdown">${icone('sortir')}</button>` : ''}
                    <button type="button" data-fermer aria-label="Fermer">${icone('croix')}</button>`;
                const filtres = presentes.map(([k, nom]) => `<button type="button" data-filtre="${k}" data-couleur="${k}" aria-pressed="${filtre === k}" aria-label="${nom}" title="${nom}"></button>`).join('');
                const liste = vus.map((n) => {
                    const { extrait, annotation } = lire(n.body), nom = o.nomDe(n);
                    const titre = nom !== chapitre ? `<h3>${esc(nom)}</h3>` : '';
                    chapitre = nom;
                    return `${titre}<button type="button" class="passage" data-id="${esc(n.id)}" data-couleur="${pastille(n.couleur)}"><span>${esc(extrait)}</span>${annotation ? `<small>${esc(annotation)}</small>` : ''}</button>`;
                }).join('') || '<p class="passages-vide">Sélectionne quelques mots dans le texte, puis choisis une couleur. Le passage se retrouvera ici.</p>';
                d.querySelector('.passages-tete').innerHTML = tete;
                d.querySelector('.passages-filtres').innerHTML = presentes.length > 1 ? filtres : '';
                d.querySelector('.passages-liste').innerHTML = liste;
            };
            peindre();
            document.body.appendChild(d);
            d.showModal();
            const fermer = window.MH?.surcouche ? window.MH.surcouche(() => d.remove()) : () => d.remove();
            d.addEventListener('cancel', (e) => { e.preventDefault(); fermer(); });
            d.addEventListener('click', (e) => {
                const el = /** @type {HTMLElement} */ (e.target);
                if (el === d || el.closest('[data-fermer]')) { fermer(); return; }
                const f = /** @type {HTMLElement|null} */ (el.closest('[data-filtre]'));
                if (f) { filtre = filtre === f.dataset.filtre ? '' : f.dataset.filtre; peindre(); d.querySelector(`[data-filtre="${f.dataset.filtre}"]`)?.focus(); return; }
                const texte = () => enMarkdown(o.contexte().mangaTitle, notes, o.nomDe);
                if (el.closest('[data-copier]')) copier(texte(), 'Copiés', (m) => { d.querySelector('[role="status"]').textContent = m; });
                else if (el.closest('[data-exporter]')) {
                    const a = document.createElement('a');
                    a.href = URL.createObjectURL(new Blob([texte()], { type: 'text/markdown;charset=utf-8' }));
                    a.download = `${o.contexte().mangaTitle.replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'passages'}.md`;
                    a.click();
                    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
                } else {
                    const p = /** @type {HTMLElement|null} */ (el.closest('.passage'));
                    if (p) { fermer(); setTimeout(() => montrer(p.dataset.id), 60); }
                }
            });
            if (connecte()) { await charger(); if (d.isConnected) peindre(); }
        }

        // Une note ajoutée, modifiée ou retirée ailleurs (panneau de notes) : on relit.
        window.addEventListener('notes:change', (e) => { if (!(/** @type {CustomEvent} */ (e).detail?.surlignages)) charger(); });
        const garder = (mot, plage, sens, langue) => enregistrerMot(mot, plage ? phraseAutour(plage) : '', sens, langue);
        return { dessiner, charger, montrer, ouvrirListe, garder, fiche, fermer: fermerBarre, touche: (x, y) => !!sousLePoint(x, y) };
    }

    window.MHSurlignages = { creer, plier, lire, citationsDe, plagesCitees, enMarkdown, phraseAutour, motDe, CITATION_MIN };
})();
