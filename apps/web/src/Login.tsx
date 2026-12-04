import { useState, type FormEvent } from 'react';
import { chamarApi, descreverErro, type Sessao } from './api';
import { Erro, useValidacao } from './Estados';
import { CurvasDeNivel, Marca } from './Icones';

export function Login({ aviso, aoEntrar }: { aviso: string; aoEntrar: (sessao: Sessao) => void }) {
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const { validar, campo, mensagem, limpar } = useValidacao();

  async function entrar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!validar(evento.currentTarget)) return;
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
        <form noValidate onSubmit={entrar} onInput={limpar}>
          <label>
            Revenda
            <input
              name="revenda"
              required
              autoComplete="organization"
              autoCapitalize="none"
              spellCheck={false}
              {...campo('login-revenda', 'Informe a revenda, como agro-norte.', 'dica-revenda')}
            />
            <small id="dica-revenda">O identificador que a revenda informou, como agro-norte.</small>
            {mensagem('login-revenda')}
          </label>
          <label>
            E-mail
            <input
              name="email"
              type="email"
              required
              autoComplete="username"
              {...campo('login-email', 'Informe seu e-mail, como nome@revenda.com.br.')}
            />
            {mensagem('login-email')}
          </label>
          <label>
            Senha
            <input
              name="senha"
              type="password"
              required
              autoComplete="current-password"
              {...campo('login-senha', 'Informe sua senha.')}
            />
            {mensagem('login-senha')}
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
