import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { chamarApi, descreverErro } from './api';
import { Erro, Esqueleto, useValidacao, Vazio } from './Estados';
import { Icone, type NomeIcone } from './Icones';
import { useLargo } from './navegacao';

export interface Campo<T> {
  nome: keyof T & string;
  rotulo: string;
  tipo: 'text' | 'tel' | 'email' | 'number' | 'select' | 'date';
  opcional?: boolean;
  opcoes?: { valor: string; rotulo: string }[];
}

export interface Coluna<T> {
  rotulo: string;
  valor: (item: T) => ReactNode;
  numerica?: boolean;
}

interface Propriedades<T> {
  titulo: string;
  singular: string;
  icone: NomeIcone;
  feminino?: boolean;
  /** Frase do estado vazio: o que fazer. */
  dicaVazio: string;
  caminho: string;
  campos: Campo<T>[];
  colunas: Coluna<T>[];
  /** false para registros que a API só deixa criar (safras). */
  editavel?: boolean;
  /** Ações extras por item, como abrir o histórico. */
  extras?: (item: T) => ReactNode;
}

/** O que fazer para corrigir o campo. */
function descreverFalha<T>(campo: Campo<T>): string {
  if (campo.tipo === 'select') return `Escolha uma opção em ${campo.rotulo}.`;
  if (campo.tipo === 'email') return 'Informe um e-mail válido, como nome@exemplo.com.br.';
  if (campo.tipo === 'number') return `Informe um número maior que zero em ${campo.rotulo}.`;
  if (campo.tipo === 'date') return `Informe a data em ${campo.rotulo}.`;
  return `Preencha o campo ${campo.rotulo}.`;
}

export function Cadastro<T extends { id: string; nome: string }>(props: Propriedades<T>) {
  const { titulo, singular, icone, feminino = false, dicaVazio, caminho, campos, colunas, editavel = true, extras } = props;
  const largo = useLargo();
  const [itens, setItens] = useState<T[] | null>(null);
  const [edicao, setEdicao] = useState<{ item: T | null; versao: number } | null>(null);
  // "onde" é o id do item, "lista" ou "form": a mensagem aparece junto de quem falhou.
  const [erro, setErro] = useState<{ onde: string; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const { validar, campo: atributos, mensagem, limpar } = useValidacao();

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
    if (!validar(evento.currentTarget)) return;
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

  function acoes(item: T) {
    return (
      <div className="acoes">
        {extras?.(item)}
        {editavel && (
          <>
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
          </>
        )}
      </div>
    );
  }

  const erroDoItem = (item: T) => erro?.onde === item.id && <Erro texto={erro.texto} />;

  return (
    <section aria-labelledby="titulo-cadastro">
      <div className="cabecalho">
        <h1 id="titulo-cadastro">{titulo}</h1>
        {!edicao && (
          <button type="button" onClick={() => abrir(null)}>
            Cadastrar {singular}
          </button>
        )}
      </div>

      {edicao && (
        <form
          key={edicao.versao}
          className="painel formulario"
          noValidate
          onSubmit={salvar}
          onInput={limpar}
          aria-label={`${edicao.item ? 'Editar' : 'Cadastrar'} ${singular}`}
        >
          <h2>{edicao.item ? `Editar ${edicao.item.nome}` : `Cadastrar ${singular}`}</h2>
          {campos.map((campo, indice) => {
            const comum = {
              name: campo.nome,
              required: !campo.opcional,
              autoFocus: indice === 0,
              defaultValue: String(edicao.item?.[campo.nome] ?? ''),
              ...atributos(`campo-${campo.nome}`, descreverFalha(campo)),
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
                {mensagem(`campo-${campo.nome}`)}
              </label>
            );
          })}
          {erro?.onde === 'form' && <Erro texto={erro.texto} />}
          <div className="acoes fim">
            <button disabled={ocupado}>{ocupado ? 'Salvando…' : 'Salvar'}</button>
            <button type="button" className="secundario" disabled={ocupado} onClick={() => setEdicao(null)}>
              Cancelar
            </button>
          </div>
        </form>
      )}

      {erro?.onde === 'lista' && (
        <Erro texto={erro.texto} aoTentar={() => void executar('lista', async () => {})} />
      )}
      {!itens && erro?.onde !== 'lista' && <Esqueleto />}
      {itens?.length === 0 && !edicao && (
        <Vazio
          icone={icone}
          titulo={feminino ? `Nenhuma ${singular} cadastrada` : `Nenhum ${singular} cadastrado`}
          texto={dicaVazio}
          acao={
            <button type="button" onClick={() => abrir(null)}>
              Cadastrar {singular}
            </button>
          }
        />
      )}

      {itens && itens.length > 0 && largo && (
        <table className="tabela">
          <thead>
            <tr>
              <th scope="col">Nome</th>
              {colunas.map((coluna) => (
                <th key={coluna.rotulo} scope="col" className={coluna.numerica ? 'numero' : undefined}>
                  {coluna.rotulo}
                </th>
              ))}
              <th scope="col">
                <span className="so-leitor">Ações</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {itens.map((item) => (
              <tr key={item.id}>
                <th scope="row">{item.nome}</th>
                {colunas.map((coluna) => (
                  <td key={coluna.rotulo} className={coluna.numerica ? 'numero' : undefined}>
                    {coluna.valor(item)}
                  </td>
                ))}
                <td>
                  {acoes(item)}
                  {erroDoItem(item)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {itens && itens.length > 0 && !largo && (
        <ul className="cartoes">
          {itens.map((item) => (
            <li key={item.id} className="cartao linha-cartao">
              <div>
                <h2>{item.nome}</h2>
                <p className="meta">
                  {colunas.map((coluna, i) => (
                    <span key={coluna.rotulo}>
                      {i > 0 && ', '}
                      {coluna.valor(item)}
                    </span>
                  ))}
                </p>
              </div>
              {(editavel || extras) && (
                <details className="menu">
                  <summary aria-label={`Ações de ${item.nome}`}>
                    <Icone nome="mais" />
                  </summary>
                  {acoes(item)}
                </details>
              )}
              {erroDoItem(item)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
