#!/usr/bin/env bash
# Remove tudo que o Ceres criou no Docker, inclusive os dados.
set -euo pipefail
cd "$(dirname "$0")/.."
echo "Isto APAGA os contêineres, os volumes (banco e fila) e as imagens do Ceres."
read -r -p "Digite 'remover ceres' para continuar: " resposta
[ "$resposta" = "remover ceres" ] || { echo "Cancelado."; exit 1; }
docker compose down --volumes --rmi local --remove-orphans
docker image rm ceres-teste 2>/dev/null || true
echo "Pronto. Falta só apagar a pasta: rm -rf $(pwd)"
