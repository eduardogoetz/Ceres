# Revisão de design (04/12/2026, segunda rodada)

Revalidado como agrônomo (agro-norte), no PC (1900x1176) e no celular (390x836), nos temas claro e escuro. Emiti uma recomendação nova, `CER-2026-YKWNAXFA`, que chegou à situação "Produtor notificado".

As 10 correções da primeira rodada passaram:
- O comprovante não quebra palavras e, no celular, usa uma coluna para produtor e lavoura.
- Os erros aparecem abaixo do campo e o foco vai ao primeiro inválido.
- "Consultar" é botão secundário.
- Os segmentos dos cadastros têm 44px de altura.
- O cabeçalho do celular mostra a revenda e o nome do usuário.
- O histórico pré-seleciona a única lavoura e não repete "Safra".
- Os itens da recomendação ficam em 2 linhas, e passos e cartões usam a mesma largura, 48rem.
- "Excluir" aparece só como texto vermelho.

No escuro, o comprovante tem contraste de 5.68:1 no selo e de pelo menos 6:1 no resto.

## Ainda falha

1. **O comprovante mostra o identificador técnico do canal.** Aparece "por whatsapp-simulado em 04/12/2026, 19:22", na tela e na impressão. Em `apps/web/src/Recomendacoes.tsx:18`, `CANAIS` não tem `whatsapp-simulado`, e o código cai no valor cru. O texto deve vir sempre legível: mapear `whatsapp-simulado` para "WhatsApp (simulado)" e trocar o fallback por "mensagem".
2. **A situação não se atualiza depois de emitir.** O comprovante abre como "Emitida" e só passa a "Produtor notificado" depois de recarregar a página; a notificação chegou em poucos segundos. Enquanto a situação for "Emitida", recarregar a recomendação a cada 3s por até 30s e trocar o selo sem mover o leiaute. O texto de apoio deve ser "Notificando o produtor…" em `--texto-2`, com `aria-live="polite"`.

## Não conferido

Tela de login, papéis gerente e produtor, impressão real (só o CSS), erro de rede, zoom de 200% e leitor de tela. As capturas de tela do portal saíram borradas nesta rodada; o leiaute e as cores foram conferidos pelo DOM e por estilos computados.
