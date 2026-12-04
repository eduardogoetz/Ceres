import type { ReactNode } from 'react';
import { Icone, type NomeIcone } from './Icones';
import { useLargo } from './navegacao';

/** Esqueleto com a forma final: 5 linhas de tabela no PC, 3 cartões no celular. */
export function Esqueleto({ rotulo = 'Carregando…' }: { rotulo?: string }) {
  const largo = useLargo();
  return (
    <div className={largo ? 'esqueleto tabela-esqueleto' : 'esqueleto'} aria-busy="true" role="status">
      <span className="so-leitor">{rotulo}</span>
      {Array.from({ length: largo ? 5 : 3 }, (_, i) => (
        <div key={i} className="osso" aria-hidden="true">
          <span />
          <span />
        </div>
      ))}
    </div>
  );
}

export function Vazio(props: { icone: NomeIcone; titulo: string; texto: string; acao?: ReactNode }) {
  return (
    <div className="vazio">
      <Icone nome={props.icone} />
      <p className="vazio-titulo">{props.titulo}</p>
      <p>{props.texto}</p>
      {props.acao}
    </div>
  );
}

export function Erro({ texto, aoTentar }: { texto: string; aoTentar?: () => void }) {
  return (
    <div role="alert" className="erro">
      <Icone nome="alerta" />
      <div>
        <p>{texto}</p>
        {aoTentar && (
          <button type="button" className="secundario" onClick={aoTentar}>
            Tentar de novo
          </button>
        )}
      </div>
    </div>
  );
}
