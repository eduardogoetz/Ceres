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
