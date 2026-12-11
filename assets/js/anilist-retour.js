// Retour de l’autorisation AniList (sorti de anilist.html — SEC-03 : plus aucun script en ligne).
(function () {
  var t = document.getElementById('t'), m = document.getElementById('m');
  var hash = location.hash.replace(/^#/, '');
  var params = new URLSearchParams(hash);
  var token = params.get('access_token');
  if (token) {
    try { localStorage.setItem('anilist_token', token); } catch (e) { /* stockage ou fenêtre refusés : sans effet */ }
    t.textContent = 'Compte AniList lié';
    t.className = 'ok';
    m.textContent = 'Tu peux fermer cette fenêtre.';
    // Si ouverte en popup, on se ferme ; sinon on revient aux paramètres
    setTimeout(function () {
      if (window.opener) { try { window.close(); } catch (e) { /* stockage ou fenêtre refusés : sans effet */ } return; }
      var back = null;
      try { back = localStorage.getItem('anilist_return'); localStorage.removeItem('anilist_return'); } catch (e) { /* stockage ou fenêtre refusés : sans effet */ }
      if (back && back.indexOf('/anilist') === 0) back = null;   // jamais de boucle
      location.href = (back || '/parametres.html') + (back && back.indexOf('?') > -1 ? '&' : '?') + 'anilist=linked';
    }, 900);
  } else if (!hash && !location.search) {
    // DESK-03 : ouverte SANS aucun paramètre, cette page annonçait
    // « Connexion échouée — Autorisation annulée ». C'est faux : personne
    // n'a rien annulé, l'écran a simplement été ouvert directement (un
    // signet, un retour arrière). Annoncer un échec qui n'a pas eu lieu
    // envoie chercher un problème inexistant.
    t.textContent = 'Lier un compte AniList';
    m.textContent = "Cette page reçoit la réponse d'AniList après une autorisation. "
      + "La liaison se lance depuis les paramètres d'Inko.";
    document.getElementById('actions').hidden = false;
  } else {
    var err = params.get('error_description') || new URLSearchParams(location.search).get('error') || 'Autorisation annulée';
    t.textContent = 'Connexion échouée';
    // Audit BUG-15 : on explique ET on propose une sortie, au lieu de
    // laisser l'utilisateur sur un cul-de-sac.
    m.textContent = err + ' — ton compte Inko n\'a pas été modifié. Tu peux relancer la liaison depuis les paramètres.';
    document.getElementById('actions').hidden = false;
  }
})();
