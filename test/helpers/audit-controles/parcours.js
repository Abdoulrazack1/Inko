// parcours.js — ouvrir chaque page, actionner chaque contrôle, noter l'effet
'use strict';

const { DESTRUCTIF, SIGNATURE, LISTER, CONTEXTE, DEGAGER } = require('./page.js');
const { sansClic, conclure, origine404 } = require('./verdict.js');

const LARGEUR = 375, HAUTEUR = 812;
const lister = (page) => page.evaluate(LISTER, { DESTRUCTIF_SRC: DESTRUCTIF.source });
const uniques = (t) => [...new Set(t)];

async function ouvrirNavigateur(browser) {
    const ctx = await browser.newContext({
        viewport: { width: LARGEUR, height: HAUTEUR },
        isMobile: true, hasTouch: true,
        userAgent: 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36',
    });
    const page = await ctx.newPage();
    // Tout ce qui pose un CALQUE au premier lancement est neutralisé ici,
    // sinon l'audit n'audite que le calque : la visite guidée oubliée avait
    // rendu 33 contrôles de l'accueil « INERTE », tous à tort.
    await page.addInitScript(() => {
        try {
            localStorage.setItem('mh_eula_v2', JSON.stringify({ acceptedAt: Date.now(), version: 1 }));
            localStorage.setItem('inko_autonome_vu', '1');
            localStorage.setItem('inko_tour_done', '1');
            localStorage.setItem('inko_consent', '1');
            // Le bouton « EN » changerait tous les libellés, donc tous les repères.
            localStorage.setItem('inko_lang', 'fr');
        } catch (e) { /* stockage refusé */ }
    });
    // Une boîte native bloquerait le parcours indéfiniment.
    page.on('dialog', (d) => d.dismiss().catch(() => {}));
    return { ctx, page };
}

/**
 * Une série populaire et un de ses chapitres, demandés à l'application
 * elle-même. Sans eux, la fiche et les lecteurs s'auditent sur leur écran
 * « introuvable » : un rapport qui décrit un message d'erreur.
 */
async function donneesReelles(page, base) {
    try {
        await page.goto(base + '/catalogue.html', { waitUntil: 'domcontentloaded', timeout: 20000 });
        await page.waitForTimeout(2500);
        return await page.evaluate(async () => {
            const out = { manga: null, source: null, chapitre: null };
            try {
                const pg = await window.API.mangas.popular({ limit: 1 });
                const m = (pg && pg.results && pg.results[0]) || null;
                if (!m) return out;
                out.manga = m.id; out.source = m.source || window.API.sources.current;
                const ch = await window.API.mangas.chapters(m.id);
                const liste = Array.isArray(ch) ? ch : (ch && ch.results) || [];
                if (liste[0]) out.chapitre = liste[0].id;
            } catch (e) { out.erreur = String(e && e.message).slice(0, 90); }
            return out;
        });
    } catch (e) {
        return { manga: null, source: null, chapitre: null, erreur: String(e.message).slice(0, 90) };
    }
}

/** L'adresse à auditer pour une page, avec ce qu'il lui faut. */
function adresseDe(P, reel) {
    const q = new URLSearchParams();
    if (P.besoin === 'serie' && reel.manga) q.set('id', reel.manga);
    if (P.besoin === 'chapitre' && reel.manga) {
        q.set('manga', reel.manga);
        if (reel.chapitre) q.set('chapter', reel.chapitre);
    }
    if (q.size && reel.source) q.set('source', reel.source);
    const qs = q.toString();
    return '/' + P.slug + '.html' + (qs ? '?' + qs : (P.requete || ''));
}

/** Relève exceptions et 404 pendant qu'on est sur la page. */
function ecouter(page, base) {
    const releve = { erreurs: [], interne: [], api: [], tiers: [] };
    const surErreur = (e) => releve.erreurs.push(String(e.message || e).slice(0, 140));
    const surReponse = (r) => {
        if (r.status() !== 404) return;
        const { genre, chemin } = origine404(r.url(), base);
        releve[genre].push(chemin);
    };
    page.on('pageerror', surErreur);
    page.on('response', surReponse);
    return { releve, arreter: () => { page.off('pageerror', surErreur); page.off('response', surReponse); } };
}

/** Repartir d'une page neuve : aucun panneau ouvert, repères reposés. */
async function remettreANeuf(page, adresse) {
    await page.goto(adresse, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(1600);
    await lister(page);
}

/** Actionne UN contrôle et rend son verdict. */
async function actionner(page, c, { base, adresse }) {
    const cible = page.locator(`[data-audit="${c.ref}"]`).first();
    // Absent ou recouvert : c'est peut-être la trace du contrôle PRÉCÉDENT
    // (l'aide clavier restée ouverte recouvrait les vingt suivants, et le clic
    // tombait dedans). On ne conclut que sur une page neuve.
    const gene = async () => ((await cible.count()) ? cible.evaluate(DEGAGER) : 'absent');
    if (await gene()) await remettreANeuf(page, adresse);
    const dessus = await gene();
    if (dessus) return dessus === 'absent' ? 'DISPARU' : 'RECOUVERT par ' + dessus;

    const avant = await page.evaluate(SIGNATURE);
    await page.evaluate(() => { window.__auditSentinelle = 1; });
    await cible.click({ timeout: 2500, force: true, noWaitAfter: true });
    await page.waitForTimeout(700);
    const rechargee = await page.evaluate(() => typeof window.__auditSentinelle === 'undefined').catch(() => false);
    let verdict = conclure(avant, await page.evaluate(SIGNATURE), { rechargee, base });
    // Un second regard avant de conclure à l'inertie : `noWaitAfter` n'attend
    // aucune navigation, et le même lien ressortait NAVIGUE ou INERTE au gré
    // du réseau. Seuls les candidats à l'inertie paient ce délai.
    if (verdict === 'INERTE') {
        await page.waitForTimeout(1100);
        verdict = conclure(avant, await page.evaluate(SIGNATURE), { base });
    }

    // Remettre la page en état pour le contrôle suivant.
    if (verdict.startsWith('NAVIGUE')) {
        await remettreANeuf(page, adresse);
    } else if (verdict === 'AGIT (panneau)') {
        await page.keyboard.press('Escape').catch(() => {});
        await page.waitForTimeout(300);
    }
    return verdict;
}

async function auditerPage(page, P, { base, reel }) {
    const { slug } = P;
    const url = adresseDe(P, reel);
    const { releve, arreter } = ecouter(page, base);
    try {
        let controles, contexte;
        try {
            // 45 s : via le hub, la fiche interroge la source AVANT de rendre
            // la page, et le site en face ralentit sous cet audit même.
            await page.goto(base + url, { waitUntil: 'domcontentloaded', timeout: 45000 });
            await page.waitForTimeout(2200);
            contexte = await page.evaluate(CONTEXTE);
            controles = await lister(page);
        } catch (e) {
            return { slug, erreurNav: e.message.split('\n')[0].slice(0, 120), controles: [] };
        }
        const verdicts = [];
        for (const c of controles) {
            const verdict = sansClic(c) || await actionner(page, c, { base, adresse: base + url })
                .catch((e) => 'ERREUR : ' + String(e.message).split('\n')[0].slice(0, 60));
            verdicts.push({ ...c, verdict });
        }
        const api = uniques(releve.api), tiers = uniques(releve.tiers);
        return {
            slug, contexte, url, controles: verdicts,
            erreurs: uniques(releve.erreurs).slice(0, 4),
            absents: uniques(releve.interne).slice(0, 10),
            api404: api.slice(0, 6), api404Total: api.length,
            tiers: tiers.slice(0, 6), tiersTotal: tiers.length,
        };
    } finally { arreter(); }
}

/** Une ligne de journal par page : une page sautée doit se VOIR. */
function resumer(r) {
    const nom = '  ' + r.slug.padEnd(18);
    if (r.erreurNav) return `${nom} ⚠ page non auditée — ${r.erreurNav}`;
    const inertes = r.controles.filter((v) => v.verdict === 'INERTE').length;
    return [`${nom} ${r.controles.length} contrôles`, `${inertes} inertes`,
        r.erreurs.length && `${r.erreurs.length} erreur(s) JS`,
        r.absents.length && `${r.absents.length} ACTIF 404`,
        r.api404Total && `${r.api404Total} api 404`,
        r.tiersTotal && `${r.tiersTotal} 404 tiers`].filter(Boolean).join(' · ');
}

async function auditerMode(browser, base, pages) {
    const { ctx, page } = await ouvrirNavigateur(browser);
    try {
        const reel = await donneesReelles(page, base);
        console.log(`  donnees reelles : manga=${reel.manga || '-'} chapitre=${reel.chapitre || '-'}`
            + (reel.erreur ? ` (${reel.erreur})` : ''));
        const resultats = [];
        for (const P of pages) {
            const r = await auditerPage(page, P, { base, reel });
            resultats.push(r);
            console.log(resumer(r));
        }
        return resultats;
    } finally { await ctx.close(); }
}

module.exports = { auditerMode, adresseDe, resumer };
