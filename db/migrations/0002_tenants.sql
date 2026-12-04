-- Fase 1: revendas (tenants), usuários, produtores e lavouras, isolados por RLS.
-- A API usa o papel ceres_app (sem superusuário, sem BYPASSRLS, não dono); a senha é definida pelo migrar.ts.

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'ceres_app') THEN
    CREATE ROLE ceres_app;
  END IF;
END
$$;
ALTER ROLE ceres_app NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;

CREATE TABLE revenda (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]+$'),
  nome text NOT NULL
);

CREATE TABLE usuario (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL DEFAULT current_setting('app.current_tenant')::uuid REFERENCES revenda (id),
  nome text NOT NULL,
  email text NOT NULL CHECK (email = lower(email)),
  senha_hash text NOT NULL,
  papel text NOT NULL CHECK (papel IN ('agronomo', 'gerente', 'produtor')),
  UNIQUE (tenant_id, email)
);

CREATE TABLE produtor (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL DEFAULT current_setting('app.current_tenant')::uuid REFERENCES revenda (id),
  nome text NOT NULL,
  telefone text NOT NULL,
  email text,
  UNIQUE (tenant_id, id)
);

CREATE TABLE lavoura (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL DEFAULT current_setting('app.current_tenant')::uuid,
  produtor_id uuid NOT NULL,
  nome text NOT NULL,
  cultura text NOT NULL,
  area_ha numeric NOT NULL CHECK (area_ha > 0),
  municipio text NOT NULL,
  -- A checagem de FK não passa pela RLS: incluir tenant_id impede apontar para produtor de outro tenant.
  FOREIGN KEY (tenant_id, produtor_id) REFERENCES produtor (tenant_id, id)
);
CREATE INDEX lavoura_produtor ON lavoura (tenant_id, produtor_id);

ALTER TABLE revenda ENABLE ROW LEVEL SECURITY;
ALTER TABLE revenda FORCE ROW LEVEL SECURITY;
CREATE POLICY isolamento ON revenda
  USING (id = current_setting('app.current_tenant')::uuid)
  WITH CHECK (id = current_setting('app.current_tenant')::uuid);

ALTER TABLE usuario ENABLE ROW LEVEL SECURITY;
ALTER TABLE usuario FORCE ROW LEVEL SECURITY;
CREATE POLICY isolamento ON usuario
  USING (tenant_id = current_setting('app.current_tenant')::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant')::uuid);

ALTER TABLE produtor ENABLE ROW LEVEL SECURITY;
ALTER TABLE produtor FORCE ROW LEVEL SECURITY;
CREATE POLICY isolamento ON produtor
  USING (tenant_id = current_setting('app.current_tenant')::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant')::uuid);

ALTER TABLE lavoura ENABLE ROW LEVEL SECURITY;
ALTER TABLE lavoura FORCE ROW LEVEL SECURITY;
CREATE POLICY isolamento ON lavoura
  USING (tenant_id = current_setting('app.current_tenant')::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant')::uuid);

-- Única leitura sem tenant: o login resolve o slug no id. O dono da função é quem migra (superusuário),
-- que ignora a RLS; a função devolve só o id.
CREATE FUNCTION resolver_revenda(p_slug text) RETURNS uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
  AS $$ SELECT id FROM public.revenda WHERE slug = p_slug $$;
REVOKE ALL ON FUNCTION resolver_revenda(text) FROM PUBLIC;

GRANT USAGE ON SCHEMA public TO ceres_app;
GRANT EXECUTE ON FUNCTION resolver_revenda(text) TO ceres_app;
GRANT SELECT ON instalacao, revenda, usuario TO ceres_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON produtor, lavoura TO ceres_app;
