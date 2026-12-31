-- Where a notice leads, as an address inside the app such as "report/<id>". Reminder texts carry it too.
ALTER TABLE notifications ADD COLUMN link text;
