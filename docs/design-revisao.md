# Revisão de design (04/12/2026)

Conferido como agrônomo (agro-norte), PC 1900x1176 e celular 390x836, temas claro e escuro: nova visita, emissão, comprovante CER-2026-R24K3NML, recomendações, histórico, lavouras, produtores, safras e validação do formulário.

Atende a `docs/design.md`: tokens nos dois temas, barra lateral de 248px, barra inferior com destaque em "Nova visita", tabelas no PC e cartões no celular, estado vazio no histórico, `:focus-visible`, `prefers-reduced-motion`, esqueletos e `@page` A4 com margem de 15mm.

## Correções, por prioridade

1. **Comprovante: a tabela de itens quebra palavras no meio.** Aparece "Amplig/o", e os cabeçalhos ficam "Dos/e" e "Unidad/e". A causa é o `overflow-wrap: anywhere` herdado do `body`. É o documento legal e sai assim também na impressão. Corrigir com `.itens { overflow-wrap: normal }`, `white-space: nowrap` nas colunas Dose e Unidade e `min-width: 8rem` em Produto.
2. **Validação usa o balão nativo do navegador.** Aparece "Selecione um item da lista" sobre o campo, fora do padrão e diferente em cada navegador. Corrigir com `noValidate` no `form`, mensagem de 13px em `--perigo` abaixo do campo ligada por `aria-describedby` e foco no primeiro campo inválido. A mensagem diz o que fazer, por exemplo "Escolha a lavoura visitada".
3. **Comprovante no celular: a grade de 2 colunas quebra nomes.** Fica "Produtor Agro / Norte" e "Talhão / Demonstração". Abaixo de `30rem`, Produtor e Lavoura ocupam a largura toda; Safra e Data da visita continuam lado a lado.
4. **Verde demais em Recomendações.** "Nova visita" e "Consultar" são os dois primários; no celular são 3 elementos verdes, contando a pílula da barra. "Consultar" passa a secundário (`--superficie-2`). No celular, tirar "Nova visita" do cabeçalho, porque a barra inferior já leva lá.
5. **Segmentos dos cadastros no celular com 36px de altura.** Ficam abaixo do alvo de 44px. Corrigir com `min-height: 44px` nos `a` e o trilho visual de 36px via padding interno ou pseudo-elemento.
6. **Cabeçalho do celular repete e trunca.** Mostra "Agro Norte" e, abaixo, "Agrônomo Agro Norte, agrôn…". Deixar só a revenda (15/600) e o nome do usuário (13px `--texto-2`), sem o papel, e não truncar abaixo de 20 caracteres.
7. **Histórico.** O título da safra sai "Safra Safra 2026/27"; usar só o nome da safra. Com uma única lavoura, pré-selecioná-la em vez de mostrar o estado vazio "Escolha uma lavoura". No PC, aumentar o espaço entre o título e os filtros de 8px para 24px, como nas outras telas.
8. **Itens da recomendação no PC: 5 campos espremidos em uma linha.** A Dose fica com 76px e o exemplo de "Momento de aplicação" é cortado em "Ex.: pré-emergência,". Usar 2 linhas: Produto e Princípio ativo; Dose, Unidade e Momento (`grid-template-columns: 6rem 6rem 1fr`).
9. **Larguras desalinhadas em Nova visita no PC.** Os passos têm 48rem, o cartão da visita 40rem e o da recomendação 48rem, então as bordas direitas pulam entre as etapas. Usar 48rem para passos e cartões nas duas etapas.
10. **"Excluir" vermelho preenchido em toda linha das tabelas.** Fica ruidoso e convida ao clique errado. No PC, usar texto `--perigo` sem fundo, como o botão fantasma, ou mover as ações para o menu "⋯" que o celular já usa. A confirmação continua com o vermelho cheio.

## Não conferido

Tela de login (não saí da sessão para não derrubar os portais), papéis gerente e produtor, impressão real (só o CSS de `@media print`), esqueleto visível durante a carga, erro de rede, zoom de 200% e leitor de tela.
