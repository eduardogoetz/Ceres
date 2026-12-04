import { useEffect, useRef, type FormEvent } from 'react';
import {
  formatarData,
  formatarInstante,
  formatarNumero,
  SITUACOES,
  useCarga,
  type Comprovante,
  type Notificacao,
  type Papel,
  type RecomendacaoResumo,
  type Situacao,
} from './api';
import { Erro, Esqueleto, useValidacao, Vazio } from './Estados';
import { Icone, Marca } from './Icones';
import { irPara, useLargo } from './navegacao';

const CANAIS: Record<string, string> = { 'whatsapp-simulado': 'WhatsApp (simulado)', whatsapp: 'WhatsApp', sms: 'SMS', email: 'e-mail' };

/** Situação e, quando a API manda (Fase 3), por onde e quando o produtor foi notificado. */
export function Selo({ situacao, notificacao }: { situacao: Situacao; notificacao?: Notificacao | null | undefined }) {
  return (
    <span className="situacao">
      <span className={`selo ${situacao}`}>{SITUACOES[situacao]}</span>
      {notificacao && (
        <span className="notificacao">
          por {CANAIS[notificacao.canal] ?? 'mensagem'} em{' '}
          <time dateTime={notificacao.enviadaEm}>{formatarInstante(notificacao.enviadaEm)}</time>
        </span>
      )}
    </span>
  );
}

function ConsultaProtocolo() {
  const { validar, campo, mensagem, limpar } = useValidacao();

  function consultar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!validar(evento.currentTarget)) return;
    const protocolo = String(new FormData(evento.currentTarget).get('protocolo') ?? '').trim().toUpperCase();
    irPara(`recomendacoes/${encodeURIComponent(protocolo)}`);
  }

  return (
    <form className="consulta" role="search" noValidate onSubmit={consultar} onInput={limpar}>
      <label>
        Consultar por protocolo
        <input
          name="protocolo"
          required
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="CER-2026-XXXXXXXX"
          pattern="[Cc][Ee][Rr]-[0-9]{4}-[A-Za-z0-9]{8}"
          {...campo('consulta-protocolo', 'Informe o protocolo no formato CER-AAAA-XXXXXXXX.')}
        />
      </label>
      <button className="secundario">Consultar</button>
      {mensagem('consulta-protocolo')}
    </form>
  );
}

export function Recomendacoes({ papel }: { papel: Papel }) {
  const largo = useLargo();
  const { dados, erro, recarregar } = useCarga<RecomendacaoResumo[]>('/recomendacoes');
  const titulo = papel === 'produtor' ? 'Minhas recomendações' : 'Recomendações';

  return (
    <section aria-labelledby="titulo-recs">
      <div className="cabecalho">
        <h1 id="titulo-recs">{titulo}</h1>
        {/* No celular a barra inferior já leva à nova visita. */}
        {papel === 'agronomo' && largo && (
          <a className="botao" href="#/visita">
            Nova visita
          </a>
        )}
      </div>
      <ConsultaProtocolo />

      {erro && <Erro texto={erro} aoTentar={recarregar} />}
      {!dados && !erro && <Esqueleto />}
      {dados?.length === 0 && (
        <Vazio
          icone="recomendacao"
          titulo="Nenhuma recomendação emitida"
          texto={
            papel === 'produtor'
              ? 'As recomendações para as suas lavouras aparecem aqui assim que forem emitidas.'
              : 'Toda recomendação nasce de uma visita a campo.'
          }
          acao={
            papel === 'agronomo' && (
              <a className="botao" href="#/visita">
                Registrar visita
              </a>
            )
          }
        />
      )}

      {dados && dados.length > 0 && largo && (
        <table className="tabela">
          <thead>
            <tr>
              <th scope="col">Protocolo</th>
              <th scope="col">Emitida em</th>
              {papel !== 'produtor' && <th scope="col">Produtor</th>}
              <th scope="col">Lavoura</th>
              <th scope="col">Safra</th>
              <th scope="col">Situação</th>
            </tr>
          </thead>
          <tbody>
            {dados.map((r) => (
              <tr key={r.protocolo}>
                <th scope="row">
                  <a className="protocolo" href={`#/recomendacoes/${r.protocolo}`}>
                    {r.protocolo}
                  </a>
                </th>
                <td>{formatarInstante(r.emitidaEm)}</td>
                {papel !== 'produtor' && <td>{r.produtorNome}</td>}
                <td>{r.lavouraNome}</td>
                <td>{r.safraNome}</td>
                <td>
                  <Selo situacao={r.situacao} notificacao={r.notificacao} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {dados && dados.length > 0 && !largo && (
        <ul className="cartoes">
          {dados.map((r) => (
            <li key={r.protocolo} className="cartao clicavel">
              <a href={`#/recomendacoes/${r.protocolo}`}>
                <span className="protocolo">{r.protocolo}</span>
                <strong>{r.lavouraNome}</strong>
                <span className="meta">
                  {papel !== 'produtor' && `${r.produtorNome}, `}
                  {r.safraNome}
                </span>
                <span className="rodape-cartao">
                  <time dateTime={r.emitidaEm}>{formatarInstante(r.emitidaEm)}</time>
                  <Selo situacao={r.situacao} notificacao={r.notificacao} />
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function ComprovanteTela({ protocolo }: { protocolo: string }) {
  const { dados: c, erro, recarregar } = useCarga<Comprovante>(`/recomendacoes/${encodeURIComponent(protocolo)}`);
  const titulo = useRef<HTMLHeadingElement>(null);

  const carregado = Boolean(c);
  useEffect(() => {
    if (carregado) titulo.current?.focus();
  }, [carregado]);

  // A notificação é assíncrona: enquanto "emitida", consulta de novo a cada 3 s, no máximo 10 vezes.
  const tentativas = useRef(0);
  useEffect(() => {
    if (c?.situacao !== 'emitida' || tentativas.current >= 10) return;
    const espera = setTimeout(() => {
      tentativas.current += 1;
      recarregar();
    }, 3000);
    return () => clearTimeout(espera);
  }, [c, recarregar]);

  if (erro && !c)
    return (
      <section className="fluxo">
        <h1>Protocolo {protocolo}</h1>
        <Erro texto={`${erro} Confira o protocolo e consulte de novo.`} />
        <a className="botao secundario" href="#/recomendacoes">
          Voltar às recomendações
        </a>
      </section>
    );
  if (!c) return <Esqueleto rotulo="Carregando comprovante…" />;

  return (
    <article className="comprovante" aria-labelledby="titulo-comprovante">
      <div className="acoes nao-imprimir">
        <a className="botao secundario" href="#/recomendacoes">
          Voltar
        </a>
        <button type="button" onClick={() => window.print()}>
          <Icone nome="imprimir" />
          Imprimir
        </button>
      </div>

      <div className="folha">
        <header className="comprovante-topo">
          <div className="emissor">
            <Marca compacta />
            <span>{c.revenda.nome}</span>
          </div>
          <h1 id="titulo-comprovante" ref={titulo} tabIndex={-1}>
            Recomendação técnica
          </h1>
          <p className="protocolo-linha">
            Protocolo <strong className="protocolo">{c.protocolo}</strong>
          </p>
          <p className="emissao">
            Emitida em <time dateTime={c.emitidaEm}>{formatarInstante(c.emitidaEm)}</time>
            <Selo situacao={c.situacao} notificacao={c.notificacao} />
            <span className="notificacao nao-imprimir" aria-live="polite">
              {c.situacao === 'emitida' && 'Notificando o produtor…'}
            </span>
          </p>
        </header>

        <dl className="quadro">
          <div>
            <dt>Produtor</dt>
            <dd>{c.produtor.nome}</dd>
          </div>
          <div>
            <dt>Lavoura</dt>
            <dd>
              {c.lavoura.nome}
              <small>
                {c.lavoura.cultura}, {formatarNumero(c.lavoura.areaHa)} ha, {c.lavoura.municipio}
              </small>
            </dd>
          </div>
          <div>
            <dt>Safra</dt>
            <dd>{c.safra.nome}</dd>
          </div>
          <div>
            <dt>Data da visita</dt>
            <dd>{formatarData(c.visita.data)}</dd>
          </div>
        </dl>

        <section className="bloco" aria-labelledby="titulo-itens">
          <h2 id="titulo-itens">Produtos recomendados</h2>
          <table className="itens">
            <thead>
              <tr>
                <th scope="col">Produto</th>
                <th scope="col">Princípio ativo</th>
                <th scope="col" className="numero">
                  Dose
                </th>
                <th scope="col" className="unidade">
                  Unidade
                </th>
                <th scope="col">Momento de aplicação</th>
              </tr>
            </thead>
            <tbody>
              {c.itens.map((item, i) => (
                <tr key={i}>
                  <th scope="row" data-rotulo="Produto">
                    {item.produto}
                  </th>
                  <td data-rotulo="Princípio ativo">{item.principioAtivo}</td>
                  <td data-rotulo="Dose" className="numero">
                    {formatarNumero(item.dose)}
                  </td>
                  <td data-rotulo="Unidade" className="unidade">
                    {item.unidade}
                  </td>
                  <td data-rotulo="Momento">{item.momento}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="bloco" aria-labelledby="titulo-diagnostico">
          <h2 id="titulo-diagnostico">Observações da visita</h2>
          <p className="diagnostico">{c.visita.diagnostico}</p>
        </section>

        <footer className="bloco comprovante-rodape">
          <div className="assinatura">
            <p>{c.agronomo.nome}</p>
            <p>
              Responsável técnico, CREA {c.agronomo.crea}, em {formatarInstante(c.emitidaEm)}
            </p>
          </div>
          <div className="integridade">
            <h2>Integridade</h2>
            <p>
              Este conteúdo foi congelado na emissão. O resumo SHA-256 abaixo confere se ele permanece igual ao
              original.
            </p>
            <p className="hash">{c.hash}</p>
          </div>
          <p className="lgpd">{c.notaLgpd}</p>
        </footer>
      </div>
      {/* Repete em cada página impressa; o número da página vem de @page. */}
      <p className="rodape-impresso" aria-hidden="true">
        Ceres, protocolo {c.protocolo}
      </p>
    </article>
  );
}
