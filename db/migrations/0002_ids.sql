-- Church IDs: short, permanent, never reused. They say what something is, not where it sits,
-- so moving a cell or a member never changes one. Church, kind, number, year given: TACCCELL00122027.
-- The number carries on from year to year and grows past four digits, so it can't run out.
INSERT INTO settings VALUES ('church', '{"abbr":"TACC"}');
CREATE FUNCTION church_id(kind text, n bigint) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT (SELECT value->>'abbr' FROM settings WHERE key = 'church') || kind || lpad(n::text, greatest(4, length(n::text)), '0') || to_char(now() AT TIME ZONE 'Africa/Accra', 'YYYY') $$;

-- Units: the kind is the level's prefix ----------------------------------------
ALTER TABLE levels ADD COLUMN prefix text UNIQUE CHECK (prefix ~ '^[A-Z]+$'), ADD COLUMN last_no int NOT NULL DEFAULT 0;
-- A new level takes its prefix from its name: letters only, because IDs have no dashes and a digit
-- would run into the number. P belongs to people.
CREATE FUNCTION free_prefix(name text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE base text := left(regexp_replace(upper(name), '[^A-Z]', '', 'g'), 4); n int := 1; p text;
BEGIN
  IF base IN ('', 'P') THEN base := 'UNIT'; END IF;
  p := base;
  WHILE EXISTS (SELECT 1 FROM levels WHERE prefix = p) LOOP n := n + 1; p := base || chr(64 + n); END LOOP;
  RETURN p;
END $$;
CREATE FUNCTION level_prefix() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.prefix := COALESCE(NEW.prefix, free_prefix(NEW.name)); RETURN NEW; END $$;
CREATE TRIGGER level_prefix BEFORE INSERT ON levels FOR EACH ROW EXECUTE FUNCTION level_prefix();
UPDATE levels SET prefix = CASE name WHEN 'Church' THEN 'CH' WHEN 'Group' THEN 'GRP' ELSE 'FEL' END WHERE name IN ('Church', 'Group', 'Fellowship');
DO $$ DECLARE l record; BEGIN
  FOR l IN SELECT id, name FROM levels WHERE prefix IS NULL ORDER BY rank LOOP UPDATE levels SET prefix = free_prefix(l.name) WHERE id = l.id; END LOOP;
END $$;
ALTER TABLE levels ALTER COLUMN prefix SET NOT NULL;

CREATE FUNCTION keep_code() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN IF NEW.code IS DISTINCT FROM OLD.code THEN RAISE EXCEPTION 'an ID never changes'; END IF; RETURN NEW; END $$;

ALTER TABLE units ADD COLUMN code text UNIQUE;
CREATE FUNCTION unit_code() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE levels SET last_no = last_no + 1 WHERE id = NEW.level_id RETURNING church_id(prefix, last_no) INTO NEW.code;
  RETURN NEW;
END $$;
DO $$ DECLARE u record; BEGIN
  FOR u IN SELECT id, level_id FROM units ORDER BY created_at, sort, name LOOP
    WITH l AS (UPDATE levels SET last_no = last_no + 1 WHERE id = u.level_id RETURNING church_id(prefix, last_no) code)
    UPDATE units SET code = l.code FROM l WHERE units.id = u.id;
  END LOOP;
END $$;
ALTER TABLE units ALTER COLUMN code SET NOT NULL;
CREATE TRIGGER unit_code BEFORE INSERT ON units FOR EACH ROW EXECUTE FUNCTION unit_code();
CREATE TRIGGER unit_code_fixed BEFORE UPDATE ON units FOR EACH ROW EXECUTE FUNCTION keep_code();

-- People: the kind is P, e.g. TACCP02142027 ------------------------------------
-- One human has one ID, whether they are a visitor, a member, a leader or staff. The same name with
-- the same number is taken to be the same person; earlier names and numbers stay known.
CREATE SEQUENCE person_no;
CREATE TABLE person_keys (phone text NOT NULL, name text NOT NULL, code text NOT NULL, PRIMARY KEY (phone, name));
CREATE FUNCTION name_key(n text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT lower(regexp_replace(btrim(n), '\s+', ' ', 'g')) $$;
CREATE FUNCTION new_person_code() RETURNS text LANGUAGE sql VOLATILE AS $$ SELECT church_id('P', nextval('person_no')) $$;
CREATE FUNCTION person_code() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  SELECT code INTO NEW.code FROM person_keys WHERE phone = NEW.phone AND name = name_key(NEW.name);
  IF NEW.code IS NULL THEN
    -- Two phones adding the same person at once: the second waits here, then takes the first one's ID.
    INSERT INTO person_keys VALUES (NEW.phone, name_key(NEW.name), new_person_code()) ON CONFLICT DO NOTHING RETURNING code INTO NEW.code;
    IF NEW.code IS NULL THEN SELECT code INTO NEW.code FROM person_keys WHERE phone = NEW.phone AND name = name_key(NEW.name); END IF;
  END IF;
  -- Two members on the list at the same time are two people, even with one name and one phone.
  IF TG_TABLE_NAME = 'people' AND EXISTS (SELECT 1 FROM people WHERE code = NEW.code AND archived_at IS NULL AND id <> NEW.id) THEN NEW.code := new_person_code(); END IF;
  RETURN NEW;
END $$;
CREATE FUNCTION person_renamed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN INSERT INTO person_keys VALUES (NEW.phone, name_key(NEW.name), NEW.code) ON CONFLICT DO NOTHING; RETURN NULL; END $$;

ALTER TABLE people ADD COLUMN code text;
ALTER TABLE visitors ADD COLUMN code text;
ALTER TABLE leadership_terms ADD COLUMN code text;
ALTER TABLE users ADD COLUMN code text;
DO $$ DECLARE r record; c text; BEGIN
  FOR r IN SELECT 'people' t, id, name, phone, created_at at FROM people UNION ALL SELECT 'visitors', id, name, phone, created_at FROM visitors
    UNION ALL SELECT 'leadership_terms', id, name, phone, started_at FROM leadership_terms UNION ALL SELECT 'users', id, name, phone, created_at FROM users ORDER BY at, id LOOP
    INSERT INTO person_keys VALUES (r.phone, name_key(r.name), 'new') ON CONFLICT DO NOTHING;
    UPDATE person_keys SET code = new_person_code() WHERE phone = r.phone AND name = name_key(r.name) AND code = 'new';
    SELECT code INTO c FROM person_keys WHERE phone = r.phone AND name = name_key(r.name);
    IF r.t = 'people' AND EXISTS (SELECT 1 FROM people WHERE code = c) THEN c := new_person_code(); END IF;
    EXECUTE format('UPDATE %I SET code = $1 WHERE id = $2', r.t) USING c, r.id;
  END LOOP;
END $$;
CREATE UNIQUE INDEX people_code ON people (code) WHERE archived_at IS NULL;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['people','visitors','leadership_terms','users'] LOOP
    EXECUTE format('ALTER TABLE %I ALTER COLUMN code SET NOT NULL', t);
    EXECUTE format('CREATE TRIGGER person_code BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION person_code()', t);
    EXECUTE format('CREATE TRIGGER person_code_fixed BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION keep_code()', t);
    EXECUTE format('CREATE TRIGGER person_renamed AFTER UPDATE OF name, phone ON %I FOR EACH ROW EXECUTE FUNCTION person_renamed()', t);
  END LOOP;
END $$;
