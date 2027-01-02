-- Passkeys: for an office account that has one, it takes the place of the SMS code.
CREATE TABLE passkeys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users,
  credential_id text NOT NULL UNIQUE,
  public_key bytea NOT NULL,
  counter bigint NOT NULL DEFAULT 0,
  transports text[] NOT NULL DEFAULT '{}',
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  used_at timestamptz
);
CREATE INDEX passkeys_user ON passkeys (user_id);
-- What the device was asked to sign: once at sign-in, once when adding a passkey.
ALTER TABLE login_challenges ADD COLUMN passkey_challenge text;
ALTER TABLE sessions ADD COLUMN passkey_challenge text, ADD COLUMN passkey_asked_at timestamptz;
-- Office accounts now sign in again after 7 days. Leaders keep their 90.
UPDATE sessions SET expires_at = LEAST(expires_at, now() + interval '7 days') WHERE user_id IS NOT NULL;
