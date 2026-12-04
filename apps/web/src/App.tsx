import { useEffect, useState } from 'react';

type Estado = { tipo: 'carregando' } | { tipo: 'ok'; instaladoEm: string } | { tipo: 'erro' };

async function consultarSaude(): Promise<Estado> {
  try {
    const resposta = await fetch('/api/saude');
    if (!resposta.ok) return { tipo: 'erro' };
    const corpo = (await resposta.json()) as { instaladoEm: string };
    return { tipo: 'ok', instaladoEm: corpo.instaladoEm };
  } catch {
    return { tipo: 'erro' };
  }
}

export function App() {
  const [estado, setEstado] = useState<Estado>({ tipo: 'carregando' });

  useEffect(() => {
    void consultarSaude().then(setEstado);
  }, []);

  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', maxWidth: '32rem', margin: '3rem auto', padding: '0 1rem' }}>
      <h1>Ceres</h1>
      <p role="status">
        {estado.tipo === 'carregando' && 'Consultando o sistema…'}
        {estado.tipo === 'erro' && 'Não foi possível falar com a API ou o banco.'}
        {estado.tipo === 'ok' &&
          `Sistema no ar. Banco instalado em ${new Date(estado.instaladoEm).toLocaleString('pt-BR')}.`}
      </p>
    </main>
  );
}
