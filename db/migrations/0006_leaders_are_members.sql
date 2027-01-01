-- Foundation school is asked for like the other details: empty until somebody says. Until now everyone
-- started as 'not_started' without being asked, so those answers are cleared.
ALTER TABLE people ALTER COLUMN foundation DROP NOT NULL, ALTER COLUMN foundation DROP DEFAULT;
UPDATE people SET foundation = NULL WHERE foundation = 'not_started';

-- A cell's leader is one of its members. The term remembers which member it is.
ALTER TABLE leadership_terms ADD COLUMN person_id uuid REFERENCES people;
CREATE INDEX terms_person ON leadership_terms (person_id) WHERE ended_at IS NULL;
DO $$ DECLARE t record; p uuid; BEGIN
  FOR t IN SELECT lt.id, lt.unit_id, lt.name, lt.phone FROM leadership_terms lt JOIN units u ON u.id = lt.unit_id JOIN levels l ON l.id = u.level_id
           WHERE l.holds_members AND u.archived_at IS NULL AND lt.role = 'leader' AND lt.ended_at IS NULL ORDER BY lt.started_at LOOP
    SELECT id INTO p FROM people WHERE archived_at IS NULL AND phone = t.phone AND name_key(name) = name_key(t.name) ORDER BY unit_id = t.unit_id DESC LIMIT 1;
    IF p IS NULL THEN
      INSERT INTO people (unit_id, name, phone, designation_id, created_by) VALUES (t.unit_id, t.name, t.phone, (SELECT id FROM designations WHERE is_default LIMIT 1), 'Docket') RETURNING id INTO p;
      INSERT INTO cell_memberships (person_id, unit_id) VALUES (p, t.unit_id);
    END IF;
    UPDATE leadership_terms SET person_id = p WHERE id = t.id;
  END LOOP;
END $$;
