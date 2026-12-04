import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derivar = promisify(scrypt) as (senha: string, sal: Buffer, tamanho: number) => Promise<Buffer>;
const TAMANHO = 64;

// Formato: scrypt$<sal base64>$<hash base64>, com os parâmetros padrão do Node (N=16384, r=8, p=1).
export async function gerarHashSenha(senha: string): Promise<string> {
  const sal = randomBytes(16);
  const hash = await derivar(senha, sal, TAMANHO);
  return `scrypt$${sal.toString('base64')}$${hash.toString('base64')}`;
}

export async function verificarSenha(senha: string, armazenado: string): Promise<boolean> {
  const [algoritmo, sal, hash] = armazenado.split('$');
  if (algoritmo !== 'scrypt' || !sal || !hash) return false;
  const esperado = Buffer.from(hash, 'base64');
  if (esperado.length !== TAMANHO) return false;
  const calculado = await derivar(senha, Buffer.from(sal, 'base64'), TAMANHO);
  return timingSafeEqual(calculado, esperado);
}
