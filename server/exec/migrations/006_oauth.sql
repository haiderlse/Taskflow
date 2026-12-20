-- Execution system, schema version 6: sign-in (OAuth) for the remote connector.
-- Additive only: four new tables, nothing existing is changed.
-- Never edit this file after it has shipped; add 007_*.sql instead.

-- An app that asked to connect (dynamic client registration). It can do nothing
-- until Ali approves it; approval gives it a row in api_keys (key_id), which is
-- what its scope, its name in the history and its revocation hang on.
CREATE TABLE oauth_clients (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  redirect_uris TEXT NOT NULL CHECK (json_valid(redirect_uris) AND json_type(redirect_uris) = 'array'),
  key_id        TEXT REFERENCES api_keys(id),
  created_at    TEXT NOT NULL
) STRICT;

CREATE INDEX idx_oauth_clients_unapproved ON oauth_clients(created_at) WHERE key_id IS NULL;

-- One sign-in in progress: from the app's request, through Ali's decision, to
-- the one-time code the app trades for tokens. Only hashes of secrets are kept.
CREATE TABLE oauth_requests (
  id              TEXT PRIMARY KEY,
  client_id       TEXT NOT NULL REFERENCES oauth_clients(id) ON DELETE CASCADE,
  redirect_uri    TEXT NOT NULL,
  state           TEXT,
  code_challenge  TEXT NOT NULL,
  csrf_hash       TEXT NOT NULL,
  decision        TEXT CHECK (decision IS NULL OR decision IN ('approved', 'denied')),
  code_hash       TEXT UNIQUE,
  code_expires_at TEXT,
  code_used_at    TEXT,
  created_at      TEXT NOT NULL,
  expires_at      TEXT NOT NULL
) STRICT;

-- What an approved app holds: a short-lived access token and a refresh token
-- that is replaced every time it is used. Only hashes are kept.
CREATE TABLE oauth_tokens (
  id                 TEXT PRIMARY KEY,
  client_id          TEXT NOT NULL REFERENCES oauth_clients(id) ON DELETE CASCADE,
  key_id             TEXT NOT NULL REFERENCES api_keys(id),
  -- No foreign key: the request is cleaned up soon after, its tokens live on.
  request_id         TEXT NOT NULL,
  access_hash        TEXT NOT NULL UNIQUE,
  access_expires_at  TEXT NOT NULL,
  refresh_hash       TEXT NOT NULL UNIQUE,
  refresh_expires_at TEXT NOT NULL,
  replaced_at        TEXT,
  -- The row this one's refresh token came from, and when that row answered a retry (once only).
  parent_id          TEXT,
  retried_at         TEXT,
  created_at         TEXT NOT NULL
) STRICT;

CREATE INDEX idx_oauth_tokens_request ON oauth_tokens(request_id);
CREATE INDEX idx_oauth_tokens_parent ON oauth_tokens(parent_id);
CREATE INDEX idx_oauth_tokens_refresh_expiry ON oauth_tokens(refresh_expires_at);

-- Sign-in is shut unless Ali opened it, for a few minutes, from Settings. An
-- approval is taken only while it is open, and shuts it again: a link someone
-- sends him cannot be approved by a stray click.
CREATE TABLE oauth_window (
  id         INTEGER PRIMARY KEY CHECK (id = 1),
  open_until TEXT NOT NULL
) STRICT;
