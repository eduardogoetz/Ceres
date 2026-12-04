# Servidor

O Ceres roda isolado em um servidor próprio (`usuario@seu-servidor`):

- pasta própria: `~/projects/ceres`;
- projeto Compose `ceres`: contêineres, rede, volumes e imagens com esse prefixo;
- única porta no host: `127.0.0.1:8120`;
- nenhuma configuração do sistema, do firewall ou de outros projetos é alterada.

## Publicar (do PC)

```bash
scripts/publicar.sh
```

Copia o código por SSH, cria o `.env` com senhas aleatórias na primeira vez e sobe a pilha.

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

## Remover tudo

```bash
cd ~/projects/ceres && scripts/remover.sh   # pede confirmação e apaga os dados
cd ~ && rm -rf ~/projects/ceres
```

Ficam no Docker apenas imagens públicas que podem ser usadas por outros projetos (`postgres:16-alpine`, `rabbitmq:4-alpine`, `node:24-alpine`, `nginx:alpine`, `testcontainers/ryuk`) e o cache de build.
