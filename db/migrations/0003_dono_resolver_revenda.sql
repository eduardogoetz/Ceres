-- resolver_revenda deixa de pertencer a quem migra (superusuário) e passa a um papel dedicado:
-- sem login, com BYPASSRLS e com SELECT só em revenda. A função continua devolvendo só o id.

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'ceres_resolver') THEN
    CREATE ROLE ceres_resolver;
  END IF;
END
$$;
ALTER ROLE ceres_resolver NOLOGIN BYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT;

GRANT USAGE ON SCHEMA public TO ceres_resolver;
GRANT SELECT ON revenda TO ceres_resolver;
ALTER FUNCTION resolver_revenda(text) OWNER TO ceres_resolver;
-- Trocar o dono não mexe nos privilégios: EXECUTE continua só com ceres_app.
REVOKE ALL ON FUNCTION resolver_revenda(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION resolver_revenda(text) TO ceres_app;
