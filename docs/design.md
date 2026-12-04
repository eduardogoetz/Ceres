# Design do Ceres

Direção: calmo e preciso como um app da Apple, com uma única marca própria: as curvas de nível (`CurvasDeNivel`), o desenho do terreno. Elas aparecem só no login e no topo da barra lateral; o resto é silencioso. Fonte do sistema, sem dependências.

## Problemas atuais que precisam sumir

1. Texto invisível: `color-scheme: light dark` sem fundo explícito deixa texto branco sobre fundo branco no tema escuro (login do celular sem rótulos; no PC só o botão verde aparece).
2. Campos cinza-escuro do navegador sobre página clara: tema misturado.
3. PC preso em coluna de 40rem no centro de 1900px; não há barra lateral, tabela nem uso da largura.
4. Login sem marca, sem título e sem dizer o que é o produto.
5. Abas "Produtores/Lavouras" e "Sair" são botões nativos sem estilo; aba ativa marcada só por negrito.
6. Listas são `li` com borda cinza `#8886`; sem cartões, sem hierarquia entre nome e dados.
7. Erro só com borda vermelha à esquerda; sem estados vazio e carregando.

## Tokens (CSS custom properties em `:root` e `[data-tema=escuro]`)

Sempre declarar `background` e `color` no `body`. Tema escuro vale por `prefers-color-scheme` e por `data-tema`.

| Token | Claro | Escuro | Uso |
|---|---|---|---|
| `--fundo` | `#F4F6F4` | `#0E1110` | página |
| `--superficie` | `#FFFFFF` | `#181C1A` | cartões, barra lateral, campos |
| `--superficie-2` | `#ECEFEC` | `#222725` | hover, faixa de tabela, esqueleto |
| `--linha` | `#DDE2DE` | `#2D3330` | bordas de 1px |
| `--texto` | `#161A17` | `#ECEFED` | texto principal |
| `--texto-2` | `#5A625C` | `#9DA69F` | texto secundário (≥ 4.5:1 nos dois) |
| `--acento` | `#1C7A47` | `#46B879` | botão primário, item ativo, foco |
| `--sobre-acento` | `#FFFFFF` | `#06200F` | texto sobre o acento |
| `--acento-suave` | `#E3F1E8` | `#16301F` | fundo do item ativo, selos |
| `--perigo` | `#C0362C` | `#FF7A6E` | excluir, erro |
| `--perigo-suave` | `#FBE9E7` | `#3A1714` | fundo da caixa de erro |
| `--alerta` | `#8A5A00` | `#E5B454` | carência, prazo |
| `--foco` | `0 0 0 3px` `--acento` a 35% | idem | anel de foco |

Contraste mínimo: texto 4.5:1, ícones e bordas de campo 3:1. Nada de cor como único sinal (ativo também muda peso e fundo).

## Tipografia

`font-family: -apple-system, BlinkMacSystemFont, "Segoe UI Variable", "Segoe UI", system-ui, Roboto, sans-serif`. Números com `font-variant-numeric: tabular-nums` (área, dose, data, protocolo).

| Papel | Celular | PC | Peso | Altura |
|---|---|---|---|---|
| Título da tela | 28px | 28px | 700, `letter-spacing: -0.02em` | 1.15 |
| Título de seção | 20px | 20px | 600 | 1.25 |
| Corpo | 17px | 15px | 400 | 1.45 |
| Rótulo de campo, cabeçalho de tabela | 15px | 13px | 500, `--texto-2` | 1.3 |
| Legenda | 13px | 12px | 400, `--texto-2` | 1.3 |

Sem maiúsculas em rótulos; frases em caixa de sentença. Campos nunca abaixo de 16px (evita zoom no iOS).

## Espaçamento, raios, sombras

- Escala 4px: 4, 8, 12, 16, 24, 32, 48. Margem lateral: 16px no celular, 32px no PC.
- Raios: 8px campos e botões; 12px cartões e tabelas; 20px cartão do login; 999px selos e segmentos.
- Sombra (só claro): cartão `0 1px 2px rgb(0 0 0 / .06)`; flutuante (barra inferior, menu) `0 8px 24px rgb(0 0 0 / .10)`. No escuro: sem sombra, `1px solid --linha`.
- Movimento: 150ms `ease-out` em hover e troca de aba; `prefers-reduced-motion` desliga.

## Leiaute

- Ponto de troca: `64rem` (já em `navegacao.ts`). Abaixo: celular; acima: PC.
- Celular 390x844: topo de 52px (marca compacta, revenda, tema, sair), conteúdo em uma coluna, barra inferior fixa.
- PC: barra lateral de 248px fixa + área principal com `max-width: 72rem`, título da tela à esquerda e ação primária à direita na mesma linha. Formulários limitados a 40rem.

## Componentes

**Login.** Tela inteira em `--fundo` com as curvas de nível em `--acento` a 12% de opacidade. Cartão central de 400px (PC) ou largura total sem cartão (celular), padding 32px. Topo: marca + "Ceres" 28/700 + "Visitas e recomendações agronômicas da sua revenda" em `--texto-2`. Campos Revenda, E-mail, Senha; botão "Entrar" largo. Erro acima do botão.

**Barra inferior (celular).** Altura 56px + `env(safe-area-inset-bottom)`; fundo `--superficie` a 85% com `backdrop-filter: blur(20px)`, borda superior `--linha`. Até 4 itens, ícone 24px sobre rótulo 11px/500, alvo ≥ 44x44. Ativo: ícone e rótulo em `--acento`. "Nova visita" é o destaque: pílula `--acento` de 48px atrás do ícone, texto `--sobre-acento`. Conteúdo ganha `padding-bottom` da barra.

**Barra lateral (PC).** `--superficie`, borda direita `--linha`, padding 16px. Topo com 96px das curvas de nível atrás da marca e do nome da revenda. Itens: 40px de altura, ícone 20px, raio 8px; hover `--superficie-2`; ativo `--acento-suave` + texto `--acento` 600. Rodapé: nome e papel do usuário, tema e sair como botões fantasma.

**Segmentos (cadastros no celular).** Trilho `--superficie-2` raio 999px, padding 2px; segmento ativo `--superficie` com sombra de cartão. Altura 36px, alvo de toque ainda 44px.

**Cartões.** `--superficie`, raio 12px, padding 16px, gap 12px entre cartões. Linha 1: nome 17/600; linha 2: dados em `--texto-2` 15px (cultura, área em ha, município); ações num menu "⋯" ou à direita. Cartão inteiro clicável quando leva a detalhe.

**Tabelas (PC).** Dentro de cartão de raio 12px. Cabeçalho 13/500 `--texto-2`, fundo `--superficie`, borda inferior `--linha`. Linhas de 48px, borda `--linha`, hover `--superficie-2`. Números alinhados à direita e tabulares. Ações na última coluna, visíveis sempre (não só no hover).

**Formulários.** Rótulo acima do campo, gap 6px; campos 44px, raio 8px, `--superficie`, borda `1px --linha` (contraste de 3:1 com o fundo via `--texto-2` a 40% se preciso); foco: borda `--acento` + `--foco`. Erro do campo: borda `--perigo` e texto 13px abaixo, ligado por `aria-describedby`. Botões no fim: primário à direita no PC, largo no celular.

**Botões.** 44px, raio 8px, padding 0 16px, 15/600. Primário: `--acento`/`--sobre-acento`, hover escurece 8%. Secundário: `--superficie-2`, texto `--texto`, sem borda. Fantasma: transparente, texto `--acento`. Perigo: texto `--perigo` sobre `--perigo-suave`; a confirmação usa o vermelho cheio. Desativado: opacidade .45. Ícone sozinho: 44x44 com `aria-label`.

**Estado vazio.** Centralizado no cartão, padding 48px: ícone da seção 40px em `--texto-2`, frase 17/600 ("Nenhum produtor cadastrado"), uma linha do que fazer, botão primário com a ação ("Cadastrar produtor"). Sem ilustração extra.

**Carregando.** Esqueletos com a forma final (3 cartões ou 5 linhas de tabela) em `--superficie-2`, pulso de opacidade 1→.5 em 1.2s; texto oculto "Carregando…" com `aria-busy`. Botão enviando: rótulo vira o verbo em curso ("Entrando…") e fica desativado.

**Erro.** Caixa `--perigo-suave`, raio 8px, padding 12px 16px, ícone de alerta + texto `--texto`, `role="alert"`. Diz o que aconteceu e o que fazer ("Revenda, e-mail ou senha incorretos. Confira e tente de novo."). Falha de rede inclui botão "Tentar de novo".

**Comprovante imprimível.** Tela: cartão de 40rem com cabeçalho (marca, revenda, "Recomendação técnica", protocolo 20/600 tabular), blocos Produtor/Lavoura/Safra em grade de 2 colunas, tabela de itens (produto, dose, unidade, carência), observações, agrônomo responsável com data e hora. Botão "Imprimir" no topo. `@media print`: A4, margem 15mm, fundo branco e texto preto em ambos os temas, sem navegação, sem botões, sem sombras, bordas `#000` a 30%, fonte 11pt, `break-inside: avoid` nos blocos, rodapé com protocolo e "página X".

## Acessibilidade e conferência

- Foco visível em tudo que é clicável; ordem de tabulação igual à visual; link "Pular para o conteúdo".
- Alvos ≥ 44x44 no celular; nada de hover como única forma de ver ação.
- Conferir cada tela em 390x844 e 1440x900, nos temas claro e escuro, com zoom de 200%.
