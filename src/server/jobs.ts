import { dueWords } from "@/shared/rules";
import { query, tx } from "./db";
import { checkPayment, paymentsReady } from "./moolre";
import { sendPushes } from "./push";
import { closeDue, INCOMPLETE, notify, OB, syncObligations } from "./reports";
import { draftNextWeek } from "./weeks";

/** Reminds units that haven't submitted. Each reminder goes once; one missed by over 30 minutes is skipped. */
export async function sendReminders() {
  const due = await query(
    `SELECT x.*, r.at reminder FROM (${OB}) x
     JOIN LATERAL (SELECT unnest(COALESCE((SELECT reminders FROM services WHERE id = x.service_id), (SELECT reminders FROM week_meetings WHERE id = x.meeting_id))) at) r ON true
     JOIN weeks w ON w.id = x.week_id
     WHERE x.status = 'expected' AND NOT x.optional AND x.closed_at IS NULL AND x.due_at > now() AND r.at <= now() AND r.at > now() - interval '30 minutes' AND r.at > w.published_at`);
  await tx(async (q) => {
    for (const o of due)
      await notify(q, { unitId: o.unit_id, key: `rem:${o.id}:${o.reminder.toISOString()}`, link: `report/${o.id}`, ...dueWords(o.title, o.unit_name, o.due_at) });
  });
}

/**
 * Members can be added with only a name and number. From the next day the cell's leader
 * is asked to complete the rest: in the daytime, and at most once a week per cell.
 */
export async function remindDetails(hour = new Date().getUTCHours()) {
  if (hour < 9 || hour >= 20) return; // Ghana is on UTC
  const cells = await query(
    `SELECT u.id, u.name, count(*)::int n, min(p.name) one FROM people p
     JOIN units u ON u.id = p.unit_id AND u.archived_at IS NULL
     JOIN leadership_terms t ON t.unit_id = u.id AND t.role = 'leader' AND t.ended_at IS NULL
     WHERE ${INCOMPLETE} AND p.created_at < date_trunc('day', now())
       AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.unit_id = u.id AND n.dedupe_key LIKE 'details:%' AND n.created_at > now() - interval '7 days')
     GROUP BY u.id, u.name`);
  await tx(async (q) => {
    for (const c of cells)
      await notify(q, { unitId: c.id, key: `details:${c.id}:${new Date().toISOString().slice(0, 10)}`, link: "people/incomplete", title: c.n === 1 ? `Finish adding ${c.one}` : `${c.n} people to finish`,
        body: `${c.name}: some details are missing.` });
  });
}

async function nudgeAdmins() {
  const [w] = await query("SELECT * FROM weeks WHERE published_at IS NULL AND archived_at IS NULL AND starts_on <= current_date + 1 AND ends_on >= current_date ORDER BY starts_on LIMIT 1");
  if (!w) return;
  await tx(async (q) => {
    for (const u of await q("SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id WHERE u.active AND u.unit_ids IS NULL AND 'weeks.manage' = ANY(r.permissions)"))
      await notify(q, { userId: u.id, key: `publish:${w.id}:${u.id}`, link: `week/${w.id}`, title: `${w.name} is not published`, body: "Leaders can't report until you publish it." });
  });
}

/** One pass of everything on a clock. Every step can safely run twice. */
export async function tick(healthy: () => Promise<boolean>) {
  const step = async (name: string, fn: () => Promise<unknown>) => { try { await fn(); } catch (e) { console.error(`${name} failed`, e); } };
  await step("heartbeat", async () => { if (await healthy()) await query("INSERT INTO heartbeats VALUES (date_trunc('minute', now())) ON CONFLICT DO NOTHING"); });
  await step("weeks", () => tx(draftNextWeek));
  await step("sync", () => tx(syncObligations));
  await step("reminders", sendReminders);
  await step("deadlines", () => tx(closeDue));
  await step("nudge", nudgeAdmins);
  await step("details", () => remindDetails());
  await step("alerts", sendPushes);
  if (paymentsReady()) await step("payments", async () => {
    for (const p of await query("SELECT id FROM payments WHERE status = 'waiting' AND created_at > now() - interval '3 days' AND (checked_at IS NULL OR checked_at < now() - LEAST(interval '1 hour', (now() - created_at) / 10)) LIMIT 20")) await checkPayment(p.id);
  });
  await step("tidy", async () => {
    await query("DELETE FROM rate_hits WHERE at < now() - interval '1 day'");
    await query("DELETE FROM login_challenges WHERE expires_at < now() - interval '1 day'");
    await query("DELETE FROM sessions WHERE expires_at < now()");
    await query("DELETE FROM heartbeats WHERE at < now() - interval '14 days'");
  });
}
