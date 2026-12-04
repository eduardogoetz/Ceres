import type pg from 'pg';
import { executarNoTenant } from '../compartilhado/db.js';
import { gerarHashSenha } from './senha.js';

const REVENDAS = [
  { slug: 'agro-norte', nome: 'Agro Norte' },
  { slug: 'campo-sul', nome: 'Campo Sul' },
];
const USUARIOS = [
  { papel: 'agronomo', nome: 'Agrônomo' },
  { papel: 'gerente', nome: 'Gerente' },
  { papel: 'produtor', nome: 'Produtor' },
];

// Idempotente; roda com o papel dono (superusuário), que cria a revenda antes de haver tenant definido.
export async function semearDemonstracao(pool: pg.Pool, senha: string): Promise<void> {
  for (const revenda of REVENDAS) {
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO revenda (slug, nome) VALUES ($1, $2)
       ON CONFLICT (slug) DO UPDATE SET nome = EXCLUDED.nome RETURNING id`,
      [revenda.slug, revenda.nome],
    );
    const tenantId = rows[0]!.id;
    await executarNoTenant(pool, tenantId, async (client) => {
      for (const usuario of USUARIOS) {
        await client.query(
          `INSERT INTO usuario (nome, email, senha_hash, papel) VALUES ($1, $2, $3, $4)
           ON CONFLICT (tenant_id, email) DO UPDATE SET senha_hash = EXCLUDED.senha_hash`,
          [`${usuario.nome} ${revenda.nome}`, `${usuario.papel}@${revenda.slug}.test`, await gerarHashSenha(senha), usuario.papel],
        );
      }
    });
  }
}
