// ============================================================
// canaux-regles.js — Discord, Telegram, ntfy, Gotify, webhook : les règles
// ------------------------------------------------------------
// Ce qui se saisit, ce qui s'envoie, et ce que veut dire un refus. Le hub
// (server/lib/canaux-notif.js) et le téléphone sans PC (canaux-seul.js) lisent
// ce fichier : un canal relié d'un côté ou de l'autre reçoit le même message.
// Aucune requête ici.
// ============================================================
/* global module */
(function (fabrique) {
    const api = fabrique();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else window.InkoCanaux = api;
})(() => {
    'use strict';
    const MAX_CANAUX = 8, LIGNES = 15;
    const NOMS = { email: 'Courriel', discord: 'Discord', telegram: 'Telegram', ntfy: 'ntfy', gotify: 'Gotify', webhook: 'Webhook' };
    const ESSAI = { titre: 'Inko est relié', corps: 'Tes notifications arriveront ici.', lien: null, type: 'essai' };
    /** Une faute à montrer telle quelle. @returns {any} */
    const erreur = (message, status = 400) => Object.assign(new Error(message), { status, expose: true });
    const base64 = (t) => btoa(Array.from(new TextEncoder().encode(t), (n) => String.fromCharCode(n)).join(''));

    // ── Ce que la personne a saisi → ce qui est gardé ───────────
    function lireAdresse(brut, exemple) {
        let u;
        try { u = new URL(String(brut || '').trim()); } catch (e) { throw erreur(`Adresse invalide. Exemple : ${exemple}`); }
        if (!/^https?:$/.test(u.protocol)) throw erreur(`Adresse invalide. Exemple : ${exemple}`);
        if (u.username || u.password) throw erreur('Retire l’identifiant et le mot de passe de l’adresse.');
        return u;
    }
    const jetonDe = (v) => {
        const t = String(v || '').trim();
        if (/[\x00-\x20\x7f-￿]/.test(t)) throw erreur('La clé contient un caractère inattendu : recopie-la.');
        return t;
    };
    const LECTURES = {
        discord(s) {
            const u = lireAdresse(s.adresse, 'https://discord.com/api/webhooks/…');
            const m = /^\/api\/(?:v\d+\/)?webhooks\/(\d{5,25})\/([\w-]{20,120})\/?$/.exec(u.pathname);
            if (!m || !/^(?:(?:ptb|canary)\.)?discord(?:app)?\.com$/.test(u.hostname)) throw erreur('Ce n’est pas un lien de webhook Discord. Il commence par https://discord.com/api/webhooks/');
            return { adresse: `https://discord.com/api/webhooks/${m[1]}/${m[2]}` };
        },
        telegram(s) {
            const jeton = jetonDe(s.jeton), conversation = String(s.conversation || '').trim();
            if (!/^\d{5,15}:[\w-]{30,60}$/.test(jeton)) throw erreur('Ce n’est pas un jeton de robot Telegram. @BotFather le donne à la création du robot.');
            if (conversation && !/^(?:-?\d{1,20}|@\w{4,40})$/.test(conversation)) throw erreur('Le numéro de conversation ne contient que des chiffres.');
            return { jeton, conversation };
        },
        ntfy(s) {
            const u = lireAdresse(s.adresse, 'https://ntfy.sh/mon-sujet');
            if (!/^\/[\w-]{1,64}\/?$/.test(u.pathname)) throw erreur('Ajoute le sujet à la fin de l’adresse. Exemple : https://ntfy.sh/mon-sujet');
            return { adresse: u.origin + u.pathname.replace(/\/$/, ''), jeton: jetonDe(s.jeton) };
        },
        gotify(s) {
            const u = lireAdresse(s.adresse, 'https://gotify.exemple.fr');
            const jeton = jetonDe(s.jeton);
            if (!jeton) throw erreur('Gotify demande la clé d’une application.');
            return { adresse: u.origin + u.pathname.replace(/\/(?:message\/?)?$/, '') + '/message', jeton };
        },
        webhook(s) { return { adresse: lireAdresse(s.adresse, 'https://exemple.fr/inko').href, jeton: jetonDe(s.jeton) }; },
    };
    /** Ce qui s'affiche dans la liste : de quoi reconnaître le canal, sans rien livrer. */
    function cible(type, r) {
        if (type === 'email') return r.adresse;
        if (type === 'discord') return 'discord.com';
        if (type === 'telegram') return `conversation ${r.conversation}`;
        try { const u = new URL(r.adresse); return type === 'ntfy' ? `${u.host}/${u.pathname.split('/').pop().slice(0, 3)}…` : u.host; } catch (e) { return ''; }
    }

    // ── Le message ──────────────────────────────────────────────
    /** Une notification, ou plusieurs rassemblées en une. */
    function composer(lot, lien = /** @type {(l: any) => any} */ (() => null)) {
        if (lot.length === 1) return { titre: String(lot[0].title || 'Inko').slice(0, 200), corps: String(lot[0].body || '').slice(0, 1500), lien: lien(lot[0].link), type: lot[0].type || 'info' };
        const lignes = lot.slice(0, LIGNES).map((n) => `• ${String(n.body || n.title || '').slice(0, 160)}`);
        if (lot.length > LIGNES) lignes.push(`et ${lot.length - LIGNES} de plus`);
        return { titre: `${lot.length} nouveautés sur Inko`, corps: lignes.join('\n'), lien: lien('/notifications.html'), type: 'groupe' };
    }
    /** La requête HTTP d'un canal (pure : testable sans réseau). */
    function requete(type, r, m) {
        const texte = m.corps || m.titre;
        switch (type) {
            case 'discord': return { url: r.adresse, headers: {}, data: { username: 'Inko', allowed_mentions: { parse: [] }, embeds: [{ title: m.titre, description: m.corps || undefined, url: m.lien || undefined, color: 0xFF8C42 }] } };
            case 'telegram': return { url: `https://api.telegram.org/bot${r.jeton}/sendMessage`, headers: {}, data: { chat_id: r.conversation, text: [m.titre, m.corps, m.lien].filter(Boolean).join('\n'), link_preview_options: { is_disabled: true } } };
            // Les en-têtes HTTP ne portent que de l'ASCII : ntfy lit le titre encodé (RFC 2047).
            case 'ntfy': return { url: r.adresse, headers: { 'Content-Type': 'text/plain; charset=utf-8', Title: `=?UTF-8?B?${base64(m.titre)}?=`, Tags: 'books', ...(m.lien ? { Click: m.lien } : {}), ...(r.jeton ? { Authorization: 'Bearer ' + r.jeton } : {}) }, data: texte };
            case 'gotify': return { url: r.adresse, headers: { 'X-Gotify-Key': r.jeton }, data: { title: m.titre, message: texte, priority: 5, ...(m.lien ? { extras: { 'client::notification': { click: { url: m.lien } } } } : {}) } };
            default: return { url: r.adresse, headers: r.jeton ? { Authorization: 'Bearer ' + r.jeton } : {}, data: { title: m.titre, body: m.corps, link: m.lien, type: m.type, source: 'inko' } };
        }
    }

    // ── Les réponses ────────────────────────────────────────────
    function motif(type, r) {
        const dit = String((r.data && (r.data.description || r.data.message || r.data.error)) || '');
        if (r.status === 429) return `${NOMS[type]} demande d’attendre un peu avant le prochain message.`;
        if (type === 'telegram') {
            if (r.status === 401 || r.status === 404) return 'Telegram ne reconnaît pas ce jeton.';
            if (/chat not found|blocked/i.test(dit)) return 'Telegram ne trouve pas la conversation : écris un message à ton robot, puis réessaie.';
        }
        if (type === 'discord' && [401, 404].includes(r.status)) return 'Discord ne connaît plus ce lien : le webhook a été supprimé.';
        if (r.status === 401 || r.status === 403) return `${NOMS[type]} refuse la clé.`;
        if (r.status >= 300 && r.status < 400) return `${NOMS[type]} redirige ailleurs : donne l’adresse finale.`;
        return `${NOMS[type]} a répondu par une erreur (${r.status}).`;
    }
    /** Telegram : la dernière conversation où l'on a écrit au robot. */
    function conversationDe(d) {
        const recus = (Array.isArray(d && d.result) ? d.result : []).map((x) => (x.message || x.channel_post || x.my_chat_member || {}).chat).filter((c) => c && c.id);
        if (!recus.length) throw erreur('Ouvre ton robot dans Telegram, envoie-lui un message, puis réessaie.', 409);
        return String(recus[recus.length - 1].id);
    }

    return { MAX_CANAUX, NOMS, ESSAI, LECTURES, erreur, cible, composer, requete, motif, conversationDe };
});
