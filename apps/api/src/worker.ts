import amqp from 'amqplib';
import { lerVariavel } from './compartilhado/config.js';

// Fase 0: o worker só prova a conexão com a fila. O consumo chega na Fase 3.
const conexao = await amqp.connect(lerVariavel('RABBITMQ_URL'));
let encerrando = false;

conexao.on('error', (erro: Error) => console.error('Erro na conexão com a fila:', erro.message));
conexao.on('close', () => {
  // Sair com erro deixa o Docker reiniciar e reconectar.
  if (!encerrando) process.exit(1);
});

for (const sinal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(sinal, () => {
    encerrando = true;
    void conexao.close().then(() => process.exit(0));
  });
}

console.log('Worker conectado à fila');
