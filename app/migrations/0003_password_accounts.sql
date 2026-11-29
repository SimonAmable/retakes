-- Username/email + password accounts on the hosted service.

-- Optional, for account recovery. Unique when present.
ALTER TABLE users ADD COLUMN email TEXT COLLATE NOCASE;
CREATE UNIQUE INDEX users_email ON users (email);

-- "pbkdf2$<iterations>$<salt hex>$<hash hex>"; never the password itself.
ALTER TABLE users ADD COLUMN password_hash TEXT;

-- A brake on scripted sign-ups.
CREATE TABLE signups (
  ip TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX signups_ip ON signups (ip, at);
