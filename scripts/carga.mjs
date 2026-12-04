// Teste de carga sem dependência: CONCORRENCIA usuários simultâneos por SEGUNDOS nas rotas principais,
// numa revenda com volume prévio. Mede p50/p95/p99 por rota; meta do SLO: p95 abaixo de 1 s em todas.
// Faz 2 logins no total (o login tem limite por IP e por conta). Rodar via scripts/testar-pilha.sh carga.
import { text } from 'node:stream/consumers';

const { BASE, REVENDA } = process.env;
// A senha chega pela entrada padrão (ver scripts/testar-pilha.sh).
const SENHA = (await text(process.stdin)).trim();
const CONCORRENCIA = Number(process.env.CONCORRENCIA ?? 20);
const SEGUNDOS = Number(process.env.SEGUNDOS ?? 60);
const META_MS = 1000;

const medidas = new Map();
let erros = 0;

async function chamar(rota, caminho, { token, metodo = 'GET', corpo } = {}) {
  const inicio = performance.now();
  const resposta = await fetch(`${BASE}${caminho}`, {
    method: metodo,
    headers: { ...(corpo ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const texto = await resposta.text();
  if (rota) {
    if (!medidas.has(rota)) medidas.set(rota, []);
    medidas.get(rota).push(performance.now() - inicio);
    if (resposta.status >= 400) erros++;
  }
  return texto ? JSON.parse(texto) : null;
}

const entrar = async (papel) =>
  (await chamar(null, '/api/auth/login', { metodo: 'POST', corpo: { revenda: REVENDA, email: `${papel}@${REVENDA}.test`, senha: SENHA } })).token;
const agronomo = await entrar('agronomo');
const gerente = await entrar('gerente');
if (!agronomo || !gerente) throw new Error('Login na revenda de teste falhou');

const lavouras = await chamar(null, '/api/lavouras', { token: agronomo });
const [safra] = await chamar(null, '/api/safras', { token: agronomo });
const protocolos = (await chamar(null, '/api/recomendacoes', { token: gerente })).map((r) => r.protocolo);
const sortear = (lista) => lista[Math.floor(Math.random() * lista.length)];
const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const item = { produto: 'Fungicida X', principioAtivo: 'Azoxistrobina', dose: 0.5, unidade: 'L/ha', momento: 'R1' };

// Peso de cada operação no sorteio, perto do uso esperado: leitura domina, escrita em ~15%.
const OPERACOES = [
  [15, () => chamar('GET /api/recomendacoes', '/api/recomendacoes', { token: gerente })],
  [20, () => chamar('GET /api/recomendacoes/:protocolo', `/api/recomendacoes/${sortear(protocolos)}`, { token: gerente })],
  [15, () => chamar('GET /api/lavouras/:id/historico', `/api/lavouras/${sortear(lavouras).id}/historico`, { token: agronomo })],
  [10, () => chamar('GET /api/visitas?lavouraId=', `/api/visitas?lavouraId=${sortear(lavouras).id}`, { token: agronomo })],
  [8, () => chamar('GET /api/produtores', '/api/produtores', { token: gerente })],
  [8, () => chamar('GET /api/lavouras', '/api/lavouras', { token: agronomo })],
  [4, () => chamar('GET /api/assinatura', `/api/assinatura?mes=${hoje.slice(0, 7)}`, { token: gerente })],
  [
    15,
    async () => {
      const corpo = { lavouraId: sortear(lavouras).id, safraId: safra.id, data: hoje, diagnostico: 'Carga: lagarta' };
      const visita = await chamar('POST /api/visitas', '/api/visitas', { token: agronomo, metodo: 'POST', corpo });
      await chamar('POST /api/visitas/:id/recomendacoes', `/api/visitas/${visita.id}/recomendacoes`, {
        token: agronomo,
        metodo: 'POST',
        corpo: { itens: [item] },
      });
    },
  ],
];
const pesoTotal = OPERACOES.reduce((soma, [peso]) => soma + peso, 0);
function sortearOperacao() {
  let sorteio = Math.random() * pesoTotal;
  for (const [peso, operacao] of OPERACOES) if ((sorteio -= peso) < 0) return operacao;
  return OPERACOES[0][1];
}

const fim = Date.now() + SEGUNDOS * 1000;
await Promise.all(
  Array.from({ length: CONCORRENCIA }, async () => {
    while (Date.now() < fim) await sortearOperacao()().catch(() => erros++);
  }),
);

const percentil = (ordenadas, p) => ordenadas[Math.min(ordenadas.length - 1, Math.ceil((p / 100) * ordenadas.length) - 1)];
const linhas = [];
const todas = [];
for (const [rota, tempos] of [...medidas].sort()) {
  const ordenadas = tempos.sort((a, b) => a - b);
  todas.push(...ordenadas);
  linhas.push([rota, ordenadas.length, ...[50, 95, 99].map((p) => percentil(ordenadas, p)), ordenadas.at(-1)]);
}
todas.sort((a, b) => a - b);
linhas.push(['todas', todas.length, ...[50, 95, 99].map((p) => percentil(todas, p)), todas.at(-1)]);

console.log(`\n${CONCORRENCIA} usuários simultâneos por ${SEGUNDOS} s; ${protocolos.length} recomendações e ${lavouras.length} lavouras antes da carga`);
console.log(`${(todas.length / SEGUNDOS).toFixed(1)} requisições/s; erros: ${erros}\n`);
console.log('| Rota | Requisições | p50 (ms) | p95 (ms) | p99 (ms) | máx. (ms) |');
console.log('|---|---:|---:|---:|---:|---:|');
for (const [rota, n, ...ms] of linhas) console.log(`| ${rota} | ${n} | ${ms.map((v) => v.toFixed(0)).join(' | ')} |`);
const acima = linhas.filter(([, , , p95]) => p95 >= META_MS).map(([rota]) => rota);
console.log(acima.length ? `\nMeta NÃO atingida (p95 >= ${META_MS} ms): ${acima.join(', ')}` : `\nMeta atingida: p95 abaixo de ${META_MS} ms em todas as rotas`);
process.exit(acima.length || erros ? 1 : 0);
