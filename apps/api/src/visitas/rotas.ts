import type { FastifyInstance, FastifyRequest } from 'fastify';
import type pg from 'pg';
import { ehUuid } from '../agronomico/regras.js';
import { anonimizado, LAVOURA, violaAnonimizado } from '../agronomico/rotas.js';
import { executarNoTenant } from '../compartilhado/db.js';
import { exigirPapel } from '../identidade/autenticacao.js';
import {
  FORMATO_PROTOCOLO,
  gerarProtocolo,
  lerComprovante,
  lerHoje,
  montarComprovante,
  montarHistorico,
  validarItens,
  validarVisita,
  type DadosComprovante,
  type LinhaRecomendacaoHistorico,
  type LinhaVisitaHistorico,
  type Notificacao,
} from './regras.js';
import { EVENTO_EMITIDA } from './notificacao.js';

// Nenhuma query filtra por tenant: executarNoTenant define o tenant e a RLS isola as linhas.
const VISITA = `v.id, v.lavoura_id AS "lavouraId", v.safra_id AS "safraId", v.data::text AS data, v.diagnostico,
  u.nome AS "agronomoNome"`;
// Filtro de papel, não de tenant: o produtor só vê recomendações emitidas para ele ($1 papel, $2 usuário).
// Usuário desativado (titular anonimizado) não lê nada, mesmo com token ainda válido.
const DO_LEITOR = `($1::text <> 'produtor' OR r.produtor_id = (SELECT produtor_id FROM usuario WHERE id = $2::uuid AND ativo))`;
const VIOLA_FK = '23503';

type ComId = { Params: { id: string } };

async function registrarAcesso(client: pg.PoolClient, usuarioId: string, recurso: string): Promise<void> {
  await client.query('INSERT INTO acesso (usuario_id, recurso) VALUES ($1, $2)', [usuarioId, recurso]);
}

export async function registrarRotasVisitas(app: FastifyInstance, pool: pg.Pool): Promise<void> {
  const noTenant = <T>(requisicao: FastifyRequest, trabalho: (client: pg.PoolClient) => Promise<T>) =>
    executarNoTenant(pool, requisicao.user.tenant_id, trabalho);
  const consultar = async <T>(requisicao: FastifyRequest, sql: string, valores: unknown[] = []) =>
    noTenant(requisicao, async (client) => (await client.query(sql, valores)).rows as T[]);
  const naoEncontrado = { erro: 'Registro não encontrado' };
  const leitores = { preHandler: exigirPapel('agronomo', 'gerente') };
  const agronomo = { preHandler: exigirPapel('agronomo') };
  const todos = { preHandler: exigirPapel('agronomo', 'gerente', 'produtor') };

  app.post('/api/visitas', agronomo, async (requisicao, resposta) => {
    const dados = validarVisita(requisicao.body, lerHoje());
    if ('erro' in dados) return resposta.code(400).send(dados);
    const { lavouraId, safraId, data, diagnostico } = dados.valor;
    const referenciaInvalida = { erro: 'Lavoura ou safra não encontrada' };
    if (!ehUuid(lavouraId) || !ehUuid(safraId)) return resposta.code(422).send(referenciaInvalida);
    try {
      const [criada] = await consultar(
        requisicao,
        `WITH v AS (
           INSERT INTO visita (lavoura_id, safra_id, agronomo_id, data, diagnostico) VALUES ($1, $2, $3, $4, $5) RETURNING *
         ) SELECT ${VISITA} FROM v JOIN usuario u ON u.id = v.agronomo_id`,
        [lavouraId, safraId, requisicao.user.sub, data, diagnostico],
      );
      return resposta.code(201).send(criada);
    } catch (erro) {
      if ((erro as { code?: unknown })?.code === VIOLA_FK) return resposta.code(422).send(referenciaInvalida);
      if (violaAnonimizado(erro)) return resposta.code(409).send(anonimizado);
      throw erro;
    }
  });

  app.get<{ Querystring: { lavouraId?: string } }>('/api/visitas', leitores, async (requisicao) => {
    const { lavouraId } = requisicao.query;
    const base = `SELECT ${VISITA} FROM visita v JOIN usuario u ON u.id = v.agronomo_id`;
    const ordem = 'ORDER BY v.data DESC, v.registrada_em DESC';
    if (lavouraId === undefined) return consultar(requisicao, `${base} ${ordem}`);
    if (!ehUuid(lavouraId)) return [];
    return consultar(requisicao, `${base} WHERE v.lavoura_id = $1 ${ordem}`, [lavouraId]);
  });

  app.get<ComId>('/api/visitas/:id', leitores, async (requisicao, resposta) => {
    const { id } = requisicao.params;
    const [visita] = ehUuid(id)
      ? await consultar(requisicao, `SELECT ${VISITA} FROM visita v JOIN usuario u ON u.id = v.agronomo_id WHERE v.id = $1`, [id])
      : [];
    return visita ?? resposta.code(404).send(naoEncontrado);
  });

  app.post<ComId>('/api/visitas/:id/recomendacoes', agronomo, async (requisicao, resposta) => {
    const { id } = requisicao.params;
    if (!ehUuid(id)) return resposta.code(404).send(naoEncontrado);
    const itens = validarItens(requisicao.body);
    if ('erro' in itens) return resposta.code(400).send(itens);

    const comprovante = await noTenant(requisicao, async (client) => {
      const { rows } = await client.query<Omit<DadosComprovante, 'itens'> & { produtorId: string }>(
        `SELECT json_build_object('nome', r.nome) AS revenda,
                json_build_object('nome', a.nome, 'crea', a.crea) AS agronomo,
                json_build_object('nome', p.nome) AS produtor,
                json_build_object('id', l.id, 'nome', l.nome, 'cultura', l.cultura, 'areaHa', l.area_ha::float8,
                  'municipio', l.municipio) AS lavoura,
                json_build_object('nome', s.nome) AS safra,
                json_build_object('data', v.data::text, 'diagnostico', v.diagnostico) AS visita,
                p.id AS "produtorId"
         FROM visita v
         JOIN lavoura l ON l.id = v.lavoura_id
         JOIN produtor p ON p.id = l.produtor_id
         JOIN safra s ON s.id = v.safra_id
         JOIN revenda r ON r.id = v.tenant_id
         JOIN usuario a ON a.id = $2
         WHERE v.id = $1`,
        [id, requisicao.user.sub],
      );
      const origem = rows[0];
      if (!origem) return null;

      const agora = new Date();
      // shortcut: colisão de protocolo (32^8 combinações por ano) vira 500; tentar de novo se o volume crescer.
      const protocolo = gerarProtocolo(agora);
      const { conteudo, hash } = montarComprovante({ ...origem, itens: itens.valor }, protocolo, agora.toISOString());
      const { rows: criada } = await client.query<{ id: string; situacao: string }>(
        `INSERT INTO recomendacao (visita_id, agronomo_id, produtor_id, protocolo, emitida_em, conteudo, hash)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, situacao`,
        [id, requisicao.user.sub, origem.produtorId, protocolo, agora, conteudo, hash],
      );
      for (const [ordem, item] of itens.valor.entries()) {
        await client.query(
          `INSERT INTO item_recomendacao (recomendacao_id, ordem, produto, principio_ativo, dose, unidade, momento)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [criada[0]!.id, ordem, item.produto, item.principioAtivo, item.dose, item.unidade, item.momento],
        );
      }
      // Outbox na mesma transação: sem recomendação não há evento, e sem evento não há recomendação.
      await client.query(`INSERT INTO evento_outbox (tipo, payload) VALUES ($1, $2)`, [
        EVENTO_EMITIDA,
        { recomendacaoId: criada[0]!.id },
      ]);
      // A emissão devolve o comprovante: também é leitura e entra na trilha.
      await registrarAcesso(client, requisicao.user.sub, `recomendacao:${protocolo}`);
      return lerComprovante({ conteudo, hash, situacao: criada[0]!.situacao });
    }).catch((erro: unknown) => {
      if (violaAnonimizado(erro)) return 'anonimizado' as const;
      throw erro;
    });
    if (comprovante === 'anonimizado') return resposta.code(409).send(anonimizado);
    return comprovante ? resposta.code(201).send(comprovante) : resposta.code(404).send(naoEncontrado);
  });

  app.get('/api/recomendacoes', todos, async (requisicao) =>
    consultar(
      requisicao,
      // Nomes vêm das colunas geradas do conteúdo congelado (migration 0009); emitidaEm no mesmo formato do comprovante.
      `SELECT r.protocolo, to_char(r.emitida_em AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "emitidaEm", r.situacao,
              r.lavoura_nome AS "lavouraNome", r.produtor_nome AS "produtorNome", r.safra_nome AS "safraNome"
       FROM recomendacao r WHERE ${DO_LEITOR} ORDER BY r.emitida_em DESC`,
      [requisicao.user.papel, requisicao.user.sub],
    ),
  );

  app.get<{ Params: { protocolo: string } }>('/api/recomendacoes/:protocolo', todos, async (requisicao, resposta) => {
    const { protocolo } = requisicao.params;
    if (!FORMATO_PROTOCOLO.test(protocolo)) return resposta.code(404).send(naoEncontrado);
    const comprovante = await noTenant(requisicao, async (client) => {
      const { rows } = await client.query<{ conteudo: string; situacao: string; hash: string; notificacao: Notificacao | null }>(
        `SELECT conteudo, situacao, hash,
                (SELECT json_build_object('canal', n.canal,
                  'enviadaEm', to_char(n.enviada_em AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) FROM notificacao n
                 WHERE n.recomendacao_id = r.id ORDER BY n.enviada_em DESC LIMIT 1) AS notificacao
         FROM recomendacao r WHERE ${DO_LEITOR} AND r.protocolo = $3`,
        [requisicao.user.papel, requisicao.user.sub, protocolo],
      );
      if (!rows[0]) return null;
      await registrarAcesso(client, requisicao.user.sub, `recomendacao:${protocolo}`);
      return lerComprovante(rows[0]);
    });
    return comprovante ?? resposta.code(404).send(naoEncontrado);
  });

  app.get<ComId & { Querystring: { safraId?: string } }>('/api/lavouras/:id/historico', leitores, async (requisicao, resposta) => {
    const { id } = requisicao.params;
    const { safraId } = requisicao.query;
    if (!ehUuid(id)) return resposta.code(404).send(naoEncontrado);
    if (safraId !== undefined && !ehUuid(safraId)) return resposta.code(400).send({ erro: 'safraId inválido' });
    const historico = await noTenant(requisicao, async (client) => {
      const [lavoura] = (await client.query(`SELECT ${LAVOURA} FROM lavoura WHERE id = $1`, [id])).rows;
      if (!lavoura) return null;
      const { rows: visitas } = await client.query<LinhaVisitaHistorico>(
        `SELECT ${VISITA}, s.nome AS "safraNome"
         FROM visita v JOIN usuario u ON u.id = v.agronomo_id JOIN safra s ON s.id = v.safra_id
         WHERE v.lavoura_id = $1 AND ($2::uuid IS NULL OR v.safra_id = $2)
         ORDER BY s.inicio DESC, s.id, v.data DESC, v.registrada_em DESC`,
        [id, safraId ?? null],
      );
      const { rows: recomendacoes } = await client.query<LinhaRecomendacaoHistorico>(
        `SELECT r.visita_id AS "visitaId", r.protocolo, r.situacao, r.conteudo
         FROM recomendacao r JOIN visita v ON v.id = r.visita_id
         WHERE v.lavoura_id = $1 ORDER BY r.emitida_em DESC`,
        [id],
      );
      await registrarAcesso(client, requisicao.user.sub, `historico:${id}`);
      return { lavoura, safras: montarHistorico(visitas, recomendacoes) };
    });
    return historico ?? resposta.code(404).send(naoEncontrado);
  });
}
