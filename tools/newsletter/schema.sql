CREATE TABLE IF NOT EXISTS pending (
  email TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  requested_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  claimed_until INTEGER NOT NULL DEFAULT 0,
  consent_version TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS pending_expiry ON pending(expires_at);

-- Resend is the only mailing list. Keep proof of consent without another copy of the address.
CREATE TABLE IF NOT EXISTS confirmations (
  contact_id TEXT PRIMARY KEY,
  confirmed_at INTEGER NOT NULL,
  consent_version TEXT NOT NULL
);
