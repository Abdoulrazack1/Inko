// @ts-check
// ============================================================
// test/e2e/fumee-controles.spec.js — test de fumée des contrôles (TST-05)
// ------------------------------------------------------------
// La sonde `boutons` et `audit-controles.spec.js` cliquent tout, mais
// RAPPORTENT : un humain lit, tranche, et rien n'empêche une régression de
// passer entre deux lectures. Ce test-ci est une PORTE. Il échoue sur les
// deux défauts qui ne demandent aucun jugement :
//
//   · une EXCEPTION levée par un clic (ou au chargement) — le bouton qui
//     « ne fait rien » parce que son gestionnaire a planté ;
//   · un contrôle RECOUVERT — au point où l'on clique, c'est un autre
//     élément qui reçoit le clic (voile, couche oubliée, z-index).
//
// « Inerte » n'en fait pas partie : un bouton peut légitimement ne rien
// faire dans un état donné, c'est le rapport d'audit-controles qui le dit.
//
// Ce qu'il ne fait PAS : écrire. Toute requête d'écriture vers l'API reçoit
// une réponse factice, et rien de ce dont le libellé annonce une perte n'est
// actionné. Les routes qui interrogent les sources tierces sont coupées
// (503) : la porte ne dépend pas d'un site distant, et les pages doivent de
// toute façon tenir une source en panne sans lever d'exception.
//
// Tolérances : test/e2e/fumee-tolerances.json, versionné. Une entrée y entre
// avec sa raison ; il est vide aujourd’hui.
// ============================================================
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { passerPremierLancement, toutesRubriques } = require('../helpers/e2e');

const RACINE = path.join(__dirname, '..', '..');
const TOLERANCES = JSON.parse(fs.readFileSync(path.join(__dirname, 'fumee-tolerances.json'), 'utf8'));
const PAGES = fs.readdirSync(path.join(RACINE, 'web'))
    .filter(f => f.endsWith('.html') && !['404.html', 'offline.html', 'index.html', 'anilist.html'].includes(f))
    .sort();
const MAX_PAR_PAGE = Number(process.env.FUMEE_MAX || 24);
const PERTE = /(supprim|effac|vider|réinitialis|reinitialis|révoqu|revoqu|déconnex|deconnex|se déconnecter|désinstall|desinstall|quitter|installer la mise|mettre à jour l.app|retirer|oublier)/i;
const SELECTEUR = 'button, [role=button], [role=tab], [role=menuitem], [role=switch], summary, a[href^="#"], [data-href]';
// Liste BLANCHE : seul ce qui reste dans l'application passe. Tout le reste
// (sources, mangas, chapitres, recherche globale, AniList, extensions…) peut
// partir chez un site tiers — coupé, la page doit le tenir sans exception.
const LOCAL = /\/api\/(v1\/)?(me|auth|app|health|openapi|docs)(\/|\?|$)/;
const COUVERTURE = fs.readFileSync(path.join(RACINE, 'web', 'assets', 'img', 'icon-192.png'));

const tolere = (liste, cle) => (TOLERANCES[liste] || []).some(t => cle.includes(t.cle));
const utilisees = new Set();

test.use({ viewport: { width: 1366, height: 860 } });

for (const nom of PAGES) {
    test(`fumée — ${nom}`, async ({ page }) => {
        test.setTimeout(240_000);
        // Budget par page : au-delà, on cesse d’actionner (et on le note) plutôt
        // que de laisser le délai du test tuer la page en plein clic — ce qui
        // ne dirait rien des contrôles déjà éprouvés.
        const echeance = Date.now() + 150_000;
        let interrompu = 0;
        const exceptions = [];
        // Un aller-retour rapide fait renoncer le navigateur à l'animation entre
        // deux pages, avant même le premier script : aucun code n'y peut rien.
        page.on('pageerror', e => { if (!/^Transition was (aborted|skipped)/.test(e.message || '')) exceptions.push(String(e.message || e).slice(0, 200)); });
        page.on('dialog', d => d.dismiss().catch(() => { }));
        // Une page ouverte à côté (lien externe, nouvel onglet) est refermée aussitôt.
        page.context().on('page', p => { if (p !== page) p.close().catch(() => { }); });
        await passerPremierLancement(page, { consentement: true });
        // Les astuces de première visite sont des bulles passagères (12 s) :
        // posées en bas à gauche, elles couvrent ce qui s'y trouve à ce
        // moment-là, et ce test mesurerait la bulle, pas la page. Mêmes
        // astuces marquées vues que pour les captures de référence.
        await page.addInitScript(() => {
            try { localStorage.setItem('inko_astuces_vues', JSON.stringify(['catalogue', 'bibliotheque', 'serie', 'chapitre', 'stats', 'profil', 'notifications'])); } catch (e) { /* noop */ }
        });
        // Sur le CONTEXTE, pas la page : un lien target=_blank ou un window.open
        // ouvre une page neuve, que page.route ne couvrirait pas.
        await page.context().route('**/api/**', (route) => {
            const req = route.request();
            const u = req.url();
            if (u.includes('/api/img')) return route.fulfill({ status: 200, contentType: 'image/png', body: COUVERTURE });
            if (req.method() !== 'GET' && req.method() !== 'HEAD' && !/\/api\/auth\/local$/.test(u)) {
                return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true,"fumee":true}' });
            }
            if (!LOCAL.test(u)) return route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"source coupée (test de fumée)"}' });
            return route.continue();
        });
        // Hors de l'application : rien ne sort.
        await page.context().route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, r => r.abort());

        const url = `/${nom}`;
        await page.goto(url, { waitUntil: 'load' });
        await page.waitForTimeout(1500);
        await toutesRubriques(page);

        // Inventaire des contrôles visibles, dédoublonnés par libellé.
        const controles = await page.evaluate(({ sel, max, perte }) => {
            const re = new RegExp(perte, 'i');
            const vus = new Set(); const out = [];
            const nomDe = (el) => (el.getAttribute('aria-label') || el.textContent || el.getAttribute('title') || '').replace(/\s+/g, ' ').trim().slice(0, 60);
            document.querySelectorAll(sel).forEach((el, i) => {
                const r = el.getBoundingClientRect();
                const st = getComputedStyle(el);
                if (r.width < 4 || r.height < 4 || st.visibility === 'hidden' || st.display === 'none' || el.closest('[inert],[aria-hidden="true"]')) return;
                if (el.disabled || el.getAttribute('aria-disabled') === 'true') return;
                const n = nomDe(el);
                const cle = (el.tagName + ':' + n);
                if (!n || vus.has(cle) || re.test(n)) return;
                vus.add(cle);
                el.setAttribute('data-fumee', String(i));
                out.push({ id: String(i), nom: n });
            });
            return out.slice(0, max);
        }, { sel: SELECTEUR, max: MAX_PAR_PAGE, perte: PERTE.source });

        // 1re passe, page VIERGE : qu'y a-t-il vraiment au centre de chaque
        // contrôle ? Mesuré avant tout clic — un panneau ouvert par un clic
        // précédent recouvrirait tout, et ce serait le test qui mentirait.
        const recouverts = [];
        for (const c of controles) {
            if (Date.now() > echeance) { interrompu++; continue; }
            const loc = page.locator(`[data-fumee="${c.id}"]`).first();
            if (!(await loc.count())) continue;
            await loc.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => { });
            const dessus = await loc.evaluate((el) => {
                // Un contrôle qui se rend inerte (« Retour en haut » avant tout
                // défilement) n'attend pas de toucher : rien ne le recouvre.
                if (getComputedStyle(el).pointerEvents === 'none') return '';
                const r = el.getBoundingClientRect();
                // Masqué depuis l'inventaire (la flèche d'un rayon qui s'est vidé, source
                // coupée) : sans boîte, on lirait ce qui se trouve au coin de la fenêtre.
                if (!r.width || !r.height) return '';
                const x = r.left + r.width / 2, y = r.top + r.height / 2;
                if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return '';
                const h = document.elementFromPoint(x, y);
                if (!h || h === el || el.contains(h) || h.contains(el)) return '';
                return h.tagName.toLowerCase() + (h.id ? '#' + h.id : '') + (typeof h.className === 'string' && h.className ? '.' + h.className.trim().split(/s+/)[0] : '');
            }).catch(() => '');
            const cle = `${nom} :: ${c.nom}`;
            if (!dessus) continue;
            if (tolere('recouverts', cle)) utilisees.add(cle); else recouverts.push(`${cle} (sous ${dessus})`);
        }

        // 2e passe : chaque contrôle actionné ; une exception levée est une faute.
        const fautes = [];
        for (const c of controles) {
            if (Date.now() > echeance) { interrompu++; continue; }
            const loc = page.locator(`[data-fumee="${c.id}"]`).first();
            if (!(await loc.count())) continue;              // disparu (rendu refait)
            const cle = `${nom} :: ${c.nom}`;
            const avant = exceptions.length;
            await loc.dispatchEvent('click', undefined, { timeout: 2000 }).catch(() => { });
            await page.waitForTimeout(150);
            for (const e of exceptions.slice(avant)) {
                const k = `${cle} → ${e}`;
                if (tolere('exceptions', k)) utilisees.add(k); else fautes.push(k);
            }
            // Revenir à l'état de départ : fermer ce qui s'est ouvert, ou revenir sur la page.
            await page.keyboard.press('Escape').catch(() => { });
            if (!page.url().split('#')[0].endsWith(url)) {
                await page.goto(url, { waitUntil: 'domcontentloaded' }).catch(() => { });
                await page.waitForTimeout(400);
                await toutesRubriques(page);
                // Les marqueurs sont perdus avec le document : on les repose.
                await page.evaluate(({ sel, ids }) => {
                    document.querySelectorAll(sel).forEach((el, i) => { if (ids.includes(String(i))) el.setAttribute('data-fumee', String(i)); });
                }, { sel: SELECTEUR, ids: controles.map(x => x.id) }).catch(() => { });
            }
        }
        const auChargement = exceptions.filter(e => !fautes.some(f => f.endsWith(e)) && !tolere('exceptions', `${nom} :: chargement → ${e}`));
        if (interrompu) test.info().annotations.push({ type: 'budget', description: `${interrompu} contrôle(s) non éprouvé(s) sur ${nom} : budget de temps atteint` });
        expect(fautes, `exceptions levées par un clic sur ${nom}`).toEqual([]);
        expect(recouverts, `contrôles recouverts sur ${nom}`).toEqual([]);
        expect(auChargement.filter(e => !fautes.length), `exceptions sur ${nom}`).toEqual([]);
    });
}
