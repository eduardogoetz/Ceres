import amqp from 'amqplib';
import { lerVariavel } from './compartilhado/config.js';
import { criarPool, garantirPapelSemBypass } from './compartilhado/db.js';
import { notificadorSimulado } from './visitas/notificacao.js';
import { iniciarWorker } from './worker-app.js';

const pool = criarPool(lerVariavel('DATABASE_URL'));
await garantirPapelSemBypass(pool);
const conexao = await amqp.connect(lerVariavel('RABBITMQ_URL'));
let encerrando = false;

conexao.on('error', (erro: Error) => console.error('Erro na conexão com a fila:', erro.message));
conexao.on('close', () => {
  // Sair com erro deixa o Docker reiniciar e reconectar.
  if (!encerrando) process.exit(1);
});

const parar = await iniciarWorker(pool, conexao, notificadorSimulado);

for (const sinal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(sinal, () => {
    encerrando = true;
    void parar()
      .then(() => conexao.close())
      .then(() => pool.end())
      .then(() => process.exit(0));
  });
}

console.log('Worker conectado à fila e ao banco');
