// page.js — ce qu'on lit de la page regardée : son adresse et le titre de l'œuvre.
//
// Le même code sert à l'extension (injecté au clic, sur cet onglet seulement)
// et au favori des Paramètres. Rien n'est envoyé : le résultat part dans
// l'adresse d'Inko qu'on ouvre. La DERNIÈRE expression est le résultat.
(() => {
    const net = (t) => String(t || '').replace(/\s+/g, ' ').trim();
    const cle = (t) => net(t).toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '');
    const meta = (n) => net(document.querySelector(`meta[property="${n}"], meta[name="${n}"]`)?.content);

    // Les données structurées disent le titre sans habillage, quand il y en a.
    const OEUVRES = /^(Book|BookSeries|ComicSeries|ComicStory|ComicIssue|CreativeWorkSeries|Periodical)$/;
    const structure = () => {
        for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
            let d;
            try { d = JSON.parse(s.textContent); } catch (e) { continue; }
            const file = Array.isArray(d) ? [...d] : [d];
            for (let i = 0; i < file.length && i < 200; i++) {
                const o = file[i];
                if (!o || typeof o !== 'object') continue;
                if ([].concat(o['@type'] || []).some((t) => OEUVRES.test(t)) && typeof o.name === 'string') return net(o.name);
                if (Array.isArray(o['@graph'])) file.push(...o['@graph']);
                if (o.mainEntity) file.push(o.mainEntity);
            }
        }
        return '';
    };

    const site = cle(meta('og:site_name'));
    const hote = cle(location.hostname.replace(/^www\./, '').split('.').slice(-2)[0]);
    const HABILLAGE = /^(?:(?:read|lire|scans?|manga|manhwa|manhua|webtoon|comics?|bd|livres?|books?|(?:light |web )?novels?|romans?|online|en ligne|free|gratuit|officiel|official|vf|fr|english|fran[cç]ais|chapters?|chapitres?|accueil|home|and|et|&|\/)[ ,]*)+$/i;
    const estLeSite = (m) => { const c = cle(m); return !!c && ((site && c.includes(site)) || (hote.length > 3 && c.includes(hote))); };

    function nettoyer(titre) {
        const morceaux = net(titre).slice(0, 300).split(/ [|·•–—-] | ?\| ?/).map(net).filter(Boolean);
        const garde = morceaux.filter((m) => !estLeSite(m) && !HABILLAGE.test(m));
        let t = garde[0] || (morceaux.length > 1 ? '' : net(titre));
        for (let avant = ''; avant !== t;) {
            avant = t;
            t = net(t.replace(/ ?[,:–—-]? ?\b(?:chapitre|chapter|chap|ch|episode|épisode|volume|vol|tome|t)[. ]{0,2}#?\d+(?:[.,]\d+)?(?: ?:.*)?$/i, '')
                .replace(/ ?\([^()]*\)$/, '').replace(/^(?:read|lire|scans?) /i, '')
                .replace(/ (?:manga|manhwa|webtoon|scans?)(?: (?:online|vf|fr|en ligne))*$/i, '')) || avant;
        }
        return t;
    }

    const titre = [structure(), meta('og:title'), document.querySelector('h1')?.textContent, document.title]
        .map(nettoyer).find((t) => t && !estLeSite(t)) || '';
    const canonique = document.querySelector('link[rel="canonical"]')?.href;
    // Une adresse « canonique » d'un autre site, ou l'accueil du site, ne désigne pas la page.
    const memePage = (() => { try { const u = new URL(canonique); return u.host === location.host && u.pathname !== '/'; } catch (e) { return false; } })();
    return { url: memePage ? canonique : location.href, titre: titre.slice(0, 150) };
})();
