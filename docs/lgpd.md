# LGPD no Ceres

Como o Ceres trata dados pessoais. Os artigos citados são da Lei 13.709/2018 (LGPD). Este documento não substitui a análise jurídica de cada revenda.

## Papéis

- **Controladora:** cada revenda. Ela decide por que e como trata os dados dos produtores e dos próprios usuários.
- **Operador:** quem mantém o Ceres. Trata os dados só em nome da revenda e só para as finalidades abaixo.
- **Encarregado (DPO):** cada revenda indica o seu. O Ceres ainda não tem canal próprio para o titular; os pedidos chegam pela revenda.
- **Isolamento:** cada revenda é um tenant isolado por RLS no banco. Uma revenda não lê dados de outra, nem por erro da aplicação.

## Tratamentos e base legal

| Tratamento | Dados pessoais | Base legal |
|---|---|---|
| Cadastro do produtor | nome, telefone, e-mail (opcional) | execução de contrato com o titular (art. 7º, V) |
| Visita e recomendação (comprovante) | nome do produtor, nome e CREA do agrônomo, lavoura | cumprimento de obrigação legal ou regulatória (art. 7º, II): receituário agronômico |
| Notificação da recomendação | telefone, usado só no envio | execução de contrato (art. 7º, V) |
| Usuários e login | nome, e-mail, papel, CREA, hash da senha | execução de contrato (art. 7º, V) |
| Trilha de acesso | id do usuário, recurso lido, instante | legítimo interesse e segurança (art. 7º, IX; arts. 37 e 46) |
| Limite de tentativas de login | IP e revenda/e-mail digitados, só em memória por 1 minuto | legítimo interesse: segurança (art. 7º, IX) |
| Assinatura | nenhum: só contagens por mês | não se aplica |

O comprovante traz a nota (`notaLgpd`) com finalidade e base legal.

## Minimização

- O evento da outbox e a mensagem na fila levam só identificadores (`recomendacaoId`), nunca nome ou telefone.
- A notificação registra canal e instante; o telefone não é copiado para a tabela nem para o log. Um erro do gateway fica na causa da exceção, que não vai para o log.
- A trilha de acesso guarda o id do usuário, não o nome.
- O usuário produtor vê só as recomendações emitidas para ele.
- Os logs da API registram método, URL (ids e protocolos) e IP de origem, sem corpo da requisição.

## Trilha de acesso

Toda leitura de comprovante (inclusive a devolvida na emissão) e de histórico grava usuário, recurso e instante na tabela `acesso`. A anonimização também entra na trilha (`anonimizacao:<id do produtor>`). O papel da API só insere na trilha: não lê, não altera e não apaga. A consulta da trilha é feita pelo operador direto no banco, a pedido da revenda.

## Segurança e criptografia

- **Em trânsito:** hoje a interface fica em `127.0.0.1` no servidor e o acesso é por túnel SSH, que cifra o caminho até o PC. **Falta TLS na borda:** antes de expor o Ceres na rede ou na internet, colocar HTTPS (certificado válido e HSTS) na frente do nginx. Dentro da rede Docker (nginx, API, PostgreSQL, RabbitMQ) o tráfego não é cifrado; ele não sai do host.
- **Senhas:** scrypt com sal aleatório por usuário. Tokens JWT HS256 com validade de 8 h.
- **Banco:** a API e o worker usam papéis sem superusuário e sem `BYPASSRLS`, e recusam subir com um papel que ignore a RLS.
- **Em repouso:** os volumes do banco e da fila não são cifrados. Cifrar o disco do servidor ou o volume é pendência para produção.
- **Backups:** ainda não há. Quando houver, a exclusão abaixo precisa valer também para eles (prazo de expiração dos backups).

## Exclusão do titular

Pedido do produtor (art. 18, VI) atendido pela revenda com `POST /api/produtores/:id/anonimizar` (só o papel `gerente`):

- **Apagado do cadastro:** nome (vira "Titular anonimizado"), telefone (vazio) e e-mail (nulo). O produtor fica marcado como `anonimizado`.
- **Usuário ligado ao produtor:** desativado. Nome trocado por "Titular anonimizado" e e-mail por um endereço técnico (`anonimizado-<id>@anonimizado.invalid`). Ele não entra mais, e um token ainda válido não lê nenhuma recomendação.
- **Bloqueios:** o produtor anonimizado não pode ser editado nem receber lavoura, visita ou recomendação nova (409). O banco garante isso com gatilhos, não só a aplicação.
- **Notificações:** param. Um evento ainda na fila é encerrado sem envio, e a recomendação continua `emitida`.
- **Repetir o pedido** não muda nada e responde 204.

**O que é conservado, e por quê:** os comprovantes já emitidos ficam exatamente como foram emitidos, com o nome do produtor que constava na emissão e o mesmo hash. São o receituário agronômico, que a legislação de agrotóxicos (Lei 7.802/1989 e seu regulamento) manda guardar. A LGPD permite conservar dados para cumprir obrigação legal (art. 16, I). Também ficam, pelo mesmo motivo, os registros de que o comprovante depende e que podem identificar o titular:

- **a lavoura**, com nome, cultura, área e município. O nome de uma lavoura pode citar o titular (por exemplo, "Fazenda do João"); a revenda pode renomeá-la pela tela de cadastro;
- **as visitas**, cujo `diagnostico` é texto livre escrito pelo agrônomo e pode citar o titular;
- **a coluna `recomendacao.produtor_nome`** (migration 0009), cópia do nome que está no comprovante, usada na lista de recomendações. Ela é derivada do conteúdo congelado e sai junto com o comprovante quando ele for descartado;
- **a trilha de acesso**, que referencia o titular só por id.

O prazo de guarda do receituário deve ser confirmado pela assessoria jurídica da revenda. Expirado o prazo, os comprovantes podem ser descartados; o Ceres ainda não automatiza esse descarte.

## Dados de teste

O e2e e o teste de carga (`scripts/testar-pilha.sh`) usam revendas `teste-*`, criadas e apagadas por inteiro no fim, com o papel dono. Nenhum dado real ou das revendas de demonstração entra nelas, e revendas fora de `teste-*` nunca são apagadas pela ferramenta.
