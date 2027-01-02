-- A week can be run without fees: a missed report is still marked Missed, but nobody is charged.
ALTER TABLE weeks ADD COLUMN fines boolean NOT NULL DEFAULT true;
