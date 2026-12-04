import type { Channel, ConfirmChannel } from 'amqplib';

export const FILA = 'notificacao';
export const FILA_RETENTATIVA = 'notificacao.retentativa';
export const FILA_MORTA = 'notificacao.morta';
const CABECALHO_TENTATIVA = 'x-tentativa';

// Mensagem que nunca vai dar certo (evento inválido, registro inexistente): vai direto para a fila morta.
export class ErroPermanente extends Error {}
// Falha do gateway de envio: só ela gasta tentativa. A mensagem não deve trazer dados pessoais (vai para o log).
export class ErroDeEnvio extends Error {}

// A mensagem que falha espera esperaMs na fila de retentativa e expira de volta para a principal.
// O TTL é da fila: mudar esperaMs exige apagar notificacao.retentativa (o broker recusa redeclarar diferente).
// Se o broker perder a mensagem na expiração, o replay da outbox a publica de novo.
export async function declararFilas(canal: Channel, esperaMs: number): Promise<void> {
  await canal.assertQueue(FILA, { durable: true });
  await canal.assertQueue(FILA_RETENTATIVA, {
    durable: true,
    messageTtl: esperaMs,
    deadLetterExchange: '',
    deadLetterRoutingKey: FILA,
  });
  await canal.assertQueue(FILA_MORTA, { durable: true });
}

// Erro de fora da aplicação (banco, rede) pode ecoar dados: o log leva só código ou classe.
function descrever(erro: unknown): string {
  if (erro instanceof ErroPermanente || erro instanceof ErroDeEnvio) return erro.message;
  return String((erro as { code?: unknown })?.code ?? (erro as Error)?.name ?? 'erro desconhecido');
}

const esperar = (ms: number) => new Promise((resolver) => setTimeout(resolver, ms));

export type Consumidor = {
  processar(conteudo: unknown): Promise<unknown>;
  // Chamado antes de mandar para a fila morta. Se falhar, a mensagem volta para a fila.
  desistir(conteudo: unknown): Promise<unknown>;
};

// Consome uma mensagem por vez:
// - falha do gateway vai para a retentativa até `tentativas` e então para a fila morta;
// - erro permanente vai direto para a fila morta;
// - erro de infraestrutura não gasta tentativa: após esperaMs a mensagem volta para a fila.
// O ack só sai depois de o broker confirmar a cópia: a mensagem nunca some.
export async function consumir(
  canal: ConfirmChannel,
  opcoes: { tentativas: number; esperaMs: number },
  consumidor: Consumidor,
): Promise<() => Promise<void>> {
  await canal.prefetch(1);
  let emAndamento = Promise.resolve();
  const { consumerTag } = await canal.consume(FILA, (mensagem) => {
    if (!mensagem) return;
    const id = mensagem.properties.messageId;
    emAndamento = (async () => {
      let conteudo: unknown;
      try {
        try {
          conteudo = JSON.parse(mensagem.content.toString());
        } catch {
          throw new ErroPermanente(`Mensagem ${id} não é JSON`);
        }
        await consumidor.processar(conteudo);
        canal.ack(mensagem);
        return;
      } catch (erro) {
        if (!(erro instanceof ErroPermanente || erro instanceof ErroDeEnvio)) {
          console.error(`Mensagem ${id} volta para a fila (infraestrutura: ${descrever(erro)})`);
          await esperar(opcoes.esperaMs);
          canal.nack(mensagem, false, true);
          return;
        }
        const anteriores = Number(mensagem.properties.headers?.[CABECALHO_TENTATIVA] ?? 0);
        const tentativa = erro instanceof ErroDeEnvio ? anteriores + 1 : opcoes.tentativas;
        const destino = tentativa < opcoes.tentativas ? FILA_RETENTATIVA : FILA_MORTA;
        console.error(`Mensagem ${id} falhou (tentativa ${tentativa}, vai para ${destino}): ${descrever(erro)}`);
        if (destino === FILA_MORTA) await consumidor.desistir(conteudo);
        canal.sendToQueue(destino, mensagem.content, {
          persistent: true,
          messageId: id,
          contentType: mensagem.properties.contentType,
          headers: { [CABECALHO_TENTATIVA]: tentativa },
        });
        await canal.waitForConfirms();
        canal.ack(mensagem);
      }
    })().catch((erro: unknown) => {
      // Sem ack nem nack, prefetch(1) pararia o consumo de todos os tenants.
      console.error(`Mensagem ${id} volta para a fila (encaminhamento falhou: ${descrever(erro)})`);
      try {
        canal.nack(mensagem, false, true);
      } catch {
        // Canal fechado: o broker devolve a mensagem e o worker sai pelo handler de close.
      }
    });
  });
  return async () => {
    await canal.cancel(consumerTag);
    await emAndamento;
  };
}
