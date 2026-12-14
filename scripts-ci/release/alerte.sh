#!/usr/bin/env bash
# ============================================================
# alerte.sh — une alerte = une issue, ouverte ou fermée
# ------------------------------------------------------------
# Même règle que « Sources health » (sources-health.yml), mise en commun :
# l'ISSUE porte l'état et la NOTIFICATION ne part que sur une transition.
#
#   · panne constatée, pas d'issue ouverte  → on l'ouvre   (1 notification)
#   · panne constatée, issue déjà ouverte   → rien         (0 notification)
#   · tout va bien, issue ouverte           → on la ferme  (1 notification)
#   · tout va bien, pas d'issue             → rien
#
# Une alerte qui sonne à chaque exécution tant que la panne dure, on apprend
# à la supprimer sans la lire — et la vraie, ensuite, part avec les autres.
#
# Usage (GH_TOKEN et GH_REPO dans l'environnement) :
#   scripts-ci/release/alerte.sh ouvrir <clé> "<titre>" <fichier-corps>
#   scripts-ci/release/alerte.sh fermer <clé> "<message de clôture>"
#
# La clé est écrite dans le corps en commentaire HTML : c'est elle, et non le
# titre, qui retrouve l'issue — un titre se corrige à la main, la clé non.
# ============================================================
set -euo pipefail

action="${1:?ouvrir|fermer}"
cle="${2:?clé de l alerte}"
marque="<!-- alerte: ${cle} -->"

gh label create alerte --color D93F0B --description "Ouverte et fermée par la surveillance automatique" >/dev/null 2>&1 || true

numero=$(gh issue list --label alerte --state open --limit 100 --json number,body \
  --jq "map(select(.body | contains(\"${marque}\"))) | .[0].number // empty")

case "$action" in
  ouvrir)
    titre="${3:?titre}"
    corps="${4:?fichier du corps}"
    if [ -n "$numero" ]; then
      echo "Alerte « ${cle} » déjà ouverte (#${numero}) : pas de nouvelle notification."
      exit 0
    fi
    { cat "$corps"; printf '\n\n%s\n' "$marque"; } > "${corps}.marque"
    gh issue create --title "$titre" --label alerte --body-file "${corps}.marque"
    ;;
  fermer)
    message="${3:-Rétabli : le dernier contrôle est revenu au vert.}"
    if [ -z "$numero" ]; then
      echo "Alerte « ${cle} » : rien d'ouvert, rien à faire."
      exit 0
    fi
    gh issue close "$numero" --comment "$message"
    echo "Alerte « ${cle} » fermée (#${numero})."
    ;;
  *)
    echo "action inconnue : $action" >&2
    exit 2
    ;;
esac
