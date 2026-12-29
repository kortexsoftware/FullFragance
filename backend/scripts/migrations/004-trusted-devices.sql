-- Dispositivos en que un administrador pidió no repetir el código MFA.
-- Sólo se guarda el hash del token; el valor original vive en la cookie.
CREATE TABLE IF NOT EXISTS trusted_devices (
  id UUID PRIMARY KEY,
  user_id VARCHAR(255) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash CHAR(64) NOT NULL UNIQUE,
  label VARCHAR(80) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  last_used_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS trusted_devices_user ON trusted_devices(user_id);
