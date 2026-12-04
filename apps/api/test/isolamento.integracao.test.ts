import { fileURLToPath } from 'node:url';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { FastifyInstance, InjectOptions } from 'fastify';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarApp } from '../src/app.js';
import { criarPool, executarNoTenant, garantirPapelSemBypass } from '../src/compartilhado/db.js';
import { aplicarMigrations, definirSenhaDoPapel } from '../src/compartilhado/migrations.js';
import { semearDemonstracao } from '../src/identidade/demonstracao.js';

const MIGRATIONS = fileURLToPath(new URL('../../../db/migrations', import.meta.url));
const SENHA_DEMO = 'demo-123';

type Produtor = { id: string; nome: string; telefone: string; email: string | null };
type Lavoura = { id: string; produtorId: string; nome: string; areaHa: number };

describe('isolamento entre tenants com PostgreSQL real', () => {
  let banco: StartedPostgreSqlContainer;
  let dono: pg.Pool;
  let pool: pg.Pool;
  let app: FastifyInstance;
  let ip = 0;
  const tokens: Record<string, string> = {};

  // Cada chamada usa um IP diferente para o rate limit do login não interferir.
  const chamar = (opcoes: InjectOptions & { token?: string }) =>
    app.inject({
      ...opcoes,
      remoteAddress: `10.0.0.${++ip}`,
      headers: opcoes.token ? { authorization: `Bearer ${opcoes.token}` } : {},
    });
  const entrar = (revenda: string, email: string, senha = SENHA_DEMO) =>
    chamar({ method: 'POST', url: '/api/auth/login', payload: { revenda, email, senha } });
  const tenantDe = (token: string) => (app.jwt.decode(token) as { tenant_id: string }).tenant_id;

  beforeAll(async () => {
    banco = await new PostgreSqlContainer('postgres:16-alpine').start();
    dono = criarPool(banco.getConnectionUri());
    await aplicarMigrations(dono, MIGRATIONS);
    await definirSenhaDoPapel(dono, 'ceres_app', 'senha-app');
    await semearDemonstracao(dono, SENHA_DEMO);
    await semearDemonstracao(dono, SENHA_DEMO); // idempotente

    const url = new URL(banco.getConnectionUri());
    url.username = 'ceres_app';
    url.password = 'senha-app';
    pool = criarPool(url.toString());
    app = await criarApp(pool, { segredoJwt: 'segredo-de-teste' });

    for (const [chave, revenda, email] of [
      ['a', 'agro-norte', 'agronomo@agro-norte.test'],
      ['b', 'campo-sul', 'gerente@campo-sul.test'],
      ['produtorA', 'agro-norte', 'produtor@agro-norte.test'],
    ] as const) {
      tokens[chave] = (await entrar(revenda, email)).json<{ token: string }>().token;
    }
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    await dono?.end();
    await banco?.stop();
  });

  it('a API só aceita papel sem superusuário, sem BYPASSRLS e que não é dono, nem por herança', async () => {
    await expect(garantirPapelSemBypass(dono)).rejects.toThrow('superusuário');
    await expect(garantirPapelSemBypass(pool)).resolves.toBeUndefined();

    await dono.query('CREATE ROLE ignora_rls NOLOGIN BYPASSRLS');
    await dono.query("CREATE ROLE membro LOGIN PASSWORD 'membro' NOINHERIT IN ROLE ignora_rls");
    const url = new URL(banco.getConnectionUri());
    url.username = 'membro';
    url.password = 'membro';
    const membro = criarPool(url.toString());
    try {
      await expect(garantirPapelSemBypass(membro)).rejects.toThrow('BYPASSRLS');
    } finally {
      await membro.end();
    }
  });

  it('resolver_revenda pertence a papel dedicado sem login, com BYPASSRLS e só SELECT em revenda', async () => {
    const { rows } = await dono.query(`
      SELECT r.rolname, r.rolcanlogin, r.rolbypassrls, r.rolsuper,
        (SELECT array_agg(DISTINCT table_name::text) FROM information_schema.role_table_grants
          WHERE grantee = r.rolname) AS tabelas
      FROM pg_proc p JOIN pg_roles r ON r.oid = p.proowner WHERE p.proname = 'resolver_revenda'`);
    expect(rows).toEqual([
      { rolname: 'ceres_resolver', rolcanlogin: false, rolbypassrls: true, rolsuper: false, tabelas: ['revenda'] },
    ]);
  });

  it('login devolve token com tenant e papel; credencial errada dá o mesmo 401', async () => {
    const certo = await entrar(' Agro-Norte ', 'Gerente@Agro-Norte.test');
    expect(certo.statusCode).toBe(200);
    expect(certo.json()).toMatchObject({ usuario: { papel: 'gerente' }, revenda: { nome: 'Agro Norte' } });
    expect(app.jwt.decode(certo.json<{ token: string }>().token)).toMatchObject({ papel: 'gerente' });

    const erros = [
      await entrar('agro-norte', 'agronomo@agro-norte.test', 'errada'),
      await entrar('nao-existe', 'agronomo@agro-norte.test'),
      await entrar('campo-sul', 'agronomo@agro-norte.test'),
    ];
    for (const resposta of erros) {
      expect(resposta.statusCode).toBe(401);
      expect(resposta.json()).toEqual(erros[0]!.json());
    }
    expect((await chamar({ method: 'POST', url: '/api/auth/login', payload: {} })).statusCode).toBe(400);
  });

  it('sem token dá 401 e papel produtor dá 403', async () => {
    expect((await chamar({ url: '/api/produtores' })).statusCode).toBe(401);
    expect((await chamar({ url: '/api/produtores', token: 'lixo' })).statusCode).toBe(401);
    const proibido = await chamar({ url: '/api/lavouras', token: tokens.produtorA! });
    expect(proibido.statusCode).toBe(403);
    expect(proibido.json()).toHaveProperty('erro');
  });

  it('tenant B não lê, não altera e não apaga dados de A', async () => {
    const a = tokens.a!;
    const b = tokens.b!;
    const produtor = (
      await chamar({ method: 'POST', url: '/api/produtores', token: a, payload: { nome: 'João', telefone: '6599' } })
    ).json<Produtor>();
    expect(produtor).toMatchObject({ nome: 'João', telefone: '6599', email: null });
    const lavouraCriada = await chamar({
      method: 'POST',
      url: '/api/lavouras',
      token: a,
      payload: { produtorId: produtor.id, nome: 'Talhão 1', cultura: 'Soja', areaHa: 120.5, municipio: 'Sorriso' },
    });
    expect(lavouraCriada.statusCode).toBe(201);
    const lavoura = lavouraCriada.json<Lavoura>();
    expect(lavoura.areaHa).toBe(120.5);

    // B só tem os próprios dados de demonstração.
    const ids = async (url: string) => (await chamar({ url, token: b })).json<{ id: string }[]>().map((linha) => linha.id);
    expect(await ids('/api/produtores')).not.toContain(produtor.id);
    expect(await ids('/api/lavouras')).not.toContain(lavoura.id);
    expect((await chamar({ url: `/api/lavouras?produtorId=${produtor.id}`, token: b })).json()).toEqual([]);

    const novoProdutor = { nome: 'Invasor', telefone: '0' };
    const novaLavoura = { produtorId: produtor.id, nome: 'X', cultura: 'Milho', areaHa: 1, municipio: 'Y' };
    for (const [recurso, id, payload] of [
      ['produtores', produtor.id, novoProdutor],
      ['lavouras', lavoura.id, novaLavoura],
    ] as const) {
      expect((await chamar({ url: `/api/${recurso}/${id}`, token: b })).statusCode).toBe(404);
      expect((await chamar({ method: 'PUT', url: `/api/${recurso}/${id}`, token: b, payload })).statusCode).toBe(404);
      expect((await chamar({ method: 'DELETE', url: `/api/${recurso}/${id}`, token: b })).statusCode).toBe(404);
    }

    expect((await chamar({ url: `/api/produtores/${produtor.id}`, token: a })).json()).toEqual(produtor);
    expect((await chamar({ url: `/api/lavouras/${lavoura.id}`, token: a })).json()).toEqual(lavoura);
    expect((await chamar({ url: `/api/lavouras?produtorId=${produtor.id}`, token: a })).json()).toEqual([lavoura]);
  });

  it('FK cruzada é recusada: lavoura não aponta para produtor de outro tenant', async () => {
    const produtorB = (
      await chamar({ method: 'POST', url: '/api/produtores', token: tokens.b!, payload: { nome: 'Maria', telefone: '1' } })
    ).json<Produtor>();
    const lavoura = { nome: 'L', cultura: 'Soja', areaHa: 1, municipio: 'M' };

    const criada = await chamar({ method: 'POST', url: '/api/lavouras', token: tokens.a!, payload: { ...lavoura, produtorId: produtorB.id } });
    expect(criada.statusCode).toBe(422);

    // Mesmo direto no banco, dentro do tenant A, a FK composta recusa.
    await expect(
      executarNoTenant(pool, tenantDe(tokens.a!), (client) =>
        client.query("INSERT INTO lavoura (produtor_id, nome, cultura, area_ha, municipio) VALUES ($1, 'L', 'S', 1, 'M')", [produtorB.id]),
      ),
    ).rejects.toMatchObject({ code: '23503' });

    const produtorA = (
      await chamar({ method: 'POST', url: '/api/produtores', token: tokens.a!, payload: { nome: 'Pedro', telefone: '2' } })
    ).json<Produtor>();
    const lavouraA = (
      await chamar({ method: 'POST', url: '/api/lavouras', token: tokens.a!, payload: { ...lavoura, produtorId: produtorA.id } })
    ).json<Lavoura>();
    const movida = await chamar({
      method: 'PUT',
      url: `/api/lavouras/${lavouraA.id}`,
      token: tokens.a!,
      payload: { ...lavoura, produtorId: produtorB.id },
    });
    expect(movida.statusCode).toBe(422);
    expect((await chamar({ method: 'POST', url: '/api/lavouras', token: tokens.a!, payload: { ...lavoura, produtorId: 'x' } })).statusCode).toBe(422);
  });

  it('WITH CHECK impede gravar linha com tenant_id de outro tenant', async () => {
    const tenantA = tenantDe(tokens.a!);
    const tenantB = tenantDe(tokens.b!);
    await expect(
      executarNoTenant(pool, tenantA, (client) =>
        client.query("INSERT INTO produtor (tenant_id, nome, telefone) VALUES ($1, 'X', '1')", [tenantB]),
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      executarNoTenant(pool, tenantA, (client) => client.query('UPDATE produtor SET tenant_id = $1', [tenantB])),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('conexão sem tenant definido falha, inclusive conexão reaproveitada do pool', async () => {
    await expect(pool.query('SELECT * FROM produtor')).rejects.toThrow();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.current_tenant', $1, true)", [tenantDe(tokens.a!)]);
      await client.query('COMMIT');
      await expect(client.query('SELECT * FROM lavoura')).rejects.toThrow();
    } finally {
      client.release();
    }
  });

  it('apagar produtor com lavouras dá 409; sem lavouras dá 204', async () => {
    const a = tokens.a!;
    const produtor = (
      await chamar({ method: 'POST', url: '/api/produtores', token: a, payload: { nome: 'Rui', telefone: '3', email: 'rui@x.test' } })
    ).json<Produtor>();
    const lavoura = (
      await chamar({
        method: 'POST',
        url: '/api/lavouras',
        token: a,
        payload: { produtorId: produtor.id, nome: 'L', cultura: 'Café', areaHa: 2, municipio: 'M' },
      })
    ).json<Lavoura>();
    expect((await chamar({ method: 'DELETE', url: `/api/produtores/${produtor.id}`, token: a })).statusCode).toBe(409);
    expect((await chamar({ method: 'DELETE', url: `/api/lavouras/${lavoura.id}`, token: a })).statusCode).toBe(204);
    expect((await chamar({ method: 'DELETE', url: `/api/produtores/${produtor.id}`, token: a })).statusCode).toBe(204);
    expect((await chamar({ url: `/api/produtores/${produtor.id}`, token: a })).statusCode).toBe(404);
    expect((await chamar({ url: '/api/produtores/nao-e-uuid', token: a })).statusCode).toBe(404);
    expect((await chamar({ method: 'POST', url: '/api/produtores', token: a, payload: { nome: 'Sem telefone' } })).statusCode).toBe(400);
    const longo = { nome: 'N'.repeat(201), telefone: '1' };
    expect((await chamar({ method: 'POST', url: '/api/produtores', token: a, payload: longo })).statusCode).toBe(400);
  });

  describe('rate limit do login', () => {
    // Tudo chega do mesmo nginx; o IP do cliente é o último do X-Forwarded-For.
    const tentar = (cliente: string, email: string, revenda = 'agro-norte') =>
      app.inject({
        method: 'POST',
        url: '/api/auth/login',
        remoteAddress: '172.30.0.2',
        headers: { 'x-forwarded-for': `9.9.9.9, ${cliente}` },
        payload: { revenda, email, senha: 'errada' },
      });

    it('limita por IP do cliente sem bloquear outros clientes atrás do mesmo nginx', async () => {
      const status = [];
      for (let i = 0; i < 21; i++) status.push((await tentar('10.1.1.1', `ip${i}@x.test`)).statusCode);
      expect(status.slice(0, 20).every((s) => s === 401)).toBe(true);
      expect(status[20]).toBe(429);
      // O primeiro IP do cabeçalho é forjável e não conta: outro cliente segue livre.
      expect((await tentar('10.1.1.2', 'outro@x.test')).statusCode).toBe(401);
    });

    it('limita por revenda e e-mail mesmo vindo de IPs diferentes', async () => {
      const status = [];
      for (let i = 0; i < 6; i++) status.push((await tentar(`10.2.0.${i}`, ' Alvo@X.test ', i % 2 ? 'Agro-Norte' : 'agro-norte')).statusCode);
      expect(status).toEqual([401, 401, 401, 401, 401, 429]);
      const bloqueado = await tentar('10.2.1.1', 'alvo@x.test');
      expect(bloqueado.json()).toHaveProperty('erro');
      expect((await tentar('10.2.1.2', 'alvo@x.test', 'campo-sul')).statusCode).toBe(401);
    });
  });
});
