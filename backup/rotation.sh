#!/usr/bin/env bash
# Rotation dans le dépôt privé (noms préfixés AAAA-MM-JJ, triés par nom) :
# 30 sauvegardes quotidiennes, plus une copie le 1er de chaque mois gardée 12 mois.
set -euo pipefail
cd "${1:-.}"
mkdir -p quotidien mensuel
latest=$(ls quotidien/*.enc 2>/dev/null | sort -r | head -1 || true)
if [ -n "$latest" ] && [ "$(date -u +%d)" = "01" ]; then cp "$latest" "mensuel/$(basename "$latest")"; fi
ls quotidien/*.enc 2>/dev/null | sort -r | tail -n +31 | xargs -r rm -f --
ls mensuel/*.enc 2>/dev/null | sort -r | tail -n +13 | xargs -r rm -f --
