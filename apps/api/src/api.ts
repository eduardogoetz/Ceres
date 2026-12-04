import { criarApp } from './app.js';
import { lerVariavel } from './compartilhado/config.js';
import { criarPool } from './compartilhado/db.js';

const pool = criarPool(lerVariavel('DATABASE_URL'));
const app = criarApp(pool, { logger: true });
app.addHook('onClose', () => pool.end());

for (const sinal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(sinal, () => void app.close());
}

await app.listen({ host: '0.0.0.0', port: 3000 });
