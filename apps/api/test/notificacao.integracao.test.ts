import { fileURLToPath } from 'node:url';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import amqp, { type ChannelModel } from 'amqplib';
import type { FastifyInstance, InjectOptions } from 'fastify';
import type pg from 'pg';
import { GenericContainer, Wait, type StartedTestContainer } from 'testcontainers';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { criarApp } from '../src/app.js';
import { criarPool, executarNoTenant, garantirPapelSemBypass } from '../src/compartilhado/db.js';
import { FILA_MORTA } from '../src/compartilhado/fila.js';
import { aplicarMigrations, definirSenhaDoPapel } from '../src/compartilhado/migrations.js';
import type { Evento } from '../src/compartilhado/outbox.js';
import { semearDemonstracao } from '../src/identidade/demonstracao.js';
import { notificadorSimulado, notificarRecomendacao, type Notificador } from '../src/visitas/notificacao.js';
import { calcularHash, lerHoje } from '../src/visitas/regras.js';

// A visita só aceita o mês corrente e o anterior: as datas dos testes acompanham o dia em que rodam.
const HOJE = lerHoje();
import { iniciarWorker, type OpcoesWorker } from '../src/worker-app.js';

const MIGRATIONS = fileURLToPath(new URL('../../../db/migrations', import.meta.url));
const SENHA_DEMO = 'demo-123';
const OPCOES: OpcoesWorker = {
  lote: 10,
  limiteFila: 10,
  intervaloMs: 50,
  prazoReplayMs: 60_000,
  tentativas: 3,
  esperaRetentativaMs: 200,
};

type Comprovante = Record<string, unknown> & { protocolo: string; hash: string; situacao: string; notificacao: unknown };

async function esperar(condicao: () => Promise<boolean>, limiteMs = 60_000): Promise<void> {
  const fim = Date.now() + limiteMs;
  while (!(await condicao())) {
    if (Date.now() > fim) throw new Error('Tempo esgotado esperando a condição');
    await new Promise((resolver) => setTimeout(resolver, 100));
  }
}

function contarEnvios(): Notificador & { chamadas: number; chaves: string[] } {
  return {
    chamadas: 0,
    chaves: [],
    async enviar(mensagem) {
      this.chamadas++;
      this.chaves.push(mensagem.chaveIdempotencia);
      return notificadorSimulado.enviar(mensagem);
    },
  };
}

const dormir = (ms: number) => new Promise((resolver) => setTimeout(resolver, ms));

describe('notificação (Fase 3) com PostgreSQL e RabbitMQ reais', () => {
  let banco: StartedPostgreSqlContainer;
  let fila: StartedTestContainer;
  let dono: pg.Pool;
  let api: pg.Pool;
  let worker: pg.Pool;
  let conexao: ChannelModel;
  let app: FastifyInstance;
  let ip = 0;
  const contexto: Record<'A' | 'B', { token: string; tenantId: string; lavouraId: string; safraId: string }> = {
    A: { token: '', tenantId: '', lavouraId: '', safraId: '' },
    B: { token: '', tenantId: '', lavouraId: '', safraId: '' },
  };

  const chamar = (opcoes: InjectOptions & { token?: string }) =>
    app.inject({
      ...opcoes,
      remoteAddress: `10.0.2.${++ip % 250}`,
      headers: opcoes.token ? { authorization: `Bearer ${opcoes.token}` } : {},
    });

  const emitirResposta = async (tenant: 'A' | 'B') => {
    const { token, lavouraId, safraId } = contexto[tenant];
    const visita = await chamar({
      method: 'POST',
      url: '/api/visitas',
      token,
      payload: { lavouraId, safraId, data: HOJE, diagnostico: 'Ferrugem asiática inicial' },
    });
    expect(visita.statusCode).toBe(201);
    const item = { produto: 'Fungicida X', principioAtivo: 'Azoxistrobina', dose: 0.5, unidade: 'L/ha', momento: 'R1' };
    return chamar({ method: 'POST', url: `/api/visitas/${visita.json<{ id: string }>().id}/recomendacoes`, token, payload: { itens: [item] } });
  };
  const emitir = async (tenant: 'A' | 'B') => {
    const resposta = await emitirResposta(tenant);
    expect(resposta.statusCode).toBe(201);
    return resposta.json<Comprovante>();
  };
  const lerComprovante = async (protocolo: string) =>
    (await chamar({ url: `/api/recomendacoes/${protocolo}`, token: contexto.A.token })).json<Comprovante>();
  const eventoDe = async (protocolo: string) =>
    (
      await dono.query<Evento>(
        `SELECT e.id, e.tenant_id AS "tenantId", e.tipo, e.payload FROM evento_outbox e
         JOIN recomendacao r ON r.id = (e.payload->>'recomendacaoId')::uuid WHERE r.protocolo = $1`,
        [protocolo],
      )
    ).rows[0]!;
  const situacaoDe = async (protocolo: string) =>
    (await dono.query<{ situacao: string }>('SELECT situacao FROM recomendacao WHERE protocolo = $1', [protocolo])).rows[0]!.situacao;
  const concluidoEm = async (eventoId: string) =>
    (await dono.query<{ concluido_em: Date | null }>('SELECT concluido_em FROM evento_outbox WHERE id = $1', [eventoId])).rows[0]!
      .concluido_em;
  // Conclui os eventos dos testes anteriores, para que não entrem na fila do próximo.
  const concluirPendentes = () =>
    dono.query('UPDATE evento_outbox SET processado_em = coalesce(processado_em, now()), concluido_em = now() WHERE concluido_em IS NULL');
  const contar = async (sql: string, valores: unknown[] = []) =>
    Number((await dono.query<{ n: string }>(`SELECT count(*) AS n FROM ${sql}`, valores)).rows[0]!.n);

  beforeAll(async () => {
    [banco, fila] = await Promise.all([
      new PostgreSqlContainer('postgres:16-alpine').start(),
      new GenericContainer('rabbitmq:4-alpine')
        .withEnvironment({ RABBITMQ_DEFAULT_USER: 'ceres', RABBITMQ_DEFAULT_PASS: 'ceres' })
        .withExposedPorts(5672)
        .withWaitStrategy(Wait.forLogMessage(/Server startup complete/))
        .start(),
    ]);
    dono = criarPool(banco.getConnectionUri());
    await aplicarMigrations(dono, MIGRATIONS);
    await definirSenhaDoPapel(dono, 'ceres_app', 'senha-app');
    await definirSenhaDoPapel(dono, 'ceres_worker', 'senha-worker');
    await semearDemonstracao(dono, SENHA_DEMO);

    const comPapel = (usuario: string, senha: string) => {
      const url = new URL(banco.getConnectionUri());
      url.username = usuario;
      url.password = senha;
      return criarPool(url.toString());
    };
    api = comPapel('ceres_app', 'senha-app');
    worker = comPapel('ceres_worker', 'senha-worker');
    conexao = await amqp.connect(`amqp://ceres:ceres@${fila.getHost()}:${fila.getMappedPort(5672)}`);
    app = await criarApp(api, { segredoJwt: 'segredo-de-teste' });

    for (const [tenant, revenda] of [['A', 'agro-norte'], ['B', 'campo-sul']] as const) {
      const login = await chamar({
        method: 'POST',
        url: '/api/auth/login',
        payload: { revenda, email: `agronomo@${revenda}.test`, senha: SENHA_DEMO },
      });
      const token = login.json<{ token: string }>().token;
      const [lavoura] = (await chamar({ url: '/api/lavouras', token })).json<{ id: string }[]>();
      const [safra] = (await chamar({ url: '/api/safras', token })).json<{ id: string }[]>();
      contexto[tenant] = {
        token,
        tenantId: (app.jwt.decode(token) as { tenant_id: string }).tenant_id,
        lavouraId: lavoura!.id,
        safraId: safra!.id,
      };
    }
  }, 180_000);

  afterAll(async () => {
    await app?.close();
    await conexao?.close();
    await Promise.all([api?.end(), worker?.end(), dono?.end()]);
    await Promise.all([banco?.stop(), fila?.stop()]);
  });

  it('grava recomendação e evento na mesma transação, com payload sem dados pessoais', async () => {
    const emitido = await emitir('A');
    const evento = await eventoDe(emitido.protocolo);
    expect(evento).toMatchObject({ tenantId: contexto.A.tenantId, tipo: 'recomendacao.emitida' });
    expect(Object.keys(evento.payload as object)).toEqual(['recomendacaoId']);

    // Se gravar o evento falhar, a recomendação também não fica.
    const recomendacoes = await contar('recomendacao');
    await dono.query(`CREATE FUNCTION falhar() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'outbox fora'; END $$`);
    await dono.query('CREATE TRIGGER falhar BEFORE INSERT ON evento_outbox FOR EACH ROW EXECUTE FUNCTION falhar()');
    try {
      expect((await emitirResposta('A')).statusCode).toBe(500);
    } finally {
      await dono.query('DROP TRIGGER falhar ON evento_outbox; DROP FUNCTION falhar()');
    }
    expect(await contar('recomendacao')).toBe(recomendacoes);
    expect(await contar('evento_outbox')).toBe(await contar('recomendacao'));
  });

  it('processar o mesmo evento 2x, ou em entregas concorrentes, gera uma notificação', async () => {
    const envios = contarEnvios();
    const repetido = await eventoDe((await emitir('A')).protocolo);
    expect(await notificarRecomendacao(worker, repetido, envios)).toBe('notificada');
    expect(await notificarRecomendacao(worker, repetido, envios)).toBe('repetida');

    const concorrente = await eventoDe((await emitir('A')).protocolo);
    const resultados = await Promise.all([1, 2, 3].map(() => notificarRecomendacao(worker, concorrente, envios)));
    expect(resultados.sort()).toEqual(['notificada', 'repetida', 'repetida']);
    expect(envios.chamadas).toBe(2);
    expect(envios.chaves).toEqual([repetido.id, concorrente.id]);
    expect(await concluidoEm(repetido.id)).not.toBeNull();
    for (const evento of [repetido, concorrente]) {
      expect(await contar('notificacao WHERE evento_id = $1', [evento.id])).toBe(1);
    }

    // A garantia é a restrição do banco, não a checagem da aplicação.
    await expect(
      executarNoTenant(worker, contexto.A.tenantId, (client) =>
        client.query(
          `INSERT INTO notificacao (evento_id, recomendacao_id, canal, enviada_em)
           SELECT evento_id, recomendacao_id, canal, now() FROM notificacao WHERE evento_id = $1`,
          [repetido.id],
        ),
      ),
    ).rejects.toMatchObject({ code: '23505' });
  });

  it('o worker usa papel sem BYPASSRLS e só age no tenant do evento', async () => {
    await expect(garantirPapelSemBypass(worker)).resolves.toBeUndefined();
    await expect(worker.query('SELECT id FROM evento_outbox')).rejects.toThrow();
    for (const sql of ['SELECT nome FROM produtor', 'SELECT conteudo FROM recomendacao', 'SELECT * FROM usuario']) {
      await expect(executarNoTenant(worker, contexto.A.tenantId, (client) => client.query(sql))).rejects.toThrow(/permission denied/);
    }
    const { rows } = await worker.query<{ tenant_id: string }>("SELECT tenant_id FROM tenants_com_pendencia('1 hour') AS tenant_id");
    expect(rows.map((r) => r.tenant_id)).toContain(contexto.A.tenantId);

    const emitido = await emitir('A');
    const evento = await eventoDe(emitido.protocolo);
    const envios = contarEnvios();
    // Evento forjado com o tenant B e a recomendação de A: com o tenant B setado, a RLS esconde a recomendação.
    await expect(notificarRecomendacao(worker, { ...evento, tenantId: contexto.B.tenantId }, envios)).rejects.toThrow(/não encontrada/);
    expect(envios.chamadas).toBe(0);
    expect(await situacaoDe(emitido.protocolo)).toBe('emitida');
    const daOutbox = await executarNoTenant(worker, contexto.B.tenantId, (client) =>
      client.query('SELECT id FROM evento_outbox WHERE id = $1', [evento.id]),
    );
    expect(daOutbox.rows).toEqual([]);
  });

  it('rodízio entre tenants: com 100 eventos de A e 1 de B, B sai entre os primeiros', async () => {
    await concluirPendentes();
    const protocolos: string[] = [];
    for (let i = 0; i < 100; i++) protocolos.push((await emitir('A')).protocolo);
    const deB = (await emitir('B')).protocolo;
    protocolos.push(deB);

    const parar = await iniciarWorker(worker, conexao, notificadorSimulado, OPCOES);
    try {
      await esperar(async () => (await contar('recomendacao WHERE protocolo = ANY($1) AND situacao = $2', [protocolos, 'notificada'])) === 101);
    } finally {
      await parar();
    }
    const { rows } = await dono.query<{ protocolo: string }>(
      `SELECT r.protocolo FROM notificacao n JOIN recomendacao r ON r.id = n.recomendacao_id
       WHERE r.protocolo = ANY($1) ORDER BY n.enviada_em, n.id`,
      [protocolos],
    );
    expect(rows).toHaveLength(101);
    expect(rows.findIndex((r) => r.protocolo === deB)).toBeLessThanOrEqual(OPCOES.lote);
  }, 180_000);

  it('falha no envio: tenta de novo até o limite e então vai para a fila morta', async () => {
    const canal = await conexao.createChannel();
    let falhas = 0;
    const foraDoAr: Notificador = {
      enviar: async () => {
        falhas++;
        throw new Error('gateway fora do ar');
      },
    };
    const perdido = await emitir('A');
    let parar = await iniciarWorker(worker, conexao, foraDoAr, OPCOES);
    try {
      await esperar(async () => (await canal.checkQueue(FILA_MORTA)).messageCount === 1);
    } finally {
      await parar();
    }
    expect(falhas).toBe(OPCOES.tentativas);
    expect(await situacaoDe(perdido.protocolo)).toBe('emitida');
    // Na fila morta, o evento fica concluído e o replay não o publica de novo.
    expect(await concluidoEm((await eventoDe(perdido.protocolo)).id)).not.toBeNull();
    const morta = await canal.get(FILA_MORTA, { noAck: true });
    expect(morta && JSON.parse(morta.content.toString())).toMatchObject({ id: (await eventoDe(perdido.protocolo)).id });

    // Falha passageira: a segunda tentativa notifica.
    let tentativas = 0;
    const instavel: Notificador = {
      enviar: async (mensagem) => {
        if (++tentativas === 1) throw new Error('instável');
        return notificadorSimulado.enviar(mensagem);
      },
    };
    const recuperado = await emitir('A');
    parar = await iniciarWorker(worker, conexao, instavel, OPCOES);
    try {
      await esperar(async () => (await situacaoDe(recuperado.protocolo)) === 'notificada');
    } finally {
      await parar();
    }
    expect(tentativas).toBe(2);
    await canal.close();
  }, 120_000);

  it('rodízio com a fila já carregada: B emitido depois de A espera no máximo limiteFila + lote', async () => {
    await concluirPendentes();
    const deA: string[] = [];
    for (let i = 0; i < 80; i++) deA.push((await emitir('A')).protocolo);
    const lento: Notificador = { enviar: async (mensagem) => (await dormir(10), notificadorSimulado.enviar(mensagem)) };
    const parar = await iniciarWorker(worker, conexao, lento, OPCOES);
    let deB = '';
    try {
      await esperar(async () => (await contar('recomendacao WHERE protocolo = ANY($1) AND situacao = $2', [deA, 'notificada'])) >= 15);
      deB = (await emitir('B')).protocolo;
      await esperar(async () => (await contar('recomendacao WHERE protocolo = ANY($1) AND situacao = $2', [deA, 'notificada'])) === 80);
    } finally {
      await parar();
    }
    expect(await situacaoDe(deB)).toBe('notificada');
    const eventoB = await eventoDe(deB);
    const furaram = await contar(
      `notificacao n JOIN recomendacao r ON r.id = n.recomendacao_id
       WHERE r.protocolo = ANY($1)
         AND n.enviada_em > (SELECT criado_em FROM evento_outbox WHERE id = $2)
         AND n.enviada_em < (SELECT enviada_em FROM notificacao WHERE evento_id = $2)`,
      [deA, eventoB.id],
    );
    // + 1: a mensagem que o consumidor já tinha em mãos (prefetch 1).
    expect(furaram).toBeLessThanOrEqual(OPCOES.limiteFila + OPCOES.lote + 1);
  }, 120_000);

  it('banco fora do ar durante o consumo não gasta tentativas: o evento volta para a fila e é notificado', async () => {
    const canal = await conexao.createChannel();
    const envios = contarEnvios();
    let derrubou = false;
    const derrubaBanco: Notificador = {
      async enviar(mensagem) {
        const resposta = await envios.enviar(mensagem);
        if (!derrubou) {
          derrubou = true;
          // Depois do envio e antes do commit: o worker perde o banco.
          await dono.query('ALTER ROLE ceres_worker NOLOGIN');
          await dono.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename = 'ceres_worker'");
        }
        return resposta;
      },
    };
    const emitido = await emitir('A');
    const evento = await eventoDe(emitido.protocolo);
    const parar = await iniciarWorker(worker, conexao, derrubaBanco, OPCOES);
    try {
      await esperar(async () => derrubou);
      // Fora do ar por mais tempo do que todas as tentativas somadas.
      await dormir(OPCOES.esperaRetentativaMs * (OPCOES.tentativas + 3));
      expect(await situacaoDe(emitido.protocolo)).toBe('emitida');
      await dono.query('ALTER ROLE ceres_worker LOGIN');
      await esperar(async () => (await situacaoDe(emitido.protocolo)) === 'notificada');
    } finally {
      await dono.query('ALTER ROLE ceres_worker LOGIN');
      await parar();
    }
    expect((await canal.checkQueue(FILA_MORTA)).messageCount).toBe(0);
    expect(await contar('notificacao WHERE evento_id = $1', [evento.id])).toBe(1);
    // Pelo menos uma vez: o envio sem commit se repete, com a mesma chave de idempotência para o gateway.
    expect(envios.chaves).toEqual([evento.id, evento.id]);
    await canal.close();
  }, 120_000);

  it('evento publicado e perdido no broker volta pela outbox e é notificado', async () => {
    const emitido = await emitir('A');
    const evento = await eventoDe(emitido.protocolo);
    // Como se o relay tivesse publicado há uma hora e a mensagem tivesse sumido do broker.
    await dono.query("UPDATE evento_outbox SET processado_em = now() - interval '1 hour' WHERE id = $1", [evento.id]);
    const parar = await iniciarWorker(worker, conexao, notificadorSimulado, OPCOES);
    try {
      await esperar(async () => (await situacaoDe(emitido.protocolo)) === 'notificada');
    } finally {
      await parar();
    }
    expect(await concluidoEm(evento.id)).not.toBeNull();
    expect(await contar('notificacao WHERE evento_id = $1', [evento.id])).toBe(1);
  }, 60_000);

  it('ponta a ponta: emitida pela API, notificada pelo worker, com o mesmo hash e sem telefone no log', async () => {
    const log = vi.spyOn(console, 'log');
    const parar = await iniciarWorker(worker, conexao, notificadorSimulado, OPCOES);
    let emitido: Comprovante;
    try {
      emitido = await emitir('A');
      expect(emitido).toMatchObject({ situacao: 'emitida', notificacao: null });
      await esperar(async () => (await lerComprovante(emitido.protocolo)).situacao === 'notificada');
    } finally {
      await parar();
    }
    const lido = await lerComprovante(emitido.protocolo);
    expect(lido).toMatchObject({
      situacao: 'notificada',
      hash: emitido.hash,
      notificacao: { canal: 'whatsapp-simulado', enviadaEm: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/) },
    });
    const { situacao: _s, hash: _h, notificacao: _n, ...congelado } = lido;
    expect(calcularHash(JSON.stringify(congelado))).toBe(emitido.hash);
    const lista = (await chamar({ url: '/api/recomendacoes', token: contexto.A.token })).json<{ protocolo: string; situacao: string }[]>();
    expect(lista.find((r) => r.protocolo === emitido.protocolo)?.situacao).toBe('notificada');
    expect(JSON.stringify(log.mock.calls)).not.toContain('00000-0000');
    log.mockRestore();
  }, 60_000);
});
