-- Revisão da Fase 3: evento concluído (notificado ou na fila morta) e replay do que se perdeu depois do relay.

-- concluido_em: o consumidor grava ao notificar (ou ao ver que já estava notificado) e ao mandar para a fila morta.
-- Evento publicado há mais que o prazo e não concluído sumiu no caminho (broker caiu, por exemplo): o relay publica de novo.
ALTER TABLE evento_outbox ADD COLUMN concluido_em timestamptz;
UPDATE evento_outbox e SET concluido_em = n.enviada_em FROM notificacao n WHERE n.evento_id = e.id;

DROP INDEX evento_outbox_pendente;
CREATE INDEX evento_outbox_aberto ON evento_outbox (tenant_id, criado_em) WHERE concluido_em IS NULL;

DROP FUNCTION tenants_com_pendencia();
CREATE FUNCTION tenants_com_pendencia(p_prazo interval) RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
  AS $$ SELECT DISTINCT tenant_id FROM public.evento_outbox
        WHERE concluido_em IS NULL AND (processado_em IS NULL OR processado_em < now() - p_prazo) $$;
ALTER FUNCTION tenants_com_pendencia(interval) OWNER TO ceres_pendencias;
REVOKE ALL ON FUNCTION tenants_com_pendencia(interval) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION tenants_com_pendencia(interval) TO ceres_worker;

GRANT UPDATE (concluido_em) ON evento_outbox TO ceres_worker;
