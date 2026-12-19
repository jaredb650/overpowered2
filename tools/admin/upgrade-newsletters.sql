-- Existing deployments only. Skip a column if PRAGMA table_info shows it already exists.
ALTER TABLE newsletter_drafts ADD COLUMN design TEXT;
ALTER TABLE newsletter_drafts ADD COLUMN snapshot TEXT;
ALTER TABLE newsletter_drafts ADD COLUMN tested INTEGER;
