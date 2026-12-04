import fastifyJwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type pg from 'pg';
import { executarNoTenant } from '../compartilhado/db.js';
import { verificarSenha } from './senha.js';

export type Papel = 'agronomo' | 'gerente' | 'produtor';
type Sessao = { sub: string; tenant_id: string; papel: Papel };

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: Sessao;
    user: Sessao;
  }
}

// Verificado quando a revenda ou o e-mail não existem, para a resposta levar o mesmo tempo.
const HASH_FICTICIO = `scrypt$${Buffer.alloc(16).toString('base64')}$${Buffer.alloc(64).toString('base64')}`;
// Revenda inexistente consulta este tenant, que não tem linhas: o custo fica igual ao de senha errada.
const TENANT_INEXISTENTE = '00000000-0000-0000-0000-000000000000';
// A senha tem teto porque o scrypt processa tudo o que chega.
const MAXIMO = { revenda: 100, email: 254, senha: 200 };

export function lerCredenciais(corpo: unknown): { revenda: string; email: string; senha: string } | null {
  const { revenda, email, senha } = (corpo ?? {}) as Record<string, unknown>;
  if (typeof revenda !== 'string' || typeof email !== 'string' || typeof senha !== 'string') return null;
  const credenciais = { revenda: revenda.trim().toLowerCase(), email: email.trim().toLowerCase(), senha };
  const valido = (campo: keyof typeof MAXIMO) => credenciais[campo].length > 0 && credenciais[campo].length <= MAXIMO[campo];
  return valido('revenda') && valido('email') && valido('senha') ? credenciais : null;
}

export async function registrarAutenticacao(app: FastifyInstance, pool: pg.Pool, segredo: string): Promise<void> {
  await app.register(fastifyJwt, { secret: segredo, sign: { algorithm: 'HS256', expiresIn: '8h' } });
  await app.register(rateLimit, { global: false });
  // Segundo limite, por conta: protege um usuário de tentativas vindas de muitos IPs.
  const limitarConta = app.createRateLimit({
    max: 5,
    timeWindow: '1 minute',
    keyGenerator: (requisicao) => {
      const credenciais = lerCredenciais(requisicao.body);
      return `conta:${credenciais?.revenda}:${credenciais?.email}`;
    },
  });

  // Limite por IP do cliente (o que o nginx acrescentou ao X-Forwarded-For; ver trustProxy em app.ts).
  app.post('/api/auth/login', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (requisicao, resposta) => {
    const credenciais = lerCredenciais(requisicao.body);
    if (!credenciais) return resposta.code(400).send({ erro: 'Informe revenda, e-mail e senha' });
    // isAllowed só indica allowList; o limite estourado vem em isExceeded.
    const conta = await limitarConta(requisicao);
    if (!conta.isAllowed && conta.isExceeded) {
      return resposta.code(429).send({ erro: 'Muitas tentativas; aguarde um minuto' });
    }

    const { rows } = await pool.query<{ id: string | null }>('SELECT resolver_revenda($1) AS id', [credenciais.revenda]);
    const tenantId = rows[0]?.id;
    const usuario = await executarNoTenant(pool, tenantId ?? TENANT_INEXISTENTE, async (client) => {
      const resultado = await client.query<{ id: string; nome: string; papel: Papel; senha_hash: string; revenda: string }>(
        `SELECT u.id, u.nome, u.papel, u.senha_hash, r.nome AS revenda
         FROM usuario u JOIN revenda r ON r.id = u.tenant_id WHERE u.email = $1 AND u.ativo`,
        [credenciais.email],
      );
      return resultado.rows[0];
    });

    const senhaCerta = await verificarSenha(credenciais.senha, usuario?.senha_hash ?? HASH_FICTICIO);
    if (!tenantId || !usuario || !senhaCerta) return resposta.code(401).send({ erro: 'Revenda, e-mail ou senha incorretos' });

    const token = app.jwt.sign({ sub: usuario.id, tenant_id: tenantId, papel: usuario.papel });
    return { token, usuario: { nome: usuario.nome, papel: usuario.papel }, revenda: { nome: usuario.revenda } };
  });
}

// preHandler das rotas protegidas: 401 sem token válido, 403 para papel não permitido.
export function exigirPapel(...permitidos: Papel[]) {
  return async (requisicao: FastifyRequest, resposta: FastifyReply) => {
    try {
      await requisicao.jwtVerify();
    } catch {
      return resposta.code(401).send({ erro: 'Sessão ausente ou expirada' });
    }
    if (!permitidos.includes(requisicao.user.papel)) {
      return resposta.code(403).send({ erro: 'Seu papel não tem acesso a este recurso' });
    }
  };
}
