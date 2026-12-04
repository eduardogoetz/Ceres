-- Revisão da Fase 4.

-- Corrida: o gatilho trava a linha do produtor (FOR SHARE). Um registro novo gravado enquanto a anonimização
-- segura o FOR UPDATE espera o commit dela e relê anonimizado_em, em vez de ver o valor antigo.
-- FOR SHARE exige UPDATE em alguma coluna de produtor, que ceres_app tem.
CREATE OR REPLACE FUNCTION impedir_titular_anonimizado() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog, public
  AS $$
DECLARE
  alvo uuid;
  anonimizado boolean;
BEGIN
  IF TG_TABLE_NAME = 'produtor' THEN
    alvo := OLD.id;
  ELSIF TG_TABLE_NAME = 'visita' THEN
    SELECT produtor_id INTO alvo FROM lavoura WHERE id = NEW.lavoura_id;
  ELSIF TG_OP = 'INSERT' OR NEW.produtor_id IS DISTINCT FROM OLD.produtor_id THEN
    alvo := NEW.produtor_id;
  END IF;
  SELECT anonimizado_em IS NOT NULL INTO anonimizado FROM produtor WHERE id = alvo FOR SHARE;
  IF anonimizado THEN
    RAISE EXCEPTION 'O produtor % foi anonimizado', alvo USING ERRCODE = 'CER01';
  END IF;
  RETURN NEW;
END
$$;

-- A API só precisa desativar e anonimizar: recusa reativar um usuário e trocar o e-mail por outro que não seja
-- o endereço técnico da anonimização. Uma falha futura numa rota não vira tomada de conta.
CREATE FUNCTION restringir_alteracao_de_usuario() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog, public
  AS $$
BEGIN
  IF NOT OLD.ativo AND NEW.ativo THEN
    RAISE EXCEPTION 'O usuário % foi desativado e não pode ser reativado', OLD.id USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.email IS DISTINCT FROM OLD.email AND NEW.email <> 'anonimizado-' || OLD.id || '@anonimizado.invalid' THEN
    RAISE EXCEPTION 'O e-mail do usuário % só muda na anonimização', OLD.id USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER alteracao_restrita BEFORE UPDATE OF ativo, email ON usuario
  FOR EACH ROW EXECUTE FUNCTION restringir_alteracao_de_usuario();

-- Só revenda marcada como descartável (criada pela ferramenta de teste) pode ser apagada; a API não grava revenda.
ALTER TABLE revenda ADD COLUMN descartavel boolean NOT NULL DEFAULT false;
