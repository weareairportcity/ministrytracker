-- Office accounts sign in with a username, as units do. Their phone number is only for the code.
-- "Pastor Ama Mensah" is amamensah; if that is taken by anyone, amamensah2.
CREATE FUNCTION office_username(n text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE w text[]; base text; try text; i int := 1;
BEGIN
  w := string_to_array(trim(regexp_replace(regexp_replace(lower(n), '[''’]', '', 'g'), '[^a-z]+', ' ', 'g')), ' ');
  WHILE cardinality(w) > 1 AND w[1] = ANY('{pastor,ps,rev,reverend,bishop,apostle,prophet,evangelist,elder,deacon,deaconess,sis,sister,bro,brother,lady,mr,mrs,miss,ms,dr}') LOOP w := w[2:]; END LOOP;
  base := left(COALESCE(w[1], '') || CASE WHEN cardinality(w) > 1 THEN w[cardinality(w)] ELSE '' END, 24);
  IF length(base) < 3 THEN base := base || 'office'; END IF;
  try := base;
  WHILE EXISTS (SELECT 1 FROM users WHERE username = try) OR EXISTS (SELECT 1 FROM unit_accounts WHERE username = try) LOOP i := i + 1; try := base || i; END LOOP;
  RETURN try;
END $$;
ALTER TABLE users ADD COLUMN username text UNIQUE CHECK (username ~ '^[a-z][a-z0-9._-]{2,29}$');
DO $$ DECLARE r record; BEGIN
  FOR r IN SELECT id, name FROM users ORDER BY created_at, id LOOP UPDATE users SET username = office_username(r.name) WHERE id = r.id; END LOOP;
END $$;
ALTER TABLE users ALTER COLUMN username SET NOT NULL;
CREATE FUNCTION give_username() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.username := COALESCE(NEW.username, office_username(NEW.name)); RETURN NEW; END $$;
CREATE TRIGGER users_username BEFORE INSERT ON users FOR EACH ROW EXECUTE FUNCTION give_username();
