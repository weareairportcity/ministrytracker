import { cedis, day, firstName, opensAt, when } from "@/shared/rules";
import { audit, Oops, type Q, type Row } from "./db";
import type { Ctx } from "./auth";

/** What an obligation is about, in one shape for services and meetings. */
export const OB = `
  SELECT o.*, u.name unit_name, l.name level_name, s.name service_name, s.venue, s.mode, s.starts_at, s.type_id,
    COALESCE(s.name, l.name || ' meeting') title, COALESCE(s.starts_at, o.due_at) happens_at,
    COALESCE(s.week_id, m.week_id) week_id, r.name recipient_name,
    COALESCE((SELECT w.fines FROM weeks w WHERE w.id = COALESCE(s.week_id, m.week_id)), true) fines,
    COALESCE((SELECT sum(pesewas) FROM ledger_entries e WHERE e.obligation_id = o.id), 0)::int owed
  FROM obligations o JOIN units u ON u.id = o.unit_id JOIN levels l ON l.id = u.level_id
  LEFT JOIN services s ON s.id = o.service_id LEFT JOIN week_meetings m ON m.id = o.meeting_id LEFT JOIN users r ON r.id = o.recipient_id`;

export async function notify(q: Q, n: { unitId?: string; userId?: string; title: string; body: string; key: string; link?: string }) {
  await q(`INSERT INTO notifications (unit_id, user_id, title, body, dedupe_key, link) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (dedupe_key) DO NOTHING`,
    [n.unitId ?? null, n.userId ?? null, n.title, n.body, n.key, n.link ?? null]);
}

/**
 * Makes what each unit owes match the published weeks: adds what's missing,
 * moves deadlines, withdraws what no longer applies. Only touches open
 * deadlines, so running it again changes nothing.
 */
export async function syncObligations(q: Q) {
  const wanted = `
    WITH wanted AS (
      SELECT u.id unit_id, s.id service_id, NULL::uuid meeting_id, s.due_at, s.reminders, w.published_at
      FROM weeks w JOIN services s ON s.week_id = w.id AND s.cancelled_at IS NULL AND s.mode <> 'online'
      JOIN units u ON u.archived_at IS NULL JOIN levels l ON l.id = u.level_id AND l.holds_members
      WHERE w.published_at IS NOT NULL AND w.archived_at IS NULL AND s.due_at > now()
        AND EXISTS (SELECT 1 FROM service_units su WHERE su.service_id = s.id AND su.unit_id = ANY(unit_path(u.id)))
      UNION ALL
      SELECT u.id, NULL, m.id, m.due_at, m.reminders, w.published_at
      FROM weeks w JOIN week_meetings m ON m.week_id = w.id AND m.enabled
      JOIN units u ON u.archived_at IS NULL AND u.level_id = m.level_id
      WHERE w.published_at IS NOT NULL AND w.archived_at IS NULL AND m.due_at > now()
    )`;
  await q(`${wanted}
    INSERT INTO obligations (unit_id, service_id, meeting_id, due_at, first_reminder_at, path, optional)
    SELECT unit_id, service_id, meeting_id, due_at, COALESCE((SELECT min(r) FROM unnest(reminders) r WHERE r > published_at), published_at), unit_path(unit_id), is_optional(unit_id) FROM wanted
    ON CONFLICT DO NOTHING`);
  await q(`${wanted}
    UPDATE obligations o SET due_at = w.due_at, path = unit_path(o.unit_id),
      first_reminder_at = COALESCE((SELECT min(r) FROM unnest(w.reminders) r WHERE r > w.published_at), w.published_at),
      status = CASE WHEN o.status = 'cancelled' THEN 'expected' ELSE o.status END
    FROM wanted w WHERE o.closed_at IS NULL AND o.unit_id = w.unit_id AND (o.service_id = w.service_id OR o.meeting_id = w.meeting_id)
      AND (o.due_at <> w.due_at OR o.status = 'cancelled' OR o.path <> unit_path(o.unit_id))`);
  await q(`${wanted}
    UPDATE obligations o SET status = 'cancelled' WHERE o.closed_at IS NULL AND o.status IN ('expected','review_no_meeting') AND o.due_at > now()
      AND NOT EXISTS (SELECT 1 FROM wanted w WHERE w.unit_id = o.unit_id AND (w.service_id = o.service_id OR w.meeting_id = o.meeting_id))`);
  // Becoming optional covers every open report. Becoming required waits for one not sent yet whose reminders are still to come, so nobody is charged by surprise.
  await q(`UPDATE obligations SET optional = true, status = CASE WHEN status = 'review_no_meeting' THEN 'excused' ELSE status END WHERE closed_at IS NULL AND NOT optional AND is_optional(unit_id)`);
  await q("UPDATE obligations SET optional = false WHERE closed_at IS NULL AND optional AND version = 0 AND first_reminder_at > now() AND NOT is_optional(unit_id)");
}

/** Says whether a unit, and everything under it, has to report. */
export async function setOptional(q: Q, ctx: Ctx, unitId: string, optional: boolean) {
  const [u] = await q("SELECT name, parent_id, reports_optional FROM units WHERE id = $1 AND archived_at IS NULL FOR UPDATE", [unitId]);
  if (!u) throw new Oops(404, "This unit no longer exists.");
  if (!u.parent_id) throw new Oops(400, "Choose a unit inside the church.");
  if (u.reports_optional === optional) return;
  await q("UPDATE units SET reports_optional = $2 WHERE id = $1", [unitId, optional]);
  await syncObligations(q);
  const now = Date.now();
  // Only those it changes something for: not one still covered by a unit above it, or by its own setting.
  for (const t of await q("SELECT u.id FROM unit_tree($1) t(id) JOIN units u ON u.id = t.id JOIN levels l ON l.id = u.level_id WHERE u.archived_at IS NULL AND (l.holds_members OR l.has_meetings) AND is_optional(u.id) = $2", [unitId, optional]))
    await notify(q, { unitId: t.id, key: `optional:${t.id}:${now}`, title: optional ? "Your reports are now optional" : "Your reports are needed again", body: optional ? "Send one if you want to. There is no fee if you don't." : "This starts with your next report." });
  await audit(q, ctx.actor, optional ? "unit.optional" : "unit.required", "unit", unitId, { name: u.name });
}

/** "Empowered Cell 2, cell meeting" */
export async function place(q: Q, obligationId: string) { const [o] = await q(`${OB} WHERE o.id = $1`, [obligationId]); return `${o.unit_name}, ${o.title}`; }

/** Charges the unit once for a missed submission, at the rate in force when it was due. */
async function charge(q: Q, id: string, actor: string) {
  const [o] = await q(`${OB} WHERE o.id = $1`, [id]);
  if (o.optional || !o.fines) return false;
  const [login] = await q("SELECT first_issued_at FROM unit_accounts WHERE unit_id = $1", [o.unit_id]);
  // Nobody could have submitted before the login existed.
  if (!login || login.first_issued_at > o.first_reminder_at) return false;
  const [rate] = await q(
    `SELECT pesewas FROM fee_rates WHERE effective_from <= $1 AND ((service_type_id IS NULL AND level_id IS NULL) OR service_type_id = $2 OR ($3 AND level_id = (SELECT level_id FROM units WHERE id = $4)))
     ORDER BY (service_type_id IS NULL AND level_id IS NULL), effective_from DESC, id DESC LIMIT 1`, [o.due_at, o.type_id, o.meeting_id !== null, o.unit_id]);
  if (!rate?.pesewas) return false;
  const [row] = await q(
    `INSERT INTO ledger_entries (unit_id, obligation_id, kind, pesewas, leader_name, reason, actor) VALUES ($1,$2,'charge',$3,$4,$5,$6)
     ON CONFLICT (obligation_id) WHERE kind = 'charge' DO NOTHING RETURNING id`,
    [o.unit_id, id, rate.pesewas, o.leader_name, `${o.title} not submitted, ${day(o.happens_at)}`, actor]);
  if (row) await notify(q, { unitId: o.unit_id, key: `fee:${id}`, link: `report/${id}`, title: `${cedis(rate.pesewas)} fee added`, body: `${o.title} was not sent by ${when(o.due_at)}.` });
  return Boolean(row);
}

/** Takes back a charge that should not have been made. Not a waiver: that is the Pastor's alone. */
async function reverse(q: Q, id: string, reason: string, actor: string) {
  await q(`INSERT INTO ledger_entries (unit_id, obligation_id, kind, pesewas, leader_name, reason, actor)
    SELECT unit_id, obligation_id, 'reversal', -pesewas, leader_name, $2, $3 FROM ledger_entries WHERE obligation_id = $1 AND kind = 'charge'
    ON CONFLICT (obligation_id) WHERE kind IN ('waiver','reversal') DO NOTHING`, [id, reason, actor]);
}

/** Closes every deadline that has passed. Safe to run at any time, any number of times. */
export async function closeDue(q: Q) {
  const due = await q("SELECT id, status, due_at, unit_id, optional FROM obligations WHERE closed_at IS NULL AND due_at <= now() ORDER BY due_at LIMIT 500 FOR UPDATE SKIP LOCKED");
  let missed = 0;
  for (const o of due) {
    await q(`UPDATE obligations SET closed_at = now(), (leader_name, leader_phone) = (SELECT name, phone FROM leadership_terms WHERE unit_id = $2 AND role = 'leader' AND ended_at IS NULL) WHERE id = $1`, [o.id, o.unit_id]);
    if (o.status !== "expected") continue;
    if (o.optional) { await q("UPDATE obligations SET status = 'skipped' WHERE id = $1", [o.id]); continue; }
    // If the app was down for over 10 minutes in the last two hours, a person decides, not the clock.
    const [{ gap }] = await q(
      `SELECT max(next - at) > interval '10 minutes' gap FROM (
         SELECT at, lead(at) OVER (ORDER BY at) next FROM (
           SELECT $1::timestamptz - interval '2 hours' AS at UNION ALL SELECT $1::timestamptz UNION ALL
           SELECT at FROM heartbeats WHERE at BETWEEN $1::timestamptz - interval '2 hours' AND $1::timestamptz) a) b`, [o.due_at]);
    if (gap) { await q("UPDATE obligations SET status = 'review_outage' WHERE id = $1", [o.id]); continue; }
    await q("UPDATE obligations SET status = 'missed' WHERE id = $1", [o.id]);
    await charge(q, o.id, "Deadline");
    missed++;
  }
  return { closed: due.length, missed };
}

export type Submission = {
  submissionId: string; replaces?: string[]; baseVersion: number; finishedAt: string; noMeetingReason?: string;
  marks: { personId: string; mark: "present" | "absent" | "first_timer" | "online" }[];
  newPeople: { id: string; name: string; phone: string; cellId: string }[];
  visitors: { id: string; name: string; phone: string }[];
  offeringPesewas?: number | null; recipientId?: string | null; hasPhoto?: boolean;
};

export async function submit(q: Q, ctx: Ctx, id: string, s: Submission) {
  const [o] = await q("SELECT o.*, now() now, (SELECT starts_at FROM services s WHERE s.id = o.service_id) starts_at FROM obligations o WHERE id = $1 FOR UPDATE", [id]);
  if (!o) throw new Oops(404, "This report no longer exists.");
  if (!ctx.units.some((u) => u.id === o.unit_id)) throw new Oops(403, "Only this unit's leader can send its report.");
  const [seen] = await q("SELECT version FROM receipts WHERE submission_id = $1", [s.submissionId]);
  if (seen) return { status: o.status, version: seen.version, late: o.late, photoNeeded: o.photo_expected && !o.photo_key };
  if (o.status === "cancelled") throw new Oops(410, "This was cancelled, so there is nothing to send.");

  if (o.starts_at && o.now < opensAt(o.starts_at)) throw new Oops(409, `Attendance opens ${when(opensAt(o.starts_at))}.`, { code: "early" });

  const finished = new Date(s.finishedAt);
  const inTime = o.now <= o.due_at && !o.closed_at;
  const reopened = o.reopened_until && o.now <= o.reopened_until;
  // Finished before the deadline but only arriving now. The phone's clock can be wrong, so a person decides.
  const lateSync = !inTime && !reopened && finished <= o.due_at && o.version === 0 && ["expected", "missed", "review_outage", "skipped"].includes(o.status);
  if (!inTime && !reopened && !lateSync) throw new Oops(409, o.version ? "The deadline has passed, so this change wasn't saved. The report sent earlier still stands." : o.optional ? "The deadline has passed. It was optional, so there is no fee." : "The deadline has passed. Ask an admin to reopen this report.", { code: "closed" });
  // Our own earlier copy may have arrived without the phone hearing back. Building on it is not a conflict.
  const [own] = s.replaces?.length ? await q("SELECT 1 FROM receipts WHERE obligation_id = $1 AND version = $2 AND submission_id = ANY($3::uuid[])", [id, o.version, s.replaces]) : [];
  if (o.version !== s.baseVersion && !own) throw new Oops(409, `${o.submitted_by} already sent a newer version of this report.`, { code: "conflict", version: o.version });

  const meeting = o.meeting_id !== null;
  if (s.noMeetingReason !== undefined) {
    if (!meeting) throw new Oops(400, "Services always need attendance.");
    if (reopened && !inTime) throw new Oops(400, "This was reopened for a report. “No meeting” can't be sent now.");
    if (s.noMeetingReason.trim().length < 5) throw new Oops(400, "Say why there was no meeting.");
  } else if (meeting) {
    if (s.offeringPesewas == null) throw new Oops(400, "Enter the offering. Put 0 if there was none.");
    if (s.offeringPesewas > 0) {
      const [r] = await q("SELECT 1 FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = $1 AND 'offering.receive' = ANY(r.permissions)", [s.recipientId ?? null]);
      if (!r) throw new Oops(400, "Choose who received the offering.");
    }
    if (!s.hasPhoto && !o.photo_key) throw new Oops(400, "Add a photo of the meeting.");
  }

  await q("DELETE FROM attendance_marks WHERE obligation_id = $1", [id]);
  await q("DELETE FROM visitor_marks WHERE obligation_id = $1", [id]);
  if (s.noMeetingReason === undefined) {
    const ids = [...s.newPeople.map((p) => p.cellId)];
    if (ids.length) {
      const [{ ok }] = await q("SELECT count(DISTINCT t.id) = $2 ok FROM unit_tree($1) t(id) JOIN units u ON u.id = t.id JOIN levels l ON l.id = u.level_id AND l.holds_members WHERE t.id = ANY($3::uuid[])", [o.unit_id, new Set(ids).size, ids]);
      if (!ok) throw new Oops(400, "Choose a cell for each new person.");
    }
    for (const p of s.newPeople) await addPerson(q, ctx.actor, { id: p.id, unitId: p.cellId, name: p.name, phone: p.phone });
    // Only people who belong (or belonged) below this unit can be marked by it.
    // Online is only for optional reports. Anywhere else watching online is absent, even if the rule changed while the report waited on a phone.
    const marks = new Map(s.marks.map((m) => [m.personId, m.mark === "online" && !o.optional ? "absent" : m.mark]));
    const rows = await q(
      `SELECT p.id, COALESCE(CASE WHEN p.unit_id IN (SELECT unit_tree($1)) THEN p.unit_id END, (SELECT unit_id FROM cell_memberships c WHERE c.person_id = p.id AND c.unit_id IN (SELECT unit_tree($1)) ORDER BY started_at DESC LIMIT 1)) cell
       FROM people p WHERE p.id = ANY($2::uuid[])`, [o.unit_id, [...marks.keys()]]);
    const good = rows.filter((r) => r.cell);
    if (good.length !== marks.size) throw new Oops(400, "Someone on this list isn't in your unit. Refresh and check the list.");
    await q("INSERT INTO attendance_marks (obligation_id, person_id, cell_id, mark) SELECT $1, * FROM unnest($2::uuid[], $3::uuid[], $4::text[])", [id, good.map((r) => r.id), good.map((r) => r.cell), good.map((r) => marks.get(r.id))]);
    for (const v of s.visitors) {
      await q("INSERT INTO visitors (id, unit_id, name, phone) VALUES ($1,$2,$3,$4) ON CONFLICT (id) DO NOTHING", [v.id, o.unit_id, v.name.trim(), v.phone]);
      await q("INSERT INTO visitor_marks SELECT $1, id FROM visitors WHERE id = $2 AND unit_id = $3 ON CONFLICT DO NOTHING", [id, v.id, o.unit_id]);
    }
  }

  const none = s.noMeetingReason !== undefined;
  // With no fee at stake there is nothing for the office to decide.
  const status = o.optional ? (none ? "excused" : "submitted") : lateSync ? "review_late" : none ? "review_no_meeting" : "submitted";
  const cash = !none && meeting && s.offeringPesewas! > 0;
  // A confirmed offering stays confirmed unless the money or the person changed.
  const same = o.offering_pesewas === s.offeringPesewas && o.recipient_id === (s.recipientId ?? null);
  await q(
    `UPDATE obligations SET status=$2, version=version+1, submitted_by=$3, finished_at=$4, received_at=now(), no_meeting_reason=$5, offering_pesewas=$6, recipient_id=$7, offering_status=$8,
       offering_note = CASE WHEN $9 THEN offering_note END, photo_expected=$10, late = late OR $11, review_note=NULL WHERE id=$1`,
    [id, status, ctx.name, finished, s.noMeetingReason?.trim() ?? null, none || !meeting ? null : s.offeringPesewas, cash ? s.recipientId : null,
      cash ? (same ? o.offering_status : "pending") : null, same, !none && meeting, Boolean(!inTime && reopened)]);
  await q("INSERT INTO receipts VALUES ($1,$2,$3)", [s.submissionId, id, o.version + 1]);
  await audit(q, ctx.actor, "report.submit", "obligation", id, { status, version: o.version + 1, marks: s.marks.length, visitors: s.visitors.length, offering: s.offeringPesewas });
  if (cash && !same) await notify(q, { userId: s.recipientId!, key: `offering:${id}:${o.version + 1}`, link: "offerings", title: `Did ${firstName(ctx.name)} give you ${cedis(s.offeringPesewas!)}?`, body: await place(q, id) });
  return { status, version: o.version + 1, late: Boolean(o.late || (!inTime && reopened)), photoNeeded: !none && meeting && !o.photo_key };
}

/** A member (alias p) added with just a name and number, whose other details are still to come. */
export const INCOMPLETE = "(p.archived_at IS NULL AND (COALESCE(p.residence, '') = '' OR COALESCE(p.school_work, '') = '' OR p.birth_month IS NULL OR p.joined_year IS NULL OR p.foundation IS NULL))";

export async function addPerson(q: Q, actor: string, p: Row) {
  const [row] = await q(
    `INSERT INTO people (id, unit_id, name, phone, designation_id, residence, school_work, email, birth_day, birth_month, birth_year, joined_day, joined_month, joined_year, foundation, created_by)
     VALUES (COALESCE($1, gen_random_uuid()),$2,$3,$4,COALESCE($5,(SELECT id FROM designations WHERE is_default LIMIT 1)),$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
     ON CONFLICT (id) DO NOTHING RETURNING id`,
    [p.id ?? null, p.unitId, p.name.trim(), p.phone, p.designationId ?? null, p.residence ?? null, p.schoolWork ?? null, p.email ?? null, p.birthDay ?? null, p.birthMonth ?? null, p.birthYear ?? null, p.joinedDay ?? null, p.joinedMonth ?? null, p.joinedYear ?? null, p.foundation ?? null, actor]);
  if (!row) return p.id as string;
  await q("INSERT INTO cell_memberships (person_id, unit_id) VALUES ($1,$2)", [row.id, p.unitId]);
  await audit(q, actor, "person.add", "person", row.id, { name: p.name, unitId: p.unitId });
  return row.id as string;
}

/** Moves a member to another cell. Past reports keep the cell they were marked in. */
export async function movePerson(q: Q, personId: string, unitId: string) {
  await q("UPDATE people SET unit_id=$2 WHERE id=$1", [personId, unitId]);
  await q("UPDATE cell_memberships SET ended_at=now() WHERE person_id=$1 AND ended_at IS NULL", [personId]);
  await q("INSERT INTO cell_memberships (person_id, unit_id) VALUES ($1,$2)", [personId, unitId]);
}

const words = (n: string) => n.toLowerCase().trim().split(/\s+/);
/** "Yaa" and "Yaa Osei" on one phone in one cell are one person; a child on a parent's phone has another name. */
export const sameName = (a: string, b: string) => { const [s, l] = [words(a), words(b)].sort((x, y) => x.length - y.length); return s.every((w) => l.includes(w)); };
/**
 * A cell's leader is one of its members, so they are on the list to mark. Finds them or adds them, and
 * returns which member they are. Somebody who already leads another cell stays a member there: nobody is counted twice.
 */
export async function leaderAsMember(q: Q, actor: string, unitId: string, l: { name: string; phone: string }, old?: Row) {
  const [cell] = await q("SELECT u.name FROM units u JOIN levels v ON v.id=u.level_id WHERE u.id=$1 AND v.holds_members", [unitId]);
  if (!cell) return null;
  const here = await q("SELECT id, name, phone FROM people WHERE unit_id=$1 AND archived_at IS NULL AND (phone=$2 OR id=$3) ORDER BY (phone=$2 AND name_key(name)=name_key($4)) DESC, created_at", [unitId, l.phone, old?.person_id ?? null, l.name]);
  // The same leader with a new number is still the same member.
  const found = here.find((p) => sameName(p.name, l.name));
  if (found) {
    const name = l.name.length > found.name.length ? l.name : found.name;
    if (name !== found.name || l.phone !== found.phone) await q("UPDATE people SET name=$2, phone=$3 WHERE id=$1", [found.id, name, l.phone]);
    return { id: found.id as string, name };
  }
  const [away] = await q(`SELECT p.id, p.name, p.unit_id, EXISTS (SELECT 1 FROM leadership_terms t WHERE t.person_id=p.id AND t.unit_id=p.unit_id AND t.role='leader' AND t.ended_at IS NULL) leads
    FROM people p WHERE p.archived_at IS NULL AND p.phone=$1 AND name_key(p.name)=name_key($2) ORDER BY p.created_at LIMIT 1`, [l.phone, l.name]);
  if (!away) return { id: await addPerson(q, actor, { unitId, name: l.name, phone: l.phone }), name: l.name };
  if (!away.leads) {
    await movePerson(q, away.id, unitId);
    await audit(q, actor, "person.edit", "person", away.id, { fields: ["unitId"] });
    await notify(q, { unitId: away.unit_id, key: `moved:${away.id}:${Date.now()}`, link: "people", title: `${away.name} left your cell`, body: `They now lead ${cell.name}.` });
  }
  return { id: away.id as string, name: away.name as string };
}

export async function decide(q: Q, ctx: Ctx, id: string, approve: boolean, note: string) {
  const [o] = await q("SELECT * FROM obligations WHERE id = $1 FOR UPDATE", [id]);
  if (!o?.status.startsWith("review_")) throw new Oops(409, "This was already decided.");
  if (!approve && !note.trim()) throw new Oops(400, "Say why, so the leader understands.");
  const next = approve ? (o.status === "review_late" ? "submitted" : "excused") : "missed";
  await q(`UPDATE obligations SET status=$2, review_note=$3, reviewed_by=$4, reviewed_at=now(), closed_at=COALESCE(closed_at, now()),
    leader_name = COALESCE(leader_name, (SELECT name FROM leadership_terms WHERE unit_id = $5 AND role='leader' AND ended_at IS NULL)) WHERE id=$1`, [id, next, note.trim() || null, ctx.name, o.unit_id]);
  if (approve) await reverse(q, id, o.status === "review_late" ? "Finished before the deadline" : "Excused", ctx.actor);
  else await charge(q, id, ctx.actor);
  const [t] = await q(`${OB} WHERE o.id = $1`, [id]);
  await notify(q, { unitId: o.unit_id, key: `decided:${id}:${o.version}:${o.status}`, title: `${t.title}: ${approve ? "approved" : "not approved"}`, body: note.trim() || (approve || !t.fines ? "No fee applies." : "The fee applies.") });
  await audit(q, ctx.actor, approve ? "review.approve" : "review.reject", "obligation", id, { was: o.status, note });
}

/** Opens closed reports again. The fee and the Late mark both stay. */
/** A leader who missed a deadline asks the office to open the report again. One notice a day is enough. */
export async function askToReopen(q: Q, ctx: Ctx, id: string) {
  const [o] = await q(`${OB} WHERE o.id = $1`, [id]);
  if (!o || !ctx.units.some((u) => u.id === o.unit_id)) throw new Oops(403, "Only this unit's leader can ask.");
  if (o.status !== "missed" || (o.reopened_until && o.reopened_until > new Date())) throw new Oops(409, "This report isn't closed.");
  const today = new Date().toISOString().slice(0, 10);
  for (const u of await q("SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id WHERE u.active AND 'reports.reopen' = ANY(r.permissions) AND (u.unit_ids IS NULL OR unit_path($1) && u.unit_ids)", [o.unit_id]))
    await notify(q, { userId: u.id, key: `ask:${id}:${today}:${u.id}`, link: `event/${o.service_id ?? o.meeting_id}`, title: `${o.unit_name} wants to send a late report`, body: `${ctx.name} asks you to open ${o.title}, ${day(o.happens_at)}.` });
  await audit(q, ctx.actor, "report.ask", "obligation", id);
}

export async function reopen(q: Q, ctx: Ctx, ids: string[], until: Date) {
  if (!(until.getTime() > Date.now())) throw new Oops(400, "Choose a closing time in the future.");
  const rows = await q(`UPDATE obligations SET reopened_until = $2 WHERE id = ANY($1::uuid[]) AND status = 'missed' AND closed_at IS NOT NULL RETURNING id`, [ids, until]);
  if (!rows.length) throw new Oops(409, "None of these can be reopened. Only missed reports can.");
  for (const r of rows) {
    const [o] = await q(`${OB} WHERE o.id = $1`, [r.id]);
    await notify(q, { unitId: o.unit_id, key: `reopen:${r.id}:${until.toISOString()}`, link: `report/${r.id}`, title: `${o.title} is open again`, body: `${o.unit_name}: send it before ${when(until)}.` });
  }
  await audit(q, ctx.actor, "report.reopen", "obligation", null, { ids: rows.map((r) => r.id), until });
  return rows.length;
}

/** Cancelling a service withdraws its deadlines and any fee it caused. Once there are fees, that needs the power to waive them. */
export async function cancelService(q: Q, ctx: Ctx, serviceId: string) {
  const [s] = await q("UPDATE services SET cancelled_at = now() WHERE id = $1 AND cancelled_at IS NULL RETURNING name", [serviceId]);
  if (!s) throw new Oops(409, "This service is already cancelled.");
  const obs = await q("UPDATE obligations SET status = 'cancelled', reopened_until = NULL WHERE service_id = $1 RETURNING id", [serviceId]);
  // Checked after the update, which waits for a deadline being closed at this moment. Refusing undoes everything above.
  const [{ charged }] = await q(`SELECT EXISTS (SELECT 1 FROM ledger_entries c WHERE c.kind = 'charge' AND c.obligation_id = ANY($1::uuid[])
    AND NOT EXISTS (SELECT 1 FROM ledger_entries w WHERE w.obligation_id = c.obligation_id AND w.kind IN ('waiver','reversal'))) charged`, [obs.map((o) => o.id)]);
  if (charged && !ctx.perms.has("fees.waive")) throw new Oops(403, "Fees were already charged for this service, so only someone who can waive fees can cancel it.");
  for (const o of obs) await reverse(q, o.id, `${s.name} was cancelled`, ctx.actor);
  await audit(q, ctx.actor, "service.cancel", "service", serviceId, { name: s.name });
}

export async function waive(q: Q, ctx: Ctx, obligationId: string, reason: string) {
  if (reason.trim().length < 3) throw new Oops(400, "Give a reason for waiving this fee.");
  const [c] = await q("SELECT * FROM ledger_entries WHERE obligation_id = $1 AND kind = 'charge'", [obligationId]);
  if (!c) throw new Oops(404, "There is no fee here.");
  await q("SELECT id FROM units WHERE id = $1 FOR UPDATE", [c.unit_id]);
  const [{ balance }] = await q("SELECT COALESCE(sum(pesewas),0)::int balance FROM ledger_entries WHERE unit_id = $1", [c.unit_id]);
  const amount = Math.min(c.pesewas, balance);
  if (amount <= 0) throw new Oops(409, "This unit owes nothing.");
  const [w] = await q(`INSERT INTO ledger_entries (unit_id, obligation_id, kind, pesewas, leader_name, reason, actor) VALUES ($1,$2,'waiver',$3,$4,$5,$6)
    ON CONFLICT (obligation_id) WHERE kind IN ('waiver','reversal') DO NOTHING RETURNING id`, [c.unit_id, obligationId, -amount, c.leader_name, reason.trim(), ctx.actor]);
  if (!w) throw new Oops(409, "This fee was already waived.");
  await notify(q, { unitId: c.unit_id, key: `waive:${obligationId}`, link: `fees/${c.unit_id}`, title: "Your fee was waived", body: `${cedis(amount)}, by ${ctx.name}. ${reason.trim()}` });
  await audit(q, ctx.actor, "fee.waive", "obligation", obligationId, { amount, reason });
}
