-- Google sign-in, the self-host owner account (password sign-in), and a brake on password guessing.

ALTER TABLE users ADD COLUMN google_id TEXT;
CREATE UNIQUE INDEX users_google_id ON users (google_id);

-- 1 on the single account that OWNER_PASSWORD signs into.
ALTER TABLE users ADD COLUMN is_owner INTEGER NOT NULL DEFAULT 0;

CREATE TABLE login_failures (
  ip TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX login_failures_ip ON login_failures (ip, at);
