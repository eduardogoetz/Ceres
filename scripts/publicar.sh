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
    if [ ! -f .env ]; then
      umask 077
      sed -e "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$(openssl rand -hex 24)/" \
          -e "s/^RABBITMQ_PASSWORD=.*/RABBITMQ_PASSWORD=$(openssl rand -hex 24)/" .env.example > .env
    fi
    docker compose up -d --build --wait web worker'
