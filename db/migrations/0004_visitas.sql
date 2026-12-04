-- Fase 2: safras, visitas, recomendações (com itens), trilha de acesso, CREA e vínculo do usuário produtor.
-- Visita, recomendação, itens e trilha são comprováveis: ceres_app só lê e insere neles.

-- Alvos das FKs compostas: (tenant_id, id) precisa ser único.
ALTER TABLE lavoura ADD UNIQUE (tenant_id, id);
ALTER TABLE usuario
  ADD UNIQUE (tenant_id, id),
  ADD COLUMN crea text,
  ADD COLUMN produtor_id uuid,
  ADD CHECK (produtor_id IS NULL OR papel = 'produtor'),
  ADD FOREIGN KEY (tenant_id, produtor_id) REFERENCES produtor (tenant_id, id);

CREATE TABLE safra (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL DEFAULT current_setting('app.current_tenant')::uuid REFERENCES revenda (id),
  nome text NOT NULL,
  inicio date NOT NULL,
  fim date NOT NULL CHECK (fim > inicio),
  UNIQUE (tenant_id, nome),
  UNIQUE (tenant_id, id)
);

CREATE TABLE visita (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL DEFAULT current_setting('app.current_tenant')::uuid,
  lavoura_id uuid NOT NULL,
  safra_id uuid NOT NULL,
  agronomo_id uuid NOT NULL,
  data date NOT NULL,
  diagnostico text NOT NULL,
  registrada_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, lavoura_id) REFERENCES lavoura (tenant_id, id),
  FOREIGN KEY (tenant_id, safra_id) REFERENCES safra (tenant_id, id),
  FOREIGN KEY (tenant_id, agronomo_id) REFERENCES usuario (tenant_id, id)
);
CREATE INDEX visita_lavoura ON visita (tenant_id, lavoura_id);

-- conteudo é o comprovante congelado na emissão (JSON em texto, exatamente como foi hasheado).
-- produtor_id também é congelado: mover a lavoura depois não muda quem lê o comprovante.
CREATE TABLE recomendacao (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL DEFAULT current_setting('app.current_tenant')::uuid,
  visita_id uuid NOT NULL,
  agronomo_id uuid NOT NULL,
  produtor_id uuid NOT NULL,
  protocolo text NOT NULL UNIQUE CHECK (protocolo ~ '^CER-[0-9]{4}-[0-9A-Z]{8}$'),
  situacao text NOT NULL DEFAULT 'emitida' CHECK (situacao IN ('emitida', 'notificada')),
  emitida_em timestamptz NOT NULL,
  conteudo text NOT NULL,
  hash text NOT NULL CHECK (hash ~ '^[0-9a-f]{64}$'),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, visita_id) REFERENCES visita (tenant_id, id),
  FOREIGN KEY (tenant_id, agronomo_id) REFERENCES usuario (tenant_id, id),
  FOREIGN KEY (tenant_id, produtor_id) REFERENCES produtor (tenant_id, id)
);
CREATE INDEX recomendacao_visita ON recomendacao (tenant_id, visita_id);

CREATE TABLE item_recomendacao (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL DEFAULT current_setting('app.current_tenant')::uuid,
  recomendacao_id uuid NOT NULL,
  ordem int NOT NULL,
  produto text NOT NULL,
  principio_ativo text NOT NULL,
  dose numeric NOT NULL CHECK (dose > 0),
  unidade text NOT NULL CHECK (unidade IN ('L/ha', 'kg/ha')),
  momento text NOT NULL,
  UNIQUE (recomendacao_id, ordem),
  FOREIGN KEY (tenant_id, recomendacao_id) REFERENCES recomendacao (tenant_id, id)
);

-- Trilha LGPD: quem leu qual comprovante ou histórico, e quando.
CREATE TABLE acesso (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL DEFAULT current_setting('app.current_tenant')::uuid,
  usuario_id uuid NOT NULL,
  recurso text NOT NULL,
  instante timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, usuario_id) REFERENCES usuario (tenant_id, id)
);

DO $$
DECLARE
  tabela text;
BEGIN
  FOREACH tabela IN ARRAY ARRAY['safra', 'visita', 'recomendacao', 'item_recomendacao', 'acesso'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tabela);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tabela);
    EXECUTE format($p$CREATE POLICY isolamento ON %I
      USING (tenant_id = current_setting('app.current_tenant')::uuid)
      WITH CHECK (tenant_id = current_setting('app.current_tenant')::uuid)$p$, tabela);
  END LOOP;
END
$$;

GRANT SELECT, INSERT ON safra, visita, recomendacao, item_recomendacao, acesso TO ceres_app;
