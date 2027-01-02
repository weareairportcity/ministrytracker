import { sameName } from "@/shared/rules";
import { Oops, type Q, type Row } from "./db";
import { syncObligations } from "./reports";

const DAY = 86_400_000;
/** A date (YYYY-MM-DD) and HH:MM in Ghana, which is UTC all year. 23:59 means to the end of that minute. */
export const at = (date: string, time: string) => new Date(`${date}T${time}:${time === "23:59" ? "59" : "00"}Z`);
const plus = (date: string, days: number) => new Date(Date.parse(`${date}T00:00Z`) + days * DAY).toISOString().slice(0, 10);
/** The date of a weekday (0 Sunday) inside a week starting on `start`. */
const on = (start: string, weekday: number) => plus(start, (weekday - new Date(`${start}T00:00Z`).getUTCDay() + 7) % 7);

export async function createWeek(q: Q, name: string, startsOn: string, copyFrom?: string, fines = true) {
  const [clash] = await q("SELECT name FROM weeks WHERE starts_on <= $1::date + 6 AND ends_on >= $1::date AND archived_at IS NULL", [startsOn]);
  if (clash) throw new Oops(409, `Those dates overlap with ${clash.name}.`);
  const [w] = await q("INSERT INTO weeks (name, starts_on, ends_on, fines) VALUES ($1,$2,$2::date + 6,$3) RETURNING id", [name, startsOn, fines]);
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

/** The week, locked until this change is saved. An archived one can't be changed. */
export async function openWeek(q: Q, id: string) {
  const [w] = await q("SELECT * FROM weeks WHERE id = $1 FOR UPDATE", [id]);
  if (!w) throw new Oops(404, "This week no longer exists.");
  if (w.archived_at) throw new Oops(409, "This week is archived. Bring it back first.");
  return w;
}

export async function publishWeek(q: Q, id: string) {
  const names = (await q("SELECT name FROM services WHERE week_id = $1 AND cancelled_at IS NULL ORDER BY starts_at", [id])).map((s) => s.name as string);
  const twice = names.find((n, i) => names.slice(0, i).some((m) => sameName(m, n)));
  if (twice) throw new Oops(409, `Two services are called ${twice}. Give each one its own name first.`);
  await q("UPDATE weeks SET published_at = COALESCE(published_at, now()) WHERE id = $1", [id]);
}

/** What must be kept: anything sent, decided, charged or entered in this week. */
const KEEP = `SELECT EXISTS (SELECT 1 FROM services WHERE week_id = $1 AND online_total IS NOT NULL) OR EXISTS (
  SELECT 1 FROM obligations o LEFT JOIN services s ON s.id = o.service_id LEFT JOIN week_meetings m ON m.id = o.meeting_id WHERE COALESCE(s.week_id, m.week_id) = $1
    AND (o.version > 0 OR o.status NOT IN ('expected','missed','cancelled','skipped') OR EXISTS (SELECT 1 FROM receipts r WHERE r.obligation_id = o.id) OR EXISTS (SELECT 1 FROM ledger_entries l WHERE l.obligation_id = o.id))) keep`;
export const mustKeep = async (q: Q, id: string) => (await q(KEEP, [id]))[0].keep as boolean;

export async function deleteWeek(q: Q, id: string) {
  const w = await openWeek(q, id);
  // Locked first: a report being sent at this moment either lands before the check, or finds nothing to send to.
  const obs = (await q("SELECT o.id FROM obligations o LEFT JOIN services s ON s.id = o.service_id LEFT JOIN week_meetings m ON m.id = o.meeting_id WHERE COALESCE(s.week_id, m.week_id) = $1 ORDER BY o.id FOR UPDATE OF o", [id])).map((o) => o.id as string);
  if (await mustKeep(q, id)) throw new Oops(409, "This week has reports or fees, so it can't be deleted. Archive it instead.");
  await q("DELETE FROM notifications WHERE split_part(dedupe_key, ':', 2) = ANY($1)", [[id, ...obs]]);
  await q("DELETE FROM obligations WHERE id = ANY($1::uuid[])", [obs]);
  await q("DELETE FROM weeks WHERE id = $1", [id]);
  await q("UPDATE weeks SET next_deleted = true WHERE id = (SELECT id FROM weeks WHERE starts_on < $1 AND archived_at IS NULL ORDER BY starts_on DESC LIMIT 1)", [w.starts_on]);
  return w.name as string;
}

/** Keeps what was sent and charged, and withdraws what is still open. */
export async function archiveWeek(q: Q, id: string) {
  const w = await openWeek(q, id);
  await q("UPDATE weeks SET archived_at = now() WHERE id = $1", [id]);
  await syncObligations(q);
  return w.name as string;
}
export async function restoreWeek(q: Q, id: string) {
  const [w] = await q("SELECT * FROM weeks WHERE id = $1 AND archived_at IS NOT NULL FOR UPDATE", [id]);
  if (!w) throw new Oops(409, "This week is not archived.");
  const [clash] = await q("SELECT name FROM weeks WHERE starts_on <= $2 AND ends_on >= $1 AND archived_at IS NULL", [w.starts_on, w.ends_on]);
  if (clash) throw new Oops(409, `${clash.name} now has these dates, so this one can't come back.`);
  await q("UPDATE weeks SET archived_at = NULL WHERE id = $1", [id]);
  await syncObligations(q);
  return w.name as string;
}

export async function saveService(q: Q, id: string | null, s: Row) {
  if (!s.unitIds.length) throw new Oops(400, "Choose who is expected at this service.");
  const w = await openWeek(q, s.weekId);
  if ( s.date < w.starts_on || s.date > w.ends_on) throw new Oops(400, "The date must be inside this week.");
  const starts = at(s.date, s.time), due = at(s.date, s.due);
  if (due <= starts) throw new Oops(400, "The deadline must be after the service starts.");
  // The week is locked above, so two people can't add the same name at once.
  const same = (await q("SELECT name FROM services WHERE week_id = $1 AND cancelled_at IS NULL AND id IS DISTINCT FROM $2", [s.weekId, id])).find((x) => sameName(x.name, s.name));
  if (same) throw new Oops(409, `This week already has a service called ${same.name}. Give this one another name.`);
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
  const [last] = await q("SELECT * FROM weeks ORDER BY starts_on DESC, archived_at DESC NULLS FIRST LIMIT 1");
  if (!last?.published_at || last.next_deleted || Date.now() < Date.parse(last.ends_on) - 3 * DAY) return null;
  const name = /\d+$/.test(last.name) ? last.name.replace(/\d+$/, (n: string) => String(Number(n) + 1)) : `${last.name} 2`;
  // Skips ahead if nobody opened a week for a while.
  let start = plus(last.ends_on, 1);
  while (Date.parse(start) + 7 * DAY < Date.now()) start = plus(start, 7);
  return createWeek(q, name, start, last.id);
}
