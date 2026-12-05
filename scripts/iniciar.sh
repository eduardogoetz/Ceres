#!/usr/bin/env bash
# Cria o que faltar no .env (com valores aleatórios) e sobe a pilha. Usado no Codespaces e no servidor.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
[ -f .env ] || grep -E "^WEB_(BIND|PORT)=" .env.example > .env
# Variável ausente no .env ganha valor aleatório; as que já existem não mudam.
for var in POSTGRES_PASSWORD RABBITMQ_PASSWORD CERES_APP_PASSWORD CERES_WORKER_PASSWORD JWT_SECRET SENHA_DEMO; do
  grep -q "^$var=" .env || echo "$var=$(openssl rand -hex 24)" >> .env
done
docker compose up -d --build --wait web worker
echo "Ceres no ar na porta 8120. Senha de demonstração: grep ^SENHA_DEMO= .env"
