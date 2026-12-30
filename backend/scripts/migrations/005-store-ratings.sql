-- Calificaciones de tiendas hechas por visitantes (1 a 5 estrellas).
-- No guarda IP ni datos personales: voter_key es un hash irreversible de la
-- sesión anónima, de modo que cada persona puede tener un voto por tienda y
-- cambiarlo o retirarlo.
CREATE TABLE IF NOT EXISTS store_ratings (
  store_id VARCHAR(60) NOT NULL,
  voter_key CHAR(64) NOT NULL,
  score SMALLINT NOT NULL CHECK (score BETWEEN 1 AND 5),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (store_id, voter_key)
);

CREATE INDEX IF NOT EXISTS idx_store_ratings_store
  ON store_ratings(store_id);
