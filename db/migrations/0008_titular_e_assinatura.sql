-- Fase 4: anonimização do titular (LGPD) e plano de assinatura por revenda.

-- Produtor anonimizado: nome trocado por marcador, telefone vazio e e-mail nulo. Os comprovantes já emitidos
-- guardam o conteúdo congelado na emissão (obrigação legal, ver docs/lgpd.md).
ALTER TABLE produtor
  ADD COLUMN anonimizado_em timestamptz,
  ADD CONSTRAINT produtor_anonimizado_sem_contato CHECK (anonimizado_em IS NULL OR (telefone = '' AND email IS NULL));

-- Usuário desativado não entra nem lê comprovantes, mesmo com um token ainda válido.
ALTER TABLE usuario ADD COLUMN ativo boolean NOT NULL DEFAULT true;

-- Produtor anonimizado não é editado nem recebe lavoura, visita ou recomendação nova.
-- Sem SECURITY DEFINER: roda como quem grava, dentro do tenant. SQLSTATE próprio para a API responder 409.
CREATE FUNCTION impedir_titular_anonimizado() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog, public
  AS $$
DECLARE
  alvo uuid;
BEGIN
  IF TG_TABLE_NAME = 'produtor' THEN
    alvo := OLD.id;
  ELSIF TG_TABLE_NAME = 'visita' THEN
    SELECT produtor_id INTO alvo FROM lavoura WHERE id = NEW.lavoura_id;
  ELSIF TG_OP = 'INSERT' OR NEW.produtor_id IS DISTINCT FROM OLD.produtor_id THEN
    alvo := NEW.produtor_id;
  END IF;
  IF EXISTS (SELECT 1 FROM produtor WHERE id = alvo AND anonimizado_em IS NOT NULL) THEN
    RAISE EXCEPTION 'O produtor % foi anonimizado', alvo USING ERRCODE = 'CER01';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER titular_anonimizado BEFORE UPDATE ON produtor
  FOR EACH ROW EXECUTE FUNCTION impedir_titular_anonimizado();
CREATE TRIGGER titular_anonimizado BEFORE INSERT OR UPDATE OF produtor_id ON lavoura
  FOR EACH ROW EXECUTE FUNCTION impedir_titular_anonimizado();
CREATE TRIGGER titular_anonimizado BEFORE INSERT ON visita
  FOR EACH ROW EXECUTE FUNCTION impedir_titular_anonimizado();
CREATE TRIGGER titular_anonimizado BEFORE INSERT ON recomendacao
  FOR EACH ROW EXECUTE FUNCTION impedir_titular_anonimizado();

-- A API anonimiza o produtor (UPDATE já concedido) e desativa o usuário ligado, apagando nome e e-mail dele.
GRANT UPDATE (nome, email, ativo) ON usuario TO ceres_app;
-- O worker não notifica titular anonimizado.
GRANT SELECT (anonimizado_em) ON produtor TO ceres_worker;

-- Preço negociado por revenda. Sem linha, vale o plano padrão (assinaturas/regras.ts).
CREATE TABLE plano_assinatura (
  tenant_id uuid PRIMARY KEY DEFAULT current_setting('app.current_tenant')::uuid REFERENCES revenda (id),
  valor_agronomo_centavos int NOT NULL CHECK (valor_agronomo_centavos >= 0),
  franquia_visitas_por_agronomo int NOT NULL CHECK (franquia_visitas_por_agronomo >= 0),
  valor_excedente_centavos int NOT NULL CHECK (valor_excedente_centavos >= 0)
);
ALTER TABLE plano_assinatura ENABLE ROW LEVEL SECURITY;
ALTER TABLE plano_assinatura FORCE ROW LEVEL SECURITY;
CREATE POLICY isolamento ON plano_assinatura
  USING (tenant_id = current_setting('app.current_tenant')::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant')::uuid);
GRANT SELECT ON plano_assinatura TO ceres_app;

-- A apuração do mês conta visitas por data.
CREATE INDEX visita_data ON visita (tenant_id, data);
