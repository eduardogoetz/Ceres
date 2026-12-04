import { criarApp } from './app.js';
import { lerVariavel } from './compartilhado/config.js';
import { criarPool, garantirPapelSemBypass } from './compartilhado/db.js';

const pool = criarPool(lerVariavel('DATABASE_URL'));
await garantirPapelSemBypass(pool);
const app = await criarApp(pool, { segredoJwt: lerVariavel('JWT_SECRET'), logger: true });
app.addHook('onClose', () => pool.end());

for (const sinal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(sinal, () => void app.close());
}

await app.listen({ host: '0.0.0.0', port: 3000 });
