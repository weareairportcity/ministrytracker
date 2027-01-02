-- Offerings are handed to office staff: never to a pastor (who can waive fees) or to support.
UPDATE roles SET permissions = array_remove(permissions, 'offering.receive') WHERE permissions && ARRAY['fees.waive','support.view'];
ALTER TABLE roles ADD CONSTRAINT no_offerings_for_pastors_or_support CHECK (NOT ('offering.receive' = ANY(permissions) AND permissions && ARRAY['fees.waive','support.view']));
