// rapport.js — le relevé des contrôles mis en Markdown
'use strict';

/** Un libellé ne doit pas casser le tableau. */
const cellule = (t) => t.replace(/[\\|]/g, '\\/** @returns {{ texte');

/** @returns {{ texte: string, communs: number }} */
function composer(parMode) {
    const L = [];
    const jour = new Date().toISOString().slice(0, 10);
    L.push('# Audit fonctionnel — chaque contrôle, dans les deux modes');
    L.push('');
    L.push(`Relevé du ${jour}. Chaque bouton, lien et bascule a été **actionné**,`);
    L.push('et l’état de la page comparé avant/après.');
    L.push('');
    L.push('| Verdict | Sens |');
    L.push('|---|---|');
    L.push('| `NAVIGUE` | l’URL a changé — le contrôle fonctionne |');
    L.push('| `AGIT` | le DOM a changé — panneau ouvert, liste filtrée, bascule |');
    L.push('| `OUVRE UN ONGLET` | `target="_blank"` : la page courante ne bouge pas, c’est normal |');
    L.push('| `AGIT (focus déplacé)` | le focus a changé de cible — un lien d’évitement, une ancre |');
    L.push('| `AGIT (défilement)` | la page a défilé |');
    L.push('| `MÊME PAGE` | lien vers la page courante : il ne peut rien changer, et c’est normal |');
    L.push('| `RECHARGE LA PAGE` | la page est repartie du serveur — identique à l’œil, mais le contrôle a agi |');
    L.push('| `INERTE` | **rien n’a bougé** — à examiner |');
    L.push('| `RECOUVERT` | un autre élément est posé dessus, même au centre de l’écran : **inatteignable** au doigt |');
    L.push('| `ÉVITÉ` | libellé destructif : non actionné, par précaution |');
    L.push('| `DÉJÀ ACTIF` | il pose un état qu’il a déjà : le reclic ne peut rien changer, la mesure ne conclut pas |');
    L.push('');
    for (const m of parMode) L.push(`- **${m.mode}** — \`${m.base}\``);
    L.push('');

    // ── Ce qui ne s'explique par aucun contexte ──────────────
    //
    // La seule liste sur laquelle agir sans rien reverifier : un controle
    // inerte AVEC hub et AVEC compte comme sans.
    const cle = (page, c) => page + '|' + c.tag + '|' + c.libelle;
    const inertesDe = (m) => {
        const set = new Map();
        for (const r of m.resultats) {
            for (const c of r.controles || []) {
                if (c.verdict === 'INERTE') set.set(cle(r.slug, c), { page: r.slug, ...c });
            }
        }
        return set;
    };
    const parModeInertes = parMode.map(inertesDe);
    let communs = [];
    if (parModeInertes.length > 1) {
        const [a, ...reste] = parModeInertes;
        communs = [...a.entries()].filter(([k]) => reste.every((m) => m.has(k))).map(([, v]) => v);
    } else if (parModeInertes.length === 1) {
        communs = [...parModeInertes[0].values()];
    }

    // ── Les controles qu'on ne peut pas nommer ──────────────
    const anonymes = new Map();
    for (const m of parMode) {
        for (const r of m.resultats) {
            for (const c of r.controles || []) {
                if (c.sansNom) anonymes.set(r.slug + '|' + c.tag + '|' + c.libelle, { page: r.slug, ...c });
            }
        }
    }
    L.push('## Sans nom accessible — un lecteur d’écran annonce le pictogramme');
    L.push('');
    L.push('Ni texte, ni `aria-label`, ni `title` : le contrôle est atteignable au');
    L.push('clavier et reste indéchiffrable sans le voir.');
    L.push('');
    if (!anonymes.size) L.push('_Aucun._');
    else {
        L.push('| Page | Ce qui est annoncé | Élément |');
        L.push('|---|---|---|');
        for (const c of anonymes.values()) {
            L.push(`| \`${c.page}\` | \`${cellule(c.libelle)}\` | \`${c.tag}\` |`);
        }
    }
    L.push('');

    L.push('## À corriger — inerte dans TOUS les modes audités');
    L.push('');
    if (parModeInertes.length < 2) {
        L.push('> ⚠ Un seul mode audité : cette liste vaut « inerte SANS hub ni compte ».');
        L.push('> Démarre le hub et relance pour distinguer un vrai défaut d’une dépendance au serveur.');
        L.push('');
    }
    if (!communs.length) { L.push('_Aucun._'); }
    else {
        L.push(`**${communs.length} contrôle(s)** ne réagissent ni en autonome, ni via le hub.`);
        L.push('');
        L.push('| Page | Contrôle | Élément |');
        L.push('|---|---|---|');
        for (const c of communs) L.push(`| \`${c.page}\` | ${cellule(c.libelle)} | \`${c.tag}\` |`);
    }
    L.push('');

    // ── Ce qui depend du hub ou du compte ────────────────────
    if (parModeInertes.length > 1) {
        const seulAutonome = [...parModeInertes[0].entries()]
            .filter(([k]) => !parModeInertes[1].has(k)).map(([, v]) => v);
        L.push('## Dépend du hub ou d’un compte — inerte en autonome seulement');
        L.push('');
        L.push('Ces contrôles fonctionnent une fois le serveur joignable. Le défaut, s’il y');
        L.push('en a un, n’est pas dans le bouton : c’est que **rien ne dit à l’utilisateur**');
        L.push('pourquoi il ne se passe rien.');
        L.push('');
        if (!seulAutonome.length) { L.push('_Aucun._'); }
        else {
            L.push('| Page | Contrôle | Élément |');
            L.push('|---|---|---|');
            for (const c of seulAutonome) L.push(`| \`${c.page}\` | ${cellule(c.libelle)} | \`${c.tag}\` |`);
        }
        L.push('');
    }

    for (const m of parMode) {
        L.push('---');
        L.push('');
        L.push(`# Mode « ${m.mode} » — \`${m.base}\``);
        L.push('');
        L.push('| Page | Contrôles | Naviguent | Agissent | Onglet | **Inertes** | Erreurs JS | Actif 404 | API 404 | 404 tiers |');
        L.push('|---|---|---|---|---|---|---|---|---|---|');
        let totalInertes = 0;
        let totalSautees = 0;
        for (const r of m.resultats) {
            if (r.erreurNav) {
                totalSautees++;
                L.push(`| ${r.slug} | — | — | — | — | — | **non auditée : ${r.erreurNav}** | — | — | — |`);
                continue;
            }
            const n = (f) => r.controles.filter((c) => c.verdict.startsWith(f)).length;
            totalInertes += n('INERTE');
            L.push(`| ${r.slug} | ${r.controles.length} | ${n('NAVIGUE')} | ${n('AGIT')} | ${n('OUVRE')} `
                + `| **${n('INERTE')}** | ${(r.erreurs || []).length} | ${(r.absents || []).length} `
                + `| ${r.api404Total || 0} | ${r.tiersTotal || 0} |`);
        }
        if (totalSautees) {
            L.push('');
            L.push(`> ⚠ **${totalSautees} page(s) n’ont pas été auditées** dans ce mode : leurs`);
            L.push('> contrôles ne sont ni confirmés ni infirmés. Les compter comme « rien à');
            L.push('> signaler » serait la pire lecture possible de ce tableau.');
        }
        L.push('');
        L.push(`**${totalInertes} contrôles inertes** dans ce mode.`);
        L.push('');

        for (const r of m.resultats) {
            L.push('');
            L.push(`## \`${r.slug}.html\``);
            L.push('');
            if (r.url) { L.push(`URL auditée : \`${r.url}\``); L.push(''); }
            if (r.erreurNav) { L.push(`**Page non chargée** : ${r.erreurNav}`); continue; }
            const cx = r.contexte;
            if (cx) {
                const etat = [];
                if (cx.connecte === true) etat.push('**connecté**');
                else if (cx.connecte === false) etat.push('**non connecté**');
                if (cx.autonome) etat.push('mode autonome (aucun hub)');
                if (etat.length) L.push(`> État : ${etat.join(' · ')}`);
                if (cx.garde) L.push(`> La page affiche : « ${cx.garde} »`);
                if (etat.length || cx.garde) {
                    L.push('> Les verdicts qui suivent se lisent dans CET état.');
                    L.push('');
                }
            }
            if (r.absents && r.absents.length) {
                L.push('**Ressources du paquet absentes (404) — toujours un défaut :**');
                L.push('');
                for (const a of r.absents) L.push(`- \`${a}\``);
                L.push('');
            }
            if (r.api404Total) {
                L.push(`**${r.api404Total} réponse(s) 404 de l’API** — souvent la bonne réponse `
                    + '(« ce compte n’existe pas ») ; à lire avec ce que la page affiche alors :');
                L.push('');
                for (const a of r.api404) L.push(`- \`${a}\``);
                if (r.api404Total > r.api404.length) L.push(`- … et ${r.api404Total - r.api404.length} autre(s)`);
                L.push('');
            }
            if (r.tiersTotal) {
                L.push(`**${r.tiersTotal} réponse(s) 404 de sites tiers** — souvent normal `
                    + '(une extension pagine jusqu’au 404 pour savoir qu’elle a fini) :');
                L.push('');
                for (const a of r.tiers) L.push(`- \`${a}\``);
                if (r.tiersTotal > r.tiers.length) L.push(`- … et ${r.tiersTotal - r.tiers.length} autre(s)`);
                L.push('');
            }
            if (r.erreurs && r.erreurs.length) {
                L.push('**Exceptions JavaScript pendant le parcours :**');
                L.push('');
                for (const e of r.erreurs) L.push(`- \`${e}\``);
                L.push('');
            }
            if (!r.controles.length) { L.push('Aucun contrôle visible.'); continue; }
            L.push('| Contrôle | Élément | Verdict |');
            L.push('|---|---|---|');
            for (const c of r.controles) {
                const v = c.verdict === 'INERTE' ? '**INERTE**' : c.verdict;
                L.push(`| ${cellule(c.libelle)} | \`${c.tag}\` | ${v} |`);
            }
            L.push('');
        }
    }

    return { texte: L.join('\n') + '\n', communs: communs.length };
}

module.exports = { composer };
