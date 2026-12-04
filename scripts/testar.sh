#!/usr/bin/env bash
# Roda typecheck e todos os testes dentro do Docker (o host não precisa de Node).
set -euo pipefail
cd "$(dirname "$0")/.."
docker build --target teste -t ceres-teste .
docker run --rm --network host \
  -e TESTCONTAINERS_HOST_OVERRIDE=127.0.0.1 \
  -v /var/run/docker.sock:/var/run/docker.sock \
  ceres-teste
