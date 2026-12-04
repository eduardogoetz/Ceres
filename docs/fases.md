# Diário das fases

## Fase 0: scaffold (04/12/2026)

Entregue: monorepo, Docker Compose com web, api, worker, postgres e rabbitmq (mais o serviço `migrate`), e o caminho tela → `GET /api/saude` → PostgreSQL → tela.

Verificado no servidor: todos os serviços no ar, `/api/saude` respondendo 200 pela web, worker conectado à fila, typecheck, 4 testes de unidade e 2 de integração com Testcontainers.

Não verificado: renderização da tela em um navegador.

## Fase 1: autenticação, tenants, RLS e CRUD (04/12/2026)

Entregue: login com JWT, três papéis, RLS em todas as tabelas de domínio, CRUD de produtores e lavouras, telas de login e cadastro, duas revendas de demonstração.

Revisão de isolamento e autenticação com 9 achados: 7 corrigidos no código e 2 registrados como decisões em `arquitetura.md`.

Verificado no servidor: typecheck, 11 testes de unidade e 13 de integração com PostgreSQL real; pela web, a revenda B recebe 404 no id de um produtor da revenda A.

Não verificado: as telas em um navegador, no celular e com leitor de tela; o tempo de resposta do login para revenda inexistente.

Pendente para as próximas fases: LGPD (trilha de acesso e exclusão do titular), filtro de lavouras por produtor na tela, rotas por URL.

## Fase 2: visita, recomendação, comprovante e histórico (04/12/2026)

Entregue: safras, visitas, recomendações imutáveis com protocolo e hash, comprovante imprimível com nota de LGPD, histórico por lavoura e safra, trilha de acesso e visão do produtor. Interface redesenhada para PC e celular conforme `design.md`.

Verificado no servidor: typecheck, 23 testes de unidade e 19 de integração (inclui o fluxo central ponta a ponta).

Revisão de UI: 10 correções em `design-revisao.md`. Não verificado: impressão real, leitor de tela, zoom de 200%.
