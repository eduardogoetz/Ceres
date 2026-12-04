import type pg from 'pg';
import { ehUuid } from '../agronomico/regras.js';
import { executarNoTenant } from '../compartilhado/db.js';
import { ErroDeEnvio, ErroPermanente } from '../compartilhado/fila.js';
import type { Evento } from '../compartilhado/outbox.js';

export const EVENTO_EMITIDA = 'recomendacao.emitida';

// Gateway de envio. O envio é pelo menos uma vez: se o worker cair entre enviar e gravar, a mesma
// mensagem sai de novo com a mesma chaveIdempotencia (o id do evento), e o gateway deve descartar a repetida.
export interface Notificador {
  enviar(mensagem: { telefone: string; protocolo: string; chaveIdempotencia: string }): Promise<{ canal: string }>;
}

// shortcut: envio simulado; trocar por um gateway real (WhatsApp/SMS) atrás desta interface.
export const notificadorSimulado: Notificador = {
  enviar: async () => ({ canal: 'whatsapp-simulado' }),
};

function validarEvento(evento: unknown): (Evento & { recomendacaoId: string }) | null {
  const { id, tenantId, tipo, payload } = (evento ?? {}) as Partial<Evento>;
  const recomendacaoId = (payload as { recomendacaoId?: unknown } | null)?.recomendacaoId;
  if (tipo !== EVENTO_EMITIDA || !ehUuid(id) || !ehUuid(tenantId) || !ehUuid(recomendacaoId)) return null;
  return { id, tenantId, tipo, payload, recomendacaoId };
}

const concluir = (client: pg.PoolClient, eventoId: string) =>
  client.query('UPDATE evento_outbox SET concluido_em = clock_timestamp() WHERE id = $1 AND concluido_em IS NULL', [eventoId]);

// Roda com o tenant do evento: a RLS impede que um evento de um tenant toque a recomendação de outro.
export async function notificarRecomendacao(
  pool: pg.Pool,
  conteudo: unknown,
  notificador: Notificador,
): Promise<'notificada' | 'repetida' | 'suprimida'> {
  const evento = validarEvento(conteudo);
  if (!evento) throw new ErroPermanente('Evento inválido');
  return executarNoTenant(pool, evento.tenantId, async (client) => {
    // Entregas concorrentes do mesmo evento esperam aqui, e a segunda vê a notificação da primeira.
    // A garantia é o UNIQUE (evento_id); a trava só evita enviar duas vezes.
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [evento.id]);
    const { rowCount } = await client.query('SELECT 1 FROM notificacao WHERE evento_id = $1', [evento.id]);
    if (rowCount) {
      await concluir(client, evento.id);
      return 'repetida';
    }
    const { rows } = await client.query<{ protocolo: string; telefone: string; anonimizado: boolean }>(
      `SELECT r.protocolo, p.telefone, p.anonimizado_em IS NOT NULL AS anonimizado
       FROM recomendacao r JOIN produtor p ON p.id = r.produtor_id WHERE r.id = $1`,
      [evento.recomendacaoId],
    );
    if (!rows[0]) throw new ErroPermanente(`Recomendação do evento ${evento.id} não encontrada no tenant`);
    const { protocolo, telefone, anonimizado } = rows[0];
    // Titular anonimizado não recebe mais nada: o evento se encerra sem envio e a recomendação fica emitida.
    if (anonimizado) {
      await concluir(client, evento.id);
      return 'suprimida';
    }
    let canal: string;
    try {
      ({ canal } = await notificador.enviar({ telefone, protocolo, chaveIdempotencia: evento.id }));
    } catch (erro) {
      // A mensagem do gateway pode repetir o telefone: fica só na causa, que não vai para o log.
      throw new ErroDeEnvio(`Gateway recusou o envio do evento ${evento.id}`, { cause: erro });
    }
    await client.query(
      'INSERT INTO notificacao (evento_id, recomendacao_id, canal, enviada_em) VALUES ($1, $2, $3, clock_timestamp())',
      [evento.id, evento.recomendacaoId, canal],
    );
    await client.query("UPDATE recomendacao SET situacao = 'notificada' WHERE id = $1", [evento.recomendacaoId]);
    await concluir(client, evento.id);
    return 'notificada';
  });
}

// Antes da fila morta: o evento fica concluído e o replay da outbox não o publica de novo.
// Evento forjado com outro tenant não acha a linha (RLS) e não conclui nada.
export async function concluirEventoMorto(pool: pg.Pool, conteudo: unknown): Promise<void> {
  const { id, tenantId } = (conteudo ?? {}) as Partial<Evento>;
  if (!ehUuid(id) || !ehUuid(tenantId)) return;
  await executarNoTenant(pool, tenantId, (client) => concluir(client, id));
}
