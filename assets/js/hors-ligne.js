// Page hors ligne (sorti de offline.html — SEC-03 : plus aucun script en ligne).
// DESK-02 : gestionnaire POSE, pas ecrit en attribut — la CSP de l'app
// installee bloque `onclick=""`, et ce bouton est le seul de la page.
document.getElementById('offRetry')?.addEventListener('click', () => location.reload());

// Recharge automatiquement dès que la connexion revient
window.addEventListener('online', () => location.reload());
