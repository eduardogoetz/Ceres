import { useState, type FormEvent } from 'react';
import {
  chamarApi,
  descreverErro,
  formatarData,
  hojeIso,
  inicioDoMesAnterior,
  useCarga,
  type Comprovante,
  type ItemRecomendacao,
  type Lavoura,
  type Produtor,
  type Safra,
  type Unidade,
  type Visita,
} from './api';
import { Erro, Esqueleto, useValidacao, Vazio } from './Estados';
import { irPara } from './navegacao';

export function RegistrarVisita() {
  const produtores = useCarga<Produtor[]>('/produtores');
  const lavouras = useCarga<Lavoura[]>('/lavouras');
  const safras = useCarga<Safra[]>('/safras');
  const [visita, setVisita] = useState<Visita | null>(null);
  const [rodada, setRodada] = useState(0);
  const [concluida, setConcluida] = useState(false);
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const { validar, campo, mensagem, limpar } = useValidacao();

  const falha = produtores.erro || lavouras.erro || safras.erro;
  if (falha) return <Erro texto={falha} />;
  if (!produtores.dados || !lavouras.dados || !safras.dados) return <Esqueleto />;

  // Produtor anonimizado não recebe visita nova.
  const ativos = produtores.dados.filter((p) => !p.anonimizado);
  const visitaveis = lavouras.dados.filter((l) => ativos.some((p) => p.id === l.produtorId));

  const hoje = hojeIso();
  const safraAtual = safras.dados.find((s) => s.inicio <= hoje && hoje <= s.fim) ?? safras.dados[0];
  const lavoura = visita && lavouras.dados.find((l) => l.id === visita.lavouraId);

  async function registrar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!validar(evento.currentTarget)) return;
    const dados = new FormData(evento.currentTarget);
    setErro('');
    setEnviando(true);
    try {
      const nova = await chamarApi<Visita>('POST', '/visitas', {
        lavouraId: dados.get('lavouraId'),
        safraId: dados.get('safraId'),
        data: dados.get('data'),
        diagnostico: String(dados.get('diagnostico') ?? '').trim(),
      });
      setConcluida(false);
      setVisita(nova);
    } catch (problema) {
      setErro(descreverErro(problema));
    } finally {
      setEnviando(false);
    }
  }

  function recomecar() {
    setVisita(null);
    setConcluida(true);
    setRodada((r) => r + 1);
  }

  return (
    <section aria-labelledby="titulo-visita" className="fluxo">
      <h1 id="titulo-visita">Nova visita</h1>
      <ol className="etapas">
        <li aria-current={visita ? undefined : 'step'}>Visita a campo</li>
        <li aria-current={visita ? 'step' : undefined}>Recomendação</li>
      </ol>

      {concluida && (
        <p role="status" className="aviso">
          Visita registrada sem recomendação. Ela aparece no histórico da lavoura.
        </p>
      )}

      {visitaveis.length === 0 || safras.dados.length === 0 ? (
        <Vazio
          icone={visitaveis.length === 0 ? 'lavoura' : 'safra'}
          titulo={visitaveis.length === 0 ? 'Nenhuma lavoura disponível para visita' : 'Nenhuma safra cadastrada'}
          texto="A visita é registrada numa lavoura, dentro de uma safra."
          acao={
            visitaveis.length === 0 ? (
              <a className="botao" href="#/lavouras">
                Cadastrar lavoura
              </a>
            ) : (
              <a className="botao" href="#/safras">
                Cadastrar safra
              </a>
            )
          }
        />
      ) : !visita ? (
        <form key={rodada} className="painel formulario" noValidate onSubmit={registrar} onInput={limpar}>
          <label className="largo">
            Lavoura
            <select name="lavouraId" required defaultValue="" {...campo('visita-lavoura', 'Escolha a lavoura visitada.')}>
              <option value="">Selecione…</option>
              {ativos.map((p) => {
                const doProdutor = lavouras.dados?.filter((l) => l.produtorId === p.id) ?? [];
                return (
                  doProdutor.length > 0 && (
                    <optgroup key={p.id} label={p.nome}>
                      {doProdutor.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.nome}, {l.cultura}
                        </option>
                      ))}
                    </optgroup>
                  )
                );
              })}
            </select>
            {mensagem('visita-lavoura')}
          </label>
          <label>
            Safra
            <select name="safraId" required defaultValue={safraAtual?.id} {...campo('visita-safra', 'Escolha a safra.')}>
              {safras.dados.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nome}
                </option>
              ))}
            </select>
            {mensagem('visita-safra')}
          </label>
          <label>
            Data da visita
            <input
              name="data"
              type="date"
              required
              defaultValue={hoje}
              min={inicioDoMesAnterior(hoje)}
              max={hoje}
              {...campo('visita-data', 'Informe uma data entre o início do mês passado e hoje.')}
            />
            {mensagem('visita-data')}
          </label>
          <label className="largo">
            Diagnóstico
            <textarea
              name="diagnostico"
              required
              rows={5}
              placeholder="O que foi observado no talhão: pragas, doenças, estádio da cultura, condições do solo."
              {...campo('visita-diagnostico', 'Descreva o que foi observado no talhão.')}
            />
            {mensagem('visita-diagnostico')}
          </label>
          {erro && <Erro texto={erro} />}
          <div className="acoes fim largo">
            <button disabled={enviando}>{enviando ? 'Registrando…' : 'Registrar visita'}</button>
          </div>
        </form>
      ) : (
        <>
          <div className="painel resumo-visita">
            <p>
              <strong>{lavoura?.nome ?? 'Lavoura'}</strong>, visitada em {formatarData(visita.data)} por{' '}
              {visita.agronomoNome}
            </p>
            <p className="diagnostico">{visita.diagnostico}</p>
          </div>
          <FormRecomendacao visitaId={visita.id} aoEmitir={(protocolo) => irPara(`recomendacoes/${protocolo}`)} />
          <button type="button" className="fantasma" onClick={recomecar}>
            Concluir sem recomendação
          </button>
        </>
      )}
    </section>
  );
}

type Linha = Omit<ItemRecomendacao, 'dose'> & { chave: number; dose: string };

function criarLinha(chave: number): Linha {
  return { chave, produto: '', principioAtivo: '', dose: '', unidade: 'L/ha', momento: '' };
}

export function FormRecomendacao({ visitaId, aoEmitir }: { visitaId: string; aoEmitir: (protocolo: string) => void }) {
  const [linhas, setLinhas] = useState<Linha[]>([criarLinha(1)]);
  const [focar, setFocar] = useState(0);
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const { validar, campo, mensagem, limpar } = useValidacao();

  function alterar(chave: number, campo: keyof Omit<Linha, 'chave'>, valor: string) {
    setLinhas((atuais) => atuais.map((l) => (l.chave === chave ? { ...l, [campo]: valor } : l)));
  }

  function adicionar() {
    const chave = Math.max(...linhas.map((l) => l.chave)) + 1;
    setLinhas([...linhas, criarLinha(chave)]);
    setFocar(chave);
  }

  async function emitir(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!validar(evento.currentTarget)) return;
    setErro('');
    setEnviando(true);
    try {
      const itens: ItemRecomendacao[] = linhas.map((l) => ({
        produto: l.produto.trim(),
        principioAtivo: l.principioAtivo.trim(),
        dose: Number(l.dose.replace(',', '.')),
        unidade: l.unidade,
        momento: l.momento.trim(),
      }));
      const comprovante = await chamarApi<Comprovante>('POST', `/visitas/${visitaId}/recomendacoes`, { itens });
      aoEmitir(comprovante.protocolo);
    } catch (problema) {
      setErro(descreverErro(problema));
      setEnviando(false);
    }
  }

  const texto = { required: true, pattern: '.*\\S.*' };

  return (
    <form className="recomendacao" noValidate onSubmit={emitir} onInput={limpar} aria-labelledby={`titulo-rec-${visitaId}`}>
      <h2 id={`titulo-rec-${visitaId}`}>Itens da recomendação</h2>
      {linhas.map((linha, indice) => {
        const id = (nome: string) => `item-${visitaId}-${linha.chave}-${nome}`;
        return (
        <fieldset key={linha.chave} className="item">
          <legend>Item {indice + 1}</legend>
          <label className="produto">
            Produto
            <input
              {...texto}
              autoFocus={linha.chave === focar}
              value={linha.produto}
              onChange={(e) => alterar(linha.chave, 'produto', e.target.value)}
              {...campo(id('produto'), 'Informe o produto.')}
            />
            {mensagem(id('produto'))}
          </label>
          <label className="principio">
            Princípio ativo
            <input
              {...texto}
              value={linha.principioAtivo}
              onChange={(e) => alterar(linha.chave, 'principioAtivo', e.target.value)}
              {...campo(id('principio'), 'Informe o princípio ativo.')}
            />
            {mensagem(id('principio'))}
          </label>
          <label className="dose">
            Dose
            <input
              required
              inputMode="decimal"
              // Aceita vírgula ou ponto; o valor precisa ser maior que zero.
              pattern="0*[1-9][0-9]*([.,][0-9]+)?|0*[.,][0-9]*[1-9][0-9]*"
              value={linha.dose}
              onChange={(e) => alterar(linha.chave, 'dose', e.target.value)}
              {...campo(id('dose'), 'Informe uma dose maior que zero, como 1,5.')}
            />
            {mensagem(id('dose'))}
          </label>
          <label className="unidade">
            Unidade
            <select value={linha.unidade} onChange={(e) => alterar(linha.chave, 'unidade', e.target.value as Unidade)}>
              <option value="L/ha">L/ha</option>
              <option value="kg/ha">kg/ha</option>
            </select>
          </label>
          <label className="momento">
            Momento de aplicação
            <input
              {...texto}
              placeholder="Ex.: pré-emergência, V4, florescimento"
              value={linha.momento}
              onChange={(e) => alterar(linha.chave, 'momento', e.target.value)}
              {...campo(id('momento'), 'Informe o momento de aplicação.')}
            />
            {mensagem(id('momento'))}
          </label>
          {linhas.length > 1 && (
            <button
              type="button"
              className="perigo discreto"
              aria-label={`Remover item ${indice + 1}`}
              onClick={() => setLinhas(linhas.filter((l) => l.chave !== linha.chave))}
            >
              Remover
            </button>
          )}
        </fieldset>
        );
      })}
      <button type="button" className="secundario" onClick={adicionar}>
        Adicionar item
      </button>
      {erro && <Erro texto={erro} />}
      <div className="emitir">
        <p id={`aviso-rec-${visitaId}`}>Depois de emitida, a recomendação vira comprovante e não pode ser alterada.</p>
        <button disabled={enviando} aria-describedby={`aviso-rec-${visitaId}`}>
          {enviando ? 'Emitindo…' : 'Emitir recomendação'}
        </button>
      </div>
    </form>
  );
}
