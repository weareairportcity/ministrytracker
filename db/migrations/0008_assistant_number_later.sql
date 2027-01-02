-- An assistant can be added by name before their number is known. Until then they can't sign in and have
-- no church ID, because an ID is matched by name and number. A leader always needs a number.
ALTER TABLE leadership_terms ALTER COLUMN phone DROP NOT NULL, ALTER COLUMN code DROP NOT NULL,
  ADD CHECK (phone IS NOT NULL OR role = 'assistant'), ADD CHECK (code IS NOT NULL OR phone IS NULL);
DROP TRIGGER person_code ON leadership_terms;
CREATE TRIGGER person_code BEFORE INSERT ON leadership_terms FOR EACH ROW WHEN (NEW.phone IS NOT NULL) EXECUTE FUNCTION person_code();
