import type pg from 'pg';
import { executarNoTenant } from '../compartilhado/db.js';
import { gerarHashSenha } from './senha.js';

const REVENDAS = [
  { slug: 'agro-norte', nome: 'Agro Norte', crea: 'CREA-MT 000001/D', municipio: 'Sorriso' },
  { slug: 'campo-sul', nome: 'Campo Sul', crea: 'CREA-RS 000002/D', municipio: 'Passo Fundo' },
];
const USUARIOS = [
  { papel: 'agronomo', nome: 'Agrônomo' },
  { papel: 'gerente', nome: 'Gerente' },
  { papel: 'produtor', nome: 'Produtor' },
];

// Idempotente; roda com o papel dono (superusuário), que cria a revenda antes de haver tenant definido.
// O agrônomo tem CREA fictício; o usuário produtor é ligado a um produtor com uma lavoura, e há uma safra.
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
          `INSERT INTO usuario (nome, email, senha_hash, papel, crea) VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (tenant_id, email) DO UPDATE SET senha_hash = EXCLUDED.senha_hash, crea = EXCLUDED.crea`,
          [
            `${usuario.nome} ${revenda.nome}`,
            `${usuario.papel}@${revenda.slug}.test`,
            await gerarHashSenha(senha),
            usuario.papel,
            usuario.papel === 'agronomo' ? revenda.crea : null,
          ],
        );
      }
      await client.query(
        `INSERT INTO safra (nome, inicio, fim) VALUES ('Safra 2026/27', '2026-07-01', '2027-06-30')
         ON CONFLICT (tenant_id, nome) DO NOTHING`,
      );
      const email = `produtor@${revenda.slug}.test`;
      const { rows: vinculo } = await client.query('SELECT 1 FROM usuario WHERE email = $1 AND produtor_id IS NOT NULL', [email]);
      if (vinculo.length === 0) {
        const { rows: produtor } = await client.query<{ id: string }>(
          "INSERT INTO produtor (nome, telefone) VALUES ($1, '(00) 00000-0000') RETURNING id",
          [`Produtor ${revenda.nome}`],
        );
        await client.query(
          `INSERT INTO lavoura (produtor_id, nome, cultura, area_ha, municipio) VALUES ($1, 'Talhão Demonstração', 'Soja', 50, $2)`,
          [produtor[0]!.id, revenda.municipio],
        );
        await client.query('UPDATE usuario SET produtor_id = $1 WHERE email = $2', [produtor[0]!.id, email]);
      }
    });
  }
}
