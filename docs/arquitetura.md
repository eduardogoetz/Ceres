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
apps/api/src/identidade/      Identidade & Acesso: login, senha (scrypt), JWT, dados de demonstração
apps/api/src/agronomico/      Domínio Agronômico: produtores, lavouras e safras
apps/api/src/visitas/         Visitas & Recomendações: visitas, comprovantes, histórico e trilha de acesso
apps/api/src/<contexto>/      demais contextos, criados quando houver código
apps/web/                     interface React + Vite
db/migrations/                SQL versionado (NNNN_nome.sql)
```

Contextos: Identidade & Acesso, Assinaturas & Cobrança, Visitas & Recomendações, Domínio Agronômico.

## Decisões

- **npm workspaces**, sem ferramenta extra de monorepo.
- **API e worker no mesmo pacote e na mesma imagem**, com pontos de entrada separados. Compartilham o domínio.
- **Migrations próprias** (`compartilhado/migrations.ts`): arquivos SQL em ordem, uma transação por arquivo, trava contra execução concorrente. Migration aplicada não é editada; crie a próxima.
- **Só a web publica porta no host.** PostgreSQL e RabbitMQ ficam na rede interna do Compose.

## Isolamento entre tenants

O tenant é a revenda. O banco isola; a aplicação nunca filtra por tenant.

- **Papéis do banco:**
  - `ceres_owner` (superusuário) é dono das tabelas e só o serviço `migrate` o usa.
  - `ceres_app` é o papel da API: sem superusuário, sem `BYPASSRLS` e sem ser dono. A senha vem de `CERES_APP_PASSWORD`, aplicada pelo `migrar.ts`.
  - `ceres_resolver` não tem login, tem `BYPASSRLS` e só `SELECT` em `revenda`. Ele é dono apenas de `resolver_revenda`.
- **A API recusa subir** se `ceres_app`, por si ou por papel de que seja membro (`pg_has_role`), for superusuário, tiver `BYPASSRLS` ou for dono de tabela.
- **RLS:** as tabelas `revenda`, `usuario`, `produtor`, `lavoura`, `safra`, `visita`, `recomendacao`, `item_recomendacao` e `acesso` usam `FORCE ROW LEVEL SECURITY`. A política tem `USING` e `WITH CHECK` com `tenant_id = current_setting('app.current_tenant')::uuid` (em `revenda`, a coluna é `id`). O `tenant_id` tem esse mesmo valor como padrão, então a aplicação não o informa.
- **Transação por requisição:** toda query de domínio roda em `executarNoTenant`, que abre a transação e chama `SELECT set_config('app.current_tenant', $1, true)`. `SET LOCAL` não aceita parâmetro. Sem tenant definido, a query falha em vez de devolver linhas.
- **FKs:** chaves estrangeiras entre tabelas de domínio incluem `tenant_id`, porque a checagem de FK não passa pela RLS.
- **Login:** `resolver_revenda(slug)` é `SECURITY DEFINER` e só converte o slug no id. Revenda inexistente consulta um tenant vazio e verifica um hash fictício, com o mesmo custo de senha errada. Revenda, e-mail e senha errados dão o mesmo 401.
- **Rate limit do login:**
  - Por IP: 20 por minuto. O IP é o que o nginx acrescenta ao `X-Forwarded-For`; a API confia só no salto imediato, então o cliente não forja o próprio IP.
  - Por revenda+e-mail: 5 por minuto.
  - O contador fica em memória; com mais de uma instância da API, passará para um store compartilhado.

## Decisões aceitas na revisão da Fase 1

- **O papel vale pelo token (8 h).** O JWT carrega `papel` e `tenant_id`, e a API não consulta o banco a cada requisição. Trocar o papel ou desativar um usuário só tem efeito quando o token expira.
- **`SENHA_DEMO` sempre existe no servidor.** O `publicar.sh` a gera como as demais senhas e ela fica no `.env` do servidor. Por isso as revendas de demonstração sempre existem lá.

## Visitas e recomendações (Fase 2)

- **Registros comprováveis:** `visita`, `recomendacao` e `item_recomendacao` só recebem `SELECT` e `INSERT` de `ceres_app`; `acesso` só recebe `INSERT`. O banco recusa `UPDATE` e `DELETE` neles. A FK de `visita` impede apagar lavoura com visitas (409). O gatilho `produtor_fixo_com_visitas` impede trocar o produtor de lavoura com visitas (409).
- **Comprovante congelado:** na emissão, a API monta o comprovante com os dados do momento e grava o JSON como texto em `recomendacao.conteudo`. Editar o cadastro depois não muda o comprovante. A leitura devolve esse texto mais `situacao` e `hash`.
- **Hash:** SHA-256 (hex) de `conteudo`. Para conferir, tire `situacao` e `hash` do comprovante recebido e aplique `JSON.stringify` mantendo a ordem das chaves.
- **Limite do hash:** o SHA-256 detecta corrupção acidental do conteúdo. Ele não detecta adulteração por quem tem acesso de dono ao banco (`ceres_owner`), que pode reescrever o conteúdo e o hash juntos. Provar contra esse caso exigiria assinatura com chave fora do banco ou registro do hash em terceiro.
- **Protocolo:** `CER-AAAA-XXXXXXXX`, com o ano da emissão e 8 caracteres sorteados por `crypto.randomInt` num alfabeto de 32 símbolos sem 0, O, 1 e I. É único no banco.
- **Itens:** ficam no JSON congelado (é o que vale) e também em `item_recomendacao`, para consultas futuras.
- **Produtor:** `usuario.produtor_id` liga o usuário de papel `produtor` a um produtor do mesmo tenant. A recomendação guarda o `produtor_id` da emissão. O produtor lê só as recomendações emitidas para ele; as outras dão 404. Esse filtro é de papel dentro do tenant; o isolamento entre tenants continua com a RLS. Visitas, safras e histórico dão 403 ao produtor.
- **Trilha LGPD:** a emissão e cada leitura bem-sucedida de comprovante (`recomendacao:<protocolo>`) e de histórico (`historico:<lavouraId>`) gravam em `acesso` o usuário, o recurso e o instante, na mesma transação. A API não lê `acesso`.
- **Data da visita:** não pode ser futura. "Hoje" é a data em `America/Sao_Paulo`.
- **Situação:** toda recomendação nasce `emitida`. Como `ceres_app` não altera `recomendacao`, a passagem para `notificada` (Fase 3) vai precisar de um caminho próprio no banco.
