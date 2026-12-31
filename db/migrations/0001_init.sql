-- Ministry Tracker, phase 1a. Money is whole pesewas. Times are timestamptz; Ghana is UTC+0.

CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$;

-- Structure ------------------------------------------------------------------
CREATE TABLE levels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  rank int NOT NULL,                          -- 0 is the church; bigger is lower
  holds_members boolean NOT NULL DEFAULT false, -- members belong here; these units submit service attendance
  has_meetings boolean NOT NULL DEFAULT false   -- these units can be asked for a meeting report
);
CREATE TABLE units (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  level_id uuid NOT NULL REFERENCES levels,
  parent_id uuid REFERENCES units,
  name text NOT NULL,
  sort int NOT NULL DEFAULT 0,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX units_one_root ON units ((true)) WHERE parent_id IS NULL;
CREATE UNIQUE INDEX units_name ON units (parent_id, lower(name)) WHERE archived_at IS NULL;
CREATE INDEX units_parent ON units (parent_id);

-- The unit and everything above it, top first.
CREATE FUNCTION unit_path(u uuid) RETURNS uuid[] LANGUAGE sql STABLE AS $$
  WITH RECURSIVE up AS (
    SELECT id, parent_id, 0 AS d FROM units WHERE id = u
    UNION ALL SELECT p.id, p.parent_id, up.d + 1 FROM units p JOIN up ON p.id = up.parent_id WHERE up.d < 50
  ) SELECT array_agg(id ORDER BY d DESC) FROM up $$;
-- The unit and everything below it.
CREATE FUNCTION unit_tree(u uuid) RETURNS SETOF uuid LANGUAGE sql STABLE AS $$
  WITH RECURSIVE down AS (
    SELECT id FROM units WHERE id = u
    UNION SELECT c.id FROM units c JOIN down ON c.parent_id = down.id
  ) SELECT id FROM down $$;

-- People ---------------------------------------------------------------------
CREATE TABLE designations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  sort int NOT NULL DEFAULT 0,
  is_default boolean NOT NULL DEFAULT false
);
CREATE TABLE people (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id uuid NOT NULL REFERENCES units,
  name text NOT NULL,
  phone text NOT NULL,
  designation_id uuid REFERENCES designations,
  residence text, school_work text, email text,
  birth_day int CHECK (birth_day BETWEEN 1 AND 31), birth_month int CHECK (birth_month BETWEEN 1 AND 12), birth_year int,
  joined_day int CHECK (joined_day BETWEEN 1 AND 31), joined_month int CHECK (joined_month BETWEEN 1 AND 12), joined_year int,
  foundation text NOT NULL DEFAULT 'not_started' CHECK (foundation IN ('completed','in_progress','not_started')),
  archived_at timestamptz,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX people_unit ON people (unit_id) WHERE archived_at IS NULL;
CREATE INDEX people_phone ON people (phone);
CREATE TABLE cell_memberships (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  person_id uuid NOT NULL REFERENCES people,
  unit_id uuid NOT NULL REFERENCES units,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz
);
CREATE UNIQUE INDEX cell_memberships_open ON cell_memberships (person_id) WHERE ended_at IS NULL;
CREATE TABLE visitors (
  id uuid PRIMARY KEY,
  unit_id uuid NOT NULL REFERENCES units,
  name text NOT NULL,
  phone text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Access ---------------------------------------------------------------------
CREATE TABLE leadership_terms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id uuid NOT NULL REFERENCES units,
  role text NOT NULL CHECK (role IN ('leader','assistant')),
  name text NOT NULL,
  phone text NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz
);
CREATE UNIQUE INDEX one_leader ON leadership_terms (unit_id) WHERE role = 'leader' AND ended_at IS NULL;
CREATE INDEX terms_phone ON leadership_terms (phone) WHERE ended_at IS NULL;
CREATE TABLE unit_accounts (
  unit_id uuid PRIMARY KEY REFERENCES units,
  username text NOT NULL UNIQUE CHECK (username = lower(username)),
  password_hash text NOT NULL,
  must_change boolean NOT NULL DEFAULT true,
  first_issued_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  permissions text[] NOT NULL DEFAULT '{}'
);
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  phone text NOT NULL UNIQUE,
  role_id uuid NOT NULL REFERENCES roles,
  password_hash text NOT NULL,
  must_change boolean NOT NULL DEFAULT true,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id uuid REFERENCES users,
  term_id uuid REFERENCES leadership_terms,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  CHECK ((user_id IS NULL) <> (term_id IS NULL))
);
CREATE TABLE login_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users,
  unit_id uuid REFERENCES units,
  term_id uuid REFERENCES leadership_terms,
  code_hash text,
  sends int NOT NULL DEFAULT 0,
  attempts int NOT NULL DEFAULT 0,
  code_expires_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '15 minutes',
  used_at timestamptz
);
CREATE TABLE rate_hits (key text NOT NULL, at timestamptz NOT NULL DEFAULT now());
CREATE INDEX rate_hits_key ON rate_hits (key, at);

-- Calendar -------------------------------------------------------------------
CREATE TABLE weeks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  starts_on date NOT NULL UNIQUE,
  ends_on date NOT NULL,
  published_at timestamptz,
  CHECK (ends_on >= starts_on)
);
CREATE TABLE week_meetings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  week_id uuid NOT NULL REFERENCES weeks ON DELETE CASCADE,
  level_id uuid NOT NULL REFERENCES levels,
  enabled boolean NOT NULL DEFAULT true,
  reminders timestamptz[] NOT NULL DEFAULT '{}',
  due_at timestamptz NOT NULL,
  UNIQUE (week_id, level_id)
);
CREATE TABLE service_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  weekday int NOT NULL CHECK (weekday BETWEEN 0 AND 6), -- 0 Sunday
  start_time text NOT NULL,
  reminder_times text[] NOT NULL,
  due_time text NOT NULL,
  in_new_weeks boolean NOT NULL DEFAULT true
);
CREATE TABLE services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  week_id uuid NOT NULL REFERENCES weeks ON DELETE CASCADE,
  type_id uuid NOT NULL REFERENCES service_types,
  name text NOT NULL,
  starts_at timestamptz NOT NULL,
  venue text NOT NULL DEFAULT '',
  mode text NOT NULL DEFAULT 'onsite' CHECK (mode IN ('onsite','online','both')),
  reminders timestamptz[] NOT NULL DEFAULT '{}',
  due_at timestamptz NOT NULL,
  online_total int CHECK (online_total >= 0),
  online_by text,
  cancelled_at timestamptz
);
CREATE TABLE service_units ( -- who is expected; the church itself means a joint service
  service_id uuid NOT NULL REFERENCES services ON DELETE CASCADE,
  unit_id uuid NOT NULL REFERENCES units,
  PRIMARY KEY (service_id, unit_id)
);

-- Reporting ------------------------------------------------------------------
CREATE TABLE obligations ( -- one thing one unit must submit
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id uuid NOT NULL REFERENCES units,
  service_id uuid REFERENCES services,
  meeting_id uuid REFERENCES week_meetings,
  due_at timestamptz NOT NULL,
  first_reminder_at timestamptz NOT NULL,
  path uuid[] NOT NULL,                 -- the units above on the day, so history survives moves
  leader_name text,
  leader_phone text,
  status text NOT NULL DEFAULT 'expected' CHECK (status IN
    ('expected','submitted','review_no_meeting','review_late','review_outage','excused','missed','cancelled')),
  late boolean NOT NULL DEFAULT false,
  closed_at timestamptz,                -- when the deadline was processed
  reopened_until timestamptz,
  review_note text, reviewed_by text, reviewed_at timestamptz,
  version int NOT NULL DEFAULT 0,
  submitted_by text, finished_at timestamptz, received_at timestamptz,
  no_meeting_reason text,
  offering_pesewas int CHECK (offering_pesewas >= 0),
  recipient_id uuid REFERENCES users,
  offering_status text CHECK (offering_status IN ('pending','confirmed','disputed')),
  offering_note text,
  photo_expected boolean NOT NULL DEFAULT false,
  photo_key text,
  UNIQUE (unit_id, service_id), UNIQUE (unit_id, meeting_id),
  CHECK ((service_id IS NULL) <> (meeting_id IS NULL))
);
CREATE INDEX obligations_path ON obligations USING gin (path);
CREATE INDEX obligations_open ON obligations (due_at) WHERE closed_at IS NULL;
CREATE TABLE receipts ( -- submission ids already applied, so a retry is a no-op
  submission_id uuid PRIMARY KEY,
  obligation_id uuid NOT NULL REFERENCES obligations,
  version int NOT NULL
);
CREATE TABLE attendance_marks (
  obligation_id uuid NOT NULL REFERENCES obligations ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES people,
  cell_id uuid NOT NULL REFERENCES units,
  mark text NOT NULL CHECK (mark IN ('present','absent','first_timer')),
  PRIMARY KEY (obligation_id, person_id)
);
CREATE INDEX marks_person ON attendance_marks (person_id);
CREATE TABLE visitor_marks (
  obligation_id uuid NOT NULL REFERENCES obligations ON DELETE CASCADE,
  visitor_id uuid NOT NULL REFERENCES visitors,
  PRIMARY KEY (obligation_id, visitor_id)
);

-- Fees -----------------------------------------------------------------------
CREATE TABLE fee_rates ( -- the newest row at or before the day wins
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  service_type_id uuid REFERENCES service_types,
  level_id uuid REFERENCES levels,
  pesewas int NOT NULL CHECK (pesewas >= 0),
  effective_from timestamptz NOT NULL DEFAULT now(),
  set_by text NOT NULL,
  CHECK (service_type_id IS NULL OR level_id IS NULL) -- both null: the default
);
CREATE TABLE payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id uuid NOT NULL REFERENCES units,
  pesewas int NOT NULL CHECK (pesewas > 0),
  phone text NOT NULL,
  channel text NOT NULL,
  external_ref text NOT NULL UNIQUE,
  status text NOT NULL CHECK (status IN ('needs_code','waiting','approved','declined')),
  provider_ref text,
  paid_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  checked_at timestamptz
);
CREATE TABLE ledger_entries ( -- balance = sum(pesewas); positive is owed
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  unit_id uuid NOT NULL REFERENCES units,
  obligation_id uuid REFERENCES obligations,
  payment_id uuid UNIQUE REFERENCES payments,
  kind text NOT NULL CHECK (kind IN ('charge','waiver','payment','reversal')),
  pesewas int NOT NULL,
  leader_name text,
  reason text NOT NULL,
  actor text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'charge') = (pesewas > 0))
);
CREATE UNIQUE INDEX one_charge ON ledger_entries (obligation_id) WHERE kind = 'charge';
CREATE UNIQUE INDEX one_relief ON ledger_entries (obligation_id) WHERE kind IN ('waiver','reversal');
CREATE INDEX ledger_unit ON ledger_entries (unit_id);
CREATE TRIGGER ledger_fixed BEFORE UPDATE OR DELETE ON ledger_entries FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- System ---------------------------------------------------------------------
CREATE TABLE notifications (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  unit_id uuid REFERENCES units,
  user_id uuid REFERENCES users,
  title text NOT NULL,
  body text NOT NULL,
  dedupe_key text NOT NULL UNIQUE,
  sms_phone text,
  sms_status text CHECK (sms_status IN ('queued','sent','failed')),
  sms_attempts int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz
);
CREATE INDEX notifications_sms ON notifications (id) WHERE sms_status = 'queued';
CREATE TABLE audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  actor text NOT NULL,
  action text NOT NULL,
  entity text NOT NULL,
  entity_id text,
  detail jsonb
);
CREATE TRIGGER audit_fixed BEFORE UPDATE OR DELETE ON audit_log FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TABLE heartbeats (at timestamptz PRIMARY KEY); -- each minute the app answered, to spot outages
CREATE TABLE settings (key text PRIMARY KEY, value jsonb NOT NULL);

-- Starting data. All of it is editable in the app. ----------------------------
INSERT INTO levels (name, rank, holds_members, has_meetings) VALUES
  ('Church',0,false,false),('PFCC',1,false,false),('Group',2,false,false),('Fellowship',3,false,true),('Cell',4,true,true);
INSERT INTO units (level_id, name) SELECT id, 'The Airport City Church' FROM levels WHERE rank = 0;
INSERT INTO designations (name, sort, is_default) VALUES
  ('Member',0,true),('PCF Leader',1,false),('Assistant PCF Leader',2,false),('Cell Leader',3,false),('Assistant Cell Leader',4,false),('BSCT',5,false);
INSERT INTO service_types (name, weekday, start_time, reminder_times, due_time) VALUES
  ('Sunday service',0,'09:00','{15:00,21:00}','23:59'),('Midweek service',3,'18:30','{21:00}','23:00');
INSERT INTO fee_rates (pesewas, effective_from, set_by) VALUES (10000, '2026-01-01', 'Starting rate');
INSERT INTO settings VALUES ('meetings', '{"reminders":[{"day":4,"time":"18:00"},{"day":6,"time":"10:00"},{"day":6,"time":"20:00"}],"due":{"day":6,"time":"23:59"}}');
INSERT INTO roles (name, permissions) VALUES
  ('Admin','{view.all,view.contacts,structure.manage,people.manage,weeks.manage,online.enter,reviews.decide,reports.reopen,settings.manage,accounts.manage,offering.receive}'),
  ('Pastor','{view.all,view.contacts,structure.manage,people.manage,weeks.manage,online.enter,reviews.decide,reports.reopen,settings.manage,accounts.manage,offering.receive,fees.waive}'),
  ('Staff','{view.all,view.contacts,structure.manage,people.manage,weeks.manage,online.enter,reviews.decide,reports.reopen,settings.manage,accounts.manage,offering.receive}'),
  ('External','{view.all}');
