import { useSyncExternalStore } from 'react';

// Rotas no hash: "#/secao/parametro". Sem roteador porque são poucas telas e nenhuma dependência nova.
function assinarHash(avisar: () => void) {
  window.addEventListener('hashchange', avisar);
  return () => window.removeEventListener('hashchange', avisar);
}

export function useRota(): { secao: string; parametro: string | undefined } {
  const hash = useSyncExternalStore(assinarHash, () => window.location.hash);
  const [secao = '', parametro] = hash.replace(/^#\/?/, '').split('/');
  return { secao, parametro: parametro ? decodeURIComponent(parametro) : undefined };
}

export function irPara(caminho: string): void {
  window.location.hash = `/${caminho}`;
}

const LARGO = '(min-width: 64rem)';

function assinarLargura(avisar: () => void) {
  const consulta = window.matchMedia(LARGO);
  consulta.addEventListener('change', avisar);
  return () => consulta.removeEventListener('change', avisar);
}

/** true no leiaute de PC (barra lateral e tabelas); false no de celular (barra inferior e cartões). */
export function useLargo(): boolean {
  return useSyncExternalStore(assinarLargura, () => window.matchMedia(LARGO).matches);
}
