# Diário das fases

## Fase 0: scaffold (04/12/2026)

Entregue: monorepo, Docker Compose com web, api, worker, postgres e rabbitmq (mais o serviço `migrate`), e o caminho tela → `GET /api/saude` → PostgreSQL → tela.

Verificado no servidor: todos os serviços no ar, `/api/saude` respondendo 200 pela web, worker conectado à fila, typecheck, 4 testes de unidade e 2 de integração com Testcontainers.

Não verificado: renderização da tela em um navegador.
