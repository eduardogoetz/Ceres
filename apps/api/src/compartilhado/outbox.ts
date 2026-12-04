import type { ConfirmChannel } from 'amqplib';
import type pg from 'pg';
import { executarNoTenant } from './db.js';
import { FILA } from './fila.js';

export type Evento = { id: string; tenantId: string; tipo: string; payload: unknown };

let atendimentos = 0;

export type OpcoesRelay = {
  // Eventos publicados por tenant em cada rodada.
  lote: number;
  // Com a fila principal nesse tamanho, o relay espera: o rodízio acontece aqui, não atrás de um acúmulo na fila.
  // Perto de `lote`, um evento novo espera no máximo limiteFila + lote × tenants ativos.
  limiteFila: number;
  intervaloMs: number;
  // Evento publicado há mais que isso e ainda não concluído se perdeu no caminho: sai de novo.
  // Deve passar do tempo normal de fila mais retentativas, senão só gera entregas repetidas (inofensivas).
  prazoReplayMs: number;
};

// Uma rodada do relay: cada tenant com pendência (nova ou perdida) publica até `lote` eventos, em rodízio.
// Quem foi atendido há mais tempo (ou nunca) vai primeiro: um tenant novo não espera atrás do lote de quem está em pico.
// A publicação é confirmada pelo broker antes de marcar o evento; se falhar, a transação desfaz e o
// evento volta a sair na próxima rodada (pode duplicar; o consumidor é idempotente).
export async function publicarPendentes(
  pool: pg.Pool,
  canal: ConfirmChannel,
  opcoes: OpcoesRelay,
  atendidoEm: Map<string, number> = new Map(),
): Promise<number> {
  const { messageCount } = await canal.checkQueue(FILA);
  if (messageCount >= opcoes.limiteFila) return 0;
  const prazo = `${opcoes.prazoReplayMs} milliseconds`;
  const { rows: tenants } = await pool.query<{ tenant_id: string }>(
    'SELECT tenant_id FROM tenants_com_pendencia($1::interval) AS tenant_id',
    [prazo],
  );
  tenants.sort((a, b) => (atendidoEm.get(a.tenant_id) ?? 0) - (atendidoEm.get(b.tenant_id) ?? 0));
  let publicados = 0;
  for (const { tenant_id } of tenants) {
    const doTenant = await executarNoTenant(pool, tenant_id, async (client) => {
      const { rows: eventos } = await client.query<Evento>(
        `SELECT id, tenant_id AS "tenantId", tipo, payload FROM evento_outbox
         WHERE concluido_em IS NULL AND (processado_em IS NULL OR processado_em < now() - $2::interval)
         ORDER BY criado_em, id LIMIT $1 FOR UPDATE SKIP LOCKED`,
        [opcoes.lote, prazo],
      );
      if (!eventos.length) return 0;
      for (const evento of eventos) {
        canal.sendToQueue(FILA, Buffer.from(JSON.stringify(evento)), {
          persistent: true,
          messageId: evento.id,
          contentType: 'application/json',
        });
      }
      await canal.waitForConfirms();
      await client.query('UPDATE evento_outbox SET processado_em = now() WHERE id = ANY($1)', [eventos.map((e) => e.id)]);
      return eventos.length;
    });
    if (doTenant) atendidoEm.set(tenant_id, ++atendimentos);
    publicados += doTenant;
  }
  return publicados;
}

// shortcut: o relay consulta a outbox a cada intervaloMs; usar LISTEN/NOTIFY se a latência importar.
export function iniciarRelay(pool: pg.Pool, canal: ConfirmChannel, opcoes: OpcoesRelay): () => Promise<void> {
  let ativo = true;
  const atendidoEm = new Map<string, number>();
  let acordar = () => {};
  const esperar = () =>
    new Promise<void>((resolver) => {
      const relogio = setTimeout(resolver, opcoes.intervaloMs);
      acordar = () => (clearTimeout(relogio), resolver());
    });
  const laco = (async () => {
    while (ativo) {
      try {
        if ((await publicarPendentes(pool, canal, opcoes, atendidoEm)) > 0) continue;
      } catch (erro) {
        console.error('Relay da outbox falhou:', (erro as Error).message);
      }
      await esperar();
    }
  })();
  return async () => {
    ativo = false;
    acordar();
    await laco;
  };
}
