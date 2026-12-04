import { createHash, randomInt } from 'node:crypto';
import { ehData, lerCampos, lerTexto, MAXIMO_TEXTO, type Resultado } from '../agronomico/regras.js';

export type DadosVisita = { lavouraId: string; safraId: string; data: string; diagnostico: string };
export type Unidade = 'L/ha' | 'kg/ha';
export type Item = { produto: string; principioAtivo: string; dose: number; unidade: Unidade; momento: string };
export type Visita = { id: string; lavouraId: string; safraId: string; data: string; diagnostico: string; agronomoNome: string };

export type DadosComprovante = {
  revenda: { nome: string };
  agronomo: { nome: string; crea: string | null };
  produtor: { nome: string };
  lavoura: { id: string; nome: string; cultura: string; areaHa: number; municipio: string };
  safra: { nome: string };
  visita: { data: string; diagnostico: string };
  itens: Item[];
};

export const MAXIMO_DIAGNOSTICO = 4000;
export const MAXIMO_ITENS = 50;
const UNIDADES: readonly string[] = ['L/ha', 'kg/ha'];
// Sem 0/O e 1/I, que se confundem ao ditar o protocolo.
const ALFABETO_PROTOCOLO = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export const FORMATO_PROTOCOLO = /^CER-\d{4}-[0-9A-Z]{8}$/;

export const NOTA_LGPD =
  'Finalidade: comprovar a recomendação técnica emitida ao produtor para a lavoura indicada. ' +
  'Base legal: cumprimento de obrigação legal ou regulatória (LGPD, art. 7º, II). ' +
  'Todo acesso a este comprovante é registrado.';

// "Hoje" no horário de Brasília; en-CA formata como AAAA-MM-DD.
const HOJE_EM_BRASILIA = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' });

export function lerHoje(agora = new Date()): string {
  return HOJE_EM_BRASILIA.format(agora);
}

// Primeiro dia do mês anterior a hoje (AAAA-MM-DD).
export function lerInicioDoMesAnterior(hoje: string): string {
  const [ano, mes] = hoje.split('-').map(Number) as [number, number];
  return mes === 1 ? `${ano - 1}-12-01` : `${ano}-${String(mes - 1).padStart(2, '0')}-01`;
}

// lavouraId e safraId fora do formato UUID passam daqui e viram 422 na rota, como referência inexistente.
export function validarVisita(corpo: unknown, hoje: string): Resultado<DadosVisita> {
  const campos = lerCampos(corpo);
  const lavouraId = lerTexto(campos, 'lavouraId');
  const safraId = lerTexto(campos, 'safraId');
  const diagnostico = lerTexto(campos, 'diagnostico', MAXIMO_DIAGNOSTICO);
  const { data } = campos;
  if (!lavouraId || !safraId || !diagnostico || !ehData(data)) {
    return { erro: `lavouraId, safraId, data (AAAA-MM-DD) e diagnostico (até ${MAXIMO_DIAGNOSTICO} caracteres) são obrigatórios` };
  }
  if (data > hoje) return { erro: 'A data da visita não pode ser futura' };
  // A assinatura cobra pela data da visita: registrar em mês já fechado mudaria uma cobrança feita.
  if (data < lerInicioDoMesAnterior(hoje)) return { erro: 'A data da visita deve ser do mês corrente ou do anterior' };
  return { valor: { lavouraId, safraId, data, diagnostico } };
}

export function validarItens(corpo: unknown): Resultado<Item[]> {
  const { itens } = lerCampos(corpo);
  if (!Array.isArray(itens) || itens.length === 0 || itens.length > MAXIMO_ITENS) {
    return { erro: `Informe de 1 a ${MAXIMO_ITENS} itens` };
  }
  const validos: Item[] = [];
  for (const bruto of itens) {
    const campos = lerCampos(bruto);
    const produto = lerTexto(campos, 'produto');
    const principioAtivo = lerTexto(campos, 'principioAtivo');
    const momento = lerTexto(campos, 'momento');
    const { dose, unidade } = campos;
    if (!produto || !principioAtivo || !momento || typeof unidade !== 'string' || !UNIDADES.includes(unidade)) {
      return { erro: `Cada item exige produto, principioAtivo, momento (até ${MAXIMO_TEXTO} caracteres) e unidade L/ha ou kg/ha` };
    }
    if (typeof dose !== 'number' || !Number.isFinite(dose) || dose <= 0) return { erro: 'dose deve ser um número maior que zero' };
    // Chaves sempre nesta ordem: o item faz parte do texto hasheado.
    validos.push({ produto, principioAtivo, dose, unidade: unidade as Unidade, momento });
  }
  return { valor: validos };
}

export function gerarProtocolo(agora: Date, sortear: (limite: number) => number = randomInt): string {
  let sufixo = '';
  for (let i = 0; i < 8; i++) sufixo += ALFABETO_PROTOCOLO[sortear(ALFABETO_PROTOCOLO.length)];
  return `CER-${agora.getUTCFullYear()}-${sufixo}`;
}

// O comprovante é congelado como texto JSON; hash = SHA-256 (hex) desse texto. Quem recebe o comprovante
// refaz o hash com JSON.stringify do objeto sem situacao e hash, na ordem de chaves recebida.
export function montarComprovante(dados: DadosComprovante, protocolo: string, emitidaEm: string): { conteudo: string; hash: string } {
  const conteudo = JSON.stringify({
    protocolo,
    emitidaEm,
    revenda: { nome: dados.revenda.nome },
    agronomo: { nome: dados.agronomo.nome, crea: dados.agronomo.crea },
    produtor: { nome: dados.produtor.nome },
    lavoura: {
      id: dados.lavoura.id,
      nome: dados.lavoura.nome,
      cultura: dados.lavoura.cultura,
      areaHa: dados.lavoura.areaHa,
      municipio: dados.lavoura.municipio,
    },
    safra: { nome: dados.safra.nome },
    visita: { data: dados.visita.data, diagnostico: dados.visita.diagnostico },
    itens: dados.itens,
    notaLgpd: NOTA_LGPD,
  });
  return { conteudo, hash: calcularHash(conteudo) };
}

export function calcularHash(conteudo: string): string {
  return createHash('sha256').update(conteudo, 'utf8').digest('hex');
}

export type Notificacao = { canal: string; enviadaEm: string };

// situacao, hash e notificacao ficam fora do conteúdo hasheado: notificar não muda o hash.
export function lerComprovante(linha: {
  conteudo: string;
  situacao: string;
  hash: string;
  notificacao?: Notificacao | null;
}): Record<string, unknown> {
  const congelado = JSON.parse(linha.conteudo) as Record<string, unknown>;
  return { ...congelado, situacao: linha.situacao, hash: linha.hash, notificacao: linha.notificacao ?? null };
}

export type LinhaVisitaHistorico = Visita & { safraNome: string };
export type LinhaRecomendacaoHistorico = { visitaId: string; protocolo: string; situacao: string; conteudo: string };

// Linhas já vêm ordenadas do banco (mais recentes primeiro); aqui só se agrupa por safra e visita.
export function montarHistorico(visitas: LinhaVisitaHistorico[], recomendacoes: LinhaRecomendacaoHistorico[]) {
  const safras = new Map<string, { id: string; nome: string; visitas: (Visita & { recomendacoes: unknown[] })[] }>();
  for (const { safraNome, ...visita } of visitas) {
    const safra = safras.get(visita.safraId) ?? { id: visita.safraId, nome: safraNome, visitas: [] };
    safras.set(visita.safraId, safra);
    const daVisita = recomendacoes
      .filter((r) => r.visitaId === visita.id)
      .map((r) => {
        const { emitidaEm, itens } = JSON.parse(r.conteudo) as { emitidaEm: string; itens: Item[] };
        return { protocolo: r.protocolo, emitidaEm, situacao: r.situacao, itens };
      });
    safra.visitas.push({ ...visita, recomendacoes: daVisita });
  }
  return [...safras.values()];
}
