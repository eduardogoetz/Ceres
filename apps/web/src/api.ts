import { useEffect, useState } from 'react';

export type Papel = 'agronomo' | 'gerente' | 'produtor';

export interface Sessao {
  token: string;
  usuario: { nome: string; papel: Papel };
  revenda: { nome: string };
}

export interface Produtor {
  id: string;
  nome: string;
  telefone: string;
  email: string | null;
  anonimizado: boolean;
}

/** O cadastro anonimizado não tem mais nome; todas as telas usam o mesmo rótulo. */
export function prepararProdutor(p: Produtor): Produtor {
  return p.anonimizado ? { ...p, nome: 'Produtor anonimizado' } : p;
}

export interface Assinatura {
  mes: string;
  agronomosAtivos: number;
  visitas: number;
  franquiaVisitas: number;
  visitasExcedentes: number;
  valorAgronomosCentavos: number;
  valorExcedenteCentavos: number;
  totalCentavos: number;
}

export interface Lavoura {
  id: string;
  produtorId: string;
  nome: string;
  cultura: string;
  areaHa: number;
  municipio: string;
}

export const SESSAO_ENCERRADA = 'ceres:sessao-encerrada';
const CHAVE = 'ceres.sessao';

export function lerSessao(): Sessao | null {
  try {
    return JSON.parse(sessionStorage.getItem(CHAVE) ?? 'null') as Sessao | null;
  } catch {
    return null;
  }
}

export function guardarSessao(sessao: Sessao | null): void {
  if (sessao) sessionStorage.setItem(CHAVE, JSON.stringify(sessao));
  else sessionStorage.removeItem(CHAVE);
}

export async function chamarApi<T>(metodo: string, caminho: string, corpo?: unknown): Promise<T> {
  const token = lerSessao()?.token;
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (corpo !== undefined) headers['Content-Type'] = 'application/json';

  let resposta: Response;
  try {
    resposta = await fetch(`/api${caminho}`, {
      method: metodo,
      headers,
      body: corpo === undefined ? null : JSON.stringify(corpo),
    });
  } catch {
    throw new Error('Não foi possível falar com o servidor. Verifique a conexão.');
  }

  // Sem token, 401 é credencial errada no login. A comparação ignora respostas atrasadas de uma sessão antiga.
  if (resposta.status === 401 && token && lerSessao()?.token === token) {
    guardarSessao(null);
    window.dispatchEvent(new Event(SESSAO_ENCERRADA));
  }
  if (!resposta.ok) {
    const falha = (await resposta.json().catch(() => null)) as { erro?: string } | null;
    throw new Error(falha?.erro ?? `Erro inesperado (${resposta.status}).`);
  }
  return (resposta.status === 204 ? undefined : await resposta.json()) as T;
}

export function descreverErro(falha: unknown): string {
  return falha instanceof Error ? falha.message : 'Erro inesperado.';
}

export interface Safra {
  id: string;
  nome: string;
  inicio: string;
  fim: string;
}

export interface Visita {
  id: string;
  lavouraId: string;
  safraId: string;
  data: string;
  diagnostico: string;
  agronomoNome: string;
}

export type Unidade = 'L/ha' | 'kg/ha';
export type Situacao = 'emitida' | 'notificada';

export interface ItemRecomendacao {
  produto: string;
  principioAtivo: string;
  dose: number;
  unidade: Unidade;
  momento: string;
}

/** Fase 3: preenchida quando o produtor é notificado; pode vir ausente de API anterior. */
export interface Notificacao {
  canal: string;
  enviadaEm: string;
}

export interface RecomendacaoResumo {
  protocolo: string;
  emitidaEm: string;
  situacao: Situacao;
  /** Fora do contrato da lista; mostrada se a API passar a mandar. */
  notificacao?: Notificacao | null;
  lavouraNome: string;
  produtorNome: string;
  safraNome: string;
}

export interface Comprovante {
  protocolo: string;
  situacao: Situacao;
  emitidaEm: string;
  hash: string;
  revenda: { nome: string };
  agronomo: { nome: string; crea: string };
  produtor: { nome: string };
  lavoura: Omit<Lavoura, 'produtorId'>;
  safra: { nome: string };
  visita: { data: string; diagnostico: string };
  itens: ItemRecomendacao[];
  notaLgpd: string;
  notificacao?: Notificacao | null;
}

export interface Historico {
  lavoura: Lavoura;
  safras: {
    id: string;
    nome: string;
    visitas: (Visita & {
      recomendacoes: { protocolo: string; emitidaEm: string; situacao: Situacao; itens: ItemRecomendacao[] }[];
    })[];
  }[];
}

/** Carrega um GET; caminho null não carrega nada. */
export function useCarga<T>(caminho: string | null) {
  const [estado, setEstado] = useState<{ caminho: string | null; dados: T | null; erro: string }>({ caminho, dados: null, erro: '' });
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    if (!caminho) return;
    let vivo = true;
    // Recarregar o mesmo caminho mantém os dados na tela; só trocar de caminho volta ao esqueleto.
    setEstado((e) => ({ caminho, dados: e.caminho === caminho ? e.dados : null, erro: '' }));
    chamarApi<T>('GET', caminho).then(
      (dados) => vivo && setEstado({ caminho, dados, erro: '' }),
      (falha: unknown) => vivo && setEstado((e) => ({ ...e, erro: descreverErro(falha) })),
    );
    return () => {
      vivo = false;
    };
  }, [caminho, versao]);

  return { ...estado, recarregar: () => setVersao((v) => v + 1) };
}

/** "AAAA-MM-DD" para "DD/MM/AAAA" sem passar por Date, que deslocaria o fuso. */
export function formatarData(iso: string): string {
  const [ano, mes, dia] = iso.slice(0, 10).split('-');
  return `${dia}/${mes}/${ano}`;
}

export function formatarInstante(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

export function formatarNumero(valor: number): string {
  return valor.toLocaleString('pt-BR', { maximumFractionDigits: 4 });
}

export function formatarReais(centavos: number): string {
  return (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function hojeIso(): string {
  const agora = new Date();
  agora.setMinutes(agora.getMinutes() - agora.getTimezoneOffset());
  return agora.toISOString().slice(0, 10);
}

/** Primeiro dia do mês anterior: a visita só pode ser datada no mês corrente ou no anterior. */
export function inicioDoMesAnterior(hoje: string): string {
  const [ano = 0, mes = 1] = hoje.split('-').map(Number);
  return mes === 1 ? `${ano - 1}-12-01` : `${ano}-${String(mes - 1).padStart(2, '0')}-01`;
}

export const SITUACOES: Record<Situacao, string> = { emitida: 'Emitida', notificada: 'Produtor notificado' };
