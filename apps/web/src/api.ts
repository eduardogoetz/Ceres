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
