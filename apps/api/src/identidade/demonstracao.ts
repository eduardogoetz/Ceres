import type pg from 'pg';
import { executarNoTenant } from '../compartilhado/db.js';
import { montarComprovante, type DadosComprovante, type Item } from '../visitas/regras.js';
import { gerarHashSenha } from './senha.js';

export type Revenda = { slug: string; nome: string; crea: string; municipio: string };

const REVENDAS: Revenda[] = [
  { slug: 'agro-norte', nome: 'Agro Norte', crea: 'CREA-MT 000001/D', municipio: 'Sorriso' },
  { slug: 'campo-sul', nome: 'Campo Sul', crea: 'CREA-RS 000002/D', municipio: 'Passo Fundo' },
];
const USUARIOS = [
  { papel: 'agronomo', nome: 'Agrônomo' },
  { papel: 'gerente', nome: 'Gerente' },
  { papel: 'produtor', nome: 'Produtor' },
];

export async function semearDemonstracao(pool: pg.Pool, senha: string): Promise<void> {
  for (const revenda of REVENDAS) await semearRevenda(pool, revenda, senha);
}

// Idempotente; roda com o papel dono (superusuário), que cria a revenda antes de haver tenant definido.
// O agrônomo tem CREA fictício; o usuário produtor é ligado a um produtor com uma lavoura, e há uma safra.
// descartavel: só a ferramenta de teste marca; apagarRevenda exige a marca. Uma revenda existente não muda de marca.
export async function semearRevenda(pool: pg.Pool, revenda: Revenda, senha: string, descartavel = false): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO revenda (slug, nome, descartavel) VALUES ($1, $2, $3)
     ON CONFLICT (slug) DO UPDATE SET nome = EXCLUDED.nome RETURNING id`,
    [revenda.slug, revenda.nome, descartavel],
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
  return tenantId;
}

// Para o teste de carga: 1 produtor a cada 100 visitas, 1 lavoura a cada 20, e 1 recomendação por visita,
// com datas nos últimos 150 dias. Protocolos do ano 2000 não colidem com os reais (sempre do ano corrente).
// O dono é superusuário e ignora a RLS: aqui as leituras filtram o tenant explicitamente.
export async function popularVolume(pool: pg.Pool, tenantId: string, visitas: number): Promise<void> {
  await executarNoTenant(pool, tenantId, async (client) => {
    const { rows } = await client.query<{ agronomo: string; safra: string }>(
      `SELECT (SELECT id FROM usuario WHERE tenant_id = $1 AND papel = 'agronomo' LIMIT 1) AS agronomo,
              (SELECT id FROM safra WHERE tenant_id = $1 LIMIT 1) AS safra`,
      [tenantId],
    );
    const { agronomo, safra } = rows[0]!;
    const { rows: produtores } = await client.query<{ id: string }>(
      `INSERT INTO produtor (nome, telefone) SELECT 'Produtor carga ' || g, '(00) 00000-0000'
       FROM generate_series(1, $1) g RETURNING id`,
      [Math.ceil(visitas / 100)],
    );
    const { rows: lavouras } = await client.query<{ id: string }>(
      `INSERT INTO lavoura (produtor_id, nome, cultura, area_ha, municipio)
       SELECT ($2::uuid[])[1 + g % cardinality($2::uuid[])], 'Talhão carga ' || g, 'Soja', 120, 'Sorriso'
       FROM generate_series(1, $1) g RETURNING id`,
      [Math.ceil(visitas / 20), produtores.map((p) => p.id)],
    );
    await client.query(
      `INSERT INTO visita (lavoura_id, safra_id, agronomo_id, data, diagnostico)
       SELECT ($2::uuid[])[1 + g % cardinality($2::uuid[])], $3, $4, current_date - g % 150, repeat('Ferrugem asiática em reboleiras. ', 10)
       FROM generate_series(1, $1) g`,
      [visitas, lavouras.map((l) => l.id), safra, agronomo],
    );
    // Comprovantes no formato real (montarComprovante), inseridos em lote.
    const { rows: origens } = await client.query<DadosComprovante & { visitaId: string; agronomoId: string; produtorId: string }>(
      `SELECT v.id AS "visitaId", v.agronomo_id AS "agronomoId", l.produtor_id AS "produtorId",
              json_build_object('nome', r.nome) AS revenda, json_build_object('nome', a.nome, 'crea', a.crea) AS agronomo,
              json_build_object('nome', p.nome) AS produtor,
              json_build_object('id', l.id, 'nome', l.nome, 'cultura', l.cultura, 'areaHa', l.area_ha::float8, 'municipio', l.municipio) AS lavoura,
              json_build_object('nome', s.nome) AS safra, json_build_object('data', v.data::text, 'diagnostico', v.diagnostico) AS visita
       FROM visita v JOIN lavoura l ON l.id = v.lavoura_id JOIN produtor p ON p.id = l.produtor_id JOIN safra s ON s.id = v.safra_id
       JOIN usuario a ON a.id = v.agronomo_id JOIN revenda r ON r.id = v.tenant_id
       WHERE v.tenant_id = $1 ORDER BY v.id`,
      [tenantId],
    );
    const agora = new Date();
    const itens: Item[] = [{ produto: 'Fungicida X', principioAtivo: 'Azoxistrobina', dose: 0.5, unidade: 'L/ha', momento: 'R1' }];
    const linhas = origens.map((origem, n) => {
      const protocolo = `CER-2000-${n.toString(16).toUpperCase().padStart(8, '0')}`;
      return { ...origem, protocolo, ...montarComprovante({ ...origem, itens }, protocolo, agora.toISOString()) };
    });
    const coluna = <K extends keyof (typeof linhas)[number]>(chave: K) => linhas.map((linha) => linha[chave]);
    await client.query(
      `INSERT INTO recomendacao (visita_id, agronomo_id, produtor_id, protocolo, emitida_em, conteudo, hash)
       SELECT visita, agronomo, produtor, protocolo, $5, conteudo, hash
       FROM unnest($1::uuid[], $2::uuid[], $3::uuid[], $4::text[], $6::text[], $7::text[]) AS c(visita, agronomo, produtor, protocolo, conteudo, hash)`,
      [coluna('visitaId'), coluna('agronomoId'), coluna('produtorId'), coluna('protocolo'), agora, coluna('conteudo'), coluna('hash')],
    );
    await client.query(
      `INSERT INTO item_recomendacao (recomendacao_id, ordem, produto, principio_ativo, dose, unidade, momento)
       SELECT id, 0, $2, $3, $4, $5, $6 FROM recomendacao WHERE tenant_id = $1`,
      [tenantId, itens[0]!.produto, itens[0]!.principioAtivo, itens[0]!.dose, itens[0]!.unidade, itens[0]!.momento],
    );
  });
}

// Apaga a revenda e tudo dela, com o papel dono. Só revenda marcada como descartável pela ferramenta de teste:
// comprovantes reais nunca são apagados. Espera o worker concluir os eventos da revenda, senão ele procuraria
// recomendações que já não existem.
export async function apagarRevenda(pool: pg.Pool, slug: string, esperaMaximaMs = 60_000): Promise<void> {
  const { rows } = await pool.query<{ id: string; descartavel: boolean }>('SELECT id, descartavel FROM revenda WHERE slug = $1', [slug]);
  const tenantId = rows[0]?.id;
  if (!tenantId) return;
  if (!rows[0]!.descartavel) throw new Error(`A revenda ${slug} não é descartável e não é apagada`);
  const fim = Date.now() + esperaMaximaMs;
  while (Date.now() < fim) {
    const { rowCount } = await pool.query('SELECT 1 FROM evento_outbox WHERE tenant_id = $1 AND concluido_em IS NULL LIMIT 1', [tenantId]);
    if (!rowCount) break;
    await new Promise((resolver) => setTimeout(resolver, 500));
  }
  await executarNoTenant(pool, tenantId, async (client) => {
    for (const tabela of TABELAS_DO_TENANT) await client.query(`DELETE FROM ${tabela} WHERE tenant_id = $1`, [tenantId]);
    await client.query('DELETE FROM revenda WHERE id = $1', [tenantId]);
  });
}

// Ordem das FKs: quem referencia vem antes de quem é referenciado.
export const TABELAS_DO_TENANT = [
  'notificacao',
  'item_recomendacao',
  'acesso',
  'recomendacao',
  'evento_outbox',
  'visita',
  'lavoura',
  'safra',
  'plano_assinatura',
  'usuario',
  'produtor',
];
