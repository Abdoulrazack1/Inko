// ROM-06 : choisir la voix et sa hauteur, retenues pour la langue du livre.
// La synthèse vocale est simulée : un navigateur sans tête n'a pas de voix.
const { test, expect } = require('@playwright/test');
const { passerPremierLancement } = require('../helpers/e2e');
test.use({ serviceWorkers: 'block', viewport: { width: 1280, height: 800 } });

const ID = 'voix-lecture-e2e';
test('voix et hauteur choisies, entendues tout de suite, retenues pour le français', async ({ page }) => {
    await passerPremierLancement(page, { consentement: true });
    await page.addInitScript(() => {
        const voix = [
            { voiceURI: 'fr-a', name: 'Amélie', lang: 'fr-FR', localService: true },
            { voiceURI: 'fr-b', name: 'Thomas', lang: 'fr-FR', localService: true, default: true },
            { voiceURI: 'en-a', name: 'Daniel', lang: 'en-GB', localService: true },
        ];
        window.__dits = [];
        const faux = {
            speaking: false, getVoices: () => voix, cancel() {}, pause() {}, resume() {},
            speak(u) { window.__dits.push({ voix: u.voice && u.voice.name, hauteur: u.pitch, texte: u.text }); },
            addEventListener() {},
        };
        Object.defineProperty(window, 'speechSynthesis', { value: faux, configurable: true });
        // L'énoncé natif refuse une voix qui n'est pas une vraie SpeechSynthesisVoice.
        window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; this.voice = null; this.pitch = 1; this.rate = 1; } };
    });
    await page.route(new RegExp(`/mangas/${ID}(\\?|$)`), (r) => r.fulfill({ json: { id: ID, title: 'Roman', genres: [], authors: [], cover: '', status: 'ongoing', langs: ['fr'] } }));
    await page.route(new RegExp(`/mangas/${ID}/chapters`), (r) => r.fulfill({ json: { results: [{ id: 'vl-c1', chapter: '1', title: 'Chapitre 1' }], total: 1 } }));
    await page.route(/\/chapters\/vl-c1\/text/, (r) => r.fulfill({ json: { title: 'Chapitre 1', content: '<p>Il était une fois une voix choisie.</p><p>Et une autre phrase.</p>' } }));
    await page.goto(`/lecture.html?manga=${ID}&chapter=vl-c1&source=novelbin`);
    await expect(page.locator('#novelContent')).toContainText('Il était une fois');
    const dernier = () => page.evaluate(() => window.__dits[window.__dits.length - 1]);

    await page.locator('#btnNovelTTS').click();
    await expect.poll(dernier).toMatchObject({ voix: 'Thomas', hauteur: 1 });
    await page.locator('#ttsBar [data-tts="voix"]').click();
    const feuille = page.locator('.tts-voix');
    // Seules les voix de la langue du livre sont proposées.
    await expect(feuille.locator('option')).toHaveText(['Amélie', 'Thomas']);
    await feuille.locator('select[name="voix"]').selectOption('fr-a');
    await feuille.getByLabel('Aiguë').check();
    await expect.poll(dernier).toMatchObject({ voix: 'Amélie', hauteur: 1.2 });
    await page.getByRole('button', { name: 'Fermer', exact: true }).click();
    await page.locator('#ttsBar [data-tts="stop"]').click();

    const prefs = await page.evaluate(() => [Storage.getPref('tts_voix'), Storage.getPref('tts_hauteur')]);
    expect(prefs).toEqual([{ fr: 'fr-a' }, { fr: 1.2 }]);
    // Retenues à l'ouverture suivante.
    await page.reload();
    await expect(page.locator('#novelContent')).toContainText('Il était une fois');
    await page.locator('#btnNovelTTS').click();
    await expect.poll(dernier).toMatchObject({ voix: 'Amélie', hauteur: 1.2 });
    await page.locator('#ttsBar [data-tts="stop"]').click();
    await page.evaluate(() => { Storage.removePref('tts_voix'); Storage.removePref('tts_hauteur'); });
});
