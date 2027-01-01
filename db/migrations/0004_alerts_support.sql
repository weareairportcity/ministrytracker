-- Alerts on phones, what support needs to see, and who may see money.

-- Where each signed-in phone gets its alerts. Signing out, or being signed out, ends them.
CREATE TABLE push_subscriptions (
  endpoint text PRIMARY KEY,
  session_hash text NOT NULL REFERENCES sessions ON DELETE CASCADE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_subscriptions_session ON push_subscriptions (session_hash);
-- "Remind me later", chosen on the alert itself.
CREATE TABLE push_later (
  notification_id bigint NOT NULL REFERENCES notifications ON DELETE CASCADE,
  session_hash text NOT NULL REFERENCES sessions ON DELETE CASCADE,
  at timestamptz NOT NULL,
  PRIMARY KEY (notification_id, session_hash)
);
ALTER TABLE notifications ADD COLUMN pushed_at timestamptz;
UPDATE notifications SET pushed_at = now(); -- nobody is alerted about the past
CREATE INDEX notifications_to_push ON notifications (id) WHERE pushed_at IS NULL;

-- Which kind of phone, when Docket was last opened on it, and whether it was opened from the Home Screen.
ALTER TABLE sessions ADD COLUMN device text, ADD COLUMN seen_at timestamptz, ADD COLUMN installed boolean NOT NULL DEFAULT false;
CREATE INDEX audit_log_signins ON audit_log (entity_id, at DESC) WHERE action = 'auth.in';

-- Offerings and fees become a power of their own. Everyone who sees them today keeps it.
UPDATE roles SET permissions = permissions || '{view.money}' WHERE 'view.all' = ANY(permissions) AND NOT 'view.money' = ANY(permissions);
INSERT INTO roles (name, permissions) VALUES ('Support', '{view.all,support.view}') ON CONFLICT (name) DO NOTHING;
