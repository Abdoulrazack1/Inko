// Retour de l’autorisation AniList (sorti de anilist.html — SEC-03 : plus aucun script en ligne).
(function () {
  // PAGE-20 : AniList répond en anglais, avec des codes. On dit ce que ça
  // change pour la personne, et le geste qui suit.
  var CAUSES = {
    access_denied: "Tu as refusé l'autorisation sur AniList.",
    invalid_client: "AniList ne reconnaît plus l'application Inko. Mets Inko à jour, puis réessaie.",
    unauthorized_client: "AniList ne reconnaît plus l'application Inko. Mets Inko à jour, puis réessaie.",
    invalid_request: "L'adresse de retour d'Inko n'est pas celle qu'AniList attend. Ouvre Inko par son adresse habituelle, puis réessaie.",
    redirect_uri_mismatch: "L'adresse de retour d'Inko n'est pas celle qu'AniList attend. Ouvre Inko par son adresse habituelle, puis réessaie.",
    server_error: 'AniList a un problème de son côté. Réessaie dans quelques minutes.',
    temporarily_unavailable: 'AniList a un problème de son côté. Réessaie dans quelques minutes.'
  };
  function proposerReessai() {
    document.getElementById('actions').hidden = false;
    fetch('/api/anilist/config').then(function (r) { return r.ok ? r.json() : null; }).then(function (c) {
      if (!c || !c.configured || !/^https:\/\/anilist\.co\//.test(c.authorizeBase)) return;
      var a = document.getElementById('reessayer');
      a.href = c.authorizeBase + '?client_id=' + encodeURIComponent(c.clientId) + '&response_type=token';
      a.hidden = false;
    }).catch(function () { /* hub injoignable : restent les paramètres */ });
  }
  var boite = document.getElementById('main'), t = document.getElementById('t'), m = document.getElementById('m');
  var hash = location.hash.replace(/^#/, '');
  var params = new URLSearchParams(hash);
  var token = params.get('access_token');
  if (token) {
    // Le jeton n'a rien à faire dans l'historique du navigateur.
    try { history.replaceState(null, '', location.pathname); } catch (e) { /* sans effet */ }
    var garde = false;
    try { localStorage.setItem('anilist_token', token); garde = localStorage.getItem('anilist_token') === token; } catch (e) { /* stockage refusé */ }
    if (!garde) {
      boite.dataset.etat = 'refus';
      t.textContent = 'Connexion non enregistrée';
      m.textContent = "AniList a accepté, mais ce navigateur refuse de garder la connexion. Quitte la navigation privée ou autorise le stockage, puis réessaie.";
      proposerReessai();
      return;
    }
    t.textContent = 'Compte AniList lié';
    boite.dataset.etat = 'ok';
    m.textContent = window.opener ? 'Tu peux fermer cette fenêtre.' : 'Retour à Inko…';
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
    delete boite.dataset.etat;
    t.textContent = 'Lier un compte AniList';
    m.textContent = "Cette page reçoit la réponse d'AniList après une autorisation. "
      + "La liaison se lance depuis les paramètres d'Inko.";
    document.getElementById('actions').hidden = false;
  } else {
    var requete = new URLSearchParams(location.search);
    var code = params.get('error') || requete.get('error') || '';
    boite.dataset.etat = 'refus';
    t.textContent = 'Connexion échouée';
    // Audit BUG-15 : on explique ET on propose une sortie, au lieu de
    // laisser l'utilisateur sur un cul-de-sac.
    m.textContent = (Object.prototype.hasOwnProperty.call(CAUSES, code) ? CAUSES[code] : "AniList n'a pas donné l'autorisation.")
      + " Ton compte Inko n'a pas été modifié.";
    proposerReessai();
  }
})();
