// Page hors ligne (sorti de offline.html — SEC-03 : plus aucun script en ligne).
// DESK-02 : gestionnaire POSE, pas ecrit en attribut — la CSP de l'app
// installee bloque `onclick=""`, et ce bouton est le seul de la page.
document.getElementById('offRetry')?.addEventListener('click', () => location.reload());

// Recharge automatiquement dès que la connexion revient
window.addEventListener('online', () => location.reload());

// Le thème choisi, lu à la main : theme.js et global.css ne sont pas chargés ici.
(function () {
    var t = '';
    try { t = JSON.parse(localStorage.getItem('mh_prefs') || '{}').theme || ''; } catch (e) { /* réglage illisible : sombre */ }
    var clair = t === 'light' || t === 'contrast' || (t === 'auto' && window.matchMedia('(prefers-color-scheme: light)').matches);
    if (t === 'contrast') document.documentElement.setAttribute('data-contraste', '');
    if (clair) document.documentElement.setAttribute('data-clair', '');
})();

// Application Windows : la fenêtre est sans cadre, la page dessine sa barre (barre-fenetre.js).
if (window.__TAURI__) {
    const barre = document.createElement('script');
    barre.src = '/assets/js/barre-fenetre.js';
    document.head.append(barre);
}
