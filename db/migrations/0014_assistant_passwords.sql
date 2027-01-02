-- Each assistant has a password of their own, used with the unit's username. Without one yet, they still use the unit's.
ALTER TABLE leadership_terms ADD COLUMN password_hash text CHECK (password_hash IS NULL OR role = 'assistant'), ADD COLUMN must_change boolean NOT NULL DEFAULT true;
-- Who the password opened: a code can go to nobody else. Null for a sign-in begun before this existed.
ALTER TABLE login_challenges ADD COLUMN people uuid[];
