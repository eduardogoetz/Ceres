import { useEffect, useState } from 'react';
import { chamarApi, descreverErro, type Lavoura, type Produtor } from './api';
import { Cadastro, type Campo } from './Cadastro';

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
      caminho="/produtores"
      campos={CAMPOS_PRODUTOR}
      resumir={(produtor) => [produtor.telefone, produtor.email].filter(Boolean).join(' · ')}
    />
  );
}

export function Lavouras() {
  const [produtores, setProdutores] = useState<Produtor[] | null>(null);
  const [erro, setErro] = useState('');

  useEffect(() => {
    chamarApi<Produtor[]>('GET', '/produtores').then(setProdutores, (falha) => setErro(descreverErro(falha)));
  }, []);

  if (erro) return <p role="alert">{erro}</p>;
  if (!produtores) return <p role="status">Carregando…</p>;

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
      {produtores.length === 0 && <p>Cadastre um produtor antes de criar lavouras.</p>}
      <Cadastro<Lavoura>
        titulo="Lavouras"
        singular="lavoura"
        caminho="/lavouras"
        campos={campos}
        resumir={(lavoura) =>
          [
            produtores.find((p) => p.id === lavoura.produtorId)?.nome,
            lavoura.cultura,
            `${lavoura.areaHa.toLocaleString('pt-BR', { maximumFractionDigits: 4 })} ha`,
            lavoura.municipio,
          ]
            .filter(Boolean)
            .join(' · ')
        }
      />
    </>
  );
}
