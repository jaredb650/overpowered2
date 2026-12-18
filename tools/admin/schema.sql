CREATE TABLE IF NOT EXISTS newsletter_drafts (
  id TEXT PRIMARY KEY,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  sender TEXT NOT NULL,
  address TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  updated INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'draft',
  broadcast TEXT
);
