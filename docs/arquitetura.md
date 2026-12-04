# Arquitetura

## Componentes

| Serviço | Papel |
|---------|-------|
| web | nginx com o React compilado; encaminha `/api` para a API |
| api | Fastify (REST) |
| worker | processo separado: relay da outbox para a fila e envio das notificações |
| migrate | aplica as migrations SQL e termina |
| postgres | PostgreSQL 16 |
| rabbitmq | fila |

## Organização do código

```
apps/api/src/compartilhado/   infraestrutura comum (configuração, banco, migrations, outbox e fila)
apps/api/src/identidade/      Identidade & Acesso: login, senha (scrypt), JWT, dados de demonstração
apps/api/src/agronomico/      Domínio Agronômico: produtores, lavouras e safras
apps/api/src/visitas/         Visitas & Recomendações: visitas, comprovantes, histórico, trilha de acesso e notificação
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
  - `ceres_worker` é o papel do worker, com as mesmas restrições de `ceres_app` e a senha de `CERES_WORKER_PASSWORD`. O worker também recusa subir se ele puder ignorar a RLS.
  - `ceres_pendencias` não tem login, tem `BYPASSRLS` e só `SELECT` em `evento_outbox`. Ele é dono apenas de `tenants_com_pendencia`.
- **A API recusa subir** se `ceres_app`, por si ou por papel de que seja membro (`pg_has_role`), for superusuário, tiver `BYPASSRLS` ou for dono de tabela.
- **RLS:** as tabelas `revenda`, `usuario`, `produtor`, `lavoura`, `safra`, `visita`, `recomendacao`, `item_recomendacao`, `acesso`, `evento_outbox` e `notificacao` usam `FORCE ROW LEVEL SECURITY`. A política tem `USING` e `WITH CHECK` com `tenant_id = current_setting('app.current_tenant')::uuid` (em `revenda`, a coluna é `id`). O `tenant_id` tem esse mesmo valor como padrão, então a aplicação não o informa.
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
- **Hash:** SHA-256 (hex) de `conteudo`. Para conferir, tire `situacao`, `hash` e `notificacao` do comprovante recebido e aplique `JSON.stringify` mantendo a ordem das chaves.
- **Limite do hash:** o SHA-256 detecta corrupção acidental do conteúdo. Ele não detecta adulteração por quem tem acesso de dono ao banco (`ceres_owner`), que pode reescrever o conteúdo e o hash juntos. Provar contra esse caso exigiria assinatura com chave fora do banco ou registro do hash em terceiro.
- **Protocolo:** `CER-AAAA-XXXXXXXX`, com o ano da emissão e 8 caracteres sorteados por `crypto.randomInt` num alfabeto de 32 símbolos sem 0, O, 1 e I. É único no banco.
- **Itens:** ficam no JSON congelado (é o que vale) e também em `item_recomendacao`, para consultas futuras.
- **Produtor:** `usuario.produtor_id` liga o usuário de papel `produtor` a um produtor do mesmo tenant. A recomendação guarda o `produtor_id` da emissão. O produtor lê só as recomendações emitidas para ele; as outras dão 404. Esse filtro é de papel dentro do tenant; o isolamento entre tenants continua com a RLS. Visitas, safras e histórico dão 403 ao produtor.
- **Trilha LGPD:** a emissão e cada leitura bem-sucedida de comprovante (`recomendacao:<protocolo>`) e de histórico (`historico:<lavouraId>`) gravam em `acesso` o usuário, o recurso e o instante, na mesma transação. A API não lê `acesso`.
- **Data da visita:** não pode ser futura. "Hoje" é a data em `America/Sao_Paulo`.
- **Situação:** toda recomendação nasce `emitida`. `ceres_app` não altera `recomendacao`; só o worker passa a `notificada` (Fase 3).

## Notificação (Fase 3)

- **Outbox:** a emissão grava `recomendacao`, itens, trilha e `evento_outbox` na mesma transação. O evento é `recomendacao.emitida` e o payload é `{ recomendacaoId }`, sem dados pessoais. `ceres_app` só insere na outbox.
- **Worker:** usa o papel `ceres_worker`. A única leitura sem tenant é `tenants_com_pendencia(prazo)`, `SECURITY DEFINER`, que devolve só os ids dos tenants com evento pendente. Todo o resto roda em `executarNoTenant` com o tenant do evento, e a RLS isola. Em `recomendacao`, ele lê poucas colunas e só altera `situacao`. Em `produtor`, só lê o telefone.
- **Relay:** a cada rodada, cada tenant com pendência publica até 10 eventos (`FOR UPDATE SKIP LOCKED`) na fila `notificacao`. O relay espera a confirmação do broker e só então grava `processado_em`, na mesma transação. Se a publicação falhar, o evento sai de novo na rodada seguinte. A entrega é pelo menos uma vez, e o consumidor é idempotente. O relay consulta a outbox a cada 500 ms.
- **Nenhum evento se perde:** `evento_outbox.concluido_em` é gravado quando o evento é notificado, ou quando vai para a fila morta. Evento publicado há mais de 10 minutos e não concluído se perdeu depois do relay, por exemplo numa queda do broker durante a retentativa. Nesse caso, o relay o publica de novo.
- **Fair queuing:** o rodízio está no relay. Se a fila principal tem 10 mensagens ou mais (o tamanho do lote), o relay não começa a rodada. Em cada rodada, o tenant atendido há mais tempo vai primeiro. Assim um pico de uma revenda fica na outbox, e não na frente da fila. Um evento novo de outra revenda espera no máximo cerca de 20 mensagens (limite da fila mais um lote).
- **Idempotência:** `notificacao.evento_id` é `UNIQUE`. Uma trava `pg_advisory_xact_lock` pelo id do evento serializa entregas concorrentes. A segunda entrega vê a notificação já gravada e só confirma a mensagem, sem reenviar.
- **Envio pelo menos uma vez:** o envio fica atrás da interface `Notificador`. Hoje é simulado (canal `whatsapp-simulado`). Ele acontece dentro da transação, antes do commit. Se o commit falhar ou o worker cair depois de enviar, a nova entrega envia de novo. O banco continua com uma notificação só. O id do evento vai ao gateway como `chaveIdempotencia`, para que um gateway real descarte a repetição. A notificação grava canal e instante. O telefone não vai para tabela nem log.
- **Retentativas:** só a falha do gateway conta tentativa. A mensagem vai para `notificacao.retentativa`, cujo TTL (10 s) a devolve à fila principal, e o cabeçalho `x-tentativa` conta as tentativas. Na quinta falha, ela vai para `notificacao.morta`. Erro permanente (evento inválido, recomendação inexistente no tenant) vai direto para a fila morta. Erro de infraestrutura (banco fora do ar) não gasta tentativa: depois de 10 s, a mensagem volta para a fila. O ack só sai depois de o broker confirmar a cópia. Se o encaminhamento falhar, a mensagem volta para a fila.
- **Log sem dados pessoais:** o erro do gateway vira um erro sem o telefone, e a causa original não vai para o log. Erros de fora da aplicação aparecem só pelo código ou pela classe.
- **Canais:** se o broker fechar um canal do worker, o processo sai e o Docker o reinicia.
- **Comprovante:** após notificar, `situacao` é `notificada` e o comprovante traz `notificacao: { canal, enviadaEm }`. Os dois ficam fora do conteúdo congelado, então o `hash` não muda.
