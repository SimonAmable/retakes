-- Retakes schema. Video bytes live in R2; D1 holds metadata only.

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  handle TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT,
  avatar_url TEXT,
  github_id TEXT UNIQUE,
  plan TEXT NOT NULL DEFAULT 'free',
  storage_bytes INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,           -- sha256 of the cookie value
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

CREATE TABLE tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  label TEXT,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER
);

-- CLI login: the CLI polls device_code; the person approves user_code on the web.
CREATE TABLE device_codes (
  device_code TEXT PRIMARY KEY,
  user_code TEXT NOT NULL UNIQUE,
  label TEXT,
  user_id TEXT,
  token TEXT,                    -- handed to the CLI once, then cleared
  expires_at INTEGER NOT NULL
);

CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slug TEXT NOT NULL COLLATE NOCASE,
  title TEXT NOT NULL,
  description TEXT,
  engine TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'public',     -- public | private
  forked_from_version_id TEXT,
  fork_kind TEXT,                                -- fork | remix
  head_version_id TEXT,
  version_count INTEGER NOT NULL DEFAULT 0,
  fork_count INTEGER NOT NULL DEFAULT 0,
  remix_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (owner_id, slug)
);
CREATE INDEX projects_public ON projects (visibility, updated_at DESC);

CREATE TABLE versions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  number INTEGER NOT NULL,
  parent_number INTEGER,
  message TEXT,
  prompt TEXT,
  agent TEXT,
  engine TEXT NOT NULL,
  manifest_key TEXT NOT NULL,     -- R2 JSON: { path: { h, s } }
  file_count INTEGER NOT NULL DEFAULT 0,
  source_bytes INTEGER NOT NULL DEFAULT 0,
  render_hash TEXT,
  render_path TEXT,
  render_bytes INTEGER,
  render_pruned INTEGER NOT NULL DEFAULT 0,
  poster_hash TEXT,
  preview_hash TEXT,
  duration REAL,
  width INTEGER,
  height INTEGER,
  fps REAL,
  timeline_json TEXT,
  starred INTEGER NOT NULL DEFAULT 0,
  pushed_by TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (project_id, number)
);

-- Content-addressed objects, namespaced per uploader so nobody can poison someone else's files.
CREATE TABLE blobs (
  owner_id TEXT NOT NULL,
  hash TEXT NOT NULL,
  r2_key TEXT NOT NULL,
  size INTEGER NOT NULL,
  verified INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (owner_id, hash)
);
CREATE INDEX blobs_key ON blobs (r2_key);

-- Which objects each version can read (forks reuse the original's rows: no copies).
CREATE TABLE version_blobs (
  version_id TEXT NOT NULL,
  hash TEXT NOT NULL,
  r2_key TEXT NOT NULL,
  size INTEGER NOT NULL,
  PRIMARY KEY (version_id, hash)
);
CREATE INDEX version_blobs_key ON version_blobs (r2_key);

CREATE TABLE comments (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  version_id TEXT NOT NULL REFERENCES versions(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  t REAL NOT NULL,
  x REAL,
  y REAL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',            -- open | resolved
  resolved_in_version_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX comments_project ON comments (project_id, status, created_at);
CREATE INDEX comments_version ON comments (version_id, t);
