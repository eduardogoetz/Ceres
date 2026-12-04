import { useState } from 'react';
import { formatarData, formatarInstante, formatarNumero, useCarga, type Historico as Dados, type Lavoura, type Produtor, type Safra } from './api';
import { Erro, Esqueleto, Vazio } from './Estados';
import { irPara } from './navegacao';
import { SeloAnonimizado } from './Paineis';
import { Selo } from './Recomendacoes';
import { FormRecomendacao } from './Visita';

export function Historico({ lavouraId, podeEmitir }: { lavouraId: string | undefined; podeEmitir: boolean }) {
  const lavouras = useCarga<Lavoura[]>('/lavouras');
  const safras = useCarga<Safra[]>('/safras');
  const produtores = useCarga<Produtor[]>('/produtores');
  const [safraId, setSafraId] = useState('');
  const [emitindo, setEmitindo] = useState<string | null>(null);
  // Com uma única lavoura, ela já vem escolhida.
  const atual = lavouraId ?? (lavouras.dados?.length === 1 ? lavouras.dados[0]?.id : undefined);
  const historico = useCarga<Dados>(
    atual ? `/lavouras/${encodeURIComponent(atual)}/historico${safraId ? `?safraId=${encodeURIComponent(safraId)}` : ''}` : null,
  );

  const falha = lavouras.erro || safras.erro || produtores.erro;
  if (falha) return <Erro texto={falha} />;
  if (!lavouras.dados || !safras.dados || !produtores.dados) return <Esqueleto />;

  const visitas = historico.dados?.safras.reduce((total, s) => total + s.visitas.length, 0) ?? 0;

  const anonimizado = produtores.dados.some((p) => p.anonimizado && p.id === historico.dados?.lavoura.produtorId);

  return (
    <section aria-labelledby="titulo-historico">
      <div className="cabecalho">
        <h1 id="titulo-historico">Histórico</h1>
      </div>
      <div className="filtros">
        <label>
          Lavoura
          <select value={atual ?? ''} onChange={(e) => irPara(e.target.value ? `historico/${e.target.value}` : 'historico')}>
            <option value="">Selecione…</option>
            {lavouras.dados.map((l) => (
              <option key={l.id} value={l.id}>
                {l.nome}, {l.cultura}
              </option>
            ))}
          </select>
        </label>
        <label>
          Safra
          <select value={safraId} onChange={(e) => setSafraId(e.target.value)}>
            <option value="">Todas as safras</option>
            {safras.dados.map((s) => (
              <option key={s.id} value={s.id}>
                {s.nome}
              </option>
            ))}
          </select>
        </label>
      </div>

      {!atual && (
        <Vazio
          icone="historico"
          titulo="Escolha uma lavoura"
          texto="O histórico mostra as visitas e recomendações de cada safra."
        />
      )}
      {atual && historico.erro && <Erro texto={historico.erro} aoTentar={historico.recarregar} />}
      {atual && !historico.dados && !historico.erro && <Esqueleto rotulo="Carregando histórico…" />}

      {historico.dados && (
        <>
          <p className="ficha">
            <strong>{historico.dados.lavoura.nome}</strong>: {historico.dados.lavoura.cultura},{' '}
            {formatarNumero(historico.dados.lavoura.areaHa)} ha, {historico.dados.lavoura.municipio} {anonimizado && <SeloAnonimizado />}
          </p>
          {visitas === 0 && (
            <Vazio
              icone="visita"
              titulo="Nenhuma visita registrada"
              texto={safraId ? 'Esta lavoura ainda não foi visitada nesta safra.' : 'Esta lavoura ainda não foi visitada.'}
              acao={
                podeEmitir &&
                !anonimizado && (
                  <a className="botao" href="#/visita">
                    Registrar visita
                  </a>
                )
              }
            />
          )}
          {historico.dados.safras
            .filter((s) => s.visitas.length > 0)
            .map((safra) => (
              <section key={safra.id} className="safra" aria-labelledby={`safra-${safra.id}`}>
                <h2 id={`safra-${safra.id}`}>{safra.nome}</h2>
                <ol className="linha-do-tempo">
                  {safra.visitas.map((v) => (
                    <li key={v.id}>
                      <p className="quando">
                        <time dateTime={v.data}>{formatarData(v.data)}</time>, por {v.agronomoNome}
                      </p>
                      <p className="diagnostico">{v.diagnostico}</p>
                      {v.recomendacoes.map((r) => (
                        <div key={r.protocolo} className="rec-historico">
                          <p>
                            <a className="protocolo" href={`#/recomendacoes/${r.protocolo}`}>
                              {r.protocolo}
                            </a>
                            <Selo situacao={r.situacao} />
                            <time dateTime={r.emitidaEm}>{formatarInstante(r.emitidaEm)}</time>
                          </p>
                          <ul>
                            {r.itens.map((item, i) => (
                              <li key={i}>
                                {item.produto}, {formatarNumero(item.dose)} {item.unidade}, {item.momento}
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                      {podeEmitir &&
                        !anonimizado &&
                        (emitindo === v.id ? (
                          <>
                            <FormRecomendacao
                              visitaId={v.id}
                              aoEmitir={(protocolo) => irPara(`recomendacoes/${protocolo}`)}
                            />
                            <button type="button" className="secundario" onClick={() => setEmitindo(null)}>
                              Cancelar
                            </button>
                          </>
                        ) : (
                          <button type="button" className="secundario" onClick={() => setEmitindo(v.id)}>
                            Emitir recomendação para esta visita
                          </button>
                        ))}
                    </li>
                  ))}
                </ol>
              </section>
            ))}
        </>
      )}
    </section>
  );
}
