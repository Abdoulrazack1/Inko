// ============================================================
// bac-a-sable.js — exécute un script personnel, à l'écart de l'application (ROM-12)
// ------------------------------------------------------------
// Cette page n'a pas d'origine (cadre `sandbox`) et sa politique lui interdit
// tout réseau. Le script tourne dans un fil à part : une boucle sans fin se
// coupe au bout du délai, sans figer la lecture.
// ============================================================
(function () {
    'use strict';
    // Le texte du fil : la seule ligne qui exécute le code reçu.
    const FIL = `onmessage = (e) => {
        const { code, paragraphes, infos } = e.data;
        try {
            const r = new Function('paragraphes', 'infos', code + '\\n;if (typeof chapitre !== "function") throw new Error("SANS_FONCTION"); return chapitre(paragraphes, infos);')(paragraphes, infos);
            if (r == null) throw new Error('SANS_RETOUR');
            postMessage({ sortie: (Array.isArray(r) ? r : [r]).map(String) });
        } catch (x) { postMessage({ erreur: String((x && x.message) || x).slice(0, 300) }); }
    };`;

    window.addEventListener('message', (e) => {
        if (e.source !== window.parent || !e.data || typeof e.data.code !== 'string') return;
        const { id, code, paragraphes, infos, delai } = e.data;
        const adresse = URL.createObjectURL(new Blob([FIL], { type: 'text/javascript' }));
        const fil = new window.Worker(adresse);
        const rendre = (r) => {
            clearTimeout(minuterie);
            fil.terminate();
            URL.revokeObjectURL(adresse);
            window.parent.postMessage({ id, ...r }, '*');   // sans origine, on ne peut nommer personne : rien de privé n'y passe
        };
        const minuterie = setTimeout(() => rendre({ erreur: 'TROP_LONG' }), delai);
        fil.onmessage = (m) => rendre(m.data);
        fil.onerror = (x) => { x.preventDefault(); rendre({ erreur: String(x.message || 'ERREUR').slice(0, 300) }); };
        fil.postMessage({ code, paragraphes, infos });
    });
    window.parent.postMessage({ pret: true }, '*');
})();
