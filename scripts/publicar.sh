#!/usr/bin/env bash
# Envia o código para o servidor e sobe a pilha. Uso: scripts/publicar.sh [usuario@host]
set -euo pipefail
cd "$(dirname "$0")/.."
destino="${1:?uso: scripts/publicar.sh usuario@host}"

tar czf - --exclude=node_modules --exclude=dist --exclude=.git --exclude=.env --exclude=.remember --exclude=.maestri . |
  ssh "$destino" 'set -e
    mkdir -p ~/projects/ceres && cd ~/projects/ceres
    rm -rf apps db docs scripts
    tar xzf -
    umask 077
    [ -f .env ] || grep -E "^WEB_(BIND|PORT)=" .env.example > .env
    # Variável ausente no .env ganha valor aleatório; as que já existem não mudam.
    for var in POSTGRES_PASSWORD RABBITMQ_PASSWORD CERES_APP_PASSWORD CERES_WORKER_PASSWORD JWT_SECRET SENHA_DEMO; do
      grep -q "^$var=" .env || echo "$var=$(openssl rand -hex 24)" >> .env
    done
    docker compose up -d --build --wait web worker'
