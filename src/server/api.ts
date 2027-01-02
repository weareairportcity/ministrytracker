import { z } from "zod";
import { cedis, firstName, ghanaPhone, laterTime, NO_OFFERINGS, PERMISSIONS, type Permission } from "@/shared/rules";
import { audit, Oops, query, tx, type Q, type Row } from "./db";
import * as auth from "./auth";
import { need, needManage, needView, type Ctx } from "./auth";
import { issueAssistant, issueLogin, setLeader } from "./leaders";
import { checkPayment, paymentsReady, sendPaymentCode, startPayment } from "./moolre";
import { photoType, readPhoto, savePhoto } from "./photos";
import { changeNumber } from "./numbers";
import { INCOMPLETE, addPerson, askToReopen, cancelService, decide, movePerson, notify, OB, place, reopen, setOptional, submit, syncObligations, waive, sameName } from "./reports";
import * as passkeys from "./passkeys";
import { goodEndpoint, pushKey } from "./push";
import { everyone, logs } from "./support";
import { archiveWeek, createWeek, deleteWeek, mustKeep, openWeek, publishWeek, restoreWeek, saveService, weekWarnings } from "./weeks";

type In = { q: Q; ctx: Ctx; p: Record<string, string>; body: Row; search: URLSearchParams; req: Request };
type Handler = (i: In) => Promise<unknown>;
type Route = { method: string; parts: string[]; schema?: z.ZodType; run: Handler; open?: boolean; noTx?: boolean };
export const routes: Route[] = [];
const add = (method: string, path: string, schema: z.ZodType | null, run: Handler, o: Partial<Route> = {}) =>
  routes.push({ method, parts: path.split("/").filter(Boolean), schema: schema ?? undefined, run, ...o });

const id = z.uuid();
const text = (max = 120) => z.string().trim().min(1, "Fill this in").max(max);
const phone = z.string().transform((v, c) => ghanaPhone(v) ?? (c.addIssue({ code: "custom", message: "Enter a Ghana number, like 024 123 4567" }), z.NEVER));
const date = z.iso.date();
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 09:00");
const opt = (max = 160) => z.string().trim().max(max).nullish().transform((v) => v || null);

export const ipOf = (req: Request) => req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";

// Sign-in --------------------------------------------------------------------
add("GET", "health", null, async () => { await query("SELECT 1"); return { ok: true }; }, { open: true, noTx: true });
add("POST", "auth/start", z.object({ username: text(60), password: z.string().min(1).max(200) }), ({ body, req }) => auth.startLogin(body.username, body.password, ipOf(req)), { open: true, noTx: true });
add("POST", "auth/send", z.object({ challenge: id, personId: id }), ({ body }) => auth.sendCode(body.challenge, body.personId), { open: true, noTx: true });
add("POST", "auth/passkey", z.object({ challenge: id }), ({ body }) => passkeys.askPasskey(body.challenge), { open: true, noTx: true });
add("POST", "auth/password", z.object({ password: z.string().max(200) }), async ({ ctx, body }) => { await auth.changePassword(ctx, body.password); return {}; }, { noTx: true });
add("POST", "auth/logout", null, async ({ q, ctx }) => { await audit(q, ctx.actor, "auth.out", ctx.kind, ctx.id); await q("DELETE FROM sessions WHERE token_hash = $1", [ctx.tokenHash]); return {}; });

// Passkeys, for office accounts -----------------------------------------------
const own = z.object({ password: z.string().max(200).optional() });
add("GET", "passkeys", null, ({ ctx }) => passkeys.myPasskeys(ctx), { noTx: true });
add("POST", "passkeys/new", own, ({ ctx, body }) => passkeys.newPasskey(ctx, body.password), { noTx: true });
add("POST", "passkeys", z.object({ response: auth.signed }), ({ ctx, body, req }) => passkeys.keepPasskey(ctx, body.response as never, auth.deviceOf(req.headers.get("user-agent"))), { noTx: true });
add("POST", "passkeys/:id/remove", own, ({ ctx, p, body }) => passkeys.dropPasskey(ctx, p.id, body.password), { noTx: true });

// Everything a signed-in phone keeps for offline use -------------------------
add("GET", "bundle", null, async ({ q, ctx, search, req }) => {
  // Using the app keeps a leader signed in: 90 days from the last time, not from the first. The cookie is renewed beside it. An office sign-in is not made longer.
  await q("UPDATE sessions SET expires_at = CASE WHEN user_id IS NULL THEN GREATEST(expires_at, now() + interval '90 days') ELSE expires_at END, seen_at = now(), device = COALESCE($2, device), installed = installed OR $3 WHERE token_hash = $1", [ctx.tokenHash, auth.deviceOf(req.headers.get("user-agent")), search.get("installed") === "1"]);
  // Turned off in the phone's settings: this phone can't be reached any more, and the Support page should say so.
  if (search.get("alerts") === "0") await q("DELETE FROM push_subscriptions WHERE session_hash = $1", [ctx.tokenHash]);
  const units = [];
  for (const u of ctx.units) {
    const [info] = await q(
      `SELECT l.holds_members "holdsMembers", l.has_meetings "hasMeetings", (SELECT name FROM leadership_terms WHERE unit_id = u.id AND role='leader' AND ended_at IS NULL) leader,
        COALESCE((SELECT sum(pesewas) FROM ledger_entries WHERE unit_id = u.id),0)::int balance, EXISTS (SELECT 1 FROM units c WHERE c.parent_id = u.id AND c.archived_at IS NULL) "hasBelow", array_remove(unit_path(u.id), u.id) && $2::uuid[] "within"
       FROM units u JOIN levels l ON l.id = u.level_id WHERE u.id = $1`, [u.id, ctx.units.map((x) => x.id)]);
    const reports = info.holdsMembers || info.hasMeetings;
    units.push({
      ...u, ...info,
      cells: reports ? await q("SELECT u.id, u.name, u.code FROM units u JOIN levels l ON l.id = u.level_id WHERE l.holds_members AND u.archived_at IS NULL AND u.id IN (SELECT unit_tree($1)) ORDER BY u.sort, u.name COLLATE by_number", [u.id]) : [],
      incomplete: (await q(`SELECT count(*)::int n FROM people p WHERE ${INCOMPLETE} AND p.unit_id IN (SELECT unit_tree($1))`, [u.id]))[0].n,
      people: reports ? await q(`SELECT p.id, p.code, p.name, p.phone, p.unit_id "cellId", d.name designation, ${LEADS} leads FROM people p LEFT JOIN designations d ON d.id = p.designation_id WHERE p.archived_at IS NULL AND p.unit_id IN (SELECT unit_tree($1)) ORDER BY p.name`, [u.id]) : [],
      visitors: reports ? await q("SELECT id, code, name, phone FROM visitors WHERE unit_id = $1 ORDER BY created_at DESC LIMIT 100", [u.id]) : [],
      obligations: (await q(`${OB} WHERE o.unit_id = $1 AND o.status <> 'cancelled' AND (o.due_at > now() - interval '35 days' OR o.reopened_until > now()) ORDER BY o.due_at`, [u.id])).map(slim),
    });
  }
  const obIds = units.flatMap((u) => u.obligations.map((o: Row) => o.id));
  const marks = obIds.length ? await q("SELECT obligation_id, person_id, mark FROM attendance_marks WHERE obligation_id = ANY($1::uuid[])", [obIds]) : [];
  const vis = obIds.length ? await q("SELECT m.obligation_id, v.id, v.name, v.phone FROM visitor_marks m JOIN visitors v ON v.id = m.visitor_id WHERE m.obligation_id = ANY($1::uuid[])", [obIds]) : [];
  for (const o of units.flatMap((u) => u.obligations)) {
    o.marks = Object.fromEntries(marks.filter((m) => m.obligation_id === o.id).map((m) => [m.person_id, m.mark]));
    o.visitors = vis.filter((v) => v.obligation_id === o.id).map(({ id, name, phone }) => ({ id, name, phone }));
  }
  const mine = ctx.kind === "user" ? ["user_id = $1", ctx.id] : ["unit_id = ANY($1::uuid[])", ctx.units.map((u) => u.id)];
  return {
    now: new Date(), me: { kind: ctx.kind, id: ctx.id, username: ctx.kind === "user" ? (await q("SELECT username FROM users WHERE id = $1", [ctx.id]))[0].username as string : undefined, code: ctx.code, name: ctx.name, role: ctx.roleName, perms: [...ctx.perms], mustChange: ctx.mustChange,
      // Those who can change accounts or waive fees are asked to add one.
      askPasskey: (ctx.perms.has("accounts.manage") || ctx.perms.has("fees.waive")) && !(await q("SELECT 1 FROM passkeys WHERE user_id = $1 LIMIT 1", [ctx.id])).length,
      scope: ctx.scope && (await q("SELECT id, name FROM units WHERE id = ANY($1) AND archived_at IS NULL ORDER BY sort, name COLLATE by_number", [ctx.scope])) },
    meetings: ctx.kind === "user" ? await q("SELECT id, name FROM levels WHERE has_meetings ORDER BY rank DESC") : [],
    units, paymentsReady: paymentsReady(), pushKey: pushKey(),
    counts: ctx.kind === "leader" ? null : (await q(
      `WITH mine AS (SELECT unit_tree(r) id FROM unnest($2::uuid[]) r)
       SELECT (SELECT count(*)::int FROM people WHERE archived_at IS NULL AND unit_id IN (SELECT id FROM mine)) people, (SELECT count(*)::int FROM units WHERE archived_at IS NULL AND id IN (SELECT id FROM mine)) units,
        (SELECT count(*)::int FROM obligations WHERE status LIKE 'review_%' AND unit_id IN (SELECT id FROM mine)) reviews, (SELECT count(*)::int FROM obligations WHERE recipient_id = $1 AND offering_status = 'pending') offerings`, [ctx.id, await rootsOf(q, ctx)]))[0],
    recipients: await q("SELECT u.id, u.name FROM users u JOIN roles r ON r.id = u.role_id WHERE u.active AND 'offering.receive' = ANY(r.permissions) AND (u.unit_ids IS NULL OR EXISTS (SELECT 1 FROM unnest($1::uuid[]) x WHERE unit_path(x) && u.unit_ids)) ORDER BY u.name", [ctx.units.map((u) => u.id)]),
    // `todo`: whether it still waits for somebody, so it can leave the top of the list by itself.
    notifications: await q(`SELECT id, title, body, link, created_at, read_at, split_part(dedupe_key, ':', 1) kind, split_part(dedupe_key, ':', 2) about,
      CASE split_part(dedupe_key, ':', 1)
        WHEN 'rem' THEN EXISTS (SELECT 1 FROM obligations o WHERE o.id::text = split_part(dedupe_key, ':', 2) AND o.status = 'expected' AND NOT o.optional AND o.due_at > now())
        WHEN 'reopen' THEN EXISTS (SELECT 1 FROM obligations o WHERE o.id::text = split_part(dedupe_key, ':', 2) AND o.status = 'missed' AND o.reopened_until > now())
        WHEN 'details' THEN EXISTS (SELECT 1 FROM people p WHERE ${INCOMPLETE} AND p.unit_id::text = split_part(dedupe_key, ':', 2))
        WHEN 'offering' THEN EXISTS (SELECT 1 FROM obligations o WHERE o.id::text = split_part(dedupe_key, ':', 2) AND o.offering_status = 'pending' AND o.recipient_id = user_id)
        WHEN 'ask' THEN EXISTS (SELECT 1 FROM obligations o WHERE o.id::text = split_part(dedupe_key, ':', 2) AND o.status = 'missed' AND COALESCE(o.reopened_until < now(), true))
        WHEN 'publish' THEN EXISTS (SELECT 1 FROM weeks w WHERE w.id::text = split_part(dedupe_key, ':', 2) AND w.published_at IS NULL AND w.archived_at IS NULL)
        ELSE false END todo
      FROM notifications WHERE ${mine[0]} ORDER BY id DESC LIMIT 30`, [mine[1]]),
  };
});
/** Whether this member leads the cell they are in. */
const LEADS = "EXISTS (SELECT 1 FROM leadership_terms t WHERE t.person_id=p.id AND t.unit_id=p.unit_id AND t.role='leader' AND t.ended_at IS NULL)";
const slim = (o: Row): Row => ({
  id: o.id, unitId: o.unit_id, unit: o.unit_name, level: o.level_name, kind: o.service_id ? "service" : "meeting", title: o.title, venue: o.venue, at: o.happens_at, dueAt: o.due_at, weekId: o.week_id,
  status: o.status, optional: o.optional, fines: o.fines, late: o.late, reopenedUntil: o.reopened_until, version: o.version, submittedBy: o.submitted_by, finishedAt: o.finished_at, receivedAt: o.received_at, leader: o.leader_name,
  noMeetingReason: o.no_meeting_reason, offering: o.offering_pesewas, recipientId: o.recipient_id, recipient: o.recipient_name, offeringStatus: o.offering_status, offeringNote: o.offering_note,
  eventId: o.service_id ?? o.meeting_id, photoExpected: o.photo_expected, hasPhoto: Boolean(o.photo_key), reviewNote: o.review_note, owed: o.owed,
});
add("POST", "notifications/read", null, async ({ q, ctx }) => {
  await q("UPDATE notifications SET read_at = now() WHERE read_at IS NULL AND (user_id = $1 OR unit_id = ANY($2::uuid[]))", [ctx.kind === "user" ? ctx.id : null, ctx.units.map((u) => u.id)]);
  return {};
});

/** This phone wants alerts. Kept with the session, so signing out ends them. */
add("POST", "alerts", z.object({ endpoint: z.url().max(1000).refine(goodEndpoint, "This phone can't get alerts."), keys: z.object({ p256dh: z.string().min(20).max(200), auth: z.string().min(8).max(100) }) }), async ({ q, ctx, body }) => {
  await q("DELETE FROM push_subscriptions WHERE session_hash = $1 AND endpoint <> $2", [ctx.tokenHash, body.endpoint]); // one place to ring per signed-in phone
  await q("INSERT INTO push_subscriptions (endpoint, session_hash, p256dh, auth) VALUES ($1,$2,$3,$4) ON CONFLICT (endpoint) DO UPDATE SET session_hash = $2, p256dh = $3, auth = $4", [body.endpoint, ctx.tokenHash, body.keys.p256dh, body.keys.auth]);
  return {};
});
add("DELETE", "alerts", null, async ({ q, ctx }) => { await q("DELETE FROM push_subscriptions WHERE session_hash = $1", [ctx.tokenHash]); return {}; });
/** "Remind me at 10pm", from the alert itself. */
add("POST", "notifications/later", z.object({ id: z.int() }), async ({ q, ctx, body }) => {
  const [o] = await q(`SELECT o.due_at FROM notifications n JOIN obligations o ON o.id::text = split_part(n.dedupe_key, ':', 2) WHERE n.id = $1 AND n.dedupe_key LIKE 'rem:%' AND n.unit_id = ANY($2::uuid[])`, [body.id, ctx.units.map((u) => u.id)]);
  const later = o && laterTime(o.due_at);
  if (!later) throw new Oops(409, "It is too late for another reminder.");
  await q("INSERT INTO push_later (notification_id, session_hash, at) VALUES ($1,$2,$3) ON CONFLICT (notification_id, session_hash) DO UPDATE SET at = $3", [body.id, ctx.tokenHash, later.at]);
  return { at: later.at };
});

// Reports --------------------------------------------------------------------
const person = { name: text(), phone };
add("POST", "reports/:id/submit", z.object({
  submissionId: id, replaces: z.array(id).max(50).optional(), baseVersion: z.int().min(0), finishedAt: z.iso.datetime(), noMeetingReason: z.string().max(500).optional(),
  marks: z.array(z.object({ personId: id, mark: z.enum(["present", "absent", "first_timer", "online"]) })).max(3000),
  newPeople: z.array(z.object({ id, cellId: id, ...person })).max(300), visitors: z.array(z.object({ id, ...person })).max(500),
  offeringPesewas: z.int().min(0).max(1_000_000_000).nullish(), recipientId: id.nullish(), hasPhoto: z.boolean().optional(),
}), ({ q, ctx, p, body }) => submit(q, ctx, p.id, body as never));
add("PUT", "reports/:id/photo", null, async ({ ctx, p, req }) => {
  const [o] = await query("SELECT unit_id, photo_key, photo_expected, version, due_at > now() OR COALESCE(reopened_until > now(), false) open FROM obligations WHERE id = $1", [p.id]);
  if (!o || !ctx.units.some((u) => u.id === o.unit_id)) throw new Oops(403, "Only this unit's leader can add its photo.");
  // A slow photo may follow its report after the deadline, but can't replace one that arrived.
  if (!o.photo_expected || (o.photo_key && !o.open)) throw new Oops(409, "This report isn't waiting for a photo.");
  if (Number(req.headers.get("content-length") ?? 0) > 5_000_000) throw new Oops(413, "That photo is too big.");
  const bytes = Buffer.from(await req.arrayBuffer());
  if (bytes.length > 5_000_000) throw new Oops(413, "That photo is too big.");
  await query("UPDATE obligations SET photo_key = $2 WHERE id = $1", [p.id, await savePhoto(p.id, bytes)]);
  return {};
}, { noTx: true });
add("GET", "reports/:id/photo", null, async ({ ctx, p }) => {
  const [o] = await query("SELECT unit_id, photo_key FROM obligations WHERE id = $1", [p.id]);
  if (!o?.photo_key) throw new Oops(404, "There is no photo.");
  await needView(query, ctx, o.unit_id);
  return new Response(await readPhoto(o.photo_key), { headers: { "Content-Type": photoType(o.photo_key), "Cache-Control": "private, max-age=3600" } });
}, { noTx: true });
add("GET", "reports/:id", null, async ({ q, ctx, p }) => {
  const [o] = await q(`${OB} WHERE o.id = $1`, [p.id]);
  if (!o) throw new Oops(404, "This report no longer exists.");
  await needView(q, ctx, o.unit_id);
  const contacts = ctx.kind === "leader" || ctx.perms.has("view.contacts");
  return {
    ...slim(o), reviewedBy: o.reviewed_by,
    marks: contacts ? await q("SELECT p.name, m.mark, c.name cell FROM attendance_marks m JOIN people p ON p.id = m.person_id JOIN units c ON c.id = m.cell_id WHERE m.obligation_id = $1 ORDER BY c.name, p.name", [p.id]) : [],
    counts: (await q("SELECT count(*) FILTER (WHERE mark='present')::int present, count(*) FILTER (WHERE mark='absent')::int absent, count(*) FILTER (WHERE mark='online')::int online, count(*) FILTER (WHERE mark='first_timer')::int \"firstTimers\", (SELECT count(*)::int FROM visitor_marks WHERE obligation_id=$1) visitors FROM attendance_marks WHERE obligation_id=$1", [p.id]))[0],
    visitorNames: contacts ? await q("SELECT v.name, v.phone FROM visitor_marks m JOIN visitors v ON v.id=m.visitor_id WHERE m.obligation_id=$1 ORDER BY v.name", [p.id]) : [],
  };
});
add("GET", "reviews", null, async ({ q, ctx }) => {
  need(ctx, "view.all");
  return (await q(`${OB} WHERE o.status LIKE 'review_%' AND o.unit_id IN (SELECT unit_tree(r) FROM unnest($1::uuid[]) r) ORDER BY o.due_at LIMIT 300`, [await rootsOf(q, ctx)])).map(slim);
});
add("POST", "reviews/:id", z.object({ approve: z.boolean(), note: z.string().max(500) }), async ({ q, ctx, p, body }) => { need(ctx, "reviews.decide"); await mineAll(q, ctx, [p.id]); await decide(q, ctx, p.id, body.approve, body.note); return {}; });
add("POST", "reopen", z.object({ ids: z.array(id).min(1).max(1000), until: z.iso.datetime() }), async ({ q, ctx, body }) => { need(ctx, "reports.reopen"); await mineAll(q, ctx, body.ids); return { reopened: await reopen(q, ctx, body.ids, new Date(body.until)) }; });

add("POST", "reports/:id/ask", null, async ({ q, ctx, p }) => { await askToReopen(q, ctx, p.id); return {}; });

// Overview -------------------------------------------------------------------
const rootId = async (q: Q) => (await q("SELECT id FROM units WHERE parent_id IS NULL"))[0].id as string;
/** The top of everything this account sees: what a leader leads, what staff look after, or the church. */
const rootsOf = async (q: Q, ctx: Ctx) => (ctx.kind === "leader" ? ctx.units.map((u) => u.id) : ctx.scope ?? [await rootId(q)]);
/** Refuses unless every one of these reports is in the part of the church this account looks after. */
const mineAll = async (q: Q, ctx: Ctx, ids: string[]) => { for (const o of await q("SELECT DISTINCT unit_id FROM obligations WHERE id = ANY($1::uuid[])", [ids])) await needView(q, ctx, o.unit_id); };
add("GET", "overview", null, async ({ q, ctx, search }) => {
  const unit = search.get("unit") || (await rootsOf(q, ctx))[0];
  await needView(q, ctx, unit);
  // The office can still look back at an archived week; it is never the one shown first while there is another.
  const weeks = await q("SELECT id, name, starts_on, ends_on, archived_at IS NOT NULL archived FROM weeks WHERE published_at IS NOT NULL AND (archived_at IS NULL OR $1) ORDER BY archived_at IS NOT NULL, starts_on DESC LIMIT 60", [ctx.kind === "user"]);
  const week = weeks.find((w) => w.id === search.get("week")) ?? weeks.find((w) => !w.archived && Date.parse(w.starts_on) <= Date.now()) ?? weeks[0];
  const [head] = await q("SELECT u.id, u.name, l.name level, u.parent_id FROM units u JOIN levels l ON l.id=u.level_id WHERE u.id=$1", [unit]);
  if (!week) return { unit: head, weeks: [], week: null, events: [] };
  const rows = await q(
    `SELECT COALESCE(o.service_id, o.meeting_id) event, min(COALESCE(s.name, l.name || ' meetings')) title, min(s.starts_at) starts_at, min(s.venue) venue, max(s.online_total) online, bool_or(o.service_id IS NOT NULL) service, min(o.due_at) due_at,
       o.path[array_position(o.path, $1) + 1] child, count(*)::int expected, count(*) FILTER (WHERE o.status IN ('submitted','review_late'))::int submitted,
       COALESCE(sum(a.present),0)::int present, COALESCE(sum(a.first),0)::int first, COALESCE(sum(a.watched),0)::int watched, COALESCE(sum(a.visitors),0)::int visitors, COALESCE(sum(o.offering_pesewas) FILTER (WHERE o.status IN ('submitted','review_late')),0)::int offering
     FROM obligations o LEFT JOIN services s ON s.id=o.service_id LEFT JOIN week_meetings m ON m.id=o.meeting_id LEFT JOIN levels l ON l.id=m.level_id
     LEFT JOIN LATERAL (SELECT count(*) FILTER (WHERE mark='present') present, count(*) FILTER (WHERE mark='first_timer') first, count(*) FILTER (WHERE mark='online') watched, (SELECT count(*) FROM visitor_marks v WHERE v.obligation_id=o.id) visitors
       FROM attendance_marks k WHERE k.obligation_id=o.id) a ON o.status IN ('submitted','review_late')
     WHERE o.path @> ARRAY[$1::uuid] AND COALESCE(s.week_id, m.week_id)=$2 AND o.status <> 'cancelled' AND NOT (o.optional AND o.status NOT IN ('submitted','review_late')) GROUP BY 1, child`, [unit, week.id]);
  const names = new Map((await q("SELECT id, name FROM units WHERE parent_id=$1", [unit])).map((u) => [u.id, u.name]));
  const events = new Map<string, Row>();
  // Online-only services have no cell reports, but still count.
  if (!head.parent_id) for (const s of await q("SELECT * FROM services WHERE week_id=$1 AND cancelled_at IS NULL", [week.id]))
    events.set(s.id, { id: s.id, title: s.name, startsAt: s.starts_at, venue: s.venue, service: true, mode: s.mode, online: s.online_total, dueAt: s.due_at, expected: 0, submitted: 0, present: 0, watched: 0, first: 0, visitors: 0, offering: 0, below: [] });
  for (const r of rows) {
    const e = events.get(r.event) ?? { id: r.event, title: r.title, startsAt: r.starts_at, venue: r.venue, service: r.service, online: r.online ?? null, dueAt: r.due_at, expected: 0, submitted: 0, present: 0, watched: 0, first: 0, visitors: 0, offering: 0, below: [] };
    for (const k of ["expected", "submitted", "present", "watched", "first", "visitors", "offering"]) e[k] += r[k];
    if (r.child) e.below.push({ id: r.child, name: names.get(r.child) ?? "Moved unit", expected: r.expected, submitted: r.submitted, total: r.present + r.first + r.visitors });
    events.set(r.event, e);
  }
  const list = [...events.values()].filter((e) => e.expected || e.mode !== "onsite").sort((a, b) => +new Date(a.startsAt ?? a.dueAt) - +new Date(b.startsAt ?? b.dueAt));
  // A service's totals mean something once most reports are in: from its second reminder, or its deadline if it has only one.
  const ripe = new Map((await q("SELECT id, COALESCE((SELECT r FROM unnest(reminders) r ORDER BY r OFFSET 1 LIMIT 1), due_at) at FROM services WHERE week_id=$1", [week.id])).map((s) => [s.id, s.at]));
  for (const e of list) e.totalsAt = ripe.get(e.id) ?? null;
  for (const e of list) e.below.sort((a: Row, b: Row) => a.name.localeCompare(b.name, "en", { numeric: true }));
  return { unit: head, weeks, week, events: list };
});
/** Every unit's report for one service or one kind of meeting. */
const reportLines = async (q: Q, ctx: Ctx, event: string, roots: string[]) => (await q(`SELECT x.*, (SELECT array_agg(n.name ORDER BY i) FROM unnest(x.path[2:cardinality(x.path)-1]) WITH ORDINALITY t(uid,i) JOIN units n ON n.id=t.uid) trail,
      (SELECT phone FROM leadership_terms t WHERE t.unit_id=x.unit_id AND t.role='leader' AND t.ended_at IS NULL) phone,
      (SELECT name FROM leadership_terms t WHERE t.unit_id=x.unit_id AND t.role='leader' AND t.ended_at IS NULL) head,
      (SELECT count(*)::int FROM attendance_marks m WHERE m.obligation_id=x.id AND mark IN ('present','first_timer')) + (SELECT count(*)::int FROM visitor_marks v WHERE v.obligation_id=x.id) total,
      (SELECT count(*)::int FROM attendance_marks m WHERE m.obligation_id=x.id AND mark='online') watched,
      (SELECT count(*)::int FROM attendance_marks m WHERE m.obligation_id=x.id AND mark='absent') absent,
      (SELECT count(*)::int FROM attendance_marks m WHERE m.obligation_id=x.id AND mark='first_timer') first,
      (SELECT count(*)::int FROM visitor_marks v WHERE v.obligation_id=x.id) visitors
    FROM (${OB}) x WHERE (x.service_id=$1 OR x.meeting_id=$1) AND x.path && $2::uuid[] AND x.status<>'cancelled' ORDER BY x.path, x.unit_name`, [event, roots]))
    .map((o) => ({ ...slim(o), leader: o.leader_name ?? o.head, phone: ctx.kind === "leader" || ctx.perms.has("view.contacts") ? o.phone : null, trail: o.trail ?? [], total: o.total, watched: o.watched, absent: o.absent, first: o.first, visitors: o.visitors }));
add("GET", "events/:id/reports", null, async ({ q, ctx, p, search }) => {
  const unit = search.get("unit");
  if (unit) await needView(q, ctx, unit); else if (ctx.kind === "user") need(ctx, "view.all");
  return reportLines(q, ctx, p.id, unit ? [unit] : await rootsOf(q, ctx));
});
/** One kind of meeting in one week: who sent a report and who didn't. */
add("GET", "reports", null, async ({ q, ctx, search }) => {
  if (ctx.kind === "user") need(ctx, "view.all");
  const weeks = await q("SELECT id, name, starts_on, archived_at IS NOT NULL archived FROM weeks WHERE published_at IS NOT NULL AND (archived_at IS NULL OR $1) ORDER BY archived_at IS NOT NULL, starts_on DESC LIMIT 60", [ctx.kind === "user"]);
  const week = weeks.find((w) => w.id === search.get("week")) ?? weeks.find((w) => !w.archived && Date.parse(w.starts_on) <= Date.now()) ?? weeks[0];
  const levels = await q("SELECT id, name FROM levels WHERE has_meetings ORDER BY rank DESC");
  const level = levels.find((l) => l.id === search.get("level")) ?? levels[0];
  const [m] = week && level ? await q("SELECT id, enabled, due_at FROM week_meetings WHERE week_id = $1 AND level_id = $2", [week.id, level.id]) : [];
  return { weeks, week: week ?? null, level: level ?? null, on: Boolean(m?.enabled), dueAt: m?.due_at ?? null, rows: m ? await reportLines(q, ctx, m.id, await rootsOf(q, ctx)) : [] };
});
/** Every service of the last year, with its numbers, for this account's part of the church. The pages add them up. */
add("GET", "attendance", null, async ({ q, ctx }) => {
  if (ctx.kind === "user") need(ctx, "view.all");
  const whole = ctx.kind === "user" && !ctx.scope;
  const rows = await q(
    `SELECT s.id, s.name, t.name type, s.type_id "typeId", s.starts_at "startsAt", s.venue, s.mode, w.id "weekId", w.name week, w.starts_on "weekStart",
       CASE WHEN $2 THEN s.online_total END online, COALESCE(a.expected, 0)::int expected, COALESCE(a.submitted, 0)::int submitted, COALESCE(a.present, 0)::int present, COALESCE(a.first, 0)::int first, COALESCE(a.watched, 0)::int watched, COALESCE(a.visitors, 0)::int visitors
     FROM services s JOIN weeks w ON w.id = s.week_id JOIN service_types t ON t.id = s.type_id
     LEFT JOIN LATERAL (
       SELECT count(*) n, count(*) FILTER (WHERE NOT o.optional OR sent) expected, count(*) FILTER (WHERE sent) submitted, sum(k.present) FILTER (WHERE sent) present, sum(k.first) FILTER (WHERE sent) first, sum(k.watched) FILTER (WHERE sent) watched, sum(k.visitors) FILTER (WHERE sent) visitors
       FROM obligations o CROSS JOIN LATERAL (SELECT o.status IN ('submitted','review_late') sent) x
       CROSS JOIN LATERAL (SELECT count(*) FILTER (WHERE mark = 'present') present, count(*) FILTER (WHERE mark = 'first_timer') first, count(*) FILTER (WHERE mark = 'online') watched, (SELECT count(*) FROM visitor_marks v WHERE v.obligation_id = o.id) visitors FROM attendance_marks m WHERE m.obligation_id = o.id) k
       WHERE o.service_id = s.id AND o.status <> 'cancelled' AND o.path && $1::uuid[]) a ON true
     WHERE w.published_at IS NOT NULL AND w.archived_at IS NULL AND s.cancelled_at IS NULL AND s.starts_at > now() - interval '1 year' AND ($2 OR a.n > 0) ORDER BY s.starts_at DESC, s.name`, [await rootsOf(q, ctx), whole]);
  return rows;
});

// Structure ------------------------------------------------------------------
add("GET", "units", null, async ({ q, ctx }) => {
  const roots = await rootsOf(q, ctx);
  const contacts = ctx.kind === "leader" || ctx.perms.has("view.contacts");
  return {
    levels: await q('SELECT id, name, rank, holds_members "holdsMembers", has_meetings "hasMeetings" FROM levels ORDER BY rank'),
    units: await q(
      `SELECT u.id, u.code, u.name, u.parent_id "parentId", u.level_id "levelId", u.reports_optional optional, a.username,
        (SELECT count(*)::int FROM people p WHERE p.unit_id=u.id AND p.archived_at IS NULL) members,
        COALESCE((SELECT json_agg(json_build_object('id',t.id,'code',t.code,'name',t.name,'role',t.role,'phone',CASE WHEN $2 THEN t.phone END,'noNumber',t.phone IS NULL,'ownPassword',t.password_hash IS NOT NULL) ORDER BY t.role DESC, t.started_at) FROM leadership_terms t WHERE t.unit_id=u.id AND t.ended_at IS NULL),'[]') leaders
       FROM units u LEFT JOIN unit_accounts a ON a.unit_id=u.id WHERE u.archived_at IS NULL AND u.id IN (SELECT unit_tree(r) FROM unnest($1::uuid[]) r) ORDER BY u.sort, u.name COLLATE by_number`, [roots, contacts]),
  };
});
const leaderIn = z.object({ name: text(), phone });
/** Texts login details straight away, never storing the password in the outbox. */
async function textLogin(l: { username: string; password: string; phone: string | null; unit: string }) {
  if (!l.phone) return false;
  // Leaders choose this number, so it can't be used to pester somebody.
  if (!(await auth.limit(`logintext:${l.phone}`, 5, 60).catch(() => null))) return false;
  const { text } = await import("./sms");
  return text(l.phone, "login", `Your ${l.unit} login for Docket\nUsername: ${l.username}\nPassword: ${l.password}\n${process.env.APP_URL ?? ""}`).then(() => true, (e) => { console.error("login text", e.message); return false; });
}
add("POST", "units", z.object({ parentId: id, levelId: id, name: text(80), leader: leaderIn.nullish(), text: z.boolean() }), async ({ ctx, body }) => {
  const out = await tx(async (q) => {
    // Creating below a unit you lead is allowed, so its own leader passes here.
    await needManage(q, ctx, body.parentId, true);
    const [ok] = await q("SELECT c.rank > p.rank ok FROM levels c, units u JOIN levels p ON p.id=u.level_id WHERE c.id=$1 AND u.id=$2 AND u.archived_at IS NULL", [body.levelId, body.parentId]);
    if (!ok?.ok) throw new Oops(400, "That kind of unit can't go here.");
    const [dupe] = await q("SELECT 1 FROM units WHERE parent_id=$1 AND lower(name)=lower($2) AND archived_at IS NULL", [body.parentId, body.name]);
    if (dupe) throw new Oops(409, `There is already a ${body.name} here.`);
    const [u] = await q("INSERT INTO units (level_id, parent_id, name) VALUES ($1,$2,$3) RETURNING id", [body.levelId, body.parentId, body.name]);
    await audit(q, ctx.actor, "unit.create", "unit", u.id, { name: body.name });
    if (!body.leader) { await syncObligations(q); return { id: u.id, login: null }; }
    await setLeader(q, ctx.actor, u.id, body.leader);
    const login = await issueLogin(q, u.id, body.text);
    await syncObligations(q);
    return { id: u.id, login };
  });
  return { ...out, texted: out.login && body.text ? await textLogin(out.login) : false };
}, { noTx: true });
/** Nobody can free themselves from reports and fees: this belongs with the fee rates and deadlines. */
add("POST", "units/:id/optional", z.object({ optional: z.boolean() }), async ({ q, ctx, p, body }) => { need(ctx, "settings.manage"); await setOptional(q, ctx, p.id, body.optional); return {}; });
add("PATCH", "units/:id", z.object({ name: text(80).optional(), parentId: id.optional(), archive: z.literal(true).optional() }), async ({ q, ctx, p, body }) => {
  await needManage(q, ctx, p.id);
  const [u] = await q("SELECT * FROM units WHERE id=$1 AND archived_at IS NULL FOR UPDATE", [p.id]);
  if (!u) throw new Oops(404, "This unit no longer exists.");
  if (!u.parent_id && (body.parentId || body.archive)) throw new Oops(400, "The church itself can't be moved or archived.");
  if (body.name) await q("UPDATE units SET name=$2 WHERE id=$1", [p.id, body.name]);
  if (body.parentId && body.parentId !== u.parent_id) {
    await needManage(q, ctx, body.parentId, true);
    const [r] = await q("SELECT p.rank < c.rank AND t.archived_at IS NULL AND NOT ($1 = ANY(unit_path($2))) ok FROM units t JOIN levels p ON p.id=t.level_id, units me JOIN levels c ON c.id=me.level_id WHERE t.id=$2 AND me.id=$1", [p.id, body.parentId]);
    if (!r?.ok) throw new Oops(400, "It can't be moved there.");
    await q("UPDATE units SET parent_id=$2 WHERE id=$1", [p.id, body.parentId]);
  }
  if (body.archive) {
    // The leader can't leave a cell they lead, so they go with it: to another cell they lead, or off the list.
    const [lead] = await q("SELECT t.person_id FROM leadership_terms t JOIN people p ON p.id=t.person_id WHERE t.unit_id=$1 AND p.unit_id=$1 AND t.role='leader' AND t.ended_at IS NULL", [p.id]);
    const [n] = await q("SELECT (SELECT count(*) FROM units WHERE parent_id=$1 AND archived_at IS NULL) + (SELECT count(*) FROM people WHERE unit_id=$1 AND archived_at IS NULL AND id IS DISTINCT FROM $2) n", [p.id, lead?.person_id ?? null]);
    if (n.n > 0) throw new Oops(409, "Move its members and the units below it first.");
    await q("UPDATE units SET archived_at=now() WHERE id=$1", [p.id]);
    await q("DELETE FROM sessions WHERE term_id IN (SELECT id FROM leadership_terms WHERE unit_id=$1)", [p.id]);
    await q("UPDATE leadership_terms SET ended_at=now() WHERE unit_id=$1 AND ended_at IS NULL", [p.id]);
    if (lead) {
      const [other] = await q("SELECT unit_id FROM leadership_terms WHERE person_id=$1 AND role='leader' AND ended_at IS NULL LIMIT 1", [lead.person_id]);
      if (other) await movePerson(q, lead.person_id, other.unit_id);
      else await removePerson(q, lead.person_id);
    }
  }
  await syncObligations(q);
  await audit(q, ctx.actor, "unit.change", "unit", p.id, body);
  return {};
});
add("POST", "units/:id/leader", leaderIn.extend({ text: z.boolean(), keepOld: z.boolean().default(false) }), async ({ ctx, p, body }) => {
  const { login, old } = await tx(async (q) => {
    await needManage(q, ctx, p.id);
    // The same leader with a new number: it changes wherever else they are too.
    const [now] = await q("SELECT name, phone, code, person_id FROM leadership_terms WHERE unit_id=$1 AND role='leader' AND ended_at IS NULL", [p.id]);
    if (now && now.phone !== body.phone && sameName(now.name, body.name)) await changeNumber(q, ctx, { name: now.name, phone: now.phone, code: now.code, personId: now.person_id ?? undefined }, body.phone, officeNumber(q, ctx));
    const stays = await setLeader(q, ctx.actor, p.id, body as never, body.keepOld);
    const login = await issueLogin(q, p.id, body.text);
    return { login, old: stays ? await issueAssistant(q, stays) : null };
  });
  const [texted, oldTexted] = body.text ? await Promise.all([textLogin(login), old && textLogin(old)]) : [false, false];
  return { login, texted, old: old && { login: old, texted: oldTexted, name: old.name } };
}, { noTx: true });
add("POST", "units/:id/login", z.object({ text: z.boolean() }), async ({ ctx, p, body }) => {
  const login = await tx(async (q) => {
    await needManage(q, ctx, p.id);
    if (!(await q("SELECT 1 FROM leadership_terms WHERE unit_id=$1 AND role='leader' AND ended_at IS NULL", [p.id])).length) throw new Oops(400, "Add a leader first.");
    // A login is often reset because a phone was lost, so every phone signed in as its leaders is signed out.
    // An assistant with a password of their own isn't part of this.
    await q("DELETE FROM sessions WHERE token_hash<>$2 AND term_id IN (SELECT id FROM leadership_terms WHERE phone IN (SELECT phone FROM leadership_terms WHERE unit_id=$1 AND ended_at IS NULL AND password_hash IS NULL))", [p.id, ctx.tokenHash]);
    await audit(q, ctx.actor, "login.reset", "unit", p.id);
    return issueLogin(q, p.id, body.text);
  });
  return { login, texted: body.text ? await textLogin(login) : false };
}, { noTx: true });
const newAssistant = async (q: Q, unitId: string, name: string, phone: string | null) => {
  if ((await q("SELECT 1 FROM leadership_terms WHERE unit_id=$1 AND phone=$2 AND ended_at IS NULL", [unitId, phone])).length) throw new Oops(409, "Someone with that number already leads here.");
  const [t] = await q("INSERT INTO leadership_terms (unit_id, role, name, phone) VALUES ($1,'assistant',$2,$3) RETURNING id", [unitId, name, phone]);
  return phone ? issueAssistant(q, t.id) : null;
};
const sendTo = async (login: Awaited<ReturnType<typeof issueAssistant>>, sms: boolean) => ({ login, texted: login && sms ? await textLogin(login) : false });
add("POST", "units/:id/assistants", leaderIn.extend({ phone: phone.nullish(), text: z.boolean().default(true) }), async ({ ctx, p, body }) => sendTo(await tx(async (q) => {
  await needManage(q, ctx, p.id, true);
  const login = await newAssistant(q, p.id, body.name, body.phone ?? null);
  await audit(q, ctx.actor, "assistant.add", "unit", p.id, { name: body.name });
  return login;
}), body.text), { noTx: true });
/** For an assistant added without a number. A fresh row, so they take the church ID that goes with their name and number. */
add("POST", "units/:id/assistants/:term/number", z.object({ phone, text: z.boolean().default(true) }), async ({ ctx, p, body }) => sendTo(await tx(async (q) => {
  await needManage(q, ctx, p.id, true);
  const [t] = await q("DELETE FROM leadership_terms WHERE id=$1 AND unit_id=$2 AND role='assistant' AND phone IS NULL AND ended_at IS NULL RETURNING name", [p.term, p.id]);
  if (!t) throw new Oops(409, "They already have a number, or were removed.");
  const login = await newAssistant(q, p.id, t.name, body.phone);
  await audit(q, ctx.actor, "assistant.number", "unit", p.id, t);
  return login;
}), body.text), { noTx: true });
/** A first password for an assistant who used the unit's, or a new one for somebody who forgot theirs or lost their phone. */
add("POST", "units/:id/assistants/:term/login", z.object({ text: z.boolean() }), async ({ ctx, p, body }) => sendTo(await tx(async (q) => {
  await needManage(q, ctx, p.id, true);
  const login = (await q("SELECT 1 FROM leadership_terms WHERE id=$1 AND unit_id=$2", [p.term, p.id])).length ? await issueAssistant(q, p.term) : null;
  if (!login) throw new Oops(409, "They were removed, or have no number yet.");
  await q("DELETE FROM sessions WHERE token_hash<>$2 AND term_id IN (SELECT id FROM leadership_terms WHERE phone=$1)", [login.phone, ctx.tokenHash]);
  await audit(q, ctx.actor, "assistant.login", "unit", p.id, { name: login.name });
  return login;
}), body.text), { noTx: true });
add("DELETE", "units/:id/assistants/:term", null, async ({ q, ctx, p }) => {
  await needManage(q, ctx, p.id, true);
  const [t] = await q("UPDATE leadership_terms SET ended_at=now() WHERE id=$1 AND unit_id=$2 AND role='assistant' AND ended_at IS NULL RETURNING name", [p.term, p.id]);
  if (t) { await q("DELETE FROM sessions WHERE term_id=$1", [p.term]); await audit(q, ctx.actor, "assistant.remove", "unit", p.id, t); }
  return {};
});

/** Who may change an office account's number: whoever may change the account. */
const officeNumber = (q: Q, ctx: Ctx) => async (userId: string) => ctx.perms.has("accounts.manage") && guardWaive(q, ctx, { userId }).then(() => true, (e) => { if (e instanceof Oops) return false; throw e; });
add("POST", "units/:id/leaders/:term/number", z.object({ phone }), async ({ q, ctx, p, body }) => {
  await needView(q, ctx, p.id);
  const [t] = await q("SELECT name, phone, code, person_id FROM leadership_terms WHERE id=$1 AND unit_id=$2 AND phone IS NOT NULL AND ended_at IS NULL", [p.term, p.id]);
  if (!t) throw new Oops(409, "They no longer lead here.");
  return changeNumber(q, ctx, { ...t, personId: t.person_id ?? undefined } as never, body.phone, officeNumber(q, ctx));
});

// People ---------------------------------------------------------------------
const removePerson = async (q: Q, personId: string) => {
  await q("UPDATE people SET archived_at=now() WHERE id=$1", [personId]);
  await q("UPDATE cell_memberships SET ended_at=now() WHERE person_id=$1 AND ended_at IS NULL", [personId]);
};
const personIn = z.object({
  id: id.optional(), unitId: id, ...person, designationId: id.nullish(), residence: opt(), schoolWork: opt(), email: z.union([z.literal("").transform(() => null), z.email("Check the email address")]).nullish(),
  birthDay: z.int().min(1).max(31).nullish(), birthMonth: z.int().min(1).max(12).nullish(), birthYear: z.int().min(1900).max(2100).nullish(),
  joinedDay: z.int().min(1).max(31).nullish(), joinedMonth: z.int().min(1).max(12).nullish(), joinedYear: z.int().min(1900).max(2100).nullish(), foundation: z.enum(["completed", "in_progress", "not_started"]).nullish(),
});
const memberCell = async (q: Q, unitId: string) => {
  if (!(await q("SELECT 1 FROM units u JOIN levels l ON l.id=u.level_id WHERE u.id=$1 AND l.holds_members AND u.archived_at IS NULL", [unitId])).length) throw new Oops(400, "Choose the cell they belong to.");
};
add("GET", "people", null, async ({ q, ctx, search }) => {
  const one = search.get("unit") || ctx.units[0]?.id, roots = one ? [one] : await rootsOf(q, ctx);
  for (const r of roots) await needView(q, ctx, r);
  if (ctx.kind === "user") need(ctx, "view.contacts");
  const s = `%${(search.get("q") ?? "").trim().replace(/[%_\\]/g, "\\$&")}%`;
  return {
    designations: await q("SELECT id, name FROM designations ORDER BY sort, name"),
    totals: (await q(
      `SELECT count(*)::int members, count(DISTINCT p.unit_id)::int cells, count(*) FILTER (WHERE p.created_at > now() - interval '7 days')::int fresh, count(*) FILTER (WHERE ${INCOMPLETE})::int incomplete,
        (SELECT count(*)::int FROM visitors v WHERE v.created_at > now() - interval '7 days' AND v.unit_id IN (SELECT unit_tree(r) FROM unnest($1::uuid[]) r)) visitors
       FROM people p WHERE p.archived_at IS NULL AND p.unit_id IN (SELECT unit_tree(r) FROM unnest($1::uuid[]) r)`, [roots]))[0],
    people: await q(
      `SELECT p.id, p.code, p.unit_id "unitId", u.name cell, p.name, p.phone, p.designation_id "designationId", d.name designation, p.residence, p.school_work "schoolWork", p.email, p.birth_day "birthDay", p.birth_month "birthMonth", p.birth_year "birthYear",
        p.joined_day "joinedDay", p.joined_month "joinedMonth", p.joined_year "joinedYear", p.foundation, ${LEADS} leads, p.created_at "createdAt"
       FROM people p JOIN units u ON u.id=p.unit_id LEFT JOIN designations d ON d.id=p.designation_id
       WHERE p.archived_at IS NULL AND p.unit_id IN (SELECT unit_tree(r) FROM unnest($1::uuid[]) r) AND (p.name ILIKE $2 OR p.phone LIKE $2 OR p.code ILIKE $2) ORDER BY p.name LIMIT 500`, [roots, s]),
  };
});
add("POST", "people", personIn.extend({ sharedPhone: z.boolean().optional() }), async ({ q, ctx, body }) => {
  await needManage(q, ctx, body.unitId, true, "people.manage");
  await memberCell(q, body.unitId);
  const [same] = body.sharedPhone ? [] : await q("SELECT p.name, p.unit_id, u.name cell FROM people p JOIN units u ON u.id=p.unit_id WHERE p.phone=$1 AND p.archived_at IS NULL AND p.id IS DISTINCT FROM $2 LIMIT 1", [body.phone, body.id ?? null]);
  if (same) throw new Oops(409, `${(await auth.canView(q, ctx, same.unit_id)) ? `${same.name} (${same.cell})` : "Someone in another part of the church"} already has this number. Save anyway if they share a phone.`, { code: "same_phone" });
  return { id: await addPerson(q, ctx.actor, body) };
});
add("PATCH", "people/:id", personIn.partial().extend({ archive: z.literal(true).optional() }), async ({ q, ctx, p, body }) => {
  const [old] = await q("SELECT * FROM people WHERE id=$1 AND archived_at IS NULL FOR UPDATE", [p.id]);
  if (!old) throw new Oops(404, "This member was removed.");
  await needManage(q, ctx, old.unit_id, true, "people.manage");
  const moves = body.unitId && body.unitId !== old.unit_id;
  if (moves || body.archive) {
    const led = (await q("SELECT unit_id FROM leadership_terms WHERE person_id=$1 AND role='leader' AND ended_at IS NULL", [p.id])).map((t) => t.unit_id);
    if (led.includes(old.unit_id) && !(moves && led.includes(body.unitId))) throw new Oops(409, `${old.name} leads this cell. Change its leader first.`);
  }
  if (moves) {
    await needManage(q, ctx, body.unitId, true, "people.manage");
    await memberCell(q, body.unitId);
    await movePerson(q, p.id, body.unitId);
  }
  const number = body.phone && body.phone !== old.phone ? await changeNumber(q, ctx, { name: old.name, phone: old.phone, code: old.code, personId: p.id }, body.phone, officeNumber(q, ctx)) : {};
  const cols: Record<string, string> = { unitId: "unit_id", name: "name", phone: "phone", designationId: "designation_id", residence: "residence", schoolWork: "school_work", email: "email", birthDay: "birth_day", birthMonth: "birth_month", birthYear: "birth_year", joinedDay: "joined_day", joinedMonth: "joined_month", joinedYear: "joined_year", foundation: "foundation" };
  const set = Object.keys(cols).filter((k) => body[k] !== undefined);
  if (set.length) await q(`UPDATE people SET ${set.map((k, i) => `${cols[k]}=$${i + 2}`).join(", ")} WHERE id=$1`, [p.id, ...set.map((k) => body[k])]);
  if (body.archive) {
    await removePerson(q, p.id);
  }
  await audit(q, ctx.actor, body.archive ? "person.remove" : "person.edit", "person", p.id, { fields: set });
  return number;
});

// Weeks and services ---------------------------------------------------------
add("GET", "weeks", null, async ({ q, ctx }) => {
  need(ctx, "view.all");
  return q("SELECT w.*, (SELECT count(*)::int FROM services s WHERE s.week_id=w.id AND s.cancelled_at IS NULL) services FROM weeks w ORDER BY archived_at IS NOT NULL, starts_on DESC LIMIT 60");
});
add("GET", "weeks/:id", null, async ({ q, ctx, p }) => {
  need(ctx, "view.all");
  const [w] = await q("SELECT * FROM weeks WHERE id=$1", [p.id]);
  if (!w) throw new Oops(404, "This week no longer exists.");
  return {
    ...w, keep: await mustKeep(q, p.id), meetings: await q("SELECT m.*, l.name level FROM week_meetings m JOIN levels l ON l.id=m.level_id WHERE week_id=$1 ORDER BY l.rank", [p.id]),
    services: await q("SELECT s.*, t.name type, ARRAY(SELECT unit_id FROM service_units WHERE service_id=s.id) unit_ids, ARRAY(SELECT u.name FROM service_units x JOIN units u ON u.id=x.unit_id JOIN levels l ON l.id=u.level_id WHERE x.service_id=s.id ORDER BY l.rank, u.sort, u.name COLLATE by_number) for_units, EXISTS (SELECT 1 FROM service_units x JOIN units u ON u.id=x.unit_id WHERE x.service_id=s.id AND u.parent_id IS NULL) joint FROM services s JOIN service_types t ON t.id=s.type_id WHERE week_id=$1 ORDER BY starts_at", [p.id]),
    types: await q("SELECT * FROM service_types ORDER BY weekday, name"), warnings: ctx.scope ? [] : await weekWarnings(q, p.id), // about the whole church, for whoever plans the week
  };
});
add("POST", "weeks", z.object({ name: text(60), startsOn: date, copyFrom: id.nullish(), fines: z.boolean().default(true) }), async ({ q, ctx, body }) => {
  need(ctx, "weeks.manage");
  const week = await createWeek(q, body.name, body.startsOn, body.copyFrom ?? undefined, body.fines);
  await audit(q, ctx.actor, "week.create", "week", week, body);
  return { id: week };
});
add("PATCH", "weeks/:id", z.object({ name: text(60).optional(), publish: z.literal(true).optional(), fines: z.boolean().optional(), meetings: z.array(z.object({ id, enabled: z.boolean(), dueAt: z.iso.datetime(), reminders: z.array(z.iso.datetime()).max(6) })).optional() }), async ({ q, ctx, p, body }) => {
  need(ctx, "weeks.manage");
  await openWeek(q, p.id);
  if (body.name) await q("UPDATE weeks SET name=$2 WHERE id=$1", [p.id, body.name]);
  // From now on: what was already charged stays, and only the Pastor can take it away.
  if (body.fines !== undefined) await q("UPDATE weeks SET fines=$2 WHERE id=$1", [p.id, body.fines]);
  for (const m of body.meetings ?? []) {
    const [old] = await q("SELECT due_at, enabled FROM week_meetings WHERE id=$1 AND week_id=$2", [m.id, p.id]);
    if (!old) throw new Oops(404, "This week changed. Refresh and try again.");
    // Sending the same past deadline back unchanged is fine; changing it is not.
    if (old.due_at < new Date() && (old.enabled !== m.enabled || +old.due_at !== Date.parse(m.dueAt))) throw new Oops(409, "That meeting's deadline has passed, so it can't be changed.");
    await q("UPDATE week_meetings SET enabled=$2, due_at=$3, reminders=$4 WHERE id=$1", [m.id, m.enabled, m.dueAt, m.reminders]);
  }
  if (body.publish) await publishWeek(q, p.id);
  await syncObligations(q);
  await audit(q, ctx.actor, body.publish ? "week.publish" : "week.change", "week", p.id, body);
  return {};
});
add("DELETE", "weeks/:id", null, async ({ q, ctx, p }) => {
  need(ctx, "weeks.manage");
  const name = await deleteWeek(q, p.id);
  await audit(q, ctx.actor, "week.delete", "week", p.id, { name });
  return {};
});
for (const [path, fn] of [["archive", archiveWeek], ["restore", restoreWeek]] as const)
  add("POST", `weeks/:id/${path}`, null, async ({ q, ctx, p }) => {
    need(ctx, "weeks.manage");
    const name = await fn(q, p.id);
    await audit(q, ctx.actor, `week.${path}`, "week", p.id, { name });
    return {};
  });
/** Refuses a service in an archived week. */
const openService = async (q: Q, service: string) => { const [s] = await q("SELECT week_id FROM services WHERE id = $1", [service]); if (s) await openWeek(q, s.week_id); };
const serviceIn = z.object({ weekId: id, typeId: id, name: text(80), date, time, venue: z.string().trim().max(120), mode: z.enum(["onsite", "online", "both"]), reminders: z.array(time).max(6), due: time, unitIds: z.array(id).min(1, "Choose who is expected").max(500) });
for (const [m, path] of [["POST", "services"], ["PATCH", "services/:id"]])
  add(m, path, serviceIn, async ({ q, ctx, p, body }) => {
    need(ctx, "weeks.manage");
    const s = await saveService(q, p.id ?? null, body);
    await audit(q, ctx.actor, p.id ? "service.change" : "service.create", "service", s, { name: body.name });
    return { id: s };
  });
add("POST", "services/:id/cancel", null, async ({ q, ctx, p }) => { need(ctx, "weeks.manage"); await openService(q, p.id); await cancelService(q, ctx, p.id); return {}; });
add("POST", "services/:id/online", z.object({ total: z.int().min(0).max(1_000_000) }), async ({ q, ctx, p, body }) => {
  need(ctx, "online.enter");
  await openService(q, p.id);
  const [s] = await q("UPDATE services SET online_total=$2, online_by=$3 WHERE id=$1 AND mode<>'onsite' AND cancelled_at IS NULL RETURNING id", [p.id, body.total, ctx.name]);
  if (!s) throw new Oops(409, "This service isn't online.");
  await audit(q, ctx.actor, "service.online", "service", p.id, body);
  return {};
});

// Offerings ------------------------------------------------------------------
add("GET", "offerings", null, async ({ q, ctx }) => {
  need(ctx, "view.money");
  return (await q(`${OB} WHERE o.offering_status IS NOT NULL AND (o.unit_id IN (SELECT unit_tree(r) FROM unnest($1::uuid[]) r) OR o.recipient_id = $2) ORDER BY (o.offering_status='confirmed'), o.received_at DESC LIMIT 300`, [await rootsOf(q, ctx), ctx.id])).map(slim);
});
add("POST", "offerings/:id", z.object({ confirm: z.boolean(), note: z.string().max(300) }), async ({ q, ctx, p, body }) => {
  if (!body.confirm && !body.note.trim()) throw new Oops(400, "Say what is wrong, such as the amount you received.");
  const [o] = await q("UPDATE obligations SET offering_status=$3, offering_note=$4 WHERE id=$1 AND recipient_id=$2 AND offering_status IN ('pending','disputed') RETURNING unit_id, version, offering_pesewas", [p.id, ctx.kind === "user" ? ctx.id : null, body.confirm ? "confirmed" : "disputed", body.note.trim() || null]);
  if (!o) throw new Oops(403, "Only the person named as receiving it can confirm it.");
  await notify(q, { unitId: o.unit_id, key: `off:${p.id}:${o.version}:${body.confirm}:${Date.now()}`, link: `report/${p.id}/view`, title: body.confirm ? `${firstName(ctx.name)} got your offering` : `${firstName(ctx.name)} asked about your offering`, body: body.confirm ? `${cedis(o.offering_pesewas)}. ${await place(q, p.id)}.` : body.note.trim() });
  await audit(q, ctx.actor, body.confirm ? "offering.confirm" : "offering.dispute", "obligation", p.id, { amount: o.offering_pesewas, note: body.note });
  return {};
});

// Fees -----------------------------------------------------------------------
add("GET", "fees", null, async ({ q, ctx }) => {
  if (ctx.kind === "user") need(ctx, "view.money");
  const roots = await rootsOf(q, ctx);
  return q(`SELECT u.id, u.name, l.name level, sum(e.pesewas)::int balance, count(*) FILTER (WHERE e.kind='charge')::int fees, (SELECT name FROM leadership_terms t WHERE t.unit_id=u.id AND role='leader' AND ended_at IS NULL) leader
    FROM ledger_entries e JOIN units u ON u.id=e.unit_id JOIN levels l ON l.id=u.level_id WHERE u.id IN (SELECT unit_tree(r) FROM unnest($1::uuid[]) r) GROUP BY u.id, l.name ORDER BY balance DESC, u.name`, [roots]);
});
add("GET", "fees/:id", null, async ({ q, ctx, p }) => {
  if (ctx.kind === "user") need(ctx, "view.money");
  await needView(q, ctx, p.id);
  return {
    unit: (await q("SELECT u.id, u.name, l.name level FROM units u JOIN levels l ON l.id=u.level_id WHERE u.id=$1", [p.id]))[0],
    entries: await q(`SELECT e.id, e.obligation_id "obligationId", e.kind, e.pesewas, e.leader_name leader, e.reason, e.actor, e.created_at at,
        e.kind='charge' AND NOT EXISTS (SELECT 1 FROM ledger_entries w WHERE w.obligation_id=e.obligation_id AND w.kind IN ('waiver','reversal')) "canWaive"
      FROM ledger_entries e WHERE e.unit_id=$1 ORDER BY e.id DESC`, [p.id]),
  };
});
add("POST", "fees/waive", z.object({ obligationId: id, reason: z.string().max(300) }), async ({ q, ctx, body }) => { need(ctx, "fees.waive"); await mineAll(q, ctx, [body.obligationId]); await waive(q, ctx, body.obligationId, body.reason); return {}; });
add("POST", "payments", z.object({ unitId: id, pesewas: z.int().min(100, "Pay at least GHS 1"), phone, channel: z.enum(["MTN", "TELECEL", "AT"]) }), async ({ ctx, body }) => {
  if (!ctx.units.some((u) => u.id === body.unitId)) throw new Oops(403, "Only this unit's leaders can pay its fees here.");
  await auth.limit(`pay:${body.unitId}`, 10, 60);
  return startPayment(ctx, body.unitId, body.pesewas, body.phone, body.channel);
}, { noTx: true });
const ownPayment = async (ctx: Ctx, pid: string) => {
  const [p] = await query("SELECT unit_id FROM payments WHERE id=$1", [pid]);
  if (!p || !ctx.units.some((u) => u.id === p.unit_id)) throw new Oops(404, "Payment not found.");
};
add("POST", "payments/:id/code", z.object({ code: text(12) }), async ({ ctx, p, body }) => { await ownPayment(ctx, p.id); return sendPaymentCode(p.id, body.code); }, { noTx: true });
add("GET", "payments/:id", null, async ({ ctx, p }) => { await ownPayment(ctx, p.id); return { id: p.id, status: await checkPayment(p.id) }; }, { noTx: true });
add("POST", "moolre/callback", null, async ({ req }) => {
  // Trusted for nothing but the hint of which payment to ask Moolre about.
  const b = ((await readJson(req)) ?? {}) as Row;
  const ref = b.externalref ?? b.data?.externalref;
  const [p] = typeof ref === "string" ? await query("SELECT id FROM payments WHERE external_ref=$1 AND status='waiting' AND (checked_at IS NULL OR checked_at < now() - interval '3 seconds')", [ref]) : [];
  if (p) await checkPayment(p.id);
  return {};
}, { open: true, noTx: true });

// Settings, accounts and history ---------------------------------------------
add("GET", "settings", null, async ({ q, ctx }) => {
  need(ctx, "view.all");
  return {
    levels: await q('SELECT l.id, l.name, l.rank, l.holds_members "holdsMembers", l.has_meetings "hasMeetings", (SELECT count(*)::int FROM units u WHERE u.level_id=l.id) units FROM levels l ORDER BY rank'),
    designations: await q("SELECT id, name, is_default \"isDefault\" FROM designations ORDER BY sort, name"),
    serviceTypes: await q("SELECT * FROM service_types ORDER BY weekday, name"), meetings: (await q("SELECT value FROM settings WHERE key='meetings'"))[0].value, church: (await q("SELECT value FROM settings WHERE key='church'"))[0].value,
    optional: await q("SELECT u.id, u.name, l.name level FROM units u JOIN levels l ON l.id=u.level_id WHERE u.reports_optional AND u.archived_at IS NULL ORDER BY l.rank, u.name COLLATE by_number"),
    rates: await q(`SELECT DISTINCT ON (r.service_type_id, r.level_id) r.service_type_id "serviceTypeId", r.level_id "levelId", r.pesewas, r.effective_from "from", r.set_by "setBy" FROM fee_rates r ORDER BY r.service_type_id, r.level_id, r.effective_from DESC, r.id DESC`),
  };
});
add("POST", "settings/rates", z.object({ serviceTypeId: id.nullish(), levelId: id.nullish(), pesewas: z.int().min(0).max(10_000_000) }), async ({ q, ctx, body }) => {
  need(ctx, "settings.manage");
  await q("INSERT INTO fee_rates (service_type_id, level_id, pesewas, set_by) VALUES ($1,$2,$3,$4)", [body.serviceTypeId ?? null, body.levelId ?? null, body.pesewas, ctx.name]);
  await audit(q, ctx.actor, "rate.change", "fee_rate", null, body);
  return {};
});
const slot = z.object({ day: z.int().min(0).max(6), time });
add("PUT", "settings/meetings", z.object({ reminders: z.array(slot).max(6), due: slot }), async ({ q, ctx, body }) => {
  need(ctx, "settings.manage");
  await q("UPDATE settings SET value=$1 WHERE key='meetings'", [JSON.stringify(body)]);
  await audit(q, ctx.actor, "settings.meetings", "settings", null, body);
  return {};
});
/** The church's short name in new IDs. IDs already given keep theirs. */
add("PUT", "settings/church", z.object({ abbr: z.string().trim().toUpperCase().regex(/^[A-Z]{2,8}$/, "Use 2 to 8 letters") }), async ({ q, ctx, body }) => {
  need(ctx, "settings.manage");
  await q("UPDATE settings SET value=$1 WHERE key='church'", [JSON.stringify(body)]);
  await audit(q, ctx.actor, "settings.church", "settings", null, body);
  return {};
});
const typeIn = z.object({ name: text(60), weekday: z.int().min(0).max(6), startTime: time, reminders: z.array(time).max(6), dueTime: time, inNewWeeks: z.boolean() });
for (const [m, path] of [["POST", "settings/service-types"], ["PATCH", "settings/service-types/:id"]])
  add(m, path, typeIn, async ({ q, ctx, p, body: b }) => {
    need(ctx, "settings.manage");
    const v = [b.name, b.weekday, b.startTime, b.reminders, b.dueTime, b.inNewWeeks];
    if (p.id) await q("UPDATE service_types SET name=$1, weekday=$2, start_time=$3, reminder_times=$4, due_time=$5, in_new_weeks=$6 WHERE id=$7", [...v, p.id]);
    else await q("INSERT INTO service_types (name, weekday, start_time, reminder_times, due_time, in_new_weeks) VALUES ($1,$2,$3,$4,$5,$6)", v);
    await audit(q, ctx.actor, "settings.service_type", "service_type", p.id ?? null, b);
    return {};
  });
add("POST", "settings/designations", z.object({ name: text(60) }), async ({ q, ctx, body }) => { need(ctx, "settings.manage"); await q("INSERT INTO designations (name, sort) SELECT $1, COALESCE(max(sort),0)+1 FROM designations", [body.name]); return {}; });
add("PATCH", "settings/designations/:id", z.object({ name: text(60) }), async ({ q, ctx, p, body }) => { need(ctx, "settings.manage"); await q("UPDATE designations SET name=$2 WHERE id=$1", [p.id, body.name]); return {}; });
add("POST", "settings/levels", z.object({ name: text(40), afterRank: z.int().min(0), holdsMembers: z.boolean(), hasMeetings: z.boolean() }), async ({ q, ctx, body }) => {
  need(ctx, "settings.manage");
  await q("UPDATE levels SET rank=rank+1 WHERE rank>$1", [body.afterRank]);
  await q("INSERT INTO levels (name, rank, holds_members, has_meetings) VALUES ($1,$2,$3,$4)", [body.name, body.afterRank + 1, body.holdsMembers, body.hasMeetings]);
  await audit(q, ctx.actor, "level.create", "level", null, body);
  return {};
});
add("PATCH", "settings/levels/:id", z.object({ name: text(40), hasMeetings: z.boolean() }), async ({ q, ctx, p, body }) => {
  need(ctx, "settings.manage");
  await q("UPDATE levels SET name=$2, has_meetings=$3 WHERE id=$1", [p.id, body.name, body.hasMeetings]);
  await audit(q, ctx.actor, "level.change", "level", p.id, body);
  return {};
});

/** Only someone who can waive fees may give, take or touch that power. Otherwise any admin could hand it to themselves. */
async function guardWaive(q: Q, ctx: Ctx, o: { perms?: string[]; roleId?: string | null; userId?: string }) {
  if (ctx.perms.has("fees.waive")) return;
  const [r] = await q("SELECT EXISTS (SELECT 1 FROM roles WHERE id=$1 AND 'fees.waive'=ANY(permissions)) OR EXISTS (SELECT 1 FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=$2 AND 'fees.waive'=ANY(r.permissions)) hit", [o.roleId ?? null, o.userId ?? null]);
  if (r.hit || o.perms?.includes("fees.waive")) throw new Oops(403, "Only someone who can waive fees can change this.");
}
add("GET", "accounts", null, async ({ q, ctx }) => {
  need(ctx, "accounts.manage");
  return { users: await q('SELECT u.id, u.code, u.name, u.username, u.phone, u.active, u.role_id "roleId", r.name role, u.unit_ids "unitIds", (SELECT count(*)::int FROM passkeys k WHERE k.user_id = u.id) passkeys, ARRAY(SELECT x.name FROM units x WHERE x.id = ANY(u.unit_ids) ORDER BY x.sort, x.name COLLATE by_number) "unitNames" FROM users u JOIN roles r ON r.id=u.role_id ORDER BY u.active DESC, u.name'), roles: await q("SELECT r.*, (SELECT count(*)::int FROM users u WHERE u.role_id=r.id AND active) users FROM roles r ORDER BY name") };
});
/** null is the whole church, and has to be said: leaving it out must not give somebody everything. */
const scopeIn = z.array(id).min(1, "Choose at least one unit").max(200).nullable();
const realUnits = async (q: Q, ids: string[] | null) => { if (ids && (await q("SELECT count(*)::int n FROM units WHERE id = ANY($1::uuid[]) AND archived_at IS NULL", [ids]))[0].n !== new Set(ids).size) throw new Oops(400, "One of these units no longer exists."); };
add("POST", "accounts/users", z.object({ ...person, roleId: id, unitIds: scopeIn }), async ({ q, ctx, body }) => {
  need(ctx, "accounts.manage");
  await guardWaive(q, ctx, { roleId: body.roleId });
  await realUnits(q, body.unitIds);
  if ((await q("SELECT 1 FROM users WHERE phone=$1", [body.phone])).length) throw new Oops(409, "Someone already has an account with that number.");
  const password = auth.tempPassword();
  const [u] = await q("INSERT INTO users (name, phone, role_id, password_hash, unit_ids) VALUES ($1,$2,$3,$4,$5) RETURNING id, username", [body.name, body.phone, body.roleId, await auth.hashPassword(password), body.unitIds]);
  await audit(q, ctx.actor, "user.create", "user", u.id, { name: body.name, roleId: body.roleId, unitIds: body.unitIds });
  return { login: { username: u.username as string, password } };
});
const username = z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9._-]{2,29}$/, "Use 3 to 30 letters or numbers, starting with a letter. No spaces.");
add("PATCH", "accounts/users/:id", z.object({ name: text().optional(), username: username.optional(), phone: phone.optional(), roleId: id.optional(), unitIds: scopeIn.optional(), active: z.boolean().optional(), resetPassword: z.literal(true).optional(), removePasskeys: z.literal(true).optional() }), async ({ q, ctx, p, body }) => {
  need(ctx, "accounts.manage");
  await guardWaive(q, ctx, { userId: p.id, roleId: body.roleId });
  if (p.id === ctx.id && (body.active === false || body.roleId || body.unitIds !== undefined)) throw new Oops(400, "You can't change your own role or units, or switch yourself off.");
  if (p.id === ctx.id && body.removePasskeys) throw new Oops(400, "Remove your own passkeys in your profile.");
  // One box takes both kinds of login, so a name can't belong to an office account and a unit.
  if (body.username && (await q("SELECT 1 FROM users WHERE username=$1 AND id<>$2 UNION ALL SELECT 1 FROM unit_accounts WHERE username=$1", [body.username, p.id])).length) throw new Oops(409, "That username is taken. Try another.");
  const password = body.resetPassword ? auth.tempPassword() : null;
  const [was] = body.phone ? await q("SELECT name, phone, code FROM users WHERE id=$1", [p.id]) : [];
  if (was && body.phone) await changeNumber(q, ctx, { name: was.name, phone: was.phone, code: was.code }, body.phone, officeNumber(q, ctx));
  const [u] = await q("UPDATE users SET name=COALESCE($2,name), phone=COALESCE($3,phone), role_id=COALESCE($4,role_id), active=COALESCE($5,active), password_hash=COALESCE($6,password_hash), must_change=must_change OR $6::text IS NOT NULL, username=COALESCE($7,username) WHERE id=$1 RETURNING username, name",
    [p.id, body.name ?? null, body.phone ?? null, body.roleId ?? null, body.active ?? null, password && (await auth.hashPassword(password)), body.username ?? null]);
  if (!u) throw new Oops(404, "This account no longer exists.");
  if (body.unitIds !== undefined) { await realUnits(q, body.unitIds); await q("UPDATE users SET unit_ids = $2 WHERE id = $1", [p.id, body.unitIds]); }
  if (body.removePasskeys) await q("DELETE FROM passkeys WHERE user_id = $1", [p.id]);
  if (body.active === false || body.phone || password || body.removePasskeys) await q("DELETE FROM sessions WHERE user_id=$1 AND token_hash<>$2", [p.id, ctx.tokenHash]);
  await audit(q, ctx.actor, body.removePasskeys ? "passkey.reset" : "user.change", "user", p.id, body.removePasskeys ? { name: u.name } : { ...body });
  return { login: password ? { username: u.username, password } : null };
});
const roleIn = z.object({ name: text(40), permissions: z.array(z.enum(Object.keys(PERMISSIONS) as [Permission, ...Permission[]])).refine((p) => !p.includes("offering.receive") || !p.some((x) => NO_OFFERINGS.includes(x)), "Pastors and support can't receive offerings.") });
add("POST", "accounts/roles", roleIn, async ({ q, ctx, body }) => { need(ctx, "accounts.manage"); await guardWaive(q, ctx, { perms: body.permissions }); const [r] = await q("INSERT INTO roles (name, permissions) VALUES ($1,$2) RETURNING id", [body.name, body.permissions]); await audit(q, ctx.actor, "role.create", "role", r.id, body); return {}; });
add("PATCH", "accounts/roles/:id", roleIn, async ({ q, ctx, p, body }) => {
  need(ctx, "accounts.manage");
  await guardWaive(q, ctx, { roleId: p.id, perms: body.permissions });
  await q("UPDATE roles SET name=$2, permissions=$3 WHERE id=$1", [p.id, body.name, body.permissions]);
  const [{ n }] = await q("SELECT count(*)::int n FROM users u JOIN roles r ON r.id=u.role_id WHERE u.active AND u.unit_ids IS NULL AND 'accounts.manage'=ANY(r.permissions)");
  if (!n) throw new Oops(409, "Someone has to be able to manage accounts.");
  await audit(q, ctx.actor, "role.change", "role", p.id, body);
  return {};
});
add("GET", "history", null, async ({ q, ctx }) => { need(ctx, "accounts.manage"); return q("SELECT id, at, actor, action, entity, detail FROM audit_log WHERE action NOT LIKE 'auth.%' AND action NOT LIKE 'text.%' ORDER BY id DESC LIMIT 200"); });

// Support --------------------------------------------------------------------
add("GET", "support", null, async ({ q, ctx }) => {
  need(ctx, "support.view");
  return { users: await everyone(q), failedTexts: (await q("SELECT count(*)::int n FROM audit_log WHERE action = 'text.failed' AND at > now() - interval '7 days'"))[0].n };
});
add("GET", "support/logs", null, async ({ q, ctx, search }) => { need(ctx, "support.view"); return logs(q, search.get("kind") || "all", (search.get("q") ?? "").trim().slice(0, 80), Number(search.get("before")) || null); });
/** Texts a new first password to somebody who has never used theirs. Support never sees it, and can't reset a login that works. */
add("POST", "support/login", z.object({ kind: z.enum(["user", "leader"]), id }), async ({ ctx, body }) => {
  need(ctx, "support.view");
  const login = await tx(async (q) => {
    const used = new Oops(409, "This login is already in use. Ask an admin to reset it.");
    if (body.kind === "user") {
      const password = auth.tempPassword();
      const [u] = await q("UPDATE users SET password_hash = $2 WHERE id = $1 AND active AND must_change RETURNING phone, username", [body.id, await auth.hashPassword(password)]);
      if (!u) throw used;
      await audit(q, ctx.actor, "login.reset", "user", body.id);
      return { username: u.username as string, password, phone: u.phone as string, unit: "church office" };
    }
    const [t] = await q("SELECT t.unit_id, t.role FROM leadership_terms t LEFT JOIN unit_accounts a ON a.unit_id = t.unit_id WHERE t.id = $1 AND t.ended_at IS NULL AND CASE WHEN t.password_hash IS NULL THEN COALESCE(a.must_change, true) ELSE t.must_change END", [body.id]);
    if (!t) throw used;
    await audit(q, ctx.actor, "login.reset", "unit", t.unit_id);
    return (t.role === "assistant" && (await issueAssistant(q, body.id))) || issueLogin(q, t.unit_id, true);
  });
  if (!(await textLogin(login))) throw new Oops(502, "The text couldn't be sent. Check the number, then try again.");
  return {};
}, { noTx: true });

/** The body as JSON, or null if it isn't any. Stops reading past 2 MB; a full fellowship's report is a fraction of that. */
export async function readJson(req: Request): Promise<unknown> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of (req.body ?? []) as unknown as AsyncIterable<Uint8Array>) {
    if ((size += part.length) > 2_000_000) throw new Oops(413, "That is too much to send at once.");
    parts.push(part);
  }
  try { return JSON.parse(Buffer.concat(parts).toString("utf8")); } catch { return null; }
}
/** Cookies travel with cross-site posts from older browsers; the page's own origin is required. */
export function sameSite(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) return;
  const host = URL.canParse(origin) ? new URL(origin).host : null;
  if (host !== (req.headers.get("x-forwarded-host") ?? req.headers.get("host"))) throw new Oops(403, "Not allowed from another site.");
}

const MONEY = new Set(["offering", "offeringStatus", "offeringNote", "recipientId", "recipient", "owed", "balance"]);
export async function handle(req: Request, path: string[], token: string | undefined): Promise<Response> {
  try {
    const p: Record<string, string> = {};
    const r = routes.find((r) => r.method === req.method && r.parts.length === path.length && r.parts.every((s, i) => s.startsWith(":") || s === path[i]));
    if (!r) throw new Oops(404, "Not found.");
    r.parts.forEach((s, i) => { if (s.startsWith(":")) p[s.slice(1)] = path[i]; });
    if (Object.values(p).some((v) => !id.safeParse(v).success)) throw new Oops(404, "Not found.");
    if (req.method !== "GET" && !r.parts.includes("callback")) sameSite(req);
    const ctx = r.open ? null : await auth.readSession(token);
    if (!r.open && !ctx) throw new Oops(401, "Sign in to continue.", { code: "signed_out" });
    if (ctx?.mustChange && !(r.parts[0] === "auth" || r.parts[0] === "bundle")) throw new Oops(403, "Choose your own password first.");
    let body: Row = {};
    if (r.schema) {
      const parsed = r.schema.safeParse(await readJson(req));
      if (!parsed.success) throw new Oops(400, parsed.error.issues[0].message, { fields: Object.fromEntries(parsed.error.issues.map((i) => [i.path.join("."), i.message])) });
      body = parsed.data as Row;
    }
    const input = { ctx: ctx!, p, body, search: new URL(req.url).searchParams, req };
    const out = r.noTx ? await r.run({ ...input, q: query }) : await tx((q) => r.run({ ...input, q }));
    if (out instanceof Response) return out;
    // Whoever may not see money is never sent any, whichever screen asked.
    const plain = ctx?.kind === "user" && !ctx.perms.has("view.money") ? JSON.parse(JSON.stringify(out ?? null, (k, v) => (MONEY.has(k) ? null : v))) : out;
    return Response.json(plain, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof Oops) return Response.json({ error: e.message, ...e.extra }, { status: e.status });
    if ((e as Row).code === "23505") return Response.json({ error: "That already exists." }, { status: 409 });
    if ((e as Row).code === "22P02") return Response.json({ error: "That link isn't right." }, { status: 400 });
    console.error(req.method, path.join("/"), e);
    return Response.json({ error: "Something went wrong on our side. Try again." }, { status: 500 });
  }
}
