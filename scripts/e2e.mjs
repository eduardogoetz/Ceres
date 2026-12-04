// Fluxo central contra a pilha publicada (nginx, API, banco, fila e worker): registrar visita, emitir,
// chegar a notificada, comprovante íntegro, histórico; e a exclusão do titular. Rodar via scripts/testar-pilha.sh e2e.
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { text } from 'node:stream/consumers';

const { BASE, REVENDA } = process.env;
// A senha chega pela entrada padrão (ver scripts/testar-pilha.sh).
const SENHA = (await text(process.stdin)).trim();

async function chamar(caminho, { token, metodo = 'GET', corpo } = {}) {
  const resposta = await fetch(`${BASE}${caminho}`, {
    method: metodo,
    headers: { ...(corpo ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const texto = await resposta.text();
  return { status: resposta.status, corpo: texto ? JSON.parse(texto) : null };
}
const entrar = (papel) => chamar('/api/auth/login', { metodo: 'POST', corpo: { revenda: REVENDA, email: `${papel}@${REVENDA}.test`, senha: SENHA } });
const passo = (texto) => console.log(`ok - ${texto}`);
// Quem recebe o comprovante refaz o hash: JSON.stringify do objeto sem situacao, hash e notificacao.
const conferirHash = ({ situacao, hash, notificacao, ...conteudo }) =>
  assert.equal(createHash('sha256').update(JSON.stringify(conteudo)).digest('hex'), hash, 'hash do comprovante');

const tokens = {};
for (const papel of ['agronomo', 'gerente', 'produtor']) {
  const resposta = await entrar(papel);
  assert.equal(resposta.status, 200, `login ${papel}`);
  tokens[papel] = resposta.corpo.token;
}
passo('login dos três papéis');

const [lavoura] = (await chamar('/api/lavouras', { token: tokens.agronomo })).corpo;
const [safra] = (await chamar('/api/safras', { token: tokens.agronomo })).corpo;
const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const visita = await chamar('/api/visitas', {
  token: tokens.agronomo,
  metodo: 'POST',
  corpo: { lavouraId: lavoura.id, safraId: safra.id, data: hoje, diagnostico: 'E2E: ferrugem asiática inicial' },
});
assert.equal(visita.status, 201, 'registrar visita');
passo('visita registrada');

const item = { produto: 'Fungicida X', principioAtivo: 'Azoxistrobina', dose: 0.5, unidade: 'L/ha', momento: 'R1' };
const emitida = await chamar(`/api/visitas/${visita.corpo.id}/recomendacoes`, { token: tokens.agronomo, metodo: 'POST', corpo: { itens: [item] } });
assert.equal(emitida.status, 201, 'emitir recomendação');
assert.equal(emitida.corpo.situacao, 'emitida');
conferirHash(emitida.corpo);
const { protocolo, hash } = emitida.corpo;
passo(`recomendação emitida (${protocolo})`);

let comprovante;
const prazo = Date.now() + 60_000;
do {
  await new Promise((resolver) => setTimeout(resolver, 250));
  comprovante = (await chamar(`/api/recomendacoes/${protocolo}`, { token: tokens.gerente })).corpo;
} while (comprovante.situacao !== 'notificada' && Date.now() < prazo);
assert.equal(comprovante.situacao, 'notificada', 'notificação pelo worker em até 60 s');
assert.ok(comprovante.notificacao?.canal && comprovante.notificacao?.enviadaEm, 'canal e instante da notificação');
assert.equal(comprovante.hash, hash, 'notificar não muda o hash');
conferirHash(comprovante);
assert.deepEqual(comprovante.itens, [item]);
passo('notificada, comprovante íntegro');

const historico = (await chamar(`/api/lavouras/${lavoura.id}/historico`, { token: tokens.agronomo })).corpo;
const noHistorico = historico.safras.flatMap((s) => s.visitas).find((v) => v.id === visita.corpo.id);
assert.equal(noHistorico?.recomendacoes[0]?.protocolo, protocolo, 'recomendação no histórico');
assert.equal(noHistorico.recomendacoes[0].situacao, 'notificada');
passo('histórico mostra a visita e a recomendação');

const doProdutor = (await chamar('/api/recomendacoes', { token: tokens.produtor })).corpo;
assert.ok(doProdutor.some((r) => r.protocolo === protocolo), 'produtor vê a própria recomendação');
passo('produtor vê a recomendação');

const assinatura = (await chamar(`/api/assinatura?mes=${hoje.slice(0, 7)}`, { token: tokens.gerente })).corpo;
assert.deepEqual([assinatura.agronomosAtivos, assinatura.visitas, assinatura.totalCentavos], [1, 1, 19900]);
passo('assinatura do mês: 1 agrônomo ativo, 1 visita, 19900 centavos');

assert.equal((await chamar(`/api/produtores/${lavoura.produtorId}/anonimizar`, { token: tokens.gerente, metodo: 'POST' })).status, 204);
assert.equal((await entrar('produtor')).status, 401, 'titular anonimizado não entra');
const conservado = (await chamar(`/api/recomendacoes/${protocolo}`, { token: tokens.gerente })).corpo;
assert.equal(conservado.hash, hash, 'comprovante conservado após anonimizar');
passo('titular anonimizado; comprovante conservado');
console.log('E2E concluído');
