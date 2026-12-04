#!/usr/bin/env bash
# E2E ou teste de carga contra a pilha publicada, no servidor. Uso: scripts/testar-pilha.sh e2e|carga
# Usa uma revenda descartável (teste-e2e ou teste-carga), criada no início e apagada no fim, mesmo com falha:
# as revendas de demonstração não são tocadas. Carga: VISITAS (volume prévio), CONCORRENCIA e SEGUNDOS no ambiente.
set -euo pipefail
cd "$(dirname "$0")/.."
teste="${1:-}"
[ "$teste" = e2e ] || [ "$teste" = carga ] || { echo "Uso: $0 e2e|carga" >&2; exit 2; }
revenda="teste-$teste"
senha="$(openssl rand -hex 16)"
bind="$(grep -E '^WEB_BIND=' .env | cut -d= -f2 || true)"
porta="$(grep -E '^WEB_PORT=' .env | cut -d= -f2 || true)"
[ -n "$bind" ] && [ "$bind" != 0.0.0.0 ] || bind=127.0.0.1

ferramenta() { docker compose run --rm --no-deps -T migrate node apps/api/dist/revenda-teste.js "$@"; }
trap 'ferramenta apagar "$revenda"' EXIT
volume=0
[ "$teste" = carga ] && volume="${VISITAS:-5000}"
# A senha vai pela entrada padrão: em argumento ou -e VAR=valor ficaria visível em ps e docker inspect.
echo "$senha" | ferramenta criar "$revenda" "$volume"

echo "$senha" | docker run --rm -i --network host -v "$PWD/scripts:/scripts:ro" \
  -e BASE="http://$bind:${porta:-8120}" -e REVENDA="$revenda" \
  -e CONCORRENCIA="${CONCORRENCIA:-20}" -e SEGUNDOS="${SEGUNDOS:-60}" \
  node:24-alpine node "/scripts/$teste.mjs"
