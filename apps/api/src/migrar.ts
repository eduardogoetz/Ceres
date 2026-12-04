import { lerVariavel } from './compartilhado/config.js';
import { criarPool } from './compartilhado/db.js';
import { aplicarMigrations } from './compartilhado/migrations.js';

const pool = criarPool(lerVariavel('DATABASE_URL'));
try {
  const aplicadas = await aplicarMigrations(pool, lerVariavel('MIGRATIONS_DIR'));
  console.log(aplicadas.length ? `Migrations aplicadas: ${aplicadas.join(', ')}` : 'Banco já atualizado');
} finally {
  await pool.end();
}
