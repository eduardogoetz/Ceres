-- SLO (docs/slo.md): a lista de recomendações convertia o conteúdo de cada linha em jsonb a cada leitura
-- (330 ms para 6000 recomendações). Os campos da lista passam a ser calculados uma vez, na gravação.
-- Derivados do conteúdo congelado: não mudam o comprovante nem o hash.
ALTER TABLE recomendacao
  ADD COLUMN lavoura_nome text GENERATED ALWAYS AS (conteudo::jsonb -> 'lavoura' ->> 'nome') STORED,
  ADD COLUMN produtor_nome text GENERATED ALWAYS AS (conteudo::jsonb -> 'produtor' ->> 'nome') STORED,
  ADD COLUMN safra_nome text GENERATED ALWAYS AS (conteudo::jsonb -> 'safra' ->> 'nome') STORED;
