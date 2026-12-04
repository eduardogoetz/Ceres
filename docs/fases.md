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

## Fase 3: outbox, fila, worker e notificação (04/12/2026)

Entregue: outbox transacional, relay e consumidor no worker, idempotência garantida no banco, rodízio por tenant, retentativas, fila morta, replay de eventos sem notificação e envio simulado. Revisão com 7 achados, corrigidos (o envio ao gateway é pelo menos uma vez, com chave de idempotência).

Verificado no servidor: typecheck, 23 testes de unidade e 28 de integração com PostgreSQL e RabbitMQ reais; uma recomendação emitida pela pilha publicada chegou a `notificada`.

Limites conhecidos: nenhum gateway real; o teste de rodízio depende de tempo.

## Fase 4: qualidade, LGPD, assinatura e SLO (04/12/2026)

Entregue: anonimização do titular, assinatura por agrônomo ativo com excedente de visitas, e2e e teste de carga contra a pilha publicada, workflow de CI, `lgpd.md` e `slo.md`. Revisão final com 8 achados de backend, corrigidos, e 5 de interface, 4 corrigidos e 1 em parte (o seletor de mês ainda lista 24 meses).

Verificado no servidor: typecheck, 29 testes de unidade, 34 de integração, e2e com 8 verificações e carga com 20 usuários por 60 s, sem erros, p95 de 153 ms.

Não verificado: CI (depende do repositório), impressão real, leitor de tela, papel produtor no navegador. O prazo de guarda do receituário citado em `lgpd.md` precisa de confirmação jurídica.
