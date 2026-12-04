import pg from 'pg';

export function criarPool(connectionString: string): pg.Pool {
  const pool = new pg.Pool({ connectionString, connectionTimeoutMillis: 5000 });
  // Sem este listener, a queda de uma conexão ociosa derruba o processo.
  pool.on('error', (erro) => console.error('Conexão ociosa com o banco falhou:', erro.message));
  return pool;
}

// Toda query de domínio passa por aqui: o tenant vale só dentro da transação e a RLS faz o resto.
export async function executarNoTenant<T>(
  pool: pg.Pool,
  tenantId: string,
  trabalho: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let descartar = false;
  // Conexão que cai entre queries emite 'error' no cliente; sem listener, derrubaria o processo.
  // A próxima query falha e o erro segue pelo catch.
  const aoCair = () => (descartar = true);
  client.on('error', aoCair);
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.current_tenant', $1, true)", [tenantId]);
    const resultado = await trabalho(client);
    await client.query('COMMIT');
    return resultado;
  } catch (erro) {
    // Conexão que não conseguiu desfazer a transação não volta para o pool.
    await client.query('ROLLBACK').catch(() => (descartar = true));
    throw erro;
  } finally {
    client.off('error', aoCair);
    client.release(descartar);
  }
}

// API e worker recusam subir com um papel que ignoraria ou poderia desligar a RLS, por si ou por papel
// de que seja membro (pg_has_role MEMBER inclui herança e SET ROLE).
export async function garantirPapelSemBypass(pool: pg.Pool): Promise<void> {
  const { rows } = await pool.query<{ ignora_rls: boolean; dono: boolean }>(`
    SELECT
      EXISTS (SELECT 1 FROM pg_roles r WHERE (r.rolsuper OR r.rolbypassrls)
        AND pg_has_role(current_user, r.oid, 'MEMBER')) AS ignora_rls,
      EXISTS (SELECT 1 FROM pg_tables t WHERE t.schemaname = 'public'
        AND pg_has_role(current_user, t.tableowner, 'MEMBER')) AS dono`);
  const papel = rows[0];
  if (!papel || papel.ignora_rls || papel.dono) {
    throw new Error('O papel do banco não pode ser superusuário, ter BYPASSRLS nem ser dono de tabelas');
  }
}
