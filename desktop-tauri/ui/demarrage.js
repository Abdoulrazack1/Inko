// Écran de démarrage de l’app de bureau (sorti de index.html — SEC-03 :
// la CSP de la webview n’a plus besoin de 'unsafe-inline' pour les scripts).
// Attend que le backend embarqué réponde, puis bascule sur l'app.
// La barre est calibrée sur les durées réelles : ~5-10 s en usage normal,
// ~30-60 s au tout premier lancement (initialisation de la base embarquée).
const APP = 'http://127.0.0.1:8088';
const t0 = Date.now();
const txt  = document.getElementById('txt');
const sub  = document.getElementById('sub');
const fill = document.getElementById('fill');
const pct  = document.getElementById('pct');

// Étapes affichées selon le temps écoulé (le splash ne peut pas interroger
// le serveur avant qu'il n'écoute : la pédagogie est calée sur l'horloge).
// La base ne s'installe qu'une fois : l'annoncer à chaque démarrage un peu long
// faisait croire que tout recommençait.
let dejaLance = false;
try { dejaLance = localStorage.getItem('inko_deja_lance') === '1'; } catch (e) { /* stockage bloqué */ }
const STEPS = dejaLance ? [
  [0,   'Démarrage d’Inko…',            ''],
  [3,   'Lancement du serveur…',        ''],
  [9,   'Ouverture de ta bibliothèque…', ''],
  [25,  'Encore un instant…',           'Ton PC prend son temps, mais tout va bien.'],
] : [
  [0,   'Démarrage d’Inko…',                              ''],
  [3,   'Lancement du serveur…',                               ''],
  [9,   'Premier lancement : préparation de ta base de données…', 'Ça n’arrive qu’une seule fois — environ 30 secondes.'],
  [30,  'Installation presque terminée…',                      'Merci de patienter, c’est la dernière ligne droite.'],
  [60,  'Encore un instant…',                                  'Ton PC prend son temps, mais tout va bien.'],
];
// Progression : rapide au début, asymptote à 94 % (100 % à la réponse du serveur)
function progressFor(sec) {
  if (sec <= 6)  return sec / 6 * 45;                 // 0 → 45 %
  if (sec <= 30) return 45 + (sec - 6) / 24 * 35;     // 45 → 80 %
  if (sec <= 75) return 80 + (sec - 30) / 45 * 14;    // 80 → 94 %
  return 94;
}
// L'étape affichée en ce moment. Sans cette mémoire, le fondu se
// redéclencherait à CHAQUE tick — soit toutes les 450 ms — et le texte
// clignoterait au lieu de se fondre.
let etapeAffichee = null;
// Déclaré ICI, et pas plus bas avec `fini` : `tick()` s'exécute dès la ligne
// qui suit `setInterval`, donc AVANT les déclarations de la boucle d'attente.
// Lire `fini` depuis ce fondu lèverait une ReferenceError de zone morte au
// tout premier tick — un écran vide définitif, soit pire que le blocage
// qu'on corrige.
let bascule = false;
function poserEtape(step) {
  if (bascule) return;
  if (etapeAffichee === step) return;
  const premiere = etapeAffichee === null;
  etapeAffichee = step;
  const ecrire = () => {
    // Un fondu déjà programmé ne doit pas écraser « C'est prêt ! » : le
    // serveur a pu répondre pendant ces 280 ms.
    if (bascule) return;
    txt.textContent = step[1];
    sub.textContent = step[2];
    txt.classList.remove('fondu'); sub.classList.remove('fondu');
  };
  if (premiere) return ecrire();     // rien à fondre au premier affichage
  txt.classList.add('fondu'); sub.classList.add('fondu');
  setTimeout(ecrire, 280);           // la durée de la transition CSS
}

function tick() {
  const sec = (Date.now() - t0) / 1000;
  let step = STEPS[0];
  for (const s of STEPS) if (sec >= s[0]) step = s;
  poserEtape(step);
  const p = progressFor(sec);
  fill.style.width = p.toFixed(1) + '%';
  // Estimation honnête du temps restant (budget premier lancement : 45 s)
  if (sec > 8 && !dejaLance) {
    const left = Math.max(5, Math.round(45 - sec));
    pct.textContent = sec < 70 ? Math.round(p) + ' % · ≈ ' + left + ' s restantes' : Math.round(p) + ' %';
  } else {
    pct.textContent = Math.round(p) + ' %';
  }
}
const clock = setInterval(tick, 450);
tick();

// Croix de secours (fenêtre sans bordure) : ferme proprement pendant le boot
document.getElementById('bootClose').onclick = () => {
  try {
    const T = window.__TAURI__;
    const w = T && T.window && (T.window.getCurrentWindow || T.window.getCurrent).call(T.window);
    if (w) w.close(); else window.close();
  } catch (e) { window.close(); }
};

// ── Une sonde SANS délai pouvait figer le démarrage pour toujours ──
//
// `fetch` n'abandonne pas tout seul. Quand le serveur accepte la connexion
// mais ne répond pas — base embarquée encore en train de s'initialiser,
// sidecar à moitié levé — la promesse ne se règle JAMAIS : ni `done()`, ni
// `retry()`. Et comme `tries` n'avance que dans `retry()`, la limite des 300
// essais n'était jamais atteinte : le diagnostic ne s'affichait pas, la
// barre montait à 94 % et y restait. Un écran de démarrage éternel, sans un
// mot.
//
// Six secondes par sonde : largement au-dessus d'un `/api/health` local, qui
// répond en millisecondes dès qu'il écoute. Au-delà, ce n'est plus de la
// lenteur, c'est une connexion qui ne reviendra pas — on relance.
const DELAI_SONDE = 6000;
function sonder() {
  if (typeof AbortController !== 'function') {
    return jetonPret.then(() => fetch(urlSante(), { cache: 'no-store' }));
  }
  const ctrl = new AbortController();
  const minuteur = setTimeout(() => ctrl.abort(), DELAI_SONDE);
  return jetonPret.then(() => fetch(urlSante(), { cache: 'no-store', signal: ctrl.signal }))
    .finally(() => clearTimeout(minuteur));
}
function urlSante() {
  return APP + '/api/health' + (jeton ? '?lancement=' + encodeURIComponent(jeton) : '');
}

// ── DSK-12 : « quelque chose répond » n'est pas « Inko répond » ──
// N'importe quel 200 sur 127.0.0.1:8088 ouvrait l'app : un autre programme
// installé sur ce port (serveur de dev, autre logiciel), ou une ancienne
// instance d'Inko restée en mémoire après une mise à jour, recevait la
// fenêtre — et les cookies de session avec. On exige désormais la réponse
// d'Inko (`ok: true`) et, quand l'app connaît sa version, la MÊME version.
// Le contrôle fort est un secret tiré à chaque lancement par l'app
// (commande `jeton_lancement`) et remis au seul serveur qu'elle démarre.
let versionApp = null;
let jeton = null;
const jetonPret = (async () => {
  try {
    const T = window.__TAURI__;
    if (T && T.app && typeof T.app.getVersion === 'function') versionApp = await T.app.getVersion().catch(() => null);
    if (T && T.core && typeof T.core.invoke === 'function') jeton = await T.core.invoke('jeton_lancement').catch(() => null);
  } catch (e) { /* hors de l'app : pas de contrôle */ }
})();
let intrus = 0;            // réponses 200 qui ne sont pas celles d'Inko
let dernierIntrus = '';
async function estInko(r) {
  if (!r.ok) return false;
  const corps = await r.json().catch(() => null);
  if (!corps || corps.ok !== true) { intrus++; dernierIntrus = 'un autre programme'; return false; }
  if (versionApp && corps.version && corps.version !== versionApp) {
    intrus++; dernierIntrus = `Inko ${corps.version} (une ancienne instance)`; return false;
  }
  if (jeton && corps.lancement !== 'ok') {
    intrus++; dernierIntrus = corps.version ? `un autre serveur Inko (${corps.version})` : 'un autre serveur Inko'; return false;
  }
  return true;
}

// Un autre programme ne nous autorise pas à lire sa réponse : la sonde échoue comme si
// rien n'écoutait, et l'attente durait 150 s sans parler du port. Une demande sans
// lecture (`no-cors`) aboutit dès que quelque chose répond.
async function etranger() {
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const minuteur = ctrl && setTimeout(() => ctrl.abort(), 2000);
  try {
    await fetch(APP + '/', { mode: 'no-cors', cache: 'no-store', signal: ctrl ? ctrl.signal : undefined });
    intrus++; dernierIntrus = 'un autre programme';
  } catch (e) { /* rien n'écoute : le serveur démarre encore */ }
  finally { clearTimeout(minuteur); }
}

let tries = 0;
let fini = false;          // `done()` ne doit basculer qu'une fois
(function poll() {
  sonder()
    // `retry` n'est appelé QUE sur l'échec de la sonde. Avant, un `.catch`
    // unique couvrait aussi `done()` : la moindre erreur pendant la bascule
    // relançait l'attente en silence, au lieu de la signaler.
    .then(r => estInko(r).then(oui => { if (oui) done(); else retry(); }, retry), () => etranger().then(retry, retry));
  function done() {
    if (fini) return;
    fini = true;
    // La bascule est programmée AVANT les retouches d'affichage : le serveur
    // répond, donc l'app doit s'ouvrir même si une de ces lignes échoue.
    // Faire l'inverse ferait dépendre le démarrage de la décoration.
    setTimeout(() => location.replace(APP + '/accueil.html'), 350);
    try { localStorage.setItem('inko_deja_lance', '1'); } catch (e) { /* stockage bloqué */ }
    try {
      bascule = true;          // neutralise un fondu encore en attente
      clearInterval(clock);
      document.body.classList.add('pret');
      txt.textContent = 'C’est prêt !';
      sub.textContent = '';
      document.getElementById('err').style.display = 'none';
      fill.style.width = '100%';
      pct.textContent = '100 %';
    } catch (e) { /* l'ouverture est déjà programmée */ }
  }
  function retry() {
    // Un intrus ne s'en va pas tout seul : inutile d'attendre 150 s.
    if (intrus >= 20) {
      bascule = true;   // un fondu en attente n'écrase pas ce message
      clearInterval(clock);
      txt.classList.remove('fondu');
      txt.textContent = 'Le port d’Inko est occupé';
      sub.textContent = '';
      pct.textContent = '';
      document.getElementById('err').style.display = 'block';
      document.getElementById('errTitre').style.display = 'none';
      document.getElementById('diag').innerHTML = '';
      document.getElementById('errAide').innerHTML = 'L’adresse 127.0.0.1:8088 répond, mais c’est '
        + dernierIntrus.replace(/[<>&]/g, '') + ' et pas cette version d’Inko. '
        + 'Ferme le programme qui utilise ce port : Inko s’ouvrira tout seul.';
      // L'app relance son serveur dès que le port est libre : on continue de guetter.
      setTimeout(poll, 2000);
      return;
    }
    if (++tries > 300) {   // ~150 s : marge large pour les PC lents
      clearInterval(clock);
      txt.textContent = 'Impossible de démarrer';
      sub.textContent = '';
      pct.textContent = '';
      diagnostiquer();
      return;
    }
    setTimeout(poll, 500);
  }
})();

// ── Diagnostic de démarrage (audit AMEL-94) ─────────────────
// Trois causes produisaient le même écran : le sidecar Node qui n'a pas
// démarré, la base injoignable, ou aucune extension chargée. Les distinguer
// change complètement ce qu'il y a à faire — et /api/health sait déjà le
// dire (il renvoie 503 avec `db: "down"` quand seule la base manque).
async function diagnostiquer() {
  const zone = document.getElementById('diag');
  const aide = document.getElementById('errAide');
  document.getElementById('err').style.display = 'block';
  const ligne = (etat, quoi, detail) => {
    const s = etat === 'ok' ? '✓' : etat === 'warn' ? '!' : '✕';
    return `<div class="diag-l ${etat}"><b>${s}</b><span>${quoi}</span><i>${detail || ''}</i></div>`;
  };

  let sante = null, statut = 0;
  try {
    const r = await fetch(APP + '/api/health', { cache: 'no-store' });
    statut = r.status;
    sante = await r.json().catch(() => null);
  } catch (e) { statut = 0; }

  if (statut === 0) {
    // Rien ne répond : le serveur Node n'écoute pas. C'est la seule cause
    // qu'on ne peut PAS raffiner depuis ici — le journal, lui, le peut.
    zone.innerHTML = ligne('err', 'Serveur interne', 'ne répond pas')
      + ligne('warn', 'Base de données', 'non vérifiable')
      + ligne('warn', 'Extensions', 'non vérifiables');
    aide.innerHTML = 'Le serveur embarqué n’a pas démarré. Ferme Inko et relance-le. '
      + 'Si ça se reproduit, le journal détaillé est dans <b>%TEMP%\\inko-tauri.log</b> — '
      + 'il contient la ligne exacte qui a échoué.';
    return;
  }

  const baseOk = !!(sante && sante.db === 'up');
  let sources = null;
  try { sources = await (await fetch(APP + '/api/sources', { cache: 'no-store' })).json(); } catch (e) { sources = null; }

  zone.innerHTML = ligne('ok', 'Serveur interne', 'démarré')
    + ligne(baseOk ? 'ok' : 'err', 'Base de données', baseOk ? 'connectée' : (sante && sante.error) || 'injoignable')
    + ligne(Array.isArray(sources) && sources.length ? 'ok' : 'warn', 'Extensions',
            Array.isArray(sources) ? `${sources.length} chargée(s)` : 'non vérifiables');

  if (!baseOk) {
    aide.innerHTML = 'Le serveur tourne mais la base embarquée ne répond pas. '
      + 'C’est presque toujours une base restée verrouillée par une instance précédente : '
      + 'ferme Inko, attends dix secondes, relance. '
      + 'Journal : <b>%TEMP%\\inko-tauri.log</b>.';
  } else if (Array.isArray(sources) && !sources.length) {
    aide.innerHTML = 'Aucune source de lecture n’est chargée : l’app démarrerait sur un catalogue vide. '
      + 'Réinstalle Inko pour restaurer les extensions.';
  } else {
    // Tout répond mais la page n'a pas basculé : le blocage est ailleurs.
    aide.innerHTML = 'Tout semble en ordre côté serveur. Relance Inko ; '
      + 'si l’écran reste bloqué, signale-le avec <b>%TEMP%\\inko-tauri.log</b>.';
  }
}
