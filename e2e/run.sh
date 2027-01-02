#!/usr/bin/env bash
# Tests navigateur. Usage : bash e2e/run.sh [master | jNN | all]  (par défaut : master)
# Construit le site et le serveur en mémoire (même routeur que la fonction dmp-api), puis pilote Chromium via Playwright.
# Prérequis : Playwright disponible (require('playwright')). Aucune clé, aucun réseau externe.
set -uo pipefail
cd "$(dirname "$0")/.."
set -a; . ./.env.example; set +a
OUT=e2e/.build; rm -rf "$OUT"; mkdir -p "$OUT/site" e2e/out
VITE_BASE_PATH=/Dogui-Mart-Pro-SaaS-/ npx vite build --outDir "$OUT/site/Dogui-Mart-Pro-SaaS-" --emptyOutDir >/dev/null || exit 2
VITE_BASE_PATH=/ npx vite build --outDir "$OUT/local-site" --emptyOutDir >/dev/null || exit 2 # même application, servie à la racine par le serveur local (version Windows)
npx esbuild functions/dmp-local/src/main.ts --bundle --platform=node --format=cjs --outfile="$OUT/local.cjs" --log-level=error || exit 2
npx esbuild e2e/fake-cloud.ts --bundle --platform=node --format=cjs --outfile="$OUT/fake-cloud.cjs" --log-level=error || exit 2
npx esbuild e2e/entry.ts --bundle --platform=node --format=cjs --outfile="$OUT/server.cjs" --log-level=error || exit 2
run() { local f="$1"; [ -f "e2e/scenarios/$f.cjs" ] && f="e2e/scenarios/$f.cjs" || f="e2e/$f.cjs"; timeout "${E2E_TIMEOUT:-240}" node "$f"; }
case "${1:-master}" in
  all) rm -f e2e/out/all.txt; for f in e2e/scenarios/j*.cjs e2e/master.cjs e2e/master-modal.cjs e2e/caisse.cjs e2e/stock.cjs e2e/mouvements.cjs e2e/achats-depenses.cjs e2e/clients-promotions.cjs e2e/compta-finance.cjs e2e/logo.cjs e2e/shell.cjs e2e/tactile.cjs e2e/public.cjs e2e/settings.cjs e2e/recette.cjs e2e/fx3d.cjs e2e/recette3d.cjs e2e/kit0.cjs e2e/kit1.cjs e2e/kit2.cjs e2e/kit3.cjs e2e/kit4.cjs e2e/kit5.cjs e2e/kit6.cjs e2e/kit7.cjs e2e/kit8.cjs e2e/kit9.cjs e2e/kit10.cjs e2e/kit11.cjs e2e/kit12.cjs e2e/kit13.cjs e2e/kit13b.cjs e2e/kit14.cjs e2e/kitbundle.cjs e2e/kit15.cjs e2e/kit16.cjs e2e/kit17.cjs e2e/kit18.cjs e2e/kit19.cjs e2e/kit20.cjs e2e/kit20b.cjs e2e/kit20c.cjs e2e/kit21.cjs e2e/kit21b.cjs e2e/kit22.cjs e2e/kit23.cjs e2e/kit24.cjs e2e/kit25.cjs e2e/kit26.cjs e2e/kit27.cjs e2e/kit28.cjs e2e/kit29.cjs e2e/kit30.cjs e2e/facture-reception.cjs e2e/facture-numero-auto.cjs e2e/police-sidebar.cjs e2e/nav-mobile.cjs e2e/etiquettes.cjs e2e/prix-hors-ligne.cjs e2e/tarifs.cjs e2e/retrait-serie.cjs e2e/pertes.cjs e2e/peremption.cjs e2e/abimes.cjs e2e/demarque-rapport.cjs e2e/commande-texte.cjs e2e/etiquettes-promo.cjs; do n=$(basename "$f" .cjs); echo "=== $n" >> e2e/out/all.txt; out=$(timeout "${E2E_TIMEOUT:-240}" node "$f" 2>&1); echo "$out" | grep -E "^(OK|FAIL)|ERRORS|BAD|TOUT PASSE|ÉCHEC" | cut -c1-260 >> e2e/out/all.txt; echo "$out" | grep -qE "^(Error|TypeError|ReferenceError)|Node.js v" && echo "CRASH" >> e2e/out/all.txt; done; node e2e/check-baseline.cjs e2e/out/all.txt; exit $? ;;
  *) run "$1" ;;
esac
