# SLO e qualidade

## Meta

**95% das requisições das rotas principais abaixo de 1 s** (p95 < 1000 ms em cada rota), com a revenda já tendo volume de um semestre de uso.

## Como medir

No servidor, com a pilha publicada:

```bash
cd ~/projects/ceres && bash scripts/testar-pilha.sh carga
```

- Cria a revenda descartável `teste-carga` com 5000 visitas e 5000 recomendações (50 produtores, 250 lavouras, datas nos últimos 150 dias), roda `ANALYZE` e apaga tudo no fim, mesmo com falha. As revendas de demonstração não são tocadas.
- `scripts/carga.mjs` (Node puro, sem dependência) simula 20 usuários simultâneos por 60 s, pelo nginx (`127.0.0.1:8120`), sorteando operações com pesos: leitura de comprovante 20%, lista de recomendações 15%, histórico 15%, registrar visita e emitir recomendação 15%, visitas da lavoura 10%, produtores 8%, lavouras 8%, assinatura 4%.
- Faz só 2 logins no total: o login tem limite de 20 por minuto por IP e 5 por minuto por conta.
- Sai com erro se alguma rota passar de 1 s no p95 ou se houver resposta de erro.
- Ajustes: `VISITAS`, `CONCORRENCIA` e `SEGUNDOS` no ambiente.

O gerador de carga roda no mesmo servidor (6 núcleos) e disputa CPU com a pilha: o resultado é conservador.

## Resultado (04/12/2026)

20 usuários simultâneos por 60 s; 279 requisições/s; 0 erros.

| Rota | Requisições | p50 (ms) | p95 (ms) | p99 (ms) | máx. (ms) |
|---|---:|---:|---:|---:|---:|
| GET /api/assinatura | 619 | 51 | 142 | 169 | 212 |
| GET /api/lavouras | 1242 | 51 | 127 | 161 | 218 |
| GET /api/lavouras/:id/historico | 2309 | 61 | 138 | 174 | 218 |
| GET /api/produtores | 1184 | 46 | 121 | 164 | 207 |
| GET /api/recomendacoes | 2270 | 120 | 191 | 218 | 243 |
| GET /api/recomendacoes/:protocolo | 3018 | 52 | 130 | 161 | 249 |
| GET /api/visitas?lavouraId= | 1522 | 53 | 126 | 159 | 214 |
| POST /api/visitas | 2293 | 51 | 132 | 169 | 228 |
| POST /api/visitas/:id/recomendacoes | 2293 | 75 | 154 | 195 | 246 |
| **todas** | 16750 | 65 | **153** | 193 | 249 |

**Meta atingida, com folga: p95 de 153 ms no geral e 191 ms na pior rota.**

## Ajustes que a medição justificou

1. **Lista de recomendações (migration 0009).** Na primeira medição, `GET /api/recomendacoes` teve p95 de 986 ms, no limite da meta e crescendo com o volume. O `EXPLAIN ANALYZE` mostrou 330 ms só no banco, convertendo o `conteudo` de cada uma das 6000 linhas em jsonb a cada leitura. Os campos da lista (nomes da lavoura, do produtor e da safra) viraram colunas geradas, calculadas uma vez na gravação. Sozinha, a requisição caiu de 350 ms para 32 ms, com o mesmo corpo byte a byte. O comprovante e o hash não mudam.
2. **Índice `visita (tenant_id, data)` (migration 0008)** para a apuração mensal da assinatura.
3. **`ANALYZE` depois do volume em massa.** Uma rodada iniciada logo após inserir as 5000 visitas, sem estatísticas, teve p95 de 5,4 s: o histórico chegou a 5 s e prendeu as 10 conexões do pool, atrasando todas as rotas. Com estatísticas, os planos do histórico executam em menos de 1 ms. Em produção o volume cresce aos poucos e o autoanalyze do PostgreSQL acompanha. Depois de uma importação em massa, rodar `ANALYZE`.

**Paginação não foi necessária.** Fica como próximo passo, com gatilho definido: a lista de recomendações devolve tudo, cerca de 190 bytes por recomendação (1,1 MB com 6000). Paginar quando uma revenda passar de ~20 mil recomendações ou quando o p95 da lista passar de 500 ms. Isso muda o contrato.

## Limites conhecidos

- Uma instância da API, com pool de 10 conexões. Uma consulta lenta ocupa o pool e atrasa as outras rotas, como no item 3.
- O limite de tentativas de login fica em memória: com mais de uma instância da API, precisa de armazenamento compartilhado.
- O teste de carga não mede o login (o scrypt é caro de propósito) nem o tempo até a notificação; o e2e cobre a notificação.

## Pirâmide de testes

| Nível | Quantidade | O que cobre | Onde roda |
|---|---:|---|---|
| Unidade | 29 (4 arquivos) | regras puras: validações, protocolo, hash e comprovante, histórico, assinatura, migrations | `npm test`, sem Docker |
| Integração | 34 (5 arquivos) | RLS e isolamento, papéis, fluxo central, outbox e worker com RabbitMQ real, idempotência, rodízio, anonimização (inclusive corrida), restrições do papel da API em usuário, assinatura, revenda de teste | `scripts/testar.sh` (Testcontainers) |
| E2E | 1 fluxo, 8 verificações | pilha publicada: visita, emissão, notificada pelo worker, comprovante íntegro, histórico, visão do produtor, assinatura, anonimização | `scripts/testar-pilha.sh e2e` |
| Carga | 1 cenário, 9 rotas | p95 por rota contra a meta | `scripts/testar-pilha.sh carga` |

A base é a unidade, mas a integração é quase do mesmo tamanho, e de propósito: isolamento por RLS, privilégios dos papéis, gatilhos e idempotência só são provados contra um PostgreSQL real. A regra nova vai para a unidade sempre que puder ser pura (como `calcularAssinatura`). O e2e é um só e percorre o caminho completo.

## CI

`.github/workflows/ci.yml` roda typecheck, unidade, integração (Testcontainers com o Docker do runner) e build a cada push na `main` e a cada pull request. Só passa a rodar quando o repositório existir no GitHub. O e2e e a carga precisam da pilha publicada e ficam fora do CI.
