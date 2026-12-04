import { fileURLToPath } from 'node:url';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { FastifyInstance, InjectOptions } from 'fastify';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarApp } from '../src/app.js';
import { criarPool, executarNoTenant } from '../src/compartilhado/db.js';
import { aplicarMigrations, definirSenhaDoPapel } from '../src/compartilhado/migrations.js';
import { semearDemonstracao } from '../src/identidade/demonstracao.js';
import { calcularHash, lerHoje } from '../src/visitas/regras.js';

// A visita só aceita o mês corrente e o anterior: as datas dos testes acompanham o dia em que rodam.
const HOJE = lerHoje();

const MIGRATIONS = fileURLToPath(new URL('../../../db/migrations', import.meta.url));
const SENHA_DEMO = 'demo-123';
const COMPROVAVEIS = ['visita', 'recomendacao', 'item_recomendacao', 'acesso'];

type Lavoura = { id: string; produtorId: string; nome: string; cultura: string; areaHa: number; municipio: string };
type Safra = { id: string; nome: string; inicio: string; fim: string };
type Visita = { id: string; lavouraId: string; safraId: string; data: string; diagnostico: string; agronomoNome: string };
type Comprovante = Record<string, unknown> & { protocolo: string; hash: string; situacao: string };

describe('visitas e recomendações com PostgreSQL real', () => {
  let banco: StartedPostgreSqlContainer;
  let dono: pg.Pool;
  let pool: pg.Pool;
  let app: FastifyInstance;
  let ip = 0;
  const t: Record<'agronomoA' | 'gerenteA' | 'produtorA' | 'agronomoB', string> = {
    agronomoA: '',
    gerenteA: '',
    produtorA: '',
    agronomoB: '',
  };

  const chamar = (opcoes: InjectOptions & { token?: string }) =>
    app.inject({
      ...opcoes,
      remoteAddress: `10.0.1.${++ip % 250}`,
      headers: opcoes.token ? { authorization: `Bearer ${opcoes.token}` } : {},
    });
  const tenantDe = (token: string) => (app.jwt.decode(token) as { tenant_id: string }).tenant_id;
  const item = { produto: 'Fungicida X', principioAtivo: 'Azoxistrobina', dose: 0.5, unidade: 'L/ha', momento: 'R1' };

  // Dados de demonstração do tenant A: a lavoura do usuário produtor e a safra.
  let lavouraDemo: Lavoura;
  let safraDemo: Safra;

  beforeAll(async () => {
    banco = await new PostgreSqlContainer('postgres:16-alpine').start();
    dono = criarPool(banco.getConnectionUri());
    await aplicarMigrations(dono, MIGRATIONS);
    await definirSenhaDoPapel(dono, 'ceres_app', 'senha-app');
    await semearDemonstracao(dono, SENHA_DEMO);
    await semearDemonstracao(dono, SENHA_DEMO); // idempotente: não duplica produtor, lavoura nem safra

    const url = new URL(banco.getConnectionUri());
    url.username = 'ceres_app';
    url.password = 'senha-app';
    pool = criarPool(url.toString());
    app = await criarApp(pool, { segredoJwt: 'segredo-de-teste' });

    for (const [chave, revenda, email] of [
      ['agronomoA', 'agro-norte', 'agronomo@agro-norte.test'],
      ['gerenteA', 'agro-norte', 'gerente@agro-norte.test'],
      ['produtorA', 'agro-norte', 'produtor@agro-norte.test'],
      ['agronomoB', 'campo-sul', 'agronomo@campo-sul.test'],
    ] as const) {
      const resposta = await chamar({ method: 'POST', url: '/api/auth/login', payload: { revenda, email, senha: SENHA_DEMO } });
      t[chave] = resposta.json<{ token: string }>().token;
    }
    const lavouras = (await chamar({ url: '/api/lavouras', token: t.agronomoA })).json<Lavoura[]>();
    expect(lavouras).toHaveLength(1);
    lavouraDemo = lavouras[0]!;
    const safras = (await chamar({ url: '/api/safras', token: t.agronomoA })).json<Safra[]>();
    expect(safras).toEqual([{ id: expect.any(String), nome: 'Safra 2026/27', inicio: '2026-07-01', fim: '2027-06-30' }]);
    safraDemo = safras[0]!;
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    await dono?.end();
    await banco?.stop();
  });

  const registrarVisita = (token: string, lavouraId: string, safraId = safraDemo.id, data = HOJE) =>
    chamar({ method: 'POST', url: '/api/visitas', token, payload: { lavouraId, safraId, data, diagnostico: 'Ferrugem asiática inicial' } });
  const emitir = (token: string, visitaId: string, itens: unknown[] = [item]) =>
    chamar({ method: 'POST', url: `/api/visitas/${visitaId}/recomendacoes`, token, payload: { itens } });

  it('toda tabela com tenant_id tem RLS forçada e política com USING e WITH CHECK', async () => {
    const { rows } = await dono.query(`
      SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r'
        AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id')
        AND NOT (c.relrowsecurity AND c.relforcerowsecurity AND EXISTS (
          SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid AND p.polqual IS NOT NULL AND p.polwithcheck IS NOT NULL))`);
    expect(rows).toEqual([]);
  });

  it('registros comprováveis: o papel da API só lê e insere, e o banco recusa UPDATE e DELETE', async () => {
    const { rows } = await dono.query(
      `SELECT tabela, has_table_privilege('ceres_app', tabela, 'UPDATE') AS altera, has_table_privilege('ceres_app', tabela, 'DELETE') AS apaga
       FROM unnest($1::text[]) AS tabela`,
      [COMPROVAVEIS],
    );
    expect(rows.every((linha) => !linha.altera && !linha.apaga)).toBe(true);
    // A trilha é só de escrita para a API.
    await expect(executarNoTenant(pool, tenantDe(t.agronomoA), (client) => client.query('SELECT * FROM acesso'))).rejects.toMatchObject({
      code: '42501',
    });
    for (const tabela of COMPROVAVEIS) {
      for (const sql of [`UPDATE ${tabela} SET id = id`, `DELETE FROM ${tabela}`]) {
        await expect(executarNoTenant(pool, tenantDe(t.agronomoA), (client) => client.query(sql))).rejects.toMatchObject({
          code: '42501',
        });
      }
    }
  });

  it('safras: agrônomo e gerente criam, nome repetido dá 409, produtor recebe 403', async () => {
    const nova = { nome: 'Safrinha 2027', inicio: '2027-01-15', fim: '2027-07-15' };
    const criada = await chamar({ method: 'POST', url: '/api/safras', token: t.gerenteA, payload: nova });
    expect(criada.statusCode).toBe(201);
    expect(criada.json()).toEqual({ id: expect.any(String), ...nova });
    expect((await chamar({ method: 'POST', url: '/api/safras', token: t.agronomoA, payload: nova })).statusCode).toBe(409);
    expect((await chamar({ method: 'POST', url: '/api/safras', token: t.agronomoA, payload: { ...nova, nome: 'X', fim: nova.inicio } })).statusCode).toBe(400);
    expect((await chamar({ url: '/api/safras', token: t.produtorA })).statusCode).toBe(403);
    // O mesmo nome existe em B: a unicidade é por tenant.
    expect((await chamar({ method: 'POST', url: '/api/safras', token: t.agronomoB, payload: nova })).statusCode).toBe(201);
  });

  it('fluxo central: registrar visita, emitir, recuperar íntegra com hash e aparecer no histórico', async () => {
    // Registrar visita: só agrônomo, sem data futura, agrônomo vindo do token.
    expect((await registrarVisita(t.gerenteA, lavouraDemo.id)).statusCode).toBe(403);
    expect((await registrarVisita(t.agronomoA, lavouraDemo.id, safraDemo.id, '2999-01-01')).statusCode).toBe(400);
    expect((await registrarVisita(t.agronomoA, 'nao-e-uuid')).statusCode).toBe(422);
    const registrada = await registrarVisita(t.agronomoA, lavouraDemo.id);
    expect(registrada.statusCode).toBe(201);
    const visita = registrada.json<Visita>();
    expect(visita).toEqual({
      id: expect.any(String),
      lavouraId: lavouraDemo.id,
      safraId: safraDemo.id,
      data: HOJE,
      diagnostico: 'Ferrugem asiática inicial',
      agronomoNome: 'Agrônomo Agro Norte',
    });
    expect((await chamar({ url: `/api/visitas/${visita.id}`, token: t.gerenteA })).json()).toEqual(visita);
    expect((await chamar({ url: `/api/visitas?lavouraId=${lavouraDemo.id}`, token: t.gerenteA })).json()).toEqual([visita]);

    // Emitir: só agrônomo, ao menos um item.
    expect((await emitir(t.gerenteA, visita.id)).statusCode).toBe(403);
    expect((await emitir(t.agronomoA, visita.id, [])).statusCode).toBe(400);
    const emitida = await emitir(t.agronomoA, visita.id, [item, { ...item, produto: 'Inseticida Y', unidade: 'kg/ha', dose: 1.2 }]);
    expect(emitida.statusCode).toBe(201);
    const comprovante = emitida.json<Comprovante>();
    const { produtorId: _p, ...lavouraCongelada } = lavouraDemo;
    expect(comprovante).toMatchObject({
      protocolo: expect.stringMatching(/^CER-\d{4}-[0-9A-Z]{8}$/),
      situacao: 'emitida',
      revenda: { nome: 'Agro Norte' },
      agronomo: { nome: 'Agrônomo Agro Norte', crea: 'CREA-MT 000001/D' },
      produtor: { nome: 'Produtor Agro Norte' },
      lavoura: lavouraCongelada,
      safra: { nome: 'Safra 2026/27' },
      visita: { data: HOJE, diagnostico: 'Ferrugem asiática inicial' },
      notaLgpd: expect.stringContaining('LGPD'),
    });
    expect(comprovante.itens).toHaveLength(2);
    const { situacao: _s, hash, notificacao: _n, ...congelado } = comprovante;
    expect(calcularHash(JSON.stringify(congelado))).toBe(hash);

    // Editar o cadastro depois não muda o comprovante.
    const { id: _id, ...dadosLavoura } = lavouraDemo;
    await chamar({ method: 'PUT', url: `/api/lavouras/${lavouraDemo.id}`, token: t.agronomoA, payload: { ...dadosLavoura, nome: 'Renomeada' } });
    const recuperado = await chamar({ url: `/api/recomendacoes/${comprovante.protocolo}`, token: t.gerenteA });
    expect(recuperado.statusCode).toBe(200);
    expect(recuperado.json()).toEqual(comprovante);

    const lista = (await chamar({ url: '/api/recomendacoes', token: t.gerenteA })).json<Record<string, unknown>[]>();
    expect(lista[0]).toEqual({
      protocolo: comprovante.protocolo,
      emitidaEm: comprovante.emitidaEm,
      situacao: 'emitida',
      lavouraNome: lavouraDemo.nome,
      produtorNome: 'Produtor Agro Norte',
      safraNome: 'Safra 2026/27',
    });

    // Histórico: lavoura atual, visita com a recomendação congelada.
    const historico = await chamar({ url: `/api/lavouras/${lavouraDemo.id}/historico`, token: t.agronomoA });
    expect(historico.statusCode).toBe(200);
    expect(historico.json()).toEqual({
      lavoura: { ...lavouraDemo, nome: 'Renomeada' },
      safras: [
        {
          id: safraDemo.id,
          nome: 'Safra 2026/27',
          visitas: [
            {
              ...visita,
              recomendacoes: [
                { protocolo: comprovante.protocolo, emitidaEm: comprovante.emitidaEm, situacao: 'emitida', itens: comprovante.itens },
              ],
            },
          ],
        },
      ],
    });
    const outraSafra = (await chamar({ url: '/api/safras', token: t.agronomoA })).json<Safra[]>().find((s) => s.id !== safraDemo.id)!;
    const filtrado = await chamar({ url: `/api/lavouras/${lavouraDemo.id}/historico?safraId=${outraSafra.id}`, token: t.agronomoA });
    expect(filtrado.json()).toMatchObject({ safras: [] });
    expect((await chamar({ url: `/api/lavouras/${lavouraDemo.id}/historico?safraId=x`, token: t.agronomoA })).statusCode).toBe(400);

    // Trilha LGPD: leitura de comprovante e de histórico, com usuário e recurso.
    const { rows: trilha } = await dono.query<{ email: string; recurso: string }>(
      `SELECT u.email, a.recurso FROM acesso a JOIN usuario u ON u.id = a.usuario_id ORDER BY a.instante`,
    );
    expect(trilha).toEqual([
      { email: 'agronomo@agro-norte.test', recurso: `recomendacao:${comprovante.protocolo}` },
      { email: 'gerente@agro-norte.test', recurso: `recomendacao:${comprovante.protocolo}` },
      { email: 'agronomo@agro-norte.test', recurso: `historico:${lavouraDemo.id}` },
      { email: 'agronomo@agro-norte.test', recurso: `historico:${lavouraDemo.id}` },
    ]);

    // Lavoura com visitas não é apagada.
    expect((await chamar({ method: 'DELETE', url: `/api/lavouras/${lavouraDemo.id}`, token: t.agronomoA })).statusCode).toBe(409);
  });

  it('produtor lê só as recomendações das próprias lavouras; o resto é 403 ou 404', async () => {
    const outroProdutor = (
      await chamar({ method: 'POST', url: '/api/produtores', token: t.agronomoA, payload: { nome: 'Vizinho', telefone: '1' } })
    ).json<{ id: string }>();
    const lavouraVizinha = (
      await chamar({
        method: 'POST',
        url: '/api/lavouras',
        token: t.agronomoA,
        payload: { produtorId: outroProdutor.id, nome: 'Vizinha', cultura: 'Milho', areaHa: 10, municipio: 'Sorriso' },
      })
    ).json<Lavoura>();
    const visitaVizinha = (await registrarVisita(t.agronomoA, lavouraVizinha.id)).json<Visita>();
    const alheio = (await emitir(t.agronomoA, visitaVizinha.id)).json<Comprovante>();
    const visitaPropria = (await registrarVisita(t.agronomoA, lavouraDemo.id, safraDemo.id, HOJE)).json<Visita>();
    const proprio = (await emitir(t.agronomoA, visitaPropria.id)).json<Comprovante>();

    const lista = (await chamar({ url: '/api/recomendacoes', token: t.produtorA })).json<{ protocolo: string }[]>();
    expect(lista.map((r) => r.protocolo)).toContain(proprio.protocolo);
    expect(lista.map((r) => r.protocolo)).not.toContain(alheio.protocolo);
    expect((await chamar({ url: `/api/recomendacoes/${proprio.protocolo}`, token: t.produtorA })).json()).toEqual(proprio);
    expect((await chamar({ url: `/api/recomendacoes/${alheio.protocolo}`, token: t.produtorA })).statusCode).toBe(404);

    // Lavoura com visitas não troca de produtor (409), nem direto no banco; os demais campos seguem editáveis.
    const { id: _id, ...dados } = lavouraVizinha;
    const url = `/api/lavouras/${lavouraVizinha.id}`;
    expect((await chamar({ method: 'PUT', url, token: t.agronomoA, payload: { ...dados, produtorId: lavouraDemo.produtorId } })).statusCode).toBe(409);
    expect((await chamar({ method: 'PUT', url, token: t.agronomoA, payload: { ...dados, nome: 'Vizinha 2' } })).statusCode).toBe(200);
    await expect(
      executarNoTenant(pool, tenantDe(t.agronomoA), (client) =>
        client.query('UPDATE lavoura SET produtor_id = $1 WHERE id = $2', [lavouraDemo.produtorId, lavouraVizinha.id]),
      ),
    ).rejects.toMatchObject({ code: '23001' });
    // Sem visitas, a troca continua livre.
    const livre = (
      await chamar({ method: 'POST', url: '/api/lavouras', token: t.agronomoA, payload: { ...dados, nome: 'Sem visitas' } })
    ).json<Lavoura>();
    const trocada = await chamar({
      method: 'PUT',
      url: `/api/lavouras/${livre.id}`,
      token: t.agronomoA,
      payload: { ...dados, nome: 'Sem visitas', produtorId: lavouraDemo.produtorId },
    });
    expect(trocada.statusCode).toBe(200);

    for (const url of ['/api/visitas', `/api/visitas/${visitaPropria.id}`, `/api/lavouras/${lavouraDemo.id}/historico`]) {
      expect((await chamar({ url, token: t.produtorA })).statusCode).toBe(403);
    }
    expect((await emitir(t.produtorA, visitaPropria.id)).statusCode).toBe(403);
  });

  it('tenant B não vê nem usa visitas, recomendações, safras e histórico de A', async () => {
    const visita = (await registrarVisita(t.agronomoA, lavouraDemo.id)).json<Visita>();
    const comprovante = (await emitir(t.agronomoA, visita.id)).json<Comprovante>();
    const b = t.agronomoB;

    expect((await chamar({ url: '/api/visitas', token: b })).json()).toEqual([]);
    expect((await chamar({ url: '/api/recomendacoes', token: b })).json()).toEqual([]);
    const safrasB = (await chamar({ url: '/api/safras', token: b })).json<Safra[]>();
    expect(safrasB.map((s) => s.id)).not.toContain(safraDemo.id);

    for (const url of [`/api/visitas/${visita.id}`, `/api/recomendacoes/${comprovante.protocolo}`, `/api/lavouras/${lavouraDemo.id}/historico`]) {
      expect((await chamar({ url, token: b })).statusCode).toBe(404);
    }
    expect((await emitir(b, visita.id)).statusCode).toBe(404);
    expect((await registrarVisita(b, lavouraDemo.id, safrasB[0]!.id)).statusCode).toBe(422);
    expect((await registrarVisita(t.agronomoA, lavouraDemo.id, safrasB[0]!.id)).statusCode).toBe(422);

    // Direto no banco: a FK composta recusa safra de B dentro do tenant A, e o WITH CHECK recusa tenant_id de B.
    const tenantA = tenantDe(t.agronomoA);
    const agronomoA = (app.jwt.decode(t.agronomoA) as { sub: string }).sub;
    await expect(
      executarNoTenant(pool, tenantA, (client) =>
        client.query("INSERT INTO visita (lavoura_id, safra_id, agronomo_id, data, diagnostico) VALUES ($1, $2, $3, '2026-11-01', 'd')", [
          lavouraDemo.id,
          safrasB[0]!.id,
          agronomoA,
        ]),
      ),
    ).rejects.toMatchObject({ code: '23503' });
    await expect(
      executarNoTenant(pool, tenantA, (client) =>
        client.query("INSERT INTO safra (tenant_id, nome, inicio, fim) VALUES ($1, 'Z', '2026-01-01', '2026-12-31')", [tenantDe(b)]),
      ),
    ).rejects.toMatchObject({ code: '42501' });
  });
});
