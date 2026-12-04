import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';

const FORMATO = /^\d{4}_[a-z0-9_]+\.sql$/;

export function listarPendentes(arquivos: string[], aplicadas: ReadonlySet<string>): string[] {
  const sql = arquivos.filter((nome) => nome.endsWith('.sql'));
  const invalido = sql.find((nome) => !FORMATO.test(nome));
  if (invalido) throw new Error(`Nome de migration inválido: ${invalido}`);
  const versoes = sql.map((nome) => nome.slice(0, 4));
  if (new Set(versoes).size !== versoes.length) throw new Error('Há migrations com a mesma versão');
  return sql.filter((nome) => !aplicadas.has(nome)).sort();
}

export async function aplicarMigrations(pool: pg.Pool, diretorio: string): Promise<string[]> {
  const client = await pool.connect();
  try {
    // Trava de sessão: dois processos migrando ao mesmo tempo se enfileiram.
    await client.query("SELECT pg_advisory_lock(hashtext('ceres:migrations'))");
    await client.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations (nome text PRIMARY KEY, aplicada_em timestamptz NOT NULL DEFAULT now())',
    );
    const { rows } = await client.query<{ nome: string }>('SELECT nome FROM schema_migrations');
    const pendentes = listarPendentes(await readdir(diretorio), new Set(rows.map((r) => r.nome)));
    for (const nome of pendentes) {
      const sql = await readFile(path.join(diretorio, nome), 'utf8');
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (nome) VALUES ($1)', [nome]);
        await client.query('COMMIT');
      } catch (erro) {
        await client.query('ROLLBACK');
        throw new Error(`Falha na migration ${nome}`, { cause: erro });
      }
    }
    return pendentes;
  } finally {
    // Descartar a conexão libera a trava mesmo após erro.
    client.release(true);
  }
}

// Os papéis ceres_app e ceres_worker nascem na migration sem senha; quem migra define a senha vinda do ambiente.
export async function definirSenhaDoPapel(pool: pg.Pool, papel: 'ceres_app' | 'ceres_worker', senha: string): Promise<void> {
  // ALTER ROLE não aceita parâmetro; escapeIdentifier e escapeLiteral montam o comando com segurança.
  await pool.query(`ALTER ROLE ${pg.escapeIdentifier(papel)} LOGIN PASSWORD ${pg.escapeLiteral(senha)}`);
}
