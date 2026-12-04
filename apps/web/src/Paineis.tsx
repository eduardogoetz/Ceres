import { useEffect, useState } from 'react';
import { chamarApi, descreverErro, formatarData, formatarNumero, prepararProdutor, type Lavoura, type Produtor, type Safra } from './api';
import { Cadastro, type Campo } from './Cadastro';
import { Confirmacao, Erro, Esqueleto } from './Estados';

const CAMPOS_PRODUTOR: Campo<Produtor>[] = [
  { nome: 'nome', rotulo: 'Nome', tipo: 'text' },
  { nome: 'telefone', rotulo: 'Telefone', tipo: 'tel' },
  { nome: 'email', rotulo: 'E-mail', tipo: 'email', opcional: true },
];

export function SeloAnonimizado() {
  return <span className="selo">Anonimizado</span>;
}

export function Produtores({ podeAnonimizar }: { podeAnonimizar: boolean }) {
  const [alvo, setAlvo] = useState<Produtor | null>(null);
  const [versao, setVersao] = useState(0);
  const [anonimizado, setAnonimizado] = useState<string>();

  return (
    <>
      {/* A região existe antes do texto para o leitor de tela anunciar. */}
      <p role="status" className={anonimizado ? 'aviso' : 'so-leitor'}>
        {anonimizado && 'Produtor anonimizado'}
      </p>
      <Cadastro<Produtor>
        // Trocar a chave recarrega a lista depois de anonimizar.
        key={versao}
        titulo="Produtores"
        singular="produtor"
        icone="produtor"
        dicaVazio="Cadastre quem você atende para depois registrar as lavouras."
        caminho="/produtores"
        campos={CAMPOS_PRODUTOR}
        preparar={prepararProdutor}
        travado={(p) => p.anonimizado}
        selo={(p) => p.anonimizado && <SeloAnonimizado />}
        resumo={(p) => (p.anonimizado ? 'Contato apagado' : undefined)}
        focar={anonimizado}
        colunas={[
          { rotulo: 'Telefone', valor: (p) => (p.anonimizado ? 'Apagado' : p.telefone) },
          { rotulo: 'E-mail', valor: (p) => (p.anonimizado ? 'Apagado' : (p.email ?? 'Não informado')) },
        ]}
        extras={(p) =>
          podeAnonimizar &&
          !p.anonimizado && (
            <button type="button" className="perigo" aria-label={`Anonimizar ${p.nome}`} onClick={() => {
              setAnonimizado(undefined);
              setAlvo(p);
            }}>
              Anonimizar
            </button>
          )
        }
      />
      {alvo && (
        <ConfirmarAnonimizacao
          produtor={alvo}
          aoFechar={() => setAlvo(null)}
          aoConcluir={() => {
            setAnonimizado(alvo.id);
            setAlvo(null);
            setVersao((v) => v + 1);
          }}
        />
      )}
    </>
  );
}

function ConfirmarAnonimizacao(props: { produtor: Produtor; aoFechar: () => void; aoConcluir: () => void }) {
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function anonimizar() {
    setErro('');
    setEnviando(true);
    try {
      await chamarApi('POST', `/produtores/${props.produtor.id}/anonimizar`);
      props.aoConcluir();
    } catch (falha) {
      setErro(descreverErro(falha));
      setEnviando(false);
    }
  }

  return (
    <Confirmacao
      titulo={`Anonimizar ${props.produtor.nome}?`}
      acao={enviando ? 'Anonimizando…' : 'Anonimizar produtor'}
      enviando={enviando}
      aoConfirmar={() => void anonimizar()}
      aoCancelar={props.aoFechar}
    >
      <p>
        <strong>Esta ação não pode ser desfeita.</strong>
      </p>
      <h3>Será apagado ou encerrado</h3>
      <ul>
        <li>Nome, telefone e e-mail do cadastro, e nome e e-mail do usuário ligado a ele.</li>
        <li>O acesso do usuário ligado a este produtor, que é desativado.</li>
        <li>O envio de novas notificações a ele.</li>
      </ul>
      <h3>Será conservado</h3>
      <ul>
        <li>Os comprovantes já emitidos, exatamente como foram emitidos, por obrigação legal de guarda.</li>
      </ul>
      <p>Depois disso o cadastro não pode ser editado nem receber lavoura, visita ou recomendação nova.</p>
      {erro && <Erro texto={erro} />}
    </Confirmacao>
  );
}

export function Lavouras() {
  const [produtores, setProdutores] = useState<Produtor[] | null>(null);
  const [erro, setErro] = useState('');

  useEffect(() => {
    chamarApi<Produtor[]>('GET', '/produtores').then(
      (lista) => setProdutores(lista.map(prepararProdutor)),
      (falha) => setErro(descreverErro(falha)),
    );
  }, []);

  if (erro) return <Erro texto={erro} />;
  if (!produtores) return <Esqueleto />;

  const campos: Campo<Lavoura>[] = [
    {
      nome: 'produtorId',
      rotulo: 'Produtor',
      tipo: 'select',
      // Anonimizado não recebe lavoura nova; só continua na lista da lavoura que já era dele.
      opcoes: (lavoura) =>
        produtores
          .filter((p) => !p.anonimizado || p.id === lavoura?.produtorId)
          .map((p) => ({ valor: p.id, rotulo: p.nome })),
    },
    { nome: 'nome', rotulo: 'Nome da lavoura', tipo: 'text' },
    { nome: 'cultura', rotulo: 'Cultura', tipo: 'text' },
    { nome: 'areaHa', rotulo: 'Área (hectares)', tipo: 'number' },
    { nome: 'municipio', rotulo: 'Município', tipo: 'text' },
  ];

  return (
    <>
      {produtores.every((p) => p.anonimizado) && (
        <p className="aviso">
          Cadastre um produtor antes de criar lavouras. <a href="#/produtores">Ir para produtores</a>
        </p>
      )}
      <Cadastro<Lavoura>
        titulo="Lavouras"
        singular="lavoura"
        icone="lavoura"
        feminino
        dicaVazio="Cada lavoura recebe visitas e recomendações por safra."
        caminho="/lavouras"
        campos={campos}
        colunas={[
          { rotulo: 'Produtor', valor: (l) => produtores.find((p) => p.id === l.produtorId)?.nome ?? 'Desconhecido' },
          { rotulo: 'Cultura', valor: (l) => l.cultura },
          { rotulo: 'Área', valor: (l) => `${formatarNumero(l.areaHa)} ha`, numerica: true },
          { rotulo: 'Município', valor: (l) => l.municipio },
        ]}
        extras={(l) => (
          <a className="botao secundario" href={`#/historico/${l.id}`} aria-label={`Histórico de ${l.nome}`}>
            Histórico
          </a>
        )}
      />
    </>
  );
}

const CAMPOS_SAFRA: Campo<Safra>[] = [
  { nome: 'nome', rotulo: 'Nome', tipo: 'text' },
  { nome: 'inicio', rotulo: 'Início', tipo: 'date' },
  { nome: 'fim', rotulo: 'Fim (depois do início)', tipo: 'date' },
];

export function Safras() {
  return (
    <Cadastro<Safra>
      titulo="Safras"
      singular="safra"
      icone="safra"
      feminino
      dicaVazio="As visitas são registradas dentro de uma safra, como 2026/27."
      caminho="/safras"
      campos={CAMPOS_SAFRA}
      editavel={false}
      colunas={[
        { rotulo: 'Período', valor: (s) => `${formatarData(s.inicio)} a ${formatarData(s.fim)}` },
      ]}
    />
  );
}
