# Servidor

O Ceres roda isolado em um servidor próprio (`usuario@seu-servidor`):

- pasta própria: `~/projects/ceres`;
- projeto Compose `ceres`: contêineres, rede, volumes e imagens com esse prefixo;
- única porta no host: `127.0.0.1:8120`;
- nenhuma configuração do sistema, do firewall ou de outros projetos é alterada.

## Publicar (do PC)

```bash
scripts/publicar.sh usuario@seu-servidor
```

Copia o código por SSH e sobe a pilha. No `.env` do servidor, toda variável de `.env.example` que ainda falta ganha um valor aleatório: `POSTGRES_PASSWORD`, `RABBITMQ_PASSWORD`, `CERES_APP_PASSWORD`, `CERES_WORKER_PASSWORD`, `JWT_SECRET` e `SENHA_DEMO`. As variáveis que já existem não mudam. O serviço `migrate` aplica as migrations, define as senhas dos papéis `ceres_app` (API) e `ceres_worker` (worker) e cria as revendas de demonstração.

## Entrar com os usuários de demonstração

Revendas `agro-norte` e `campo-sul`, cada uma com `agronomo@<revenda>.test`, `gerente@<revenda>.test` e `produtor@<revenda>.test`. Para ver a senha:

```bash
ssh usuario@seu-servidor 'grep ^SENHA_DEMO= ~/projects/ceres/.env'
```

## Acessar do PC

```bash
ssh -L 8120:127.0.0.1:8120 usuario@seu-servidor
```

Com o túnel aberto: <http://localhost:8120>.

## Testar (no servidor)

```bash
cd ~/projects/ceres && scripts/testar.sh
```

O script monta o socket do Docker no contêiner de teste e usa a rede do host. Os bancos temporários do Testcontainers publicam uma porta aleatória enquanto o teste roda.

### E2E e carga contra a pilha publicada

```bash
cd ~/projects/ceres && bash scripts/testar-pilha.sh e2e     # fluxo central, notificação pelo worker e anonimização
cd ~/projects/ceres && bash scripts/testar-pilha.sh carga   # p95 por rota; resultado e método em docs/slo.md
```

Cada teste cria uma revenda descartável (`teste-e2e` ou `teste-carga`), marcada no banco como descartável, e a apaga no fim, mesmo com falha. As revendas de demonstração não são tocadas: a ferramenta (`apps/api/dist/revenda-teste.js`, rodada no contêiner `migrate` com o papel dono) só apaga revenda com essa marca. A senha da revenda de teste é aleatória e vai pela entrada padrão, sem aparecer em `ps` ou `docker inspect`. Os testes entram pelo nginx em `127.0.0.1:8120` e fazem poucos logins, abaixo do limite de 20 por minuto por IP. Na carga, `VISITAS`, `CONCORRENCIA` e `SEGUNDOS` ajustam o volume prévio, os usuários simultâneos e a duração.

## Remover tudo

```bash
cd ~/projects/ceres && scripts/remover.sh   # pede confirmação e apaga os dados
cd ~ && rm -rf ~/projects/ceres
```

Ficam no Docker apenas imagens públicas que podem ser usadas por outros projetos (`postgres:16-alpine`, `rabbitmq:4-alpine`, `node:24-alpine`, `nginx:alpine`, `testcontainers/ryuk`) e o cache de build.
