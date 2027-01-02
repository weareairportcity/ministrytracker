-- Some units don't have to report. They still can, but get no reminders and no fees, and never show as missing.
-- Set on a unit, it covers everything under it.
ALTER TABLE units ADD COLUMN reports_optional boolean NOT NULL DEFAULT false;
CREATE FUNCTION is_optional(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM units WHERE id = ANY(unit_path(u)) AND reports_optional) $$;
-- Kept with each report, so old ones keep the rule they had. 'skipped': optional, and not sent by the deadline.
ALTER TABLE obligations ADD COLUMN optional boolean NOT NULL DEFAULT false;
ALTER TABLE obligations DROP CONSTRAINT obligations_status_check;
ALTER TABLE obligations ADD CONSTRAINT obligations_status_check CHECK (status IN
  ('expected','submitted','review_no_meeting','review_late','review_outage','excused','missed','cancelled','skipped'));
-- On an optional report, someone who watched online is neither here nor absent.
ALTER TABLE attendance_marks DROP CONSTRAINT attendance_marks_mark_check;
ALTER TABLE attendance_marks ADD CONSTRAINT attendance_marks_mark_check CHECK (mark IN ('present','absent','first_timer','online'));
