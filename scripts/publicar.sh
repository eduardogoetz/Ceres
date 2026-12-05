#!/usr/bin/env bash
# Envia o código para um servidor com Docker e sobe a pilha. Uso: scripts/publicar.sh usuario@host
set -euo pipefail
cd "$(dirname "$0")/.."
destino="${1:?uso: scripts/publicar.sh usuario@host}"

tar czf - --exclude=node_modules --exclude=dist --exclude=.git --exclude=.env --exclude=.remember --exclude=.maestri . |
  ssh "$destino" 'set -e
    mkdir -p ~/projects/ceres && cd ~/projects/ceres
    rm -rf apps db docs scripts .devcontainer
    tar xzf -
    bash scripts/iniciar.sh'
