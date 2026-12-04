import { fileURLToPath } from 'node:url';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { FastifyInstance, InjectOptions } from 'fastify';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarApp } from '../src/app.js';
import { criarPool, executarNoTenant } from '../src/compartilhado/db.js';
import { aplicarMigrations, definirSenhaDoPapel } from '../src/compartilhado/migrations.js';
import { apagarRevenda, popularVolume, semearDemonstracao, semearRevenda, TABELAS_DO_TENANT } from '../src/identidade/demonstracao.js';
import { notificadorSimulado, notificarRecomendacao } from '../src/visitas/notificacao.js';
import { calcularHash, lerHoje } from '../src/visitas/regras.js';

// A visita só aceita o mês corrente e o anterior: as datas dos testes acompanham o dia em que rodam.
const HOJE = lerHoje();
const MES = HOJE.slice(0, 7);

const MIGRATIONS = fileURLToPath(new URL('../../../db/migrations', import.meta.url));
const SENHA = 'demo-123';

type Produtor = { id: string; nome: string; telefone: string; email: string | null; anonimizado: boolean };
type Comprovante = Record<string, unknown> & { protocolo: string; hash: string; situacao: string; produtor: { nome: string } };

describe('Fase 4: titular, assinatura e revenda de teste com PostgreSQL real', () => {
  let banco: StartedPostgreSqlContainer;
  let dono: pg.Pool;
  let pool: pg.Pool;
  let worker: pg.Pool;
  let app: FastifyInstance;
  let ip = 0;
  const t: Record<'agronomoA' | 'gerenteA' | 'produtorA' | 'gerenteB', string> = { agronomoA: '', gerenteA: '', produtorA: '', gerenteB: '' };

  const chamar = (opcoes: InjectOptions & { token?: string }) =>
    app.inject({
      ...opcoes,
      remoteAddress: `10.0.4.${++ip % 250}`,
      headers: opcoes.token ? { authorization: `Bearer ${opcoes.token}` } : {},
    });
  const entrar = (revenda: string, email: string) =>
    chamar({ method: 'POST', url: '/api/auth/login', payload: { revenda, email, senha: SENHA } });
  const contar = async (tabela: string, slug: string) =>
    Number(
      (
        await dono.query<{ n: string }>(`SELECT count(*) AS n FROM ${tabela} WHERE tenant_id = (SELECT id FROM revenda WHERE slug = $1)`, [
          slug,
        ])
      ).rows[0]!.n,
    );

  beforeAll(async () => {
    banco = await new PostgreSqlContainer('postgres:16-alpine').start();
    dono = criarPool(banco.getConnectionUri());
    await aplicarMigrations(dono, MIGRATIONS);
    await definirSenhaDoPapel(dono, 'ceres_app', 'senha-app');
    await definirSenhaDoPapel(dono, 'ceres_worker', 'senha-worker');
    await semearDemonstracao(dono, SENHA);
    const url = (usuario: string, senha: string) => {
      const endereco = new URL(banco.getConnectionUri());
      endereco.username = usuario;
      endereco.password = senha;
      return endereco.toString();
    };
    pool = criarPool(url('ceres_app', 'senha-app'));
    worker = criarPool(url('ceres_worker', 'senha-worker'));
    app = await criarApp(pool, { segredoJwt: 'segredo-de-teste' });
    for (const [chave, revenda, email] of [
      ['agronomoA', 'agro-norte', 'agronomo@agro-norte.test'],
      ['gerenteA', 'agro-norte', 'gerente@agro-norte.test'],
      ['produtorA', 'agro-norte', 'produtor@agro-norte.test'],
      ['gerenteB', 'campo-sul', 'gerente@campo-sul.test'],
    ] as const) {
      t[chave] = (await entrar(revenda, email)).json<{ token: string }>().token;
    }
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    await worker?.end();
    await dono?.end();
    await banco?.stop();
  });

  it('anonimizar: só gerente; apaga contato, desativa o usuário, bloqueia registros novos e preserva o comprovante', async () => {
    const [lavoura] = (await chamar({ url: '/api/lavouras', token: t.agronomoA })).json<{ id: string; produtorId: string }[]>();
    const [safra] = (await chamar({ url: '/api/safras', token: t.agronomoA })).json<{ id: string }[]>();
    const produtorId = lavoura!.produtorId;
    const visita = (
      await chamar({
        method: 'POST',
        url: '/api/visitas',
        token: t.agronomoA,
        payload: { lavouraId: lavoura!.id, safraId: safra!.id, data: HOJE, diagnostico: 'Lagarta' },
      })
    ).json<{ id: string }>();
    const item = { produto: 'Inseticida', principioAtivo: 'Clorantraniliprole', dose: 0.1, unidade: 'L/ha', momento: 'V6' };
    const emitido = (await chamar({ method: 'POST', url: `/api/visitas/${visita.id}/recomendacoes`, token: t.agronomoA, payload: { itens: [item] } })).json<Comprovante>();
    const evento = (
      await dono.query(`SELECT id, tenant_id AS "tenantId", tipo, payload FROM evento_outbox WHERE payload->>'recomendacaoId' =
        (SELECT id::text FROM recomendacao WHERE protocolo = $1)`, [emitido.protocolo])
    ).rows[0];

    const anonimizar = (token: string, id = produtorId) => chamar({ method: 'POST', url: `/api/produtores/${id}/anonimizar`, token });
    expect((await anonimizar(t.agronomoA)).statusCode).toBe(403);
    expect((await anonimizar(t.produtorA)).statusCode).toBe(403);
    expect((await anonimizar(t.gerenteB)).statusCode).toBe(404); // outro tenant
    expect((await anonimizar(t.gerenteA, '00000000-0000-0000-0000-000000000000')).statusCode).toBe(404);
    expect((await anonimizar(t.gerenteA)).statusCode).toBe(204);
    expect((await anonimizar(t.gerenteA)).statusCode).toBe(204); // repetir é inofensivo

    const produtor = (await chamar({ url: `/api/produtores/${produtorId}`, token: t.gerenteA })).json<Produtor>();
    expect(produtor).toEqual({ id: produtorId, nome: 'Titular anonimizado', telefone: '', email: null, anonimizado: true });
    const outros = (await chamar({ url: '/api/produtores', token: t.gerenteA })).json<Produtor[]>();
    expect(outros.every((p) => p.id === produtorId || p.anonimizado === false)).toBe(true);
    const usuario = (await dono.query('SELECT nome, email, ativo FROM usuario WHERE produtor_id = $1', [produtorId])).rows[0];
    expect(usuario).toEqual({ nome: 'Titular anonimizado', email: expect.stringMatching(/@anonimizado\.invalid$/), ativo: false });
    expect(Number((await dono.query("SELECT count(*) AS n FROM acesso WHERE recurso = $1", [`anonimizacao:${produtorId}`])).rows[0].n)).toBe(1);

    // 409 em editar, lavoura nova, mover lavoura para ele, visita nova e recomendação nova.
    const dados = { nome: 'Outro', telefone: '1', email: null };
    expect((await chamar({ method: 'PUT', url: `/api/produtores/${produtorId}`, token: t.gerenteA, payload: dados })).statusCode).toBe(409);
    const novaLavoura = { produtorId, nome: 'Nova', cultura: 'Milho', areaHa: 10, municipio: 'Sorriso' };
    expect((await chamar({ method: 'POST', url: '/api/lavouras', token: t.gerenteA, payload: novaLavoura })).statusCode).toBe(409);
    const outro = (await chamar({ method: 'POST', url: '/api/produtores', token: t.gerenteA, payload: dados })).json<Produtor>();
    const deOutro = (await chamar({ method: 'POST', url: '/api/lavouras', token: t.gerenteA, payload: { ...novaLavoura, produtorId: outro.id } })).json<{ id: string }>();
    expect((await chamar({ method: 'PUT', url: `/api/lavouras/${deOutro.id}`, token: t.gerenteA, payload: novaLavoura })).statusCode).toBe(409);
    const visitaNova = { lavouraId: lavoura!.id, safraId: safra!.id, data: HOJE, diagnostico: 'Nova' };
    expect((await chamar({ method: 'POST', url: '/api/visitas', token: t.agronomoA, payload: visitaNova })).statusCode).toBe(409);
    expect((await chamar({ method: 'POST', url: `/api/visitas/${visita.id}/recomendacoes`, token: t.agronomoA, payload: { itens: [item] } })).statusCode).toBe(409);

    // Usuário desativado: não entra e o token antigo não lê nada.
    expect((await entrar('agro-norte', 'produtor@agro-norte.test')).statusCode).toBe(401);
    expect((await chamar({ url: '/api/recomendacoes', token: t.produtorA })).json()).toEqual([]);
    expect((await chamar({ url: `/api/recomendacoes/${emitido.protocolo}`, token: t.produtorA })).statusCode).toBe(404);

    // Comprovante conservado como emitido (obrigação legal), hash íntegro.
    const guardado = (await chamar({ url: `/api/recomendacoes/${emitido.protocolo}`, token: t.gerenteA })).json<Comprovante>();
    expect(guardado.produtor.nome).toBe('Produtor Agro Norte');
    const { situacao: _s, hash, notificacao: _n, ...conteudo } = guardado;
    expect(calcularHash(JSON.stringify(conteudo))).toBe(hash);

    // O worker não notifica titular anonimizado: o evento se encerra sem envio.
    let envios = 0;
    const contador = { enviar: async (m: Parameters<typeof notificadorSimulado.enviar>[0]) => (envios++, notificadorSimulado.enviar(m)) };
    expect(await notificarRecomendacao(worker, evento, contador)).toBe('suprimida');
    expect(envios).toBe(0);
    expect((await dono.query('SELECT concluido_em FROM evento_outbox WHERE id = $1', [evento.id])).rows[0].concluido_em).not.toBeNull();
  });

  it('assinatura: só gerente, conta agrônomos ativos e visitas do mês no próprio tenant e usa o plano negociado', async () => {
    expect((await chamar({ url: `/api/assinatura?mes=${MES}`, token: t.agronomoA })).statusCode).toBe(403);
    expect((await chamar({ url: '/api/assinatura?mes=2026-13', token: t.gerenteA })).statusCode).toBe(400);
    expect((await chamar({ url: '/api/assinatura', token: t.gerenteA })).statusCode).toBe(400);
    // A tem 1 visita no mês corrente (teste anterior); B, nenhuma.
    expect((await chamar({ url: `/api/assinatura?mes=${MES}`, token: t.gerenteA })).json()).toEqual({
      mes: MES,
      agronomosAtivos: 1,
      visitas: 1,
      franquiaVisitas: 40,
      visitasExcedentes: 0,
      valorAgronomosCentavos: 19900,
      valorExcedenteCentavos: 0,
      totalCentavos: 19900,
    });
    expect((await chamar({ url: `/api/assinatura?mes=${MES}`, token: t.gerenteB })).json()).toMatchObject({ visitas: 0, totalCentavos: 0 });
    expect((await chamar({ url: '/api/assinatura?mes=2020-01', token: t.gerenteA })).json()).toMatchObject({ visitas: 0 });

    await dono.query(
      `INSERT INTO plano_assinatura (tenant_id, valor_agronomo_centavos, franquia_visitas_por_agronomo, valor_excedente_centavos)
       SELECT id, 10000, 0, 100 FROM revenda WHERE slug = 'agro-norte'`,
    );
    expect((await chamar({ url: `/api/assinatura?mes=${MES}`, token: t.gerenteA })).json()).toMatchObject({ visitasExcedentes: 1, totalCentavos: 10100 });
    expect((await chamar({ url: `/api/assinatura?mes=${MES}`, token: t.gerenteB })).json()).toMatchObject({ totalCentavos: 0 });
  });

  it('revenda de teste: cria com volume, apaga tudo dela e não toca nas outras; demonstração nunca é apagada', async () => {
    const { rows: comTenant } = await dono.query<{ tabela: string }>(
      `SELECT c.relname AS tabela FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r'
         AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id')`,
    );
    expect(comTenant.map((linha) => linha.tabela).sort()).toEqual([...TABELAS_DO_TENANT].sort());

    const antes = await Promise.all(TABELAS_DO_TENANT.map((tabela) => contar(tabela, 'agro-norte')));
    const tenantId = await semearRevenda(dono, { slug: 'teste-carga', nome: 'Revenda de teste', crea: 'X', municipio: 'Sorriso' }, SENHA, true);
    await popularVolume(dono, tenantId, 200);
    expect(await contar('visita', 'teste-carga')).toBe(200);
    expect(await contar('recomendacao', 'teste-carga')).toBe(200);
    const gerente = (await entrar('teste-carga', 'gerente@teste-carga.test')).json<{ token: string }>().token;
    const lista = (await chamar({ url: '/api/recomendacoes', token: gerente })).json<{ protocolo: string }[]>();
    expect(lista).toHaveLength(200);
    const comprovante = (await chamar({ url: `/api/recomendacoes/${lista[0]!.protocolo}`, token: gerente })).json<Comprovante>();
    const { situacao: _s, hash, notificacao: _n, ...conteudo } = comprovante;
    expect(calcularHash(JSON.stringify(conteudo))).toBe(hash);

    await apagarRevenda(dono, 'teste-carga');
    expect((await dono.query("SELECT 1 FROM revenda WHERE slug = 'teste-carga'")).rowCount).toBe(0);
    expect(await Promise.all(TABELAS_DO_TENANT.map((tabela) => contar(tabela, 'agro-norte')))).toEqual(antes);
    await expect(apagarRevenda(dono, 'agro-norte')).rejects.toThrow();
    // Revenda real com slug teste-* (sem a marca da ferramenta) também não é apagada.
    await semearRevenda(dono, { slug: 'teste-real', nome: 'Real', crea: 'X', municipio: 'Sorriso' }, SENHA);
    await expect(apagarRevenda(dono, 'teste-real')).rejects.toThrow(/não é descartável/);
    await semearRevenda(dono, { slug: 'teste-real', nome: 'Real', crea: 'X', municipio: 'Sorriso' }, SENHA, true);
    await expect(apagarRevenda(dono, 'teste-real')).rejects.toThrow(/não é descartável/);
  });

  it('visita fora do mês corrente e do anterior dá 400', async () => {
    const [lavoura] = (await chamar({ url: '/api/lavouras', token: t.gerenteB })).json<{ id: string }[]>();
    const [safra] = (await chamar({ url: '/api/safras', token: t.gerenteB })).json<{ id: string }[]>();
    const agronomoB = (await entrar('campo-sul', 'agronomo@campo-sul.test')).json<{ token: string }>().token;
    const corpo = { lavouraId: lavoura!.id, safraId: safra!.id, data: '2020-01-15', diagnostico: 'Antiga' };
    expect((await chamar({ method: 'POST', url: '/api/visitas', token: agronomoB, payload: corpo })).statusCode).toBe(400);
  });

  it('corrida: lavoura nova gravada durante a anonimização espera o commit e recebe 409', async () => {
    const tenantId = (app.jwt.decode(t.gerenteA) as { tenant_id: string }).tenant_id;
    const dados = { nome: 'Concorrente', telefone: '1', email: null };
    const produtor = (await chamar({ method: 'POST', url: '/api/produtores', token: t.gerenteA, payload: dados })).json<Produtor>();
    let liberar = () => {};
    const segurando = new Promise<void>((resolver) => (liberar = resolver));
    let travado = () => {};
    const travou = new Promise<void>((resolver) => (travado = resolver));
    // Transação da anonimização segura a linha do produtor até ser liberada.
    const anonimizacao = executarNoTenant(pool, tenantId, async (client) => {
      await client.query('SELECT 1 FROM produtor WHERE id = $1 FOR UPDATE', [produtor.id]);
      await client.query(`UPDATE produtor SET nome = 'Titular anonimizado', telefone = '', email = NULL, anonimizado_em = now() WHERE id = $1`, [
        produtor.id,
      ]);
      travado();
      await segurando;
    });
    await travou;
    const lavoura = { produtorId: produtor.id, nome: 'Na corrida', cultura: 'Soja', areaHa: 1, municipio: 'Sorriso' };
    const criacao = chamar({ method: 'POST', url: '/api/lavouras', token: t.gerenteA, payload: lavoura });
    await new Promise((resolver) => setTimeout(resolver, 300));
    liberar();
    await anonimizacao;
    expect((await criacao).statusCode).toBe(409);
  });

  it('a API não reativa usuário nem troca e-mail fora da anonimização', async () => {
    const tenantId = (app.jwt.decode(t.gerenteA) as { tenant_id: string }).tenant_id;
    const comoApi = (sql: string) => executarNoTenant(pool, tenantId, (client) => client.query(sql));
    await expect(comoApi("UPDATE usuario SET email = 'invasor@x.test' WHERE papel = 'gerente'")).rejects.toMatchObject({ code: '42501' });
    await expect(comoApi('UPDATE usuario SET ativo = true WHERE NOT ativo')).rejects.toMatchObject({ code: '42501' });
    // O e-mail técnico da anonimização continua aceito.
    await expect(comoApi("UPDATE usuario SET email = 'anonimizado-' || id || '@anonimizado.invalid' WHERE NOT ativo")).resolves.toBeTruthy();
  });
});
