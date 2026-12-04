import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { chamarApi, descreverErro } from './api';

export interface Campo<T> {
  nome: keyof T & string;
  rotulo: string;
  tipo: 'text' | 'tel' | 'email' | 'number' | 'select';
  opcional?: boolean;
  opcoes?: { valor: string; rotulo: string }[];
}

interface Propriedades<T> {
  titulo: string;
  singular: string;
  caminho: string;
  campos: Campo<T>[];
  resumir: (item: T) => ReactNode;
}

export function Cadastro<T extends { id: string; nome: string }>(props: Propriedades<T>) {
  const { titulo, singular, caminho, campos, resumir } = props;
  const [itens, setItens] = useState<T[] | null>(null);
  const [edicao, setEdicao] = useState<{ item: T | null; versao: number } | null>(null);
  // "onde" é o id do item, "lista" ou "form": a mensagem aparece junto de quem falhou.
  const [erro, setErro] = useState<{ onde: string; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    try {
      setItens(await chamarApi<T[]>('GET', caminho));
    } catch (falha) {
      setErro({ onde: 'lista', texto: descreverErro(falha) });
    }
  }, [caminho]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  function abrir(item: T | null) {
    setErro(null);
    setEdicao((anterior) => ({ item, versao: (anterior?.versao ?? 0) + 1 }));
  }

  async function executar(onde: string, acao: () => Promise<unknown>) {
    setErro(null);
    setOcupado(true);
    try {
      await acao();
      setEdicao(null);
      await carregar();
    } catch (falha) {
      setErro({ onde, texto: descreverErro(falha) });
    } finally {
      setOcupado(false);
    }
  }

  function salvar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const dados = new FormData(evento.currentTarget);
    const corpo = Object.fromEntries(
      campos.map((campo) => {
        const texto = String(dados.get(campo.nome) ?? '').trim();
        if (campo.tipo === 'number') return [campo.nome, Number(texto)];
        return [campo.nome, campo.opcional && !texto ? null : texto];
      }),
    );
    const id = edicao?.item?.id;
    void executar('form', () => chamarApi(id ? 'PUT' : 'POST', id ? `${caminho}/${id}` : caminho, corpo));
  }

  function excluir(item: T) {
    if (!window.confirm(`Excluir ${singular} "${item.nome}"?`)) return;
    void executar(item.id, () => chamarApi('DELETE', `${caminho}/${item.id}`));
  }

  return (
    <section aria-labelledby="titulo-cadastro">
      <h2 id="titulo-cadastro">{titulo}</h2>

      {edicao ? (
        <form key={edicao.versao} onSubmit={salvar} aria-label={`${edicao.item ? 'Editar' : 'Cadastrar'} ${singular}`}>
          <h3>{edicao.item ? `Editar ${edicao.item.nome}` : `Cadastrar ${singular}`}</h3>
          {campos.map((campo, indice) => {
            const comum = {
              name: campo.nome,
              required: !campo.opcional,
              autoFocus: indice === 0,
              defaultValue: String(edicao.item?.[campo.nome] ?? ''),
            };
            return (
              <label key={campo.nome}>
                {campo.rotulo}
                {campo.opcional && ' (opcional)'}
                {campo.tipo === 'select' ? (
                  <select {...comum}>
                    <option value="">Selecione…</option>
                    {campo.opcoes?.map((opcao) => (
                      <option key={opcao.valor} value={opcao.valor}>
                        {opcao.rotulo}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    {...comum}
                    type={campo.tipo}
                    // O contrato exige número maior que zero; texto não pode ser só espaços.
                    {...(campo.tipo === 'number' ? { min: 0.0001, step: 'any', inputMode: 'decimal' as const } : {})}
                    {...(campo.tipo === 'text' || campo.tipo === 'tel' ? { pattern: '.*\\S.*' } : {})}
                  />
                )}
              </label>
            );
          })}
          {erro?.onde === 'form' && <p role="alert">{erro.texto}</p>}
          <div className="acoes">
            <button disabled={ocupado}>{ocupado ? 'Salvando…' : 'Salvar'}</button>
            <button type="button" className="secundario" disabled={ocupado} onClick={() => setEdicao(null)}>
              Cancelar
            </button>
          </div>
        </form>
      ) : (
        <button type="button" onClick={() => abrir(null)}>
          Cadastrar {singular}
        </button>
      )}

      {erro?.onde === 'lista' && (
        <div role="alert">
          <p>{erro.texto}</p>
          <button type="button" onClick={() => void executar('lista', async () => {})}>
            Tentar novamente
          </button>
        </div>
      )}
      {!itens && erro?.onde !== 'lista' && <p role="status">Carregando…</p>}
      {itens?.length === 0 && <p>Nenhum registro ainda.</p>}

      <ul>
        {itens?.map((item) => (
          <li key={item.id}>
            <strong>{item.nome}</strong>
            <div>{resumir(item)}</div>
            <div className="acoes">
              <button
                type="button"
                className="secundario"
                disabled={ocupado}
                aria-label={`Editar ${item.nome}`}
                onClick={() => abrir(item)}
              >
                Editar
              </button>
              <button
                type="button"
                className="perigo"
                disabled={ocupado}
                aria-label={`Excluir ${item.nome}`}
                onClick={() => excluir(item)}
              >
                Excluir
              </button>
            </div>
            {erro?.onde === item.id && <p role="alert">{erro.texto}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
