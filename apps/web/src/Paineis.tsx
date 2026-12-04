import { useEffect, useState } from 'react';
import { chamarApi, descreverErro, formatarData, formatarNumero, type Lavoura, type Produtor, type Safra } from './api';
import { Cadastro, type Campo } from './Cadastro';
import { Erro, Esqueleto } from './Estados';

const CAMPOS_PRODUTOR: Campo<Produtor>[] = [
  { nome: 'nome', rotulo: 'Nome', tipo: 'text' },
  { nome: 'telefone', rotulo: 'Telefone', tipo: 'tel' },
  { nome: 'email', rotulo: 'E-mail', tipo: 'email', opcional: true },
];

export function Produtores() {
  return (
    <Cadastro<Produtor>
      titulo="Produtores"
      singular="produtor"
      icone="produtor"
      dicaVazio="Cadastre quem você atende para depois registrar as lavouras."
      caminho="/produtores"
      campos={CAMPOS_PRODUTOR}
      colunas={[
        { rotulo: 'Telefone', valor: (p) => p.telefone },
        { rotulo: 'E-mail', valor: (p) => p.email ?? 'Não informado' },
      ]}
    />
  );
}

export function Lavouras() {
  const [produtores, setProdutores] = useState<Produtor[] | null>(null);
  const [erro, setErro] = useState('');

  useEffect(() => {
    chamarApi<Produtor[]>('GET', '/produtores').then(setProdutores, (falha) => setErro(descreverErro(falha)));
  }, []);

  if (erro) return <Erro texto={erro} />;
  if (!produtores) return <Esqueleto />;

  const campos: Campo<Lavoura>[] = [
    {
      nome: 'produtorId',
      rotulo: 'Produtor',
      tipo: 'select',
      opcoes: produtores.map((p) => ({ valor: p.id, rotulo: p.nome })),
    },
    { nome: 'nome', rotulo: 'Nome da lavoura', tipo: 'text' },
    { nome: 'cultura', rotulo: 'Cultura', tipo: 'text' },
    { nome: 'areaHa', rotulo: 'Área (hectares)', tipo: 'number' },
    { nome: 'municipio', rotulo: 'Município', tipo: 'text' },
  ];

  return (
    <>
      {produtores.length === 0 && (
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
