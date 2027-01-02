-- A week nobody reported in can be deleted. One with reports or fees is archived: kept, but out of the way.
ALTER TABLE weeks ADD COLUMN archived_at timestamptz;
-- The draft after this week was deleted on purpose, so it isn't made again by itself.
ALTER TABLE weeks ADD COLUMN next_deleted boolean NOT NULL DEFAULT false;
-- An archived week gives its dates back.
ALTER TABLE weeks DROP CONSTRAINT weeks_starts_on_key;
CREATE UNIQUE INDEX weeks_starts_on ON weeks (starts_on) WHERE archived_at IS NULL;
