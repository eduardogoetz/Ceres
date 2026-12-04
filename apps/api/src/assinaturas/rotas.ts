import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { executarNoTenant } from '../compartilhado/db.js';
import { exigirPapel } from '../identidade/autenticacao.js';
import { calcularAssinatura, ehMes, PLANO_PADRAO, type Plano } from './regras.js';

// Nenhuma query filtra por tenant: executarNoTenant define o tenant e a RLS isola as linhas.
export async function registrarRotasAssinaturas(app: FastifyInstance, pool: pg.Pool): Promise<void> {
  app.get<{ Querystring: { mes?: string } }>('/api/assinatura', { preHandler: exigirPapel('gerente') }, async (requisicao, resposta) => {
    const { mes } = requisicao.query;
    if (!ehMes(mes)) return resposta.code(400).send({ erro: 'Informe mes no formato AAAA-MM' });
    return executarNoTenant(pool, requisicao.user.tenant_id, async (client) => {
      const { rows: uso } = await client.query<{ agronomosAtivos: number; visitas: number }>(
        `SELECT count(DISTINCT agronomo_id)::int AS "agronomosAtivos", count(*)::int AS visitas FROM visita
         WHERE data >= $1::date AND data < $1::date + interval '1 month'`,
        [`${mes}-01`],
      );
      const { rows: plano } = await client.query<Plano>(
        `SELECT valor_agronomo_centavos AS "valorAgronomoCentavos", franquia_visitas_por_agronomo AS "franquiaVisitasPorAgronomo",
                valor_excedente_centavos AS "valorExcedenteCentavos" FROM plano_assinatura`,
      );
      return calcularAssinatura(mes, uso[0]!, plano[0] ?? PLANO_PADRAO);
    });
  });
}
