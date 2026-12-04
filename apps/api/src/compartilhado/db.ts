import pg from 'pg';

export function criarPool(connectionString: string): pg.Pool {
  const pool = new pg.Pool({ connectionString, connectionTimeoutMillis: 5000 });
  // Sem este listener, a queda de uma conexão ociosa derruba o processo.
  pool.on('error', (erro) => console.error('Conexão ociosa com o banco falhou:', erro.message));
  return pool;
}
