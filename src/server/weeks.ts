import { Oops, type Q, type Row } from "./db";
import { syncObligations } from "./reports";

const DAY = 86_400_000;
/** A date (YYYY-MM-DD) and HH:MM in Ghana, which is UTC all year. 23:59 means to the end of that minute. */
export const at = (date: string, time: string) => new Date(`${date}T${time}:${time === "23:59" ? "59" : "00"}Z`);
const plus = (date: string, days: number) => new Date(Date.parse(`${date}T00:00Z`) + days * DAY).toISOString().slice(0, 10);
/** The date of a weekday (0 Sunday) inside a week starting on `start`. */
const on = (start: string, weekday: number) => plus(start, (weekday - new Date(`${start}T00:00Z`).getUTCDay() + 7) % 7);

export async function createWeek(q: Q, name: string, startsOn: string, copyFrom?: string) {
  const [clash] = await q("SELECT name FROM weeks WHERE starts_on <= $1::date + 6 AND ends_on >= $1::date", [startsOn]);
  if (clash) throw new Oops(409, `Those dates overlap with ${clash.name}.`);
  const [w] = await q("INSERT INTO weeks (name, starts_on, ends_on) VALUES ($1,$2,$2::date + 6) RETURNING id", [name, startsOn]);
  const [old] = copyFrom ? await q("SELECT starts_on FROM weeks WHERE id = $1", [copyFrom]) : [];
  if (old) {
    const shift = `make_interval(days => ${(Date.parse(startsOn) - Date.parse(old.starts_on)) / DAY})`;
    await q(`INSERT INTO week_meetings (week_id, level_id, enabled, reminders, due_at) SELECT $1, level_id, enabled, ARRAY(SELECT r + ${shift} FROM unnest(reminders) r), due_at + ${shift} FROM week_meetings WHERE week_id = $2`, [w.id, copyFrom]);
    for (const s of await q("SELECT id FROM services WHERE week_id = $1 AND cancelled_at IS NULL", [copyFrom])) {
      const [n] = await q(`INSERT INTO services (week_id, type_id, name, starts_at, venue, mode, reminders, due_at)
        SELECT $1, type_id, name, starts_at + ${shift}, venue, mode, ARRAY(SELECT r + ${shift} FROM unnest(reminders) r), due_at + ${shift} FROM services WHERE id = $2 RETURNING id`, [w.id, s.id]);
      await q("INSERT INTO service_units SELECT $1, unit_id FROM service_units WHERE service_id = $2", [n.id, s.id]);
    }
    return w.id as string;
  }
  const [{ value: m }] = await q("SELECT value FROM settings WHERE key = 'meetings'");
  await q("INSERT INTO week_meetings (week_id, level_id, reminders, due_at) SELECT $1, id, $2, $3 FROM levels WHERE has_meetings",
    [w.id, m.reminders.map((r: Row) => at(on(startsOn, r.day), r.time)), at(on(startsOn, m.due.day), m.due.time)]);
  for (const t of await q("SELECT * FROM service_types WHERE in_new_weeks")) {
    const d = on(startsOn, t.weekday);
    await saveService(q, null, { weekId: w.id, typeId: t.id, name: t.name, date: d, time: t.start_time, venue: "", mode: "onsite", reminders: t.reminder_times, due: t.due_time, unitIds: (await q("SELECT id FROM units WHERE parent_id IS NULL")).map((u) => u.id) });
  }
  return w.id as string;
}

export async function saveService(q: Q, id: string | null, s: Row) {
  if (!s.unitIds.length) throw new Oops(400, "Choose who is expected at this service.");
  const [w] = await q("SELECT starts_on, ends_on FROM weeks WHERE id = $1", [s.weekId]);
  if (!w || s.date < w.starts_on || s.date > w.ends_on) throw new Oops(400, "The date must be inside this week.");
  const starts = at(s.date, s.time), due = at(s.date, s.due);
  if (due <= starts) throw new Oops(400, "The deadline must be after the service starts.");
  const v = [s.typeId, s.name.trim(), starts, s.venue.trim(), s.mode, s.reminders.map((r: string) => at(s.date, r)), due];
  if (id) {
    const [old] = await q("SELECT due_at FROM services WHERE id = $1 AND week_id = $2 AND cancelled_at IS NULL", [id, s.weekId]);
    if (!old) throw new Oops(409, "This service was cancelled.");
    if (old.due_at < new Date()) throw new Oops(409, "This service's deadline has passed, so it can't be changed.");
    await q("UPDATE services SET type_id=$2, name=$3, starts_at=$4, venue=$5, mode=$6, reminders=$7, due_at=$8 WHERE id=$1", [id, ...v]);
    await q("DELETE FROM service_units WHERE service_id = $1", [id]);
  } else {
    [{ id }] = (await q("INSERT INTO services (week_id, type_id, name, starts_at, venue, mode, reminders, due_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id", [s.weekId, ...v])) as { id: string }[];
  }
  await q("INSERT INTO service_units SELECT $1, unnest($2::uuid[])", [id, s.unitIds]);
  await syncObligations(q);
  return id as string;
}

/** Cells left out of a day's services, or expected at two of the same kind. */
export async function weekWarnings(q: Q, weekId: string) {
  return q(
    `SELECT s.type_name || ', ' || to_char(s.d, 'Dy DD Mon') AS "on", CASE WHEN count(e.id) = 0 THEN 'none' ELSE 'twice' END kind, u.name
     FROM (SELECT DISTINCT s.type_id, t.name type_name, s.starts_at::date d FROM services s JOIN service_types t ON t.id = s.type_id WHERE s.week_id = $1 AND s.cancelled_at IS NULL AND s.mode <> 'online') s
     CROSS JOIN units u JOIN levels l ON l.id = u.level_id AND l.holds_members
     LEFT JOIN services e ON e.week_id = $1 AND e.cancelled_at IS NULL AND e.mode <> 'online' AND e.type_id = s.type_id AND e.starts_at::date = s.d
       AND EXISTS (SELECT 1 FROM service_units su WHERE su.service_id = e.id AND su.unit_id = ANY(unit_path(u.id)))
     WHERE u.archived_at IS NULL AND NOT is_optional(u.id) GROUP BY 1, s.d, u.id, u.name HAVING count(e.id) <> 1 ORDER BY s.d, u.name`, [weekId]);
}

/** Three days before the last week ends, drafts the next one so nobody starts from nothing. */
export async function draftNextWeek(q: Q) {
  const [last] = await q("SELECT * FROM weeks ORDER BY starts_on DESC LIMIT 1");
  if (!last?.published_at || Date.now() < Date.parse(last.ends_on) - 3 * DAY) return null;
  const name = /\d+$/.test(last.name) ? last.name.replace(/\d+$/, (n: string) => String(Number(n) + 1)) : `${last.name} 2`;
  // Skips ahead if nobody opened a week for a while.
  let start = plus(last.ends_on, 1);
  while (Date.parse(start) + 7 * DAY < Date.now()) start = plus(start, 7);
  return createWeek(q, name, start, last.id);
}
