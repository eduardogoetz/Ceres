import { useState, type FormEvent, type ReactNode } from 'react';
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

type Controle = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/**
 * Validação própria, no lugar do balão do navegador (o form leva noValidate):
 * mensagem de 13px abaixo do campo, ligada por aria-describedby, e foco no primeiro inválido.
 */
export function useValidacao() {
  const [erros, setErros] = useState<Record<string, string>>({});

  function validar(form: HTMLFormElement): boolean {
    const novos: Record<string, string> = {};
    let primeiro: Controle | undefined;
    for (const el of Array.from(form.elements)) {
      if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement)) continue;
      if (el.validity.valid) continue;
      novos[el.id] = el.dataset.erro ?? 'Preencha este campo.';
      primeiro ??= el;
    }
    setErros(novos);
    primeiro?.focus();
    return !primeiro;
  }

  /** Atributos do campo; "dica" é o id de uma descrição que já existe. */
  function campo(id: string, mensagem: string, dica?: string) {
    const descricao = [dica, erros[id] && `${id}-erro`].filter(Boolean).join(' ');
    return {
      id,
      'data-erro': mensagem,
      'aria-invalid': erros[id] ? true : undefined,
      'aria-describedby': descricao || undefined,
    };
  }

  function mensagem(id: string) {
    return (
      erros[id] && (
        <small id={`${id}-erro`} className="campo-erro">
          {erros[id]}
        </small>
      )
    );
  }

  /** No onInput do form: a mensagem some quando a pessoa corrige o campo. */
  function limpar(evento: FormEvent<HTMLFormElement>) {
    const id = (evento.target as HTMLElement).id;
    if (!erros[id]) return;
    setErros((atuais) => {
      const novos = { ...atuais };
      delete novos[id];
      return novos;
    });
  }

  return { validar, campo, mensagem, limpar };
}
