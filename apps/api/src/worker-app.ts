import type { ChannelModel, ConfirmChannel } from 'amqplib';
import type pg from 'pg';
import { consumir, declararFilas } from './compartilhado/fila.js';
import { iniciarRelay, type OpcoesRelay } from './compartilhado/outbox.js';
import { concluirEventoMorto, notificarRecomendacao, type Notificador } from './visitas/notificacao.js';

export type OpcoesWorker = OpcoesRelay & { tentativas: number; esperaRetentativaMs: number };

export const OPCOES_PADRAO: OpcoesWorker = {
  lote: 10,
  limiteFila: 10,
  intervaloMs: 500,
  prazoReplayMs: 10 * 60_000,
  tentativas: 5,
  esperaRetentativaMs: 10_000,
};

// Relay e consumidor em canais separados: as confirmações de um não esperam pelas do outro.
export async function iniciarWorker(
  pool: pg.Pool,
  conexao: ChannelModel,
  notificador: Notificador,
  opcoes: OpcoesWorker = OPCOES_PADRAO,
): Promise<() => Promise<void>> {
  let parando = false;
  const abrirCanal = async (nome: string): Promise<ConfirmChannel> => {
    const canal = await conexao.createConfirmChannel();
    canal.on('error', (erro: Error) => console.error(`Erro no canal ${nome}:`, erro.message));
    canal.on('close', () => {
      if (parando) return;
      // Canal fechado pelo broker: sair deixa o Docker reiniciar o worker com canais novos.
      console.error(`Canal ${nome} fechado pelo broker; encerrando o worker`);
      process.exit(1);
    });
    return canal;
  };
  const canalRelay = await abrirCanal('relay');
  const canalConsumo = await abrirCanal('consumo');
  await declararFilas(canalRelay, opcoes.esperaRetentativaMs);
  const pararRelay = iniciarRelay(pool, canalRelay, opcoes);
  const pararConsumo = await consumir(
    canalConsumo,
    { tentativas: opcoes.tentativas, esperaMs: opcoes.esperaRetentativaMs },
    {
      processar: async (evento) => {
        const resultado = await notificarRecomendacao(pool, evento, notificador);
        console.log(`Evento ${(evento as { id: string }).id}: ${resultado}`);
      },
      desistir: (evento) => concluirEventoMorto(pool, evento),
    },
  );
  return async () => {
    parando = true;
    await Promise.all([pararRelay(), pararConsumo()]);
    await Promise.all([canalRelay.close(), canalConsumo.close()]);
  };
}
