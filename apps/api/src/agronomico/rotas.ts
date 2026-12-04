import type { FastifyInstance, FastifyRequest } from 'fastify';
import type pg from 'pg';
import { executarNoTenant } from '../compartilhado/db.js';
import { exigirPapel } from '../identidade/autenticacao.js';
import { ehUuid, validarLavoura, validarProdutor, validarSafra } from './regras.js';

// Nenhuma query filtra por tenant: executarNoTenant define o tenant e a RLS isola as linhas.
const PRODUTOR = 'id, nome, telefone, email';
export const LAVOURA = 'id, produtor_id AS "produtorId", nome, cultura, area_ha::float8 AS "areaHa", municipio';
const SAFRA = 'id, nome, inicio::text AS inicio, fim::text AS fim';
const VIOLA_FK = '23503';
const VIOLA_UNICO = '23505';
const VIOLA_RESTRICAO = '23001';

type ComId = { Params: { id: string } };

function violaFk(erro: unknown): boolean {
  return (erro as { code?: unknown })?.code === VIOLA_FK;
}

function violaUnico(erro: unknown): boolean {
  return (erro as { code?: unknown })?.code === VIOLA_UNICO;
}

export async function registrarRotasAgronomicas(app: FastifyInstance, pool: pg.Pool): Promise<void> {
  const consultar = async <T>(requisicao: FastifyRequest, sql: string, valores: unknown[] = []) =>
    executarNoTenant(pool, requisicao.user.tenant_id, async (client) => (await client.query(sql, valores)).rows as T[]);
  const naoEncontrado = { erro: 'Registro não encontrado' };

  await app.register(async (rotas) => {
    rotas.addHook('preHandler', exigirPapel('agronomo', 'gerente'));

    rotas.get('/api/produtores', async (requisicao) => consultar(requisicao, `SELECT ${PRODUTOR} FROM produtor ORDER BY nome`));

    rotas.post('/api/produtores', async (requisicao, resposta) => {
      const dados = validarProdutor(requisicao.body);
      if ('erro' in dados) return resposta.code(400).send(dados);
      const { nome, telefone, email } = dados.valor;
      const [criado] = await consultar(
        requisicao,
        `INSERT INTO produtor (nome, telefone, email) VALUES ($1, $2, $3) RETURNING ${PRODUTOR}`,
        [nome, telefone, email],
      );
      return resposta.code(201).send(criado);
    });

    rotas.get<ComId>('/api/produtores/:id', async (requisicao, resposta) => {
      const { id } = requisicao.params;
      const [produtor] = ehUuid(id) ? await consultar(requisicao, `SELECT ${PRODUTOR} FROM produtor WHERE id = $1`, [id]) : [];
      return produtor ?? resposta.code(404).send(naoEncontrado);
    });

    rotas.put<ComId>('/api/produtores/:id', async (requisicao, resposta) => {
      const { id } = requisicao.params;
      if (!ehUuid(id)) return resposta.code(404).send(naoEncontrado);
      const dados = validarProdutor(requisicao.body);
      if ('erro' in dados) return resposta.code(400).send(dados);
      const { nome, telefone, email } = dados.valor;
      const [alterado] = await consultar(
        requisicao,
        `UPDATE produtor SET nome = $2, telefone = $3, email = $4 WHERE id = $1 RETURNING ${PRODUTOR}`,
        [id, nome, telefone, email],
      );
      return alterado ?? resposta.code(404).send(naoEncontrado);
    });

    rotas.delete<ComId>('/api/produtores/:id', async (requisicao, resposta) => {
      const { id } = requisicao.params;
      if (!ehUuid(id)) return resposta.code(404).send(naoEncontrado);
      try {
        const [apagado] = await consultar(requisicao, 'DELETE FROM produtor WHERE id = $1 RETURNING id', [id]);
        return apagado ? resposta.code(204).send() : resposta.code(404).send(naoEncontrado);
      } catch (erro) {
        if (violaFk(erro)) return resposta.code(409).send({ erro: 'O produtor tem lavouras ou um usuário vinculado' });
        throw erro;
      }
    });

    rotas.get<{ Querystring: { produtorId?: string } }>('/api/lavouras', async (requisicao) => {
      const { produtorId } = requisicao.query;
      if (produtorId === undefined) return consultar(requisicao, `SELECT ${LAVOURA} FROM lavoura ORDER BY nome`);
      if (!ehUuid(produtorId)) return [];
      return consultar(requisicao, `SELECT ${LAVOURA} FROM lavoura WHERE produtor_id = $1 ORDER BY nome`, [produtorId]);
    });

    const produtorInvalido = { erro: 'Produtor não encontrado' };

    rotas.post('/api/lavouras', async (requisicao, resposta) => {
      const dados = validarLavoura(requisicao.body);
      if ('erro' in dados) return resposta.code(400).send(dados);
      const { produtorId, nome, cultura, areaHa, municipio } = dados.valor;
      if (!ehUuid(produtorId)) return resposta.code(422).send(produtorInvalido);
      try {
        const [criada] = await consultar(
          requisicao,
          `INSERT INTO lavoura (produtor_id, nome, cultura, area_ha, municipio) VALUES ($1, $2, $3, $4, $5) RETURNING ${LAVOURA}`,
          [produtorId, nome, cultura, areaHa, municipio],
        );
        return resposta.code(201).send(criada);
      } catch (erro) {
        if (violaFk(erro)) return resposta.code(422).send(produtorInvalido);
        throw erro;
      }
    });

    rotas.get<ComId>('/api/lavouras/:id', async (requisicao, resposta) => {
      const { id } = requisicao.params;
      const [lavoura] = ehUuid(id) ? await consultar(requisicao, `SELECT ${LAVOURA} FROM lavoura WHERE id = $1`, [id]) : [];
      return lavoura ?? resposta.code(404).send(naoEncontrado);
    });

    rotas.put<ComId>('/api/lavouras/:id', async (requisicao, resposta) => {
      const { id } = requisicao.params;
      if (!ehUuid(id)) return resposta.code(404).send(naoEncontrado);
      const dados = validarLavoura(requisicao.body);
      if ('erro' in dados) return resposta.code(400).send(dados);
      const { produtorId, nome, cultura, areaHa, municipio } = dados.valor;
      if (!ehUuid(produtorId)) return resposta.code(422).send(produtorInvalido);
      try {
        const [alterada] = await consultar(
          requisicao,
          `UPDATE lavoura SET produtor_id = $2, nome = $3, cultura = $4, area_ha = $5, municipio = $6
           WHERE id = $1 RETURNING ${LAVOURA}`,
          [id, produtorId, nome, cultura, areaHa, municipio],
        );
        return alterada ?? resposta.code(404).send(naoEncontrado);
      } catch (erro) {
        if (violaFk(erro)) return resposta.code(422).send(produtorInvalido);
        // Gatilho produtor_fixo_com_visitas (migration 0005).
        if ((erro as { code?: unknown })?.code === VIOLA_RESTRICAO) {
          return resposta.code(409).send({ erro: 'A lavoura tem visitas e não pode trocar de produtor' });
        }
        throw erro;
      }
    });

    rotas.delete<ComId>('/api/lavouras/:id', async (requisicao, resposta) => {
      const { id } = requisicao.params;
      if (!ehUuid(id)) return resposta.code(404).send(naoEncontrado);
      try {
        const [apagada] = await consultar(requisicao, 'DELETE FROM lavoura WHERE id = $1 RETURNING id', [id]);
        return apagada ? resposta.code(204).send() : resposta.code(404).send(naoEncontrado);
      } catch (erro) {
        if (violaFk(erro)) return resposta.code(409).send({ erro: 'A lavoura tem visitas registradas e não pode ser apagada' });
        throw erro;
      }
    });

    rotas.get('/api/safras', async (requisicao) => consultar(requisicao, `SELECT ${SAFRA} FROM safra ORDER BY inicio DESC, nome`));

    rotas.post('/api/safras', async (requisicao, resposta) => {
      const dados = validarSafra(requisicao.body);
      if ('erro' in dados) return resposta.code(400).send(dados);
      const { nome, inicio, fim } = dados.valor;
      try {
        const [criada] = await consultar(
          requisicao,
          `INSERT INTO safra (nome, inicio, fim) VALUES ($1, $2, $3) RETURNING ${SAFRA}`,
          [nome, inicio, fim],
        );
        return resposta.code(201).send(criada);
      } catch (erro) {
        if (violaUnico(erro)) return resposta.code(409).send({ erro: 'Já existe uma safra com esse nome' });
        throw erro;
      }
    });
  });
}
