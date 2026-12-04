export type Resultado<T> = { valor: T } | { erro: string };

export type DadosProdutor = { nome: string; telefone: string; email: string | null };
export type DadosLavoura = { produtorId: string; nome: string; cultura: string; areaHa: number; municipio: string };
export type DadosSafra = { nome: string; inicio: string; fim: string };

// Teto de tamanho para todo texto livre; e-mail segue o limite da RFC 5321.
export const MAXIMO_TEXTO = 200;
const MAXIMO_EMAIL = 254;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function ehUuid(valor: unknown): valor is string {
  return typeof valor === 'string' && UUID.test(valor);
}

export function lerTexto(campos: Record<string, unknown>, nome: string, maximo = MAXIMO_TEXTO): string | null {
  const valor = campos[nome];
  if (typeof valor !== 'string') return null;
  const texto = valor.trim();
  return texto && texto.length <= maximo ? texto : null;
}

export function lerCampos(corpo: unknown): Record<string, unknown> {
  return typeof corpo === 'object' && corpo !== null ? (corpo as Record<string, unknown>) : {};
}

// Data de calendário AAAA-MM-DD que existe (recusa 2026-02-30).
export function ehData(valor: unknown): valor is string {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
  const data = new Date(`${valor}T00:00:00Z`);
  return !Number.isNaN(data.getTime()) && data.toISOString().startsWith(valor);
}

export function validarProdutor(corpo: unknown): Resultado<DadosProdutor> {
  const campos = lerCampos(corpo);
  const nome = lerTexto(campos, 'nome');
  const telefone = lerTexto(campos, 'telefone');
  if (!nome || !telefone) return { erro: `nome e telefone são obrigatórios, com até ${MAXIMO_TEXTO} caracteres` };
  const email = campos.email ?? null;
  if (email !== null && (typeof email !== 'string' || email.trim().length > MAXIMO_EMAIL)) {
    return { erro: `email deve ser texto com até ${MAXIMO_EMAIL} caracteres, ou null` };
  }
  return { valor: { nome, telefone, email: email?.trim() || null } };
}

// produtorId fora do formato UUID passa daqui e vira 422 na rota, como qualquer produtor inexistente.
export function validarLavoura(corpo: unknown): Resultado<DadosLavoura> {
  const campos = lerCampos(corpo);
  const produtorId = lerTexto(campos, 'produtorId');
  const nome = lerTexto(campos, 'nome');
  const cultura = lerTexto(campos, 'cultura');
  const municipio = lerTexto(campos, 'municipio');
  if (!produtorId || !nome || !cultura || !municipio) {
    return { erro: `produtorId, nome, cultura, areaHa e municipio são obrigatórios; textos com até ${MAXIMO_TEXTO} caracteres` };
  }
  const areaHa = campos.areaHa;
  if (typeof areaHa !== 'number' || !Number.isFinite(areaHa) || areaHa <= 0) {
    return { erro: 'areaHa deve ser um número maior que zero' };
  }
  return { valor: { produtorId, nome, cultura, areaHa, municipio } };
}

export function validarSafra(corpo: unknown): Resultado<DadosSafra> {
  const campos = lerCampos(corpo);
  const nome = lerTexto(campos, 'nome');
  const { inicio, fim } = campos;
  if (!nome || !ehData(inicio) || !ehData(fim)) {
    return { erro: `nome (até ${MAXIMO_TEXTO} caracteres), inicio e fim (AAAA-MM-DD) são obrigatórios` };
  }
  if (fim <= inicio) return { erro: 'fim deve ser depois de inicio' };
  return { valor: { nome, inicio, fim } };
}
