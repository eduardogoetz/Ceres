import { useState, type FormEvent } from 'react';
import { chamarApi, descreverErro, type Sessao } from './api';
import { Erro } from './Estados';
import { CurvasDeNivel, Marca } from './Icones';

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
    <div className="entrada">
      <CurvasDeNivel />
      <main className="entrada-cartao">
        <Marca />
        <h1 className="so-leitor">Entrar no Ceres</h1>
        <p className="entrada-texto">Visitas e recomendações agronômicas da sua revenda</p>
        {aviso && (
          <p role="status" className="aviso">
            {aviso}
          </p>
        )}
        <form onSubmit={entrar}>
          <label>
            Revenda
            <input
              name="revenda"
              required
              autoComplete="organization"
              autoCapitalize="none"
              spellCheck={false}
              aria-describedby="dica-revenda"
            />
            <small id="dica-revenda">O identificador que a revenda informou, como agro-norte.</small>
          </label>
          <label>
            E-mail
            <input name="email" type="email" required autoComplete="username" />
          </label>
          <label>
            Senha
            <input name="senha" type="password" required autoComplete="current-password" />
          </label>
          {erro && <Erro texto={erro} />}
          <button className="largo" disabled={enviando}>
            {enviando ? 'Entrando…' : 'Entrar'}
          </button>
        </form>
      </main>
    </div>
  );
}
