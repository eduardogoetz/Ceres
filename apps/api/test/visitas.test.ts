import { describe, expect, it } from 'vitest';
import { ehData, validarSafra } from '../src/agronomico/regras.js';
import {
  calcularHash,
  FORMATO_PROTOCOLO,
  gerarProtocolo,
  lerComprovante,
  lerHoje,
  lerInicioDoMesAnterior,
  montarComprovante,
  montarHistorico,
  NOTA_LGPD,
  validarItens,
  validarVisita,
  type DadosComprovante,
} from '../src/visitas/regras.js';

const item = { produto: 'Fungicida X', principioAtivo: 'Azoxistrobina', dose: 0.5, unidade: 'L/ha', momento: 'R1' };
const visita = { lavouraId: 'l', safraId: 's', data: '2026-12-01', diagnostico: 'Ferrugem asiática inicial' };

describe('ehData e validarSafra', () => {
  it('aceita só data de calendário que existe', () => {
    expect(ehData('2026-02-28')).toBe(true);
    expect(ehData('2028-02-29')).toBe(true);
    for (const data of ['2026-02-30', '2026-13-01', '26-01-01', '2026-1-01', 20260101, undefined]) expect(ehData(data)).toBe(false);
  });

  it('exige nome e fim depois de inicio', () => {
    expect(validarSafra({ nome: ' 2026/27 ', inicio: '2026-07-01', fim: '2027-06-30' })).toEqual({
      valor: { nome: '2026/27', inicio: '2026-07-01', fim: '2027-06-30' },
    });
    expect(validarSafra({ nome: 'S', inicio: '2026-07-01', fim: '2026-07-01' })).toEqual({ erro: 'fim deve ser depois de inicio' });
    expect(validarSafra({ nome: 'S', inicio: '2026-07-01', fim: '2026-06-01' })).toHaveProperty('erro');
    expect(validarSafra({ inicio: '2026-07-01', fim: '2027-06-30' })).toHaveProperty('erro');
  });
});

describe('validarVisita', () => {
  it('aceita visita de hoje ou passada e recusa data futura', () => {
    expect(validarVisita(visita, '2026-12-01')).toEqual({ valor: visita });
    expect(validarVisita(visita, '2026-11-30')).toEqual({ erro: 'A data da visita não pode ser futura' });
  });

  it('aceita só o mês corrente e o anterior, inclusive na virada do ano', () => {
    const naData = (data: string, hoje: string) => validarVisita({ ...visita, data }, hoje);
    expect(naData('2026-11-01', '2026-12-04')).toHaveProperty('valor');
    expect(naData('2026-10-31', '2026-12-04')).toEqual({ erro: 'A data da visita deve ser do mês corrente ou do anterior' });
    expect(naData('2026-12-01', '2027-01-31')).toHaveProperty('valor');
    expect(naData('2026-11-30', '2027-01-31')).toHaveProperty('erro');
    expect(lerInicioDoMesAnterior('2027-01-15')).toBe('2026-12-01');
    expect(lerInicioDoMesAnterior('2026-03-31')).toBe('2026-02-01');
  });

  it('exige todos os campos e limita o diagnóstico', () => {
    expect(validarVisita({ ...visita, diagnostico: ' ' }, '2026-12-31')).toHaveProperty('erro');
    expect(validarVisita({ ...visita, data: '2026-02-30' }, '2026-12-31')).toHaveProperty('erro');
    expect(validarVisita({ ...visita, diagnostico: 'd'.repeat(4000) }, '2026-12-31')).toHaveProperty('valor');
    expect(validarVisita({ ...visita, diagnostico: 'd'.repeat(4001) }, '2026-12-31')).toHaveProperty('erro');
  });

  it('lerHoje usa a data de America/Sao_Paulo', () => {
    expect(lerHoje(new Date('2026-12-04T23:30:00-03:00'))).toBe('2026-12-04');
    expect(lerHoje(new Date('2026-12-05T02:59:59Z'))).toBe('2026-12-04');
    expect(lerHoje(new Date('2026-12-05T03:00:00Z'))).toBe('2026-12-05');
  });
});

describe('validarItens', () => {
  it('exige ao menos um item válido e no máximo 50', () => {
    expect(validarItens({ itens: [{ ...item, produto: ' Fungicida X ', extra: 1 }] })).toEqual({ valor: [item] });
    expect(validarItens({ itens: [] })).toHaveProperty('erro');
    expect(validarItens({})).toHaveProperty('erro');
    expect(validarItens({ itens: Array(51).fill(item) })).toHaveProperty('erro');
    expect(validarItens({ itens: Array(50).fill(item) })).toHaveProperty('valor');
  });

  it('recusa dose não positiva e unidade fora da lista', () => {
    for (const dose of [0, -1, '1', Number.NaN]) expect(validarItens({ itens: [{ ...item, dose }] })).toHaveProperty('erro');
    expect(validarItens({ itens: [{ ...item, unidade: 'g/ha' }] })).toHaveProperty('erro');
    expect(validarItens({ itens: [item, { ...item, momento: '' }] })).toHaveProperty('erro');
  });
});

describe('gerarProtocolo', () => {
  it('segue CER-AAAA-XXXXXXXX com o ano da emissão', () => {
    const protocolo = gerarProtocolo(new Date('2026-12-04T12:00:00Z'));
    expect(protocolo).toMatch(FORMATO_PROTOCOLO);
    expect(protocolo).toMatch(/^CER-2026-[2-9A-HJ-NP-Z]{8}$/);
    expect(gerarProtocolo(new Date('2027-01-01T00:00:00Z'), () => 0)).toBe('CER-2027-22222222');
  });

  it('não repete em mil sorteios', () => {
    const vistos = new Set(Array.from({ length: 1000 }, () => gerarProtocolo(new Date())));
    expect(vistos.size).toBe(1000);
  });
});

describe('comprovante', () => {
  const dados: DadosComprovante = {
    revenda: { nome: 'Agro Norte' },
    agronomo: { nome: 'Ana', crea: 'CREA-MT 1/D' },
    produtor: { nome: 'João' },
    lavoura: { id: 'l1', nome: 'Talhão 1', cultura: 'Soja', areaHa: 12.5, municipio: 'Sorriso' },
    safra: { nome: '2026/27' },
    visita: { data: '2026-12-01', diagnostico: 'Ferrugem' },
    itens: [item as DadosComprovante['itens'][number]],
  };

  it('congela o texto e o hash é o SHA-256 dele, independente da ordem de entrada', () => {
    const { conteudo, hash } = montarComprovante(dados, 'CER-2026-ABCDEFGH', '2026-12-04T12:00:00.000Z');
    expect(hash).toBe(calcularHash(conteudo));
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    const embaralhado = { ...dados, lavoura: { municipio: 'Sorriso', areaHa: 12.5, cultura: 'Soja', nome: 'Talhão 1', id: 'l1' } };
    expect(montarComprovante(embaralhado, 'CER-2026-ABCDEFGH', '2026-12-04T12:00:00.000Z').hash).toBe(hash);
    expect(montarComprovante({ ...dados, produtor: { nome: 'Outro' } }, 'CER-2026-ABCDEFGH', '2026-12-04T12:00:00.000Z').hash).not.toBe(hash);
  });

  it('quem recebe refaz o hash tirando situacao e hash do objeto', () => {
    const { conteudo, hash } = montarComprovante(dados, 'CER-2026-ABCDEFGH', '2026-12-04T12:00:00.000Z');
    const recebido = lerComprovante({ conteudo, hash, situacao: 'emitida' });
    expect(recebido).toMatchObject({ protocolo: 'CER-2026-ABCDEFGH', situacao: 'emitida', hash, notaLgpd: NOTA_LGPD });
    expect(recebido.notificacao).toBeNull();
    const { situacao: _s, hash: _h, notificacao: _n, ...resto } = recebido;
    expect(calcularHash(JSON.stringify(resto))).toBe(hash);
  });
});

describe('montarHistorico', () => {
  const linha = (id: string, safraId: string, data: string) => ({
    id,
    lavouraId: 'l1',
    safraId,
    data,
    diagnostico: 'd',
    agronomoNome: 'Ana',
    safraNome: `Safra ${safraId}`,
  });
  const recomendacao = (visitaId: string, protocolo: string) => ({
    visitaId,
    protocolo,
    situacao: 'emitida',
    conteudo: JSON.stringify({ protocolo, emitidaEm: `em-${protocolo}`, itens: [item] }),
  });

  it('agrupa por safra e visita mantendo a ordem do banco', () => {
    const historico = montarHistorico(
      [linha('v3', 's2', '2027-01-10'), linha('v2', 's1', '2026-08-02'), linha('v1', 's1', '2026-08-01')],
      [recomendacao('v2', 'P2'), recomendacao('v3', 'P3'), recomendacao('v2', 'P1')],
    );
    expect(historico.map((s) => [s.id, s.nome, s.visitas.map((v) => v.id)])).toEqual([
      ['s2', 'Safra s2', ['v3']],
      ['s1', 'Safra s1', ['v2', 'v1']],
    ]);
    const v2 = historico[1]!.visitas[0]!;
    expect(v2).not.toHaveProperty('safraNome');
    expect(v2.recomendacoes).toEqual([
      { protocolo: 'P2', emitidaEm: 'em-P2', situacao: 'emitida', itens: [item] },
      { protocolo: 'P1', emitidaEm: 'em-P1', situacao: 'emitida', itens: [item] },
    ]);
    expect(historico[1]!.visitas[1]!.recomendacoes).toEqual([]);
    expect(montarHistorico([], [])).toEqual([]);
  });
});
