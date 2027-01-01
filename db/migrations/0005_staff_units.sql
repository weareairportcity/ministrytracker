-- The part of the church an office account looks after. NULL is the whole church; an empty list is not allowed, so it can never mean "everything" by mistake.
ALTER TABLE users ADD COLUMN unit_ids uuid[] CHECK (cardinality(unit_ids) > 0);
