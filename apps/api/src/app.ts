import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import type pg from 'pg';
import { registrarRotasAgronomicas } from './agronomico/rotas.js';
import { registrarRotasAssinaturas } from './assinaturas/rotas.js';
import { registrarAutenticacao } from './identidade/autenticacao.js';
import { registrarRotasVisitas } from './visitas/rotas.js';

export async function criarApp(
  pool: pg.Pool,
  opcoes: { segredoJwt: string; logger?: boolean },
): Promise<FastifyInstance> {
  // Confia só no salto imediato (nginx): vale o IP que o nginx acrescentou, não o que o cliente forjou no cabeçalho.
  const app = Fastify({ logger: opcoes.logger ?? false, trustProxy: (_endereco, salto) => salto === 0 });

  app.setErrorHandler((erro: FastifyError, requisicao, resposta) => {
    const status = erro.statusCode ?? 500;
    if (status === 429) return resposta.code(429).send({ erro: 'Muitas tentativas; aguarde um minuto' });
    if (status < 500) return resposta.code(status).send({ erro: 'Requisição inválida' });
    requisicao.log.error(erro);
    return resposta.code(500).send({ erro: 'Erro interno' });
  });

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

  await registrarAutenticacao(app, pool, opcoes.segredoJwt);
  await registrarRotasAgronomicas(app, pool);
  await registrarRotasVisitas(app, pool);
  await registrarRotasAssinaturas(app, pool);
  return app;
}
