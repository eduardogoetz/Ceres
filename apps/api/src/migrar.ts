import { lerVariavel } from './compartilhado/config.js';
import { criarPool } from './compartilhado/db.js';
import { aplicarMigrations, definirSenhaDoPapel } from './compartilhado/migrations.js';
import { semearDemonstracao } from './identidade/demonstracao.js';

const pool = criarPool(lerVariavel('DATABASE_URL'));
try {
  const aplicadas = await aplicarMigrations(pool, lerVariavel('MIGRATIONS_DIR'));
  console.log(aplicadas.length ? `Migrations aplicadas: ${aplicadas.join(', ')}` : 'Banco já atualizado');
  await definirSenhaDoPapel(pool, 'ceres_app', lerVariavel('CERES_APP_PASSWORD'));
  await definirSenhaDoPapel(pool, 'ceres_worker', lerVariavel('CERES_WORKER_PASSWORD'));
  const senhaDemo = process.env.SENHA_DEMO;
  if (senhaDemo) {
    await semearDemonstracao(pool, senhaDemo);
    console.log('Revendas de demonstração prontas');
  }
} finally {
  await pool.end();
}
