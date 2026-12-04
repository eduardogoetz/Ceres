-- Tabela de infraestrutura (não é de domínio, por isso não tem tenant_id).
CREATE TABLE instalacao (
  unica boolean PRIMARY KEY DEFAULT true CHECK (unica),
  instalado_em timestamptz NOT NULL DEFAULT now()
);
INSERT INTO instalacao DEFAULT VALUES;
