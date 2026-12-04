# Arquitetura

## Componentes

| Serviço | Papel |
|---------|-------|
| web | nginx com o React compilado; encaminha `/api` para a API |
| api | Fastify (REST) |
| worker | processo separado que consumirá a fila (Fase 3) |
| migrate | aplica as migrations SQL e termina |
| postgres | PostgreSQL 16 |
| rabbitmq | fila |

## Organização do código

```
apps/api/src/compartilhado/   infraestrutura comum (configuração, banco, migrations)
apps/api/src/<contexto>/      um diretório por contexto DDD, criado quando houver código
apps/web/                     interface React + Vite
db/migrations/                SQL versionado (NNNN_nome.sql)
```

Contextos: Identidade & Acesso, Assinaturas & Cobrança, Visitas & Recomendações, Domínio Agronômico.

## Decisões

- **npm workspaces**, sem ferramenta extra de monorepo.
- **API e worker no mesmo pacote e na mesma imagem**, com pontos de entrada separados. Compartilham o domínio.
- **Migrations próprias** (`compartilhado/migrations.ts`): arquivos SQL em ordem, uma transação por arquivo, trava contra execução concorrente. Migration aplicada não é editada; crie a próxima.
- **Só a web publica porta no host.** PostgreSQL e RabbitMQ ficam na rede interna do Compose.

## Isolamento entre tenants (regras para a Fase 1)

- A API conecta com um papel sem superusuário, sem `BYPASSRLS` e que não é dono das tabelas. Superusuário ignora RLS. Hoje a API usa `ceres_owner` porque ainda não há tabela de domínio; isso muda na Fase 1.
- As tabelas de domínio usam `FORCE ROW LEVEL SECURITY` e política com `USING` e `WITH CHECK`.
- `SET LOCAL` não aceita parâmetro: usar `SELECT set_config('app.current_tenant', $1, true)`, que tem o mesmo escopo de transação.
- Chaves estrangeiras entre tabelas de domínio incluem `tenant_id`, porque a checagem de FK não passa pela RLS.
