import Fastify, { type FastifyInstance } from 'fastify';
import type pg from 'pg';

export function criarApp(pool: pg.Pool, opcoes: { logger?: boolean } = {}): FastifyInstance {
  const app = Fastify({ logger: opcoes.logger ?? false });

  app.get('/api/saude', async (requisicao, resposta) => {
    try {
      const { rows } = await pool.query<{ instalado_em: Date }>('SELECT instalado_em FROM instalacao');
      const instalacao = rows[0];
      if (!instalacao) throw new Error('Tabela instalacao vazia');
      return { situacao: 'ok', instaladoEm: instalacao.instalado_em.toISOString() };
    } catch (erro) {
      requisicao.log.error(erro);
      return resposta.code(503).send({ situacao: 'indisponivel' });
    }
  });

  return app;
}
