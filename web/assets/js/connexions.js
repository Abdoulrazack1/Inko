// connexions.js — cartes des comptes connectés (AniList), partagées par profil et paramètres
//
// Sorti de global.js (ARC-01) : chargé par `MH.charger` quand on s'en sert,
// pas par les 24 pages. Remplace la porte d'entrée du même nom.
(function () {
    'use strict';
    const MH = window.MH, esc = MH.esc;

    const CONN_LOGOS = {
        anilist: '<svg viewBox="0 0 24 24" fill="#02a9ff" width="22" height="22"><path d="M6.361 2.943 0 21.056h4.942l1.077-3.133H11.4l1.052 3.133H22.9c.71 0 1.1-.392 1.1-1.101V17.53c0-.71-.39-1.101-1.1-1.101h-6.483V4.045c0-.71-.392-1.102-1.101-1.102h-2.422c-.71 0-1.101.392-1.101 1.102v1.064l-.758-2.166zm2.324 5.948 1.688 5.018H7.144z"/></svg>',
    };

    // Rend les cartes de comptes connectés dans `el`. opts.onChange() après lien/délier.
    window.MH.renderConnections = async function (el, opts = {}) {
        if (!el) return;
        el.classList.add('conn-list');
        el.innerHTML = `
            <div class="conn-card" id="conn-anilist">
                <div class="conn-logo">${CONN_LOGOS.anilist}</div>
                <div class="conn-body">
                    <div class="conn-name">AniList <span class="conn-pill" id="conn-al-pill">…</span></div>
                    <div class="conn-desc" id="conn-al-desc">Synchronise automatiquement ta progression de lecture.</div>
                </div>
                <div class="conn-action" id="conn-al-action"></div>
            </div>`;
        const changed = () => { try { opts.onChange && opts.onChange(); } catch (e) { window.MH?.err?.('global.js', e); } };
        renderAniListConn(el, changed);
    };

    function pill(elId, label, kind) {
        const p = document.getElementById(elId);
        if (!p) return;
        p.textContent = label;
        p.className = 'conn-pill ' + (kind || '');
    }

    async function renderAniListConn(root, changed) {
        const action = document.getElementById('conn-al-action');
        const desc   = document.getElementById('conn-al-desc');
        if (!action || !window.AniList) { pill('conn-al-pill', 'Indisponible', 'muted'); return; }
        action.innerHTML = '';
        const cfg = await AniList.getConfig();
        if (!cfg.configured) {
            pill('conn-al-pill', 'À configurer', 'muted');
            const canConfig = window.API?.isLoggedIn?.() && !cfg.viaEnv;
            desc.innerHTML = canConfig
                ? `Crée un client sur <a href="https://anilist.co/settings/developer" target="_blank" rel="noopener" class="link-orange">anilist.co/settings/developer</a> ` +
                  `(Redirect URL : <code>${esc(cfg.redirectUri)}</code>), puis colle l'<strong>ID client</strong> :`
                : 'Client AniList non configuré.' + (cfg.viaEnv ? ' (défini par variable d’environnement)' : '');
            if (canConfig) {
                const wrap = document.createElement('div');
                wrap.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;width:100%';
                wrap.innerHTML = `<input type="text" id="al-cid" placeholder="ex: 12345" inputmode="numeric"
                    style="flex:1;min-width:140px;background:var(--bg3);border:1px solid var(--border2);color:var(--text);border-radius:8px;padding:8px 10px;font-size:13px">
                    <button class="btn btn-primary btn-sm" id="al-cid-save">Activer</button>`;
                action.appendChild(wrap);
                wrap.querySelector('#al-cid-save').onclick = async () => {
                    const v = wrap.querySelector('#al-cid').value.trim();
                    try { await API.anilist.setConfig(v); MH.toast('AniList configuré ✓'); AniList.clearConfigCache?.(); renderAniListConn(root, changed); }
                    catch (e) { MH.toastErreur(e); }
                };
            }
            return;
        }
        if (AniList.isLinked()) {
            const u = AniList.user();
            pill('conn-al-pill', 'Connecté', 'ok');
            desc.textContent = 'Lié à ' + (u?.name || 'ton compte AniList');
            if (!u) AniList.me().then(() => renderAniListConn(root, changed)).catch(() => {});
            const btn = document.createElement('button');
            btn.className = 'btn btn-ghost btn-sm conn-btn-danger';
            btn.textContent = 'Délier';
            btn.onclick = () => { AniList.disconnect(); MH.toast('AniList délié'); renderAniListConn(root, changed); changed(); };
            action.appendChild(btn);
        } else {
            pill('conn-al-pill', 'Non connecté', '');
            const btn = document.createElement('button');
            btn.className = 'btn btn-sm conn-btn-anilist';
            btn.textContent = 'Connecter';
            btn.onclick = async () => {
                btn.disabled = true; btn.textContent = 'Redirection vers AniList…';
                try { await AniList.connect(); }   // redirige la page ; ne revient pas
                catch (e) { btn.disabled = false; btn.textContent = 'Connecter'; MH.toastErreur(e); }
            };
            action.appendChild(btn);
        }
    }
})();
