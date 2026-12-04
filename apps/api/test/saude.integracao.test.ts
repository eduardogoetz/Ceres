import { fileURLToPath } from 'node:url';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarApp } from '../src/app.js';
import { criarPool } from '../src/compartilhado/db.js';
import { aplicarMigrations } from '../src/compartilhado/migrations.js';

const MIGRATIONS = fileURLToPath(new URL('../../../db/migrations', import.meta.url));

describe('saúde com PostgreSQL real', () => {
  let banco: StartedPostgreSqlContainer;
  let pool: pg.Pool;

  beforeAll(async () => {
    banco = await new PostgreSqlContainer('postgres:16-alpine').start();
    pool = criarPool(banco.getConnectionUri());
  }, 120_000);

  afterAll(async () => {
    await pool?.end();
    await banco?.stop();
  });

  it('responde 503 antes das migrations', async () => {
    const resposta = await (await criarApp(pool, { segredoJwt: 'teste' })).inject('/api/saude');
    expect(resposta.statusCode).toBe(503);
    expect(resposta.json()).toEqual({ situacao: 'indisponivel' });
  });

  it('aplica as migrations uma única vez e responde 200', async () => {
    expect(await aplicarMigrations(pool, MIGRATIONS)).toContain('0001_instalacao.sql');
    expect(await aplicarMigrations(pool, MIGRATIONS)).toEqual([]);
    const resposta = await (await criarApp(pool, { segredoJwt: 'teste' })).inject('/api/saude');
    expect(resposta.statusCode).toBe(200);
    expect(resposta.json()).toMatchObject({ situacao: 'ok' });
  });
});
