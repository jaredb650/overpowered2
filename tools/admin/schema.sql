CREATE TABLE IF NOT EXISTS newsletter_drafts (
  id TEXT PRIMARY KEY,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  sender TEXT NOT NULL,
  address TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  updated INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'draft',
  broadcast TEXT,
  design TEXT,
  snapshot TEXT,
  tested INTEGER
);

CREATE TABLE IF NOT EXISTS report_triage (
  incident TEXT PRIMARY KEY,
  state TEXT NOT NULL CHECK (state IN ('Investigating','Resolved','Dismissed')),
  expires_at INTEGER NOT NULL
);
