# Ceres

SaaS multi-tenant de assistência técnica agronômica para revendas de insumos agrícolas: registra a visita à lavoura, emite a recomendação comprovável, notifica o produtor e preserva o histórico entre safras.

## Situação

| Fase | Conteúdo | Estado |
|------|----------|--------|
| 0 | Monorepo, Docker Compose, caminho tela → API → banco → tela | concluída |
| 1 | Autenticação, tenants, RLS, CRUD de produtores e lavouras | concluída |
| 2 | Visita, recomendação, comprovante, histórico | concluída |
| 3 | Outbox, fila, worker, notificação, idempotência, fair queuing | concluída |
| 4 | Testes de isolamento, idempotência e e2e, CI, SLO | concluída |

## Rodar pelo GitHub (Codespaces)

No repositório: **Code → Codespaces → Create codespace on main**. A pilha sobe sozinha e a porta 8120 abre no navegador (aba *Ports*). A senha de demonstração sai com `grep ^SENHA_DEMO= .env`. O Codespaces consome a cota gratuita da conta; pare-o quando terminar.

O GitHub Pages não serve para o Ceres: ele publica só arquivos estáticos, sem API, banco nem fila.

## Como subir

Requer Docker com Compose.

```bash
cp .env.example .env    # troque as senhas (só letras e números)
docker compose up -d --build --wait web worker
```

A interface fica em <http://127.0.0.1:8120>.

Com `SENHA_DEMO` preenchida no `.env`, existem as revendas `agro-norte` e `campo-sul`, cada uma com `agronomo@<revenda>.test`, `gerente@<revenda>.test` e `produtor@<revenda>.test`.

## Como rodar os testes

Com Docker (typecheck, unidade e integração com PostgreSQL real via Testcontainers):

```bash
scripts/testar.sh
```

E2E e carga, contra a pilha já no ar:

```bash
bash scripts/testar-pilha.sh e2e
bash scripts/testar-pilha.sh carga
```

Só typecheck e testes de unidade, com Node 24 e sem Docker:

```bash
npm ci && npm run typecheck && npm test
```

## Documentação

- [Arquitetura e decisões](docs/arquitetura.md)
- [Servidor: publicar, acessar e remover](docs/servidor.md)
- [Contrato da API](docs/contrato-api.md)
- [LGPD](docs/lgpd.md)
- [SLO, carga e pirâmide de testes](docs/slo.md)
- [Design da interface](docs/design.md)
- [Diário das fases](docs/fases.md)
