import { useState, type FormEvent } from 'react';
import { chamarApi, descreverErro, type Sessao } from './api';

export function Login({ aviso, aoEntrar }: { aviso: string; aoEntrar: (sessao: Sessao) => void }) {
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function entrar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const dados = Object.fromEntries(new FormData(evento.currentTarget));
    setErro('');
    setEnviando(true);
    try {
      aoEntrar(await chamarApi<Sessao>('POST', '/auth/login', dados));
    } catch (falha) {
      setErro(descreverErro(falha));
      setEnviando(false);
    }
  }

  return (
    <main className="estreito">
      <h1>Ceres</h1>
      {aviso && <p role="status">{aviso}</p>}
      <form onSubmit={entrar}>
        <label>
          Revenda
          <input name="revenda" required autoComplete="organization" autoCapitalize="none" spellCheck={false} />
        </label>
        <label>
          E-mail
          <input name="email" type="email" required autoComplete="username" />
        </label>
        <label>
          Senha
          <input name="senha" type="password" required autoComplete="current-password" />
        </label>
        {erro && <p role="alert">{erro}</p>}
        <button disabled={enviando}>{enviando ? 'Entrando…' : 'Entrar'}</button>
      </form>
    </main>
  );
}
