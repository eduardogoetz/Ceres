import { useEffect, useState } from 'react';
import { Assinatura } from './Assinatura';
import { guardarSessao, lerSessao, SESSAO_ENCERRADA, type Papel, type Sessao } from './api';
import { Historico } from './Historico';
import { CurvasDeNivel, Icone, Marca, type NomeIcone } from './Icones';
import { Login } from './Login';
import { irPara, useLargo, useRota } from './navegacao';
import { Lavouras, Produtores, Safras } from './Paineis';
import { ComprovanteTela, Recomendacoes } from './Recomendacoes';
import { RegistrarVisita } from './Visita';

interface Destino {
  secao: string;
  rotulo: string;
  icone: NomeIcone;
  papeis: Papel[];
}

const EQUIPE: Papel[] = ['agronomo', 'gerente'];
const DESTINOS: Destino[] = [
  { secao: 'visita', rotulo: 'Nova visita', icone: 'visita', papeis: ['agronomo'] },
  { secao: 'recomendacoes', rotulo: 'Recomendações', icone: 'recomendacao', papeis: [...EQUIPE, 'produtor'] },
  { secao: 'historico', rotulo: 'Histórico', icone: 'historico', papeis: EQUIPE },
  { secao: 'lavouras', rotulo: 'Lavouras', icone: 'lavoura', papeis: EQUIPE },
  { secao: 'produtores', rotulo: 'Produtores', icone: 'produtor', papeis: EQUIPE },
  { secao: 'safras', rotulo: 'Safras', icone: 'safra', papeis: EQUIPE },
  { secao: 'assinatura', rotulo: 'Assinatura', icone: 'assinatura', papeis: ['gerente'] },
];
const CADASTROS = ['lavouras', 'produtores', 'safras'];
const PAPEIS: Record<Papel, string> = { agronomo: 'Agrônomo', gerente: 'Gerente', produtor: 'Produtor' };

const TEMAS = { sistema: 'Tema do aparelho', claro: 'Tema claro', escuro: 'Tema escuro' } as const;
type Tema = keyof typeof TEMAS;

function lerTema(): Tema {
  const salvo = localStorage.getItem('ceres.tema');
  return salvo === 'claro' || salvo === 'escuro' ? salvo : 'sistema';
}

export function App() {
  const [sessao, setSessao] = useState<Sessao | null>(lerSessao);
  const [aviso, setAviso] = useState('');
  const [tema, setTema] = useState<Tema>(lerTema);
  const rota = useRota();
  const largo = useLargo();

  useEffect(() => {
    function encerrar() {
      setSessao(null);
      setAviso('Sua sessão expirou. Entre novamente.');
    }
    window.addEventListener(SESSAO_ENCERRADA, encerrar);
    return () => window.removeEventListener(SESSAO_ENCERRADA, encerrar);
  }, []);

  useEffect(() => {
    if (tema === 'sistema') delete document.documentElement.dataset.tema;
    else document.documentElement.dataset.tema = tema;
    localStorage.setItem('ceres.tema', tema);
  }, [tema]);

  function alternarTema() {
    const ordem = Object.keys(TEMAS) as Tema[];
    setTema(ordem[(ordem.indexOf(tema) + 1) % ordem.length] ?? 'sistema');
  }

  function entrar(nova: Sessao) {
    guardarSessao(nova);
    setAviso('');
    setSessao(nova);
    irPara(nova.usuario.papel === 'agronomo' ? 'visita' : 'recomendacoes');
  }

  function sair() {
    guardarSessao(null);
    setSessao(null);
    history.replaceState(null, '', window.location.pathname);
  }

  if (!sessao) return <Login aviso={aviso} aoEntrar={entrar} />;

  const papel = sessao.usuario.papel;
  const destinos = DESTINOS.filter((d) => d.papeis.includes(papel));
  const padrao = papel === 'agronomo' ? 'visita' : 'recomendacoes';
  const secao = destinos.some((d) => d.secao === rota.secao) ? rota.secao : padrao;

  const botaoTema = (
    <button type="button" className="icone-botao" onClick={alternarTema} title={TEMAS[tema]}>
      <Icone nome="tema" />
      <span className={largo ? undefined : 'so-leitor'}>{TEMAS[tema]}</span>
    </button>
  );
  const botaoSair = (
    <button type="button" className="icone-botao" onClick={sair}>
      <Icone nome="sair" />
      <span className={largo ? undefined : 'so-leitor'}>Sair</span>
    </button>
  );

  // No celular os três cadastros dividem um botão da barra inferior, que comporta no máximo quatro.
  const inferior = destinos
    .filter((d) => !CADASTROS.includes(d.secao) || d.secao === 'lavouras')
    .map((d) => (d.secao === 'lavouras' ? { ...d, rotulo: 'Cadastros' } : d));
  const ativo = (d: Destino) =>
    d.secao === secao || (!largo && d.rotulo === 'Cadastros' && CADASTROS.includes(secao));

  // O hash é da rota; por isso o salto foca o conteúdo em vez de mudar o endereço.
  const pular = (
    <a
      className="pular"
      href="#conteudo"
      onClick={(e) => {
        e.preventDefault();
        document.getElementById('conteudo')?.focus();
      }}
    >
      Pular para o conteúdo
    </a>
  );

  const conteudo = (
    <main id="conteudo" tabIndex={-1}>
      {!largo && CADASTROS.includes(secao) && (
        <nav className="segmentos" aria-label="Cadastros">
          {destinos
            .filter((d) => CADASTROS.includes(d.secao))
            .map((d) => (
              <a key={d.secao} href={`#/${d.secao}`} aria-current={d.secao === secao ? 'page' : undefined}>
                {d.rotulo}
              </a>
            ))}
        </nav>
      )}
      {secao === 'recomendacoes' && rota.secao === 'recomendacoes' && rota.parametro ? (
        <ComprovanteTela protocolo={rota.parametro} />
      ) : secao === 'recomendacoes' ? (
        <Recomendacoes papel={papel} />
      ) : secao === 'visita' ? (
        <RegistrarVisita />
      ) : secao === 'historico' ? (
        <Historico lavouraId={rota.parametro} podeEmitir={papel === 'agronomo'} />
      ) : secao === 'produtores' ? (
        <Produtores podeAnonimizar={papel === 'gerente'} />
      ) : secao === 'lavouras' ? (
        <Lavouras />
      ) : secao === 'assinatura' ? (
        <Assinatura />
      ) : (
        <Safras />
      )}
    </main>
  );

  if (largo) {
    return (
      <div className="casca larga">
        {pular}
        <aside className="lateral">
          <div className="lateral-topo">
            <CurvasDeNivel />
            <Marca />
            <p className="revenda">{sessao.revenda.nome}</p>
          </div>
          <nav aria-label="Principal">
            <ul>
              {destinos.map((d) => (
                <li key={d.secao}>
                  <a href={`#/${d.secao}`} aria-current={ativo(d) ? 'page' : undefined}>
                    <Icone nome={d.icone} />
                    {papel === 'produtor' && d.secao === 'recomendacoes' ? 'Minhas recomendações' : d.rotulo}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <div className="usuario">
            <p>
              <strong>{sessao.usuario.nome}</strong>
              <span>{PAPEIS[papel]}</span>
            </p>
            {botaoTema}
            {botaoSair}
          </div>
        </aside>
        {conteudo}
      </div>
    );
  }

  return (
    <div className={papel === 'produtor' ? 'casca estreita' : 'casca estreita com-barra'}>
      {pular}
      <header className="topo">
        <Marca compacta />
        <p className="revenda">
          <span>{sessao.revenda.nome}</span>
          <span>{sessao.usuario.nome}</span>
        </p>
        {botaoTema}
        {botaoSair}
      </header>
      {conteudo}
      {papel !== 'produtor' && (
        <nav className="barra-inferior" aria-label="Principal">
          {inferior.map((d) => (
            <a
              key={d.secao}
              href={`#/${d.secao}`}
              className={d.secao === 'visita' ? 'destaque' : undefined}
              aria-current={ativo(d) ? 'page' : undefined}
            >
              <Icone nome={d.icone} />
              {d.rotulo}
            </a>
          ))}
        </nav>
      )}
    </div>
  );
}
