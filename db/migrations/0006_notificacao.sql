-- Fase 3: outbox transacional, notificação idempotente e papel próprio do worker.

-- O worker conecta com ceres_worker: sem superusuário, sem BYPASSRLS e não dono; a senha vem do migrar.ts.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'ceres_worker') THEN
    CREATE ROLE ceres_worker;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'ceres_pendencias') THEN
    CREATE ROLE ceres_pendencias;
  END IF;
END
$$;
ALTER ROLE ceres_worker NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
ALTER ROLE ceres_pendencias NOLOGIN BYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT;

-- Gravado na mesma transação da recomendação. payload leva só identificadores.
CREATE TABLE evento_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL DEFAULT current_setting('app.current_tenant')::uuid REFERENCES revenda (id),
  tipo text NOT NULL,
  payload jsonb NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now(),
  processado_em timestamptz,
  UNIQUE (tenant_id, id)
);
CREATE INDEX evento_outbox_pendente ON evento_outbox (tenant_id, criado_em) WHERE processado_em IS NULL;

-- UNIQUE (evento_id) é a idempotência: o mesmo evento entregue 2x, ou ao mesmo tempo, gera 1 notificação.
-- Só canal e instante; o telefone não é copiado.
CREATE TABLE notificacao (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL DEFAULT current_setting('app.current_tenant')::uuid,
  evento_id uuid NOT NULL UNIQUE,
  recomendacao_id uuid NOT NULL,
  canal text NOT NULL,
  enviada_em timestamptz NOT NULL,
  FOREIGN KEY (tenant_id, evento_id) REFERENCES evento_outbox (tenant_id, id),
  FOREIGN KEY (tenant_id, recomendacao_id) REFERENCES recomendacao (tenant_id, id)
);
CREATE INDEX notificacao_recomendacao ON notificacao (tenant_id, recomendacao_id);

DO $$
DECLARE
  tabela text;
BEGIN
  FOREACH tabela IN ARRAY ARRAY['evento_outbox', 'notificacao'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tabela);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tabela);
    EXECUTE format($p$CREATE POLICY isolamento ON %I
      USING (tenant_id = current_setting('app.current_tenant')::uuid)
      WITH CHECK (tenant_id = current_setting('app.current_tenant')::uuid)$p$, tabela);
  END LOOP;
END
$$;

-- Única leitura sem tenant do worker: quais tenants têm evento pendente. Devolve só os ids.
CREATE FUNCTION tenants_com_pendencia() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
  AS $$ SELECT DISTINCT tenant_id FROM public.evento_outbox WHERE processado_em IS NULL $$;
GRANT USAGE ON SCHEMA public TO ceres_pendencias;
GRANT SELECT ON evento_outbox TO ceres_pendencias;
ALTER FUNCTION tenants_com_pendencia() OWNER TO ceres_pendencias;
REVOKE ALL ON FUNCTION tenants_com_pendencia() FROM PUBLIC;

-- API: grava o evento e lê a notificação para o comprovante.
GRANT INSERT ON evento_outbox TO ceres_app;
GRANT SELECT ON notificacao TO ceres_app;

-- Worker: o mínimo para o relay e o envio. Em recomendacao só altera situacao; do produtor lê só o telefone.
GRANT USAGE ON SCHEMA public TO ceres_worker;
GRANT EXECUTE ON FUNCTION tenants_com_pendencia() TO ceres_worker;
GRANT SELECT, UPDATE (processado_em) ON evento_outbox TO ceres_worker;
GRANT SELECT, INSERT ON notificacao TO ceres_worker;
GRANT SELECT (id, tenant_id, produtor_id, protocolo, situacao), UPDATE (situacao) ON recomendacao TO ceres_worker;
GRANT SELECT (id, tenant_id, telefone) ON produtor TO ceres_worker;
