import { useEffect, useState } from 'react';
import { guardarSessao, lerSessao, SESSAO_ENCERRADA, type Sessao } from './api';
import { Login } from './Login';
import { Lavouras, Produtores } from './Paineis';

const ABAS = { produtores: 'Produtores', lavouras: 'Lavouras' } as const;

export function App() {
  const [sessao, setSessao] = useState<Sessao | null>(lerSessao);
  const [aviso, setAviso] = useState('');
  const [aba, setAba] = useState<keyof typeof ABAS>('produtores');

  useEffect(() => {
    function encerrar() {
      setSessao(null);
      setAviso('Sua sessão expirou. Entre novamente.');
    }
    window.addEventListener(SESSAO_ENCERRADA, encerrar);
    return () => window.removeEventListener(SESSAO_ENCERRADA, encerrar);
  }, []);

  function entrar(nova: Sessao) {
    guardarSessao(nova);
    setAviso('');
    setAba('produtores');
    setSessao(nova);
  }

  function sair() {
    guardarSessao(null);
    setSessao(null);
  }

  if (!sessao) return <Login aviso={aviso} aoEntrar={entrar} />;

  return (
    <>
      <header>
        <div>
          <h1>Ceres</h1>
          <p>
            {sessao.usuario.nome} · {sessao.revenda.nome}
          </p>
        </div>
        <button type="button" className="secundario" onClick={sair}>
          Sair
        </button>
      </header>
      {sessao.usuario.papel === 'produtor' ? (
        <main>
          <p role="status">Suas recomendações chegam na próxima fase.</p>
        </main>
      ) : (
        <>
          <nav aria-label="Cadastros">
            {Object.entries(ABAS).map(([chave, rotulo]) => (
              <button
                key={chave}
                type="button"
                className="secundario"
                aria-current={aba === chave ? 'page' : undefined}
                onClick={() => setAba(chave as keyof typeof ABAS)}
              >
                {rotulo}
              </button>
            ))}
          </nav>
          <main>{aba === 'produtores' ? <Produtores /> : <Lavouras />}</main>
        </>
      )}
    </>
  );
}
