// ROM-06, ROM-07 : écouter un roman. La synthèse vocale est simulée : un
// navigateur sans tête n'a pas de voix, et l'app Android n'est pas là. Ce qui
// s'essaie ici, c'est la page : elle suit la voix, chapitre après chapitre.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
const { bloquantes } = require('../helpers/axe');
test.use({ serviceWorkers: 'block' });

const ID = 'voix-lecture-e2e';
const TEXTES = {
    'vl-c1': '<p>Il était une fois une voix choisie.</p><p>Et une autre phrase.</p>',
    'vl-c2': '<p>Le deuxième chapitre commence ici.</p>',
    'vl-c3': '<p>Le troisième se tait.</p>',
};

/** Une voix qui note ce qu'on lui donne ; `__finir()` termine la phrase en cours. */
const NAVIGATEUR = () => {
    const voix = [
        { voiceURI: 'fr-a', name: 'Amélie', lang: 'fr-FR', localService: true },
        { voiceURI: 'fr-b', name: 'Thomas', lang: 'fr-FR', localService: true, default: true },
        { voiceURI: 'en-a', name: 'Daniel', lang: 'en-GB', localService: true },
    ];
    window.__dits = [];
    const faux = { speaking: false, getVoices: () => voix, cancel() {}, pause() {}, resume() {}, speak(u) { window.__dits.push(u); }, addEventListener() {} };
    Object.defineProperty(window, 'speechSynthesis', { value: faux, configurable: true });
    // L'énoncé natif refuse une voix qui n'est pas une vraie SpeechSynthesisVoice.
    window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; this.voice = null; this.pitch = 1; this.rate = 1; } };
    window.__finir = () => window.__dits[window.__dits.length - 1].onend();
};
const dernier = (page) => page.evaluate(() => { const u = window.__dits[window.__dits.length - 1]; return { texte: u.text, voix: u.voice && u.voice.name, hauteur: u.pitch, vitesse: u.rate }; });

async function ouvrir(page, avant = NAVIGATEUR) {
    await passerPremierLancement(page, { consentement: true });
    await page.addInitScript(avant);
    await page.route(new RegExp(`/mangas/${ID}(\\?|$)`), (r) => r.fulfill({ json: { id: ID, title: 'Roman', genres: [], authors: [], cover: '', status: 'ongoing', langs: ['fr'] } }));
    await page.route(new RegExp(`/mangas/${ID}/chapters`), (r) => r.fulfill({ json: { results: [1, 2, 3].map((n) => ({ id: `vl-c${n}`, chapter: String(n), title: `Chapitre ${n}` })), total: 3 } }));
    await page.route(/\/chapters\/vl-c\d\/text/, (r) => { const id = r.request().url().match(/vl-c\d/)[0]; return r.fulfill({ json: { title: `Chapitre ${id.slice(-1)}`, content: TEXTES[id] } }); });
    await page.goto(`/lecture.html?manga=${ID}&chapter=vl-c1&source=novelbin`);
    await expect(page.locator('#novelContent')).toContainText('Il était une fois');
}

test('voix, hauteur et vitesse s’entendent tout de suite et se retiennent pour le français', async ({ page }) => {
    await ouvrir(page);
    await page.locator('#btnNovelTTS').click();
    await expect.poll(() => dernier(page)).toMatchObject({ texte: 'Chapitre 1', voix: 'Thomas', hauteur: 1, vitesse: 1 });
    const barre = page.getByRole('region', { name: 'Lecture audio' });
    await barre.getByRole('button', { name: 'Voix, vitesse et minuterie' }).click();
    // Seules les voix de la langue du livre sont proposées.
    await expect(barre.locator('option')).toHaveText(['Amélie', 'Thomas']);
    await barre.getByLabel('Voix', { exact: true }).selectOption('fr-a');
    await barre.getByRole('button', { name: 'Aiguë' }).click();
    await barre.getByRole('button', { name: '1,5×' }).click();
    await expect.poll(() => dernier(page)).toMatchObject({ voix: 'Amélie', hauteur: 1.2, vitesse: 1.5 });
    await barre.getByRole('button', { name: 'Fin du chapitre' }).click();
    await expect(barre).toContainText('Arrêt à la fin du chapitre');
    const a11y = await bloquantes(page);
    expect(a11y.nombre, a11y.rapport).toBe(0);
    await page.keyboard.press('Escape');
    await expect(barre.locator('#voixReglages')).toBeHidden();
    await barre.getByRole('button', { name: 'Arrêter la lecture audio' }).click();
    await expect(barre).toHaveCount(0);

    expect(await page.evaluate(() => [Storage.getPref('tts_voix'), Storage.getPref('tts_hauteur'), Storage.getPref('tts_vitesse')])).toEqual([{ fr: 'fr-a' }, { fr: 1.2 }, '1.5']);
    await page.reload();
    await expect(page.locator('#novelContent')).toContainText('Il était une fois');
    await page.locator('#btnNovelTTS').click();
    await expect.poll(() => dernier(page)).toMatchObject({ voix: 'Amélie', hauteur: 1.2, vitesse: 1.5 });
    await barre.getByRole('button', { name: 'Arrêter la lecture audio' }).click();
    await page.evaluate(() => { for (const c of ['tts_voix', 'tts_hauteur', 'tts_vitesse']) Storage.removePref(c); });
});

test('les chapitres s’enchaînent sans recharger la page, et se marquent lus', async ({ page }) => {
    const lus = [];
    await page.route(/\/me\/read-chapters$/, async (r) => {
        const d = r.request().method() === 'GET' ? null : r.request().postDataJSON();
        if (d?.chapterId) lus.push(d.chapterId);
        return d ? r.fulfill({ json: { ok: true } }) : r.fallback();
    });
    await ouvrir(page);
    await page.evaluate(() => { window.__memePage = true; });
    await page.locator('#btnNovelTTS').click();
    await expect(page.locator('.tts-reading')).toHaveText('Chapitre 1');
    for (let i = 0; i < 3; i++) await page.evaluate(() => window.__finir());
    await expect(page.locator('#novelContent')).toContainText('Le deuxième chapitre');
    await expect(page).toHaveURL(/chapter=vl-c2/);
    await expect(page).toHaveTitle(/Chapitre 2/);
    await expect(page.locator('#chapSelect')).toHaveValue('vl-c2');
    await expect(page.locator('#btnNovelTTS')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#ttsBar')).toContainText('Chapitre 2');
    // Le bouton de la page change de chapitre sans couper la voix.
    await page.locator('#btnNextChap').click();
    await expect(page.locator('#novelContent')).toContainText('Le troisième se tait');
    await expect.poll(() => dernier(page)).toMatchObject({ texte: 'Chapitre 3' });
    for (let i = 0; i < 2; i++) await page.evaluate(() => window.__finir());
    await expect(page.locator('#ttsBar')).toHaveCount(0);
    expect(await page.evaluate(() => window.__memePage)).toBe(true);
    // Le deuxième a été sauté : il n'est pas lu.
    await expect.poll(() => lus).toEqual(['vl-c1', 'vl-c3']);
});

test('au téléphone : écouter à partir d’un passage, pause, et la place retrouvée', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    await ouvrir(page);
    await page.evaluate(() => {
        const n = [...document.querySelectorAll('#novelContent p')][1].firstChild, r = document.createRange();
        r.setStart(n, 0); r.setEnd(n, 15);
        window.getSelection().removeAllRanges(); window.getSelection().addRange(r);
        document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    });
    const outils = page.locator('#novelSelBar');
    await expect(outils).toBeVisible();
    if (await outils.locator('.sel-plus').count()) await outils.locator('.sel-plus').click();
    await outils.getByRole('button', { name: 'Écouter à partir d’ici' }).click();
    await expect.poll(() => dernier(page)).toMatchObject({ texte: 'Et une autre phrase.' });
    await page.evaluate(() => window.__dits[window.__dits.length - 1].onboundary({ charIndex: 7 }));
    const barre = page.locator('#ttsBar');
    await barre.getByRole('button', { name: 'Pause' }).click();
    await expect(barre.getByRole('button', { name: 'Reprendre' })).toBeVisible();
    // La barre tient dans l'écran, au-dessus de celle du lecteur.
    const [b, pied] = await Promise.all([barre.boundingBox(), page.locator('.lecteur-pied').boundingBox()]);
    expect(b.x >= 0 && b.x + b.width <= 390 && b.y + b.height <= pied.y + 1, JSON.stringify([b, pied])).toBe(true);
    await page.reload();
    await expect(page.locator('#novelContent')).toContainText('Il était une fois');
    await page.locator('#btnNovelPlus, #btnNovelTTS').first().waitFor();
    await page.locator('#btnNovelTTS').evaluate((x) => x.click());
    await expect.poll(() => dernier(page)).toMatchObject({ texte: 'autre phrase.' });
    await ctx.close();
});

test('dans l’app Android, la voix du téléphone lit, et la page la suit', async ({ page }) => {
    await ouvrir(page, () => {
        window.__appels = [];
        const noter = (nom, r) => async (o) => { window.__appels.push([nom, o]); return r; };
        window.Capacitor = { isNativePlatform: () => false, Plugins: { InkoVoix: {
            addListener: (_, f) => { window.__dire = f; }, lire: noter('lire'), ajouter: noter('ajouter'), commande: noter('commande'), regler: noter('regler'), minuter: noter('minuter'),
            voix: noter('voix', { voix: [{ voiceURI: 'fr-fr-x-frd-local', lang: 'fr-FR', pays: 'France', localService: true }] }), etat: noter('etat', { etat: 'arret', chapitre: '', t: 0 }), installer: noter('installer'),
        } } };
    });
    await page.locator('#btnNovelTTS').click();
    const appels = (nom) => page.evaluate((n) => window.__appels.filter(([x]) => x === n).map(([, o]) => o), nom);
    await expect.poll(async () => (await appels('ajouter')).map((c) => c.id)).toEqual(['vl-c2', 'vl-c3']);
    expect((await appels('lire'))[0]).toMatchObject({ id: 'vl-c1', titre: 'Chapitre 1', livre: 'Roman', langue: 'fr', vitesse: 100, textes: ['Chapitre 1', 'Il était une fois une voix choisie.', 'Et une autre phrase.'] });
    await page.evaluate(() => window.__dire({ etat: 'joue', chapitre: 'vl-c1', idx: 2, position: 0, raison: '' }));
    await expect(page.locator('.tts-reading')).toHaveText('Et une autre phrase.');
    await page.evaluate(() => window.__dire({ etat: 'joue', chapitre: 'vl-c2', idx: 1, position: 0, raison: '' }));
    await expect(page.locator('.tts-reading')).toHaveText('Le deuxième chapitre commence ici.');
    await page.locator('#ttsBar').getByRole('button', { name: 'Voix, vitesse et minuterie' }).click();
    await expect(page.locator('#ttsBar option')).toHaveText(['Voix 1']);
    await page.locator('#ttsBar').getByRole('button', { name: 'Ajouter une voix' }).click();
    await page.locator('#ttsBar').getByRole('button', { name: '30 min' }).click();
    await expect.poll(async () => [(await appels('installer')).length, (await appels('minuter')).at(-1)]).toEqual([1, { minutes: 30 }]);
    await page.evaluate(() => window.__dire({ etat: 'pause', chapitre: 'vl-c2', idx: 1, position: 3, raison: 'minuterie' }));
    await expect(page.locator('#mh-toasts')).toContainText('minuterie écoulée');
    await page.goto('/accueil.html');
});

test('un livre EPUB importé se lit de la même façon', async ({ page }) => {
    test.setTimeout(60000);
    await passerPremierLancement(page, { consentement: true });
    await page.addInitScript(NAVIGATEUR);
    await page.goto('/import.html');
    await page.locator('#imFile').setInputFiles([{ name: 'voix.md', mimeType: 'text/markdown', buffer: Buffer.from('# Livre à écouter\n\n## La plaine\n\nLe vent se leva.\n\n## Le col\n\nLa neige tomba.\n') }]);
    await expect(page.locator('.im-q-item.ok')).toHaveCount(1, { timeout: 30000 });
    const id = await page.evaluate(async () => { const l = await window.API.local.list(); return (l.items || l).find((x) => (x.title || '').includes('Livre à écouter')).id; });
    try {
        await page.goto(`/localreader.html?id=${encodeURIComponent(id)}&type=epub`);
        await expect(page.locator('#lrText')).toContainText('Le vent se leva');
        await page.locator('#lrTTS').click();
        await expect(page.locator('#ttsBar')).toContainText('La plaine');
        for (let i = 0; i < 2; i++) await page.evaluate(() => window.__finir());
        await expect(page.locator('#lrText')).toContainText('La neige tomba');
        await expect(page.locator('#lrChapters')).toHaveValue('1');
        await expect(page.locator('#ttsBar')).toContainText('Le col');
        await page.locator('#btnPrevChap').click();
        await expect.poll(() => dernier(page)).toMatchObject({ texte: 'La plaine' });
    } finally { await page.evaluate((x) => window.API.local.remove(x), id); }
});
