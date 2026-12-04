# Contrato da API

JSON em camelCase. Autenticação: `Authorization: Bearer <token>`. Erro: `{ "erro": "mensagem em português" }`.

Status: 400 entrada inválida, 401 sem token ou credencial errada, 403 papel sem permissão, 404 não existe **ou é de outro tenant**, 409 conflito, 422 referência inválida.

## Fase 1

### Autenticação

`POST /api/auth/login` `{ "revenda": "slug", "email", "senha" }` → 200
`{ "token", "usuario": { "nome", "papel" }, "revenda": { "nome" } }`

JWT HS256, validade 8 h, claims `sub`, `tenant_id`, `papel` (`agronomo` | `gerente` | `produtor`). Revenda, e-mail ou senha errados dão o mesmo 401.

### Produtores (papéis `agronomo` e `gerente`; `produtor` recebe 403)

Objeto: `{ "id", "nome", "telefone", "email": string | null }`

`GET /api/produtores` (lista) · `POST` (201) · `GET /api/produtores/:id` · `PUT /:id` · `DELETE /:id` (204; 409 se tiver lavouras)

`nome` e `telefone` obrigatórios.

### Lavouras (mesmos papéis)

Objeto: `{ "id", "produtorId", "nome", "cultura", "areaHa": number, "municipio" }`

`GET /api/lavouras?produtorId=` (filtro opcional) · `POST` (201) · `GET /:id` · `PUT /:id` · `DELETE /:id` (204)

Todos obrigatórios; `areaHa` > 0; `produtorId` inexistente no tenant dá 422.

### Dados de demonstração

Revendas `agro-norte` e `campo-sul`. Em cada uma: `agronomo@<slug>.test`, `gerente@<slug>.test`, `produtor@<slug>.test`, senha vinda de `SENHA_DEMO`.

## Fase 2

Registros comprováveis: visita, recomendação e itens não são editados nem apagados (o papel da API não tem `UPDATE`/`DELETE` neles). Excluir lavoura com visitas, ou trocar o produtor dela, dá 409.

Papéis: `agronomo` registra visita e emite recomendação; `agronomo` e `gerente` leem tudo do tenant; `produtor` lê somente recomendações das próprias lavouras (recomendação alheia: 404; rotas que o papel não usa: 403). `POST` de safra: `agronomo` e `gerente`.

### Safras

`{ "id", "nome", "inicio": "AAAA-MM-DD", "fim": "AAAA-MM-DD" }` · `GET /api/safras` · `POST /api/safras` (201; 409 nome repetido; `fim` > `inicio`)

### Visitas

`{ "id", "lavouraId", "safraId", "data": "AAAA-MM-DD", "diagnostico", "agronomoNome" }`

`POST /api/visitas` `{ lavouraId, safraId, data, diagnostico }` (201; referência inexistente 422; agrônomo vem do token; data futura 400)
`GET /api/visitas?lavouraId=` · `GET /api/visitas/:id`

### Recomendações

`POST /api/visitas/:id/recomendacoes` `{ "itens": [ { "produto", "principioAtivo", "dose": number > 0, "unidade": "L/ha" | "kg/ha", "momento" } ] }` (ao menos 1 item) → 201 com o comprovante.

`GET /api/recomendacoes` → lista `{ "protocolo", "emitidaEm", "situacao", "lavouraNome", "produtorNome", "safraNome" }`, mais recentes primeiro.

`GET /api/recomendacoes/:protocolo` → comprovante:

```
{ "protocolo", "situacao": "emitida" | "notificada", "emitidaEm", "hash",
  "revenda": { "nome" }, "agronomo": { "nome", "crea" },
  "produtor": { "nome" }, "lavoura": { "id", "nome", "cultura", "areaHa", "municipio" },
  "safra": { "nome" }, "visita": { "data", "diagnostico" },
  "itens": [ ... ], "notaLgpd" }
```

`protocolo` único e não sequencial, formato `CER-AAAA-XXXXXXXX`. O conteúdo é congelado na emissão (editar cadastro depois não muda o comprovante) e `hash` é o SHA-256 dele.

### Histórico

`GET /api/lavouras/:id/historico?safraId=` →
`{ "lavoura": Lavoura, "safras": [ { "id", "nome", "visitas": [ { ...Visita, "recomendacoes": [ { "protocolo", "emitidaEm", "situacao", "itens" } ] } ] } ] }`, mais recentes primeiro.

### LGPD

Toda leitura de comprovante e de histórico grava trilha de acesso (usuário, recurso, instante). `notaLgpd` informa finalidade e base legal.

### Demonstração

O agrônomo tem CREA fictício. O usuário `produtor@<slug>.test` é ligado a um produtor de demonstração com uma lavoura e uma safra.

## Fase 3

- Emitir recomendação grava recomendação e `evento_outbox` (`id`, `tenant_id`, `tipo`, `payload`, `processado_em`) na **mesma transação**. O payload leva identificadores, sem dados pessoais.
- O worker faz o relay (outbox → RabbitMQ, com confirmação de publicação) e o consumo. Papel de banco próprio, sem `BYPASSRLS`: descobre os tenants com pendência por uma função mínima e trabalha em cada um com o tenant setado.
- Idempotência por id do evento: processar 2x produz 1 notificação, garantido por restrição no banco, inclusive com entregas concorrentes.
- Fair queuing: rodízio por tenant; um pico de uma revenda não atrasa as outras (teste: 100 eventos de A e 1 de B, B sai entre os primeiros).
- Falha no envio: novas tentativas com limite; depois, fila de mensagens mortas.
- Envio simulado (sem gateway real), atrás de uma interface. Notificação registra canal e instante, sem copiar o telefone em log.
- Após notificar, `situacao` vira `notificada`. O comprovante ganha `"notificacao": { "canal", "enviadaEm" } | null`; o `hash` não muda.

## Fase 4

### Exclusão do titular (LGPD)

`POST /api/produtores/:id/anonimizar` (só `gerente`; 204; repetir é inofensivo). Apaga nome, telefone e e-mail do cadastro, desativa o usuário ligado ao produtor e impede novas notificações a ele. Os comprovantes já emitidos são conservados como foram emitidos (guarda por obrigação legal), o que fica documentado em `docs/lgpd.md`. O objeto produtor ganha `"anonimizado": boolean`; produtor anonimizado não pode ser editado nem receber lavoura, visita ou recomendação nova (409). Nome e e-mail do usuário ligado a ele também são apagados.

### Assinatura (modelo, sem gateway)

`GET /api/assinatura?mes=AAAA-MM` (só `gerente`):
`{ "mes", "agronomosAtivos", "visitas", "franquiaVisitas", "visitasExcedentes", "valorAgronomosCentavos", "valorExcedenteCentavos", "totalCentavos" }`

Agrônomo ativo: registrou ao menos uma visita no mês (pela data da visita). Para um mês já cobrado não mudar depois, `POST /api/visitas` só aceita `data` do mês corrente ou do anterior, no horário de America/Sao_Paulo (fora disso, 400). Por revenda: 19900 centavos por agrônomo ativo, franquia de 40 visitas por agrônomo ativo (somada), 500 centavos por visita excedente.

### Qualidade

- E2E contra a pilha publicada: registrar visita → emitir → notificada → comprovante íntegro → histórico.
- Teste de carga sem dependência nova, medindo p95 das rotas principais; meta: 95% abaixo de 1 s. Resultado em `docs/slo.md`.
- CI em `.github/workflows/ci.yml` (typecheck, unidade, integração, build). Só roda quando o repositório existir.
- `docs/lgpd.md`: base legal por tratamento, minimização, papéis, trilha, criptografia em trânsito (o que falta: TLS na borda), exclusão.
