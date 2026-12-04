export function lerVariavel(nome: string, ambiente: NodeJS.ProcessEnv = process.env): string {
  const valor = ambiente[nome];
  if (!valor) throw new Error(`Variável de ambiente obrigatória ausente: ${nome}`);
  return valor;
}
