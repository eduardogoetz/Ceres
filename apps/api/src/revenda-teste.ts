// Revenda descartável para o e2e e o teste de carga, sem tocar nas de demonstração. Roda com o papel dono:
//   echo <senha> | node apps/api/dist/revenda-teste.js criar teste-<nome> [visitas]
//   node apps/api/dist/revenda-teste.js apagar teste-<nome>
// A senha vem pela entrada padrão: em argumento ou variável, ficaria visível em ps e docker inspect.
import { text } from 'node:stream/consumers';
import { lerVariavel } from './compartilhado/config.js';
import { criarPool } from './compartilhado/db.js';
import { apagarRevenda, popularVolume, semearRevenda } from './identidade/demonstracao.js';

const [acao, slug, visitas] = process.argv.slice(2);
const senha = acao === 'criar' ? (await text(process.stdin)).trim() : '';
if (!slug?.startsWith('teste-') || (acao === 'criar' ? !senha : acao !== 'apagar')) {
  console.error('Uso: echo <senha> | revenda-teste.js criar teste-<nome> [visitas] | revenda-teste.js apagar teste-<nome>');
  process.exit(2);
}
const pool = criarPool(lerVariavel('DATABASE_URL'));
try {
  // Recomeça do zero: sobra de uma execução interrompida não altera a medição.
  await apagarRevenda(pool, slug);
  if (acao === 'criar') {
    const tenantId = await semearRevenda(pool, { slug, nome: 'Revenda de teste', crea: 'CREA-MT 999999/D', municipio: 'Sorriso' }, senha, true);
    if (Number(visitas) > 0) {
      await popularVolume(pool, tenantId, Number(visitas));
      // Em produção o volume cresce aos poucos e o autoanalyze acompanha; aqui chega de uma vez.
      await pool.query('ANALYZE produtor, lavoura, visita, recomendacao, item_recomendacao');
    }
    console.log(`Revenda ${slug} criada${Number(visitas) > 0 ? ` com ${visitas} visitas` : ''}`);
  } else {
    console.log(`Revenda ${slug} apagada`);
  }
} finally {
  await pool.end();
}
