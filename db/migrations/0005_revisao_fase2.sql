-- Revisão da Fase 2.

-- A trilha LGPD é só de escrita para a API: ninguém lê acessos pela aplicação.
REVOKE SELECT ON acesso FROM ceres_app;

-- Lavoura com visitas não troca de produtor: o histórico e os comprovantes ficariam com outro dono.
-- Sem SECURITY DEFINER: a consulta roda como quem altera, dentro do tenant (as visitas da lavoura
-- são sempre do mesmo tenant, pela FK composta).
CREATE FUNCTION impedir_troca_de_produtor() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog, public
  AS $$
BEGIN
  IF NEW.produtor_id IS DISTINCT FROM OLD.produtor_id AND EXISTS (SELECT 1 FROM visita WHERE lavoura_id = OLD.id) THEN
    RAISE EXCEPTION 'A lavoura % tem visitas e não pode trocar de produtor', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER produtor_fixo_com_visitas BEFORE UPDATE OF produtor_id ON lavoura
  FOR EACH ROW EXECUTE FUNCTION impedir_troca_de_produtor();
