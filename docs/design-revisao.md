# Revisão de design (04/12/2026, Assinatura e anonimização)

Validei as telas como gerente (agro-norte), no PC (1900x1176) e no celular (390x836), nos temas claro e escuro. Criei e anonimizei só o produtor descartável "Teste Descartável". O comprovante já mostra "WhatsApp (simulado)".

## Ainda falha

1. **O diálogo de anonimizar abre com o foco no botão destrutivo.** O foco começa em "Anonimizar produtor", então um Enter apaga dados sem volta. Isso vale no PC e no celular. Pôr o foco inicial em "Cancelar" (`autoFocus`). O botão vermelho continua à direita no PC e acima no celular.
2. **O foco se perde e não há aviso ao fechar o diálogo.** Depois de anonimizar ou cancelar, o foco vai para o `body`, e nada diz que a ação terminou. Ao cancelar, devolver o foco ao botão que abriu o diálogo. Ao concluir, levar o foco à linha do produtor e mostrar "Produtor anonimizado" num `role="status"`.
3. **"Excluir" ainda usa o `window.confirm` nativo.** Fica em `apps/web/src/Cadastro.tsx:116` e destoa do novo diálogo, além de não seguir o tema. Usar o mesmo `<dialog class="confirmacao">`: título "Excluir {nome}?", botões "Cancelar" e "Excluir", foco inicial em "Cancelar".
4. **Assinatura oferece meses anteriores à revenda.** O seletor lista 24 meses, até janeiro de 2025, e esses meses mostram "R$ 0,00" com "franquia de 0". Começar a lista no mês de criação da revenda. Um mês sem uso mostra o estado vazio "Sem cobrança em {mês}".
5. **Textos que exigem conta.** Trocar "0 além da franquia (2 visitas, franquia de 40)" por "2 de 40 visitas incluídas". Trocar "1 com visita no mês" por "1 agrônomo × R$ 199,00". No cartão do produtor anonimizado, trocar "Apagado, Apagado" por "Contato apagado".

## Não conferido

Se a "situação" se atualiza sozinha depois de emitir (pendência da rodada anterior), o papel produtor, a impressão real e o leitor de tela. As capturas do portal saíram borradas; conferi pelo DOM e pelos estilos calculados.
