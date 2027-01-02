import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { remindDetails, sendReminders } from "@/server/jobs";
import { pool, query, tx } from "@/server/db";
import { draftNextWeek } from "@/server/weeks";
import { sendPushes } from "@/server/push";
import { closeDue, syncObligations } from "@/server/reports";
import { sendCode, startLogin } from "@/server/auth";
import { checkPayment } from "@/server/moolre";
import { dueWords, laterTime, moolreFee, reportText, toPesewas, ghanaPhone } from "@/shared/rules";
import { client, expire, fresh, level, report, root, signIn, unit, user } from "./helpers";

type U = Awaited<ReturnType<typeof unit>>;
let admin: Awaited<ReturnType<typeof user>>, pastor: typeof admin, staff: typeof admin, external: typeof admin;
let fel: U, cell: U, cell2: U, person: string, weekId: string;
const iso = (h: number) => new Date(Date.now() + h * 3600e3).toISOString();
const ob = async (unitId: string, kind: "service" | "meeting") => (await query(`SELECT * FROM obligations WHERE unit_id=$1 AND ${kind}_id IS NOT NULL ORDER BY due_at DESC LIMIT 1`, [unitId]))[0];
const fees = (id: string) => query("SELECT kind, pesewas FROM ledger_entries WHERE obligation_id=$1 ORDER BY id", [id]);

/** A published week around now, with one joint service and both meetings still open. */
async function week() {
  await query("TRUNCATE obligations, weeks, services, week_meetings, notifications CASCADE").catch(async () => { throw new Error("truncate"); });
  const monday = new Date(Date.now() - ((new Date().getUTCDay() + 6) % 7) * 86400e3).toISOString().slice(0, 10);
  weekId = (await admin.api("POST", "weeks", { name: "Week 1", startsOn: monday })).id;
  await query("UPDATE week_meetings SET due_at = now() + interval '5 hours', reminders = ARRAY[now() + interval '1 hour'] WHERE week_id=$1", [weekId]);
  await query("DELETE FROM services WHERE week_id=$1", [weekId]);
  const [s] = await query("INSERT INTO services (week_id, type_id, name, starts_at, due_at, reminders) SELECT $1, id, 'Sunday service', now(), now() + interval '6 hours', ARRAY[now() + interval '1 hour'] FROM service_types WHERE weekday=0 RETURNING id", [weekId]);
  await query("INSERT INTO service_units VALUES ($1,$2)", [s.id, await root()]);
  await admin.api("PATCH", `weeks/${weekId}`, { publish: true });
  return s.id as string;
}

beforeAll(async () => {
  await fresh();
  admin = await user("Ada Admin", "0240000001", "Admin");
  pastor = await user("Pastor P", "0240000002", "Pastor");
  staff = await user("Sam Staff", "0240000003", "Staff");
  external = await user("Eve External", "0240000004", "External");
  fel = await unit(admin.api, await root(), "Fellowship", "Empowered", { name: "Kojo Fel", phone: "0240000010" });
  cell = await unit(fel.api, fel.id, "Cell", "Empowered Cell 2", { name: "Yaa Osei", phone: "0240000011" });
  cell2 = await unit(fel.api, fel.id, "Cell", "Empowered Cell 3", { name: "Kofi Boat", phone: "0240000012" });
  await query("UPDATE unit_accounts SET first_issued_at = now() - interval '2 days'");
  person = (await cell.api("POST", "people", { unitId: cell.id, name: "Ama Mensah", phone: "024 111 2222" })).id;
});
afterAll(() => pool.end());

describe("small rules", () => {
  it("reads phones and money", () => {
    expect(ghanaPhone("+233 24 123 4567")).toBe("0241234567");
    expect(ghanaPhone("12345")).toBeNull();
    expect(toPesewas("1,250.5")).toBe(125050);
    expect(toPesewas("1.234")).toBeNull();
    expect(moolreFee(10000)).toBe(200);
  });
  it("writes the WhatsApp report", () => {
    expect(reportText({ title: "Sunday service", date: "2027-01-03T09:00:00Z", level: "Cell", unit: "Empowered Cell 2", leader: "Yaa Osei", members: 3, visitors: 0, firstTimers: 1 }))
      .toBe("SUNDAY SERVICE ATTENDANCE\n3rd January\n\nCell: Empowered Cell 2\nCell leader: Yaa Osei\nNo. of members in service: 3\nNo. of visitors: 0\nNo. of first timers: 1\n\nTotal attendance: 4");
    expect(reportText({ title: "Sunday service", date: "2027-01-03T09:00:00Z", level: "Cell", unit: "Online Cell 1", leader: "Yaa Osei", members: 1, visitors: 0, firstTimers: 0, online: 5 })).toMatch(/Total attendance: 1\nWatched online: 5$/);
  });
});

describe("who can do what", () => {
  it("keeps a cell leader inside their cell", async () => {
    expect((await cell.api("GET", `people?unit=${cell2.id}`)).status).toBe(403);
    expect((await cell.api("GET", `overview?unit=${fel.id}`)).status).toBe(403);
    expect((await cell.api("POST", "people", { unitId: cell2.id, name: "X", phone: "0241112223" })).status).toBe(403);
    expect((await cell.api("PATCH", `people/${person}`, { unitId: cell2.id })).status).toBe(403);
    expect((await cell.api("PATCH", `units/${cell.id}`, { name: "Mine" })).status).toBe(403);
    expect((await cell.api("POST", `units/${cell.id}/leader`, { name: "X", phone: "0241112223", text: false })).status).toBe(403);
    expect((await cell.api("POST", "weeks", { name: "W", startsOn: "2027-02-01" })).status).toBe(403);
    expect((await client()("GET", "bundle")).status).toBe(401);
  });
  it("lets external accounts see totals but not contacts", async () => {
    expect((await external.api("GET", "overview")).status).toBe(200);
    expect((await external.api("GET", "people")).status).toBe(403);
    expect(JSON.stringify(await external.api("GET", "units"))).not.toContain("0240000011");
    expect((await external.api("POST", "weeks", { name: "W", startsOn: "2027-02-01" })).status).toBe(403);
  });
  it("stops admins giving themselves the power to waive", async () => {
    const { roles, users } = await admin.api("GET", "accounts");
    const pr = roles.find((r: { name: string }) => r.name === "Pastor"), ar = roles.find((r: { name: string }) => r.name === "Admin");
    expect((await admin.api("PATCH", `accounts/roles/${ar.id}`, { name: "Admin", permissions: [...ar.permissions.filter((x: string) => x !== "offering.receive"), "fees.waive"] })).status).toBe(403);
    expect((await admin.api("POST", "accounts/roles", { name: "Sneaky", permissions: ["fees.waive"] })).status).toBe(403);
    expect((await admin.api("POST", "accounts/users", { name: "Me", phone: "0249999999", roleId: pr.id, unitIds: null })).status).toBe(403);
    expect((await admin.api("PATCH", `accounts/users/${staff.id}`, { roleId: pr.id })).status).toBe(403);
    // Taking over the Pastor's account by changing its phone is the same thing.
    expect((await admin.api("PATCH", `accounts/users/${users.find((u: { name: string }) => u.name === "Pastor P").id}`, { phone: "0249999999" })).status).toBe(403);
  });
  it("refuses requests from other sites", async () => {
    const { handle } = await import("@/server/api");
    const r = await handle(new Request("http://localhost/api/v1/notifications/read", { method: "POST", headers: { host: "localhost", origin: "https://evil.example" } }), ["notifications", "read"], cell.token);
    expect(r.status).toBe(403);
  });
  it("signs out the old leader when the leader changes", async () => {
    const c = await unit(fel.api, fel.id, "Cell", "Changing Cell", { name: "Old Leader", phone: "0240000020" });
    const r = await fel.api("POST", `units/${c.id}/leader`, { name: "New Leader", phone: "0240000021", text: false });
    expect((await c.api("GET", "bundle")).status).toBe(401);
    await expect(signIn(c.login.username, "password1", "0240000020")).rejects.toThrow("Wrong username");
    const now = client(await signIn(r.login.username, r.login.password, "0240000021"));
    expect((await now("GET", "bundle")).me).toMatchObject({ name: "New Leader", mustChange: true });
    expect((await now("GET", "people")).status).toBe(403); // until they choose a password
    expect((await admin.api("PATCH", `units/${c.id}`, { archive: true })).status).toBe(409); // the old leader is still a member
    const old = (await admin.api("GET", `people?unit=${c.id}`)).people.find((p: { leads: boolean }) => !p.leads);
    await admin.api("PATCH", `people/${old.id}`, { archive: true });
    expect((await admin.api("PATCH", `units/${c.id}`, { archive: true })).status).toBe(200);
  });
  it("opens every unit a person leads", async () => {
    const g = await unit(admin.api, await root(), "Group", "Two Hats", { name: "Yaa Osei", phone: "0240000011" });
    expect((await cell.api("GET", "bundle")).units.map((u: { name: string }) => u.name).sort()).toEqual(["Empowered Cell 2", "Two Hats"]);
    await admin.api("PATCH", `units/${g.id}`, { archive: true });
  });
});

describe("deadlines and fees", () => {
  it("asks each unit for the right things, once", async () => {
    await week();
    await tx(syncObligations); await tx(syncObligations);
    const rows = await query("SELECT u.name, count(service_id)::int s, count(meeting_id)::int m FROM obligations o JOIN units u ON u.id=o.unit_id GROUP BY 1 ORDER BY 1");
    expect(rows).toEqual([{ name: "Empowered", s: 0, m: 1 }, { name: "Empowered Cell 2", s: 1, m: 1 }, { name: "Empowered Cell 3", s: 1, m: 1 }]);
  });
  it("charges GHS 100 once for a missed report, however often the job runs", async () => {
    const o = await ob(cell.id, "service");
    await expire(o.id);
    await tx(closeDue); await tx(closeDue);
    expect(await fees(o.id)).toEqual([{ kind: "charge", pesewas: 10000 }]);
    expect((await query("SELECT status, leader_name FROM obligations WHERE id=$1", [o.id]))[0]).toEqual({ status: "missed", leader_name: "Yaa Osei" });
  });
  it("refuses a report after the deadline until it is reopened, then keeps the fee and the late mark", async () => {
    const o = await ob(cell.id, "service");
    const body = report({ marks: [{ personId: person, mark: "present" }] });
    expect((await cell.api("POST", `reports/${o.id}/submit`, body)).status).toBe(409);
    expect((await cell.api("POST", "reopen", { ids: [o.id], until: iso(2) })).status).toBe(403);
    expect((await staff.api("POST", "reopen", { ids: [o.id], until: iso(2) })).reopened).toBe(1);
    expect(await cell.api("POST", `reports/${o.id}/submit`, body)).toMatchObject({ status: 200, late: true });
    expect(await fees(o.id)).toHaveLength(1);
    // Only the Pastor waives, and it is still late afterwards.
    expect((await admin.api("POST", "fees/waive", { obligationId: o.id, reason: "Was ill" })).status).toBe(403);
    expect((await staff.api("POST", "fees/waive", { obligationId: o.id, reason: "Was ill" })).status).toBe(403);
    expect((await pastor.api("POST", "fees/waive", { obligationId: o.id, reason: "Was ill" })).status).toBe(200);
    expect((await pastor.api("POST", "fees/waive", { obligationId: o.id, reason: "Again" })).status).toBe(409);
    expect((await query("SELECT late, status FROM obligations WHERE id=$1", [o.id]))[0]).toEqual({ late: true, status: "submitted" });
    expect((await query("SELECT sum(pesewas)::int b FROM ledger_entries WHERE unit_id=$1", [cell.id]))[0].b).toBe(0);
  });
  it("sends a report finished on time but arriving late to review, and drops the fee if approved", async () => {
    const o = await ob(cell2.id, "service");
    await expire(o.id, 60);
    await tx(closeDue);
    expect(await fees(o.id)).toHaveLength(1);
    const r = await cell2.api("POST", `reports/${o.id}/submit`, report({ finishedAt: new Date(Date.now() - 2 * 3600e3).toISOString() }));
    expect(r.reviewNeeded ?? (await query("SELECT status FROM obligations WHERE id=$1", [o.id]))[0].status).toBe("review_late");
    await staff.api("POST", `reviews/${o.id}`, { approve: true, note: "" });
    expect((await fees(o.id)).map((f) => f.kind)).toEqual(["charge", "reversal"]);
    expect((await query("SELECT status, late FROM obligations WHERE id=$1", [o.id]))[0]).toEqual({ status: "submitted", late: false });
  });
  it("holds “no meeting” for review and charges on rejection", async () => {
    const o = await ob(cell2.id, "meeting");
    expect((await cell2.api("POST", `reports/${o.id}/submit`, report({ noMeetingReason: "Everyone travelled" }))).status).toBe(200);
    await expire(o.id); await tx(closeDue);
    expect(await fees(o.id)).toHaveLength(0);
    expect((await staff.api("POST", `reviews/${o.id}`, { approve: false, note: "" })).status).toBe(400);
    await staff.api("POST", `reviews/${o.id}`, { approve: false, note: "You met last week" });
    expect(await fees(o.id)).toEqual([{ kind: "charge", pesewas: 10000 }]);
  });
  it("does not charge automatically when the app was down before the deadline", async () => {
    await week();
    const o = await ob(cell.id, "service");
    await expire(o.id);
    await query("DELETE FROM heartbeats WHERE at > now() - interval '40 minutes'");
    await tx(closeDue);
    expect((await query("SELECT status FROM obligations WHERE id=$1", [o.id]))[0].status).toBe("review_outage");
    expect(await fees(o.id)).toHaveLength(0);
  });
  it("does not charge a unit whose login came after the first reminder", async () => {
    const o = await ob(cell2.id, "service");
    await query("UPDATE unit_accounts SET first_issued_at = $2 WHERE unit_id=$1", [cell2.id, new Date(+o.first_reminder_at + 1000)]);
    await expire(o.id); await tx(closeDue);
    expect(await fees(o.id)).toHaveLength(0);
    await query("UPDATE unit_accounts SET first_issued_at = now() - interval '2 days' WHERE unit_id=$1", [cell2.id]);
  });
  it("withdraws deadlines and fees when a service is cancelled", async () => {
    const s = await week();
    const o = await ob(cell.id, "service");
    await expire(o.id); await tx(closeDue);
    // Fees exist now, so cancelling would waive them: the Pastor's alone. A refusal changes nothing.
    for (const who of [staff, admin]) expect((await who.api("POST", `services/${s}/cancel`, {})).status).toBe(403);
    expect((await fees(o.id)).map((f) => f.pesewas)).toEqual([10000]);
    expect((await ob(cell2.id, "service")).status).toBe("expected");
    expect((await pastor.api("POST", `services/${s}/cancel`, {})).status).toBe(200);
    expect((await fees(o.id)).map((f) => f.pesewas)).toEqual([10000, -10000]);
    expect((await ob(cell2.id, "service")).status).toBe("cancelled");
  });
  it("lets staff cancel a service nobody has been charged for", async () => {
    expect((await staff.api("POST", `services/${await week()}/cancel`, {})).status).toBe(200);
    expect((await ob(cell.id, "service")).status).toBe("cancelled");
  });
  it("uses the rate in force when it was due", async () => {
    const s = await week();
    const [{ type_id }] = await query("SELECT type_id FROM services WHERE id=$1", [s]);
    const o = await ob(cell.id, "service");
    await expire(o.id, 5);
    await admin.api("POST", "settings/rates", { serviceTypeId: type_id, pesewas: 5000 });
    await tx(closeDue);
    expect((await fees(o.id))[0].pesewas).toBe(10000);
    const o2 = await ob(cell2.id, "service");
    await query("UPDATE fee_rates SET effective_from = now() - interval '1 day' WHERE service_type_id=$1", [type_id]);
    await expire(o2.id, 1); await tx(closeDue);
    expect((await fees(o2.id))[0].pesewas).toBe(5000);
    await expect(query("UPDATE ledger_entries SET pesewas=1")).rejects.toThrow("append-only");
  });
  it("splits services between units", async () => {
    const s = await week();
    await query("DELETE FROM service_units WHERE service_id=$1", [s]);
    await query("INSERT INTO service_units VALUES ($1,$2)", [s, cell2.id]);
    await tx(syncObligations);
    expect((await ob(cell.id, "service")).status).toBe("cancelled");
    expect((await ob(cell2.id, "service")).status).toBe("expected");
  });
  it("reminds only units that haven't sent, once", async () => {
    await week();
    await query("UPDATE weeks SET published_at = now() - interval '1 day'");
    await query("UPDATE services SET reminders = ARRAY[now() - interval '1 minute']");
    await cell.api("POST", `reports/${(await ob(cell.id, "service")).id}/submit`, report({ marks: [{ personId: person, mark: "absent" }] }));
    await sendReminders(); await sendReminders();
    expect(await query("SELECT unit_id FROM notifications WHERE dedupe_key LIKE 'rem:%'")).toEqual([{ unit_id: cell2.id }]);
  });
});

describe("a week without fees", () => {
  it("charges nobody in a week without fees, and keeps what was already charged", async () => {
    await week();
    const a = await ob(cell.id, "service"), b = await ob(cell2.id, "service"), c = await ob(cell.id, "meeting");
    await expire(a.id); await tx(closeDue);
    expect(await fees(a.id)).toHaveLength(1);
    expect((await cell.api("PATCH", `weeks/${weekId}`, { fines: false })).status).toBe(403);
    expect((await admin.api("PATCH", `weeks/${weekId}`, { fines: false })).status).toBe(200);
    await expire(b.id); await tx(closeDue);
    expect(await fees(b.id)).toEqual([]);
    expect((await query("SELECT status FROM obligations WHERE id=$1", [b.id]))[0].status).toBe("missed");
    expect(await query("SELECT 1 FROM notifications WHERE dedupe_key = $1", [`fee:${b.id}`])).toEqual([]);
    expect(await fees(a.id)).toHaveLength(1);
    expect((await cell.api("GET", "bundle")).units[0].obligations.every((o: { fines: boolean }) => !o.fines)).toBe(true);
    // A reason the office doesn't accept costs nothing either.
    expect((await cell.api("POST", `reports/${c.id}/submit`, report({ noMeetingReason: "Everyone travelled" }))).status).toBe(200);
    expect((await admin.api("POST", `reviews/${c.id}`, { approve: false, note: "Please meet" })).status).toBe(200);
    expect(await fees(c.id)).toEqual([]);
    // Back on: for deadlines still to come, not for the one that has passed.
    await admin.api("PATCH", `weeks/${weekId}`, { fines: true }); await tx(closeDue);
    expect(await fees(b.id)).toEqual([]);
    const d = await ob(cell2.id, "meeting");
    await expire(d.id); await tx(closeDue);
    expect(await fees(d.id)).toHaveLength(1);
    await week(); await tx(syncObligations);
  });
});

describe("units whose reports are optional", () => {
  const set = (api: typeof admin.api, id: string, optional: boolean) => api("POST", `units/${id}/optional`, { optional });
  const flags = async () => (await query("SELECT u.name, bool_and(o.optional) optional FROM obligations o JOIN units u ON u.id=o.unit_id GROUP BY 1 ORDER BY 1")).map((r) => r.optional);
  const overdue = () => query("UPDATE obligations SET due_at = now() - interval '1 minute' WHERE status <> 'cancelled'");

  it("is for the office to decide, never the leader", async () => {
    await week();
    for (const api of [cell.api, fel.api, external.api]) expect((await set(api, cell.id, true)).status).toBe(403);
    expect((await set(admin.api, await root(), true)).status).toBe(400);
    expect(await flags()).toEqual([false, false, false]);
  });
  it("covers everything under it, and tells each leader once", async () => {
    expect((await set(admin.api, fel.id, true)).status).toBe(200);
    expect((await set(admin.api, fel.id, true)).status).toBe(200);
    expect(await flags()).toEqual([true, true, true]);
    expect((await query("SELECT title FROM notifications WHERE dedupe_key LIKE 'optional:%'")).map((n) => n.title)).toEqual(Array(3).fill("Your reports are now optional"));
    expect((await admin.api("GET", "settings")).optional).toMatchObject([{ name: "Empowered" }]);
    // A cell already covered from above isn't told that nothing changed.
    await set(admin.api, cell.id, true); await set(admin.api, cell.id, false);
    expect(await query("SELECT 1 FROM notifications WHERE title = 'Your reports are needed again'")).toHaveLength(0);
  });
  it("sends no reminders, isn't counted as missing, and can still be sent", async () => {
    await query("UPDATE weeks SET published_at = now() - interval '1 day'");
    await query("UPDATE services SET reminders = ARRAY[now() - interval '1 minute']");
    await sendReminders();
    expect(await query("SELECT 1 FROM notifications WHERE dedupe_key LIKE 'rem:%'")).toHaveLength(0);
    expect((await admin.api("GET", "overview")).events).toEqual([]);
    const o = await ob(cell.id, "service");
    expect(await cell.api("POST", `reports/${o.id}/submit`, report({ marks: [{ personId: person, mark: "present" }] }))).toMatchObject({ status: 200, state: "submitted" });
    expect((await admin.api("GET", "overview")).events).toMatchObject([{ expected: 1, submitted: 1, present: 1 }]);
    // Its totals go at the top from the second reminder, or the deadline when there is only one.
    const shown = async () => (await admin.api("GET", "overview")).events[0].totalsAt, [{ due }] = await query("SELECT due_at due FROM services WHERE id=$1", [o.service_id]);
    expect(await shown()).toBe(due.toISOString());
    await query("UPDATE services SET reminders = ARRAY[due_at - interval '1 hour', due_at - interval '3 hours', due_at - interval '2 hours'] WHERE id=$1", [o.service_id]);
    expect(await shown()).toBe(new Date(+due - 2 * 3600e3).toISOString());
    // Nothing to decide about a meeting that didn't happen.
    expect(await cell.api("POST", `reports/${(await ob(cell.id, "meeting")).id}/submit`, report({ noMeetingReason: "Everyone travelled" }))).toMatchObject({ state: "excused" });
    expect((await admin.api("GET", "reviews")) as unknown).toHaveLength(0);
  });
  it("marks people as online, neither here nor absent, and only there", async () => {
    const o = await ob(cell.id, "service"), online = { marks: [{ personId: person, mark: "online" }] };
    expect((await cell.api("POST", `reports/${o.id}/submit`, report({ ...online, baseVersion: o.version }))).status).toBe(200);
    expect((await admin.api("GET", `reports/${o.id}`)).counts).toMatchObject({ present: 0, absent: 0, online: 1 });
    expect((await admin.api("GET", "overview")).events.find((e: { service: boolean }) => e.service)).toMatchObject({ present: 0, watched: 1, online: null });
    expect((await admin.api("GET", `events/${o.service_id}/reports`) as unknown as { id: string }[]).find((r) => r.id === o.id)).toMatchObject({ total: 0, absent: 0, first: 0, visitors: 0, watched: 1 });
    // A report already sent keeps its rule, and its online marks, when reports are needed again.
    await query("UPDATE obligations SET first_reminder_at = now() + interval '1 minute' WHERE id=$1", [o.id]);
    await query("UPDATE services SET reminders = ARRAY[now() + interval '1 minute']");
    await set(admin.api, fel.id, false);
    expect((await ob(cell.id, "service")).optional).toBe(true);
    // Where reports are needed, watching online is absent.
    const n = await ob(cell2.id, "service");
    expect(n.optional).toBe(false);
    const kofi = (await query("SELECT id FROM people WHERE unit_id=$1 LIMIT 1", [cell2.id]))[0].id;
    expect((await cell2.api("POST", `reports/${n.id}/submit`, report({ marks: [{ personId: kofi, mark: "online" }] }))).status).toBe(200);
    expect((await admin.api("GET", `reports/${n.id}`)).counts).toMatchObject({ absent: 1, online: 0 });
    await query("DELETE FROM receipts WHERE obligation_id=$1", [n.id]);
    await query("DELETE FROM attendance_marks WHERE obligation_id=$1", [n.id]);
    await query("UPDATE obligations SET version=0, status='expected', submitted_by=NULL, received_at=NULL WHERE id=$1", [n.id]);
    await set(admin.api, fel.id, true);
  });
  it("closes without a fee, and takes one finished in time", async () => {
    await overdue(); await tx(closeDue);
    const o = await ob(cell2.id, "service");
    expect(o.status).toBe("skipped");
    expect(await query("SELECT 1 FROM ledger_entries e JOIN obligations o ON o.id=e.obligation_id")).toHaveLength(0);
    expect((await cell2.api("POST", `reports/${o.id}/submit`, report())).status).toBe(409);
    expect(await cell2.api("POST", `reports/${o.id}/submit`, report({ finishedAt: iso(-1) }))).toMatchObject({ status: 200, state: "submitted", late: false });
  });
  it("is needed again from the next report, never one whose reminders have begun", async () => {
    await week();
    expect(await flags()).toEqual([true, true, true]);
    await query("UPDATE obligations SET first_reminder_at = now() - interval '1 hour' WHERE unit_id=$1", [cell2.id]);
    await query("UPDATE weeks SET published_at = now() - interval '1 day'");
    expect((await set(admin.api, fel.id, false)).status).toBe(200);
    expect(await flags()).toEqual([false, false, true]);
    await query("INSERT INTO heartbeats SELECT generate_series(date_trunc('minute', now()) - interval '4 hours', now(), interval '1 minute') ON CONFLICT DO NOTHING");
    await overdue(); await tx(closeDue);
    expect(await fees((await ob(cell.id, "service")).id)).toHaveLength(1);
    expect(await fees((await ob(cell2.id, "service")).id)).toHaveLength(0);
  });
  it("keeps a fee already charged", async () => {
    const o = await ob(cell.id, "service");
    await set(admin.api, cell.id, true); await set(admin.api, cell.id, false);
    expect(await ob(cell.id, "service")).toMatchObject({ id: o.id, status: "missed", optional: false });
    expect(await fees(o.id)).toHaveLength(1);
  });
});

describe("sending reports", () => {
  it("ignores a retry, and tells two editors apart", async () => {
    await week();
    const o = await ob(cell.id, "service");
    const first = report({ marks: [{ personId: person, mark: "present" }], newPeople: [{ id: randomUUID(), name: "New Nana", phone: "0245550001", cellId: cell.id }], visitors: [{ id: randomUUID(), name: "Visiting Vera", phone: "0245550002" }] });
    first.marks = [...first.marks, { personId: (first as never as { newPeople: { id: string }[] }).newPeople[0].id, mark: "first_timer" }] as never;
    expect((await cell.api("POST", `reports/${o.id}/submit`, first)).version).toBe(1);
    expect((await cell.api("POST", `reports/${o.id}/submit`, first)).version).toBe(1);
    expect((await query("SELECT count(*)::int n FROM people WHERE name='New Nana'"))[0].n).toBe(1);
    expect(await cell.api("POST", `reports/${o.id}/submit`, report())).toMatchObject({ status: 409, code: "conflict" });
    const ov = await external.api("GET", "overview");
    expect(ov.events.find((e: { service: boolean }) => e.service)).toMatchObject({ present: 1, first: 1, visitors: 1, submitted: 1, expected: 2 });
  });
  it("lists meeting reports by kind, and adds up each service, for the office only", async () => {
    const cells = (await query("SELECT id FROM levels WHERE name = 'Cell'"))[0].id;
    const r = await external.api("GET", `reports?level=${cells}`);
    expect(r).toMatchObject({ status: 200, on: true, week: { id: weekId }, level: { name: "Cell" } });
    expect(r.rows.map((o: { level: string; title: string }) => `${o.level} ${o.title}`).sort()).toEqual(["Cell Cell meeting", "Cell Cell meeting"]);
    const [s] = await external.api("GET", "attendance") as never as Record<string, unknown>[];
    expect(s).toMatchObject({ weekId, expected: 2, submitted: 1, present: 1, first: 1, visitors: 1 });
    for (const path of ["reports", "attendance"]) expect((await client()("GET", path)).status).toBe(401);
    expect((await cell.api("GET", `reports?level=${cells}`)).rows.map((o: { unitId: string }) => o.unitId)).toEqual([cell.id]); // a leader only ever gets their own
    await query("UPDATE weeks SET archived_at = now() WHERE id = $1", [weekId]);
    expect(await external.api("GET", "attendance")).toHaveLength(0);
    await query("UPDATE weeks SET archived_at = NULL WHERE id = $1", [weekId]);
  });
  it("doesn't accept attendance for a service that hasn't begun", async () => {
    const o = await ob(cell2.id, "service");
    await query("UPDATE services SET starts_at = now() + interval '3 hours'");
    expect(await cell2.api("POST", `reports/${o.id}/submit`, report())).toMatchObject({ status: 409, code: "early" });
    await query("UPDATE services SET starts_at = now()");
  });
  it("refuses marks for someone else's members, and other units' reports", async () => {
    const o = await ob(cell2.id, "service");
    expect((await cell2.api("POST", `reports/${o.id}/submit`, report({ marks: [{ personId: person, mark: "present" }] }))).status).toBe(400);
    expect((await cell.api("POST", `reports/${o.id}/submit`, report())).status).toBe(403);
  });
  it("has the fellowship leader report for every cell, with an offering the recipient confirms", async () => {
    const o = await ob(fel.id, "meeting");
    const base = { marks: [{ personId: person, mark: "present" }], offeringPesewas: 25050 };
    expect((await fel.api("POST", `reports/${o.id}/submit`, report({ ...base, hasPhoto: true }))).error).toMatch(/who received/);
    expect((await fel.api("POST", `reports/${o.id}/submit`, report({ ...base, recipientId: staff.id }))).error).toMatch(/photo/);
    expect(await fel.api("POST", `reports/${o.id}/submit`, report({ ...base, recipientId: staff.id, hasPhoto: true }))).toMatchObject({ status: 200, photoNeeded: true });
    expect((await query("SELECT cell_id FROM attendance_marks WHERE obligation_id=$1", [o.id]))[0].cell_id).toBe(cell.id);
    expect((await admin.api("POST", `offerings/${o.id}`, { confirm: true, note: "" })).status).toBe(403);
    expect((await staff.api("POST", `offerings/${o.id}`, { confirm: true, note: "" })).status).toBe(200);
    // Changing the amount afterwards asks for confirmation again.
    await fel.api("POST", `reports/${o.id}/submit`, report({ ...base, offeringPesewas: 30000, recipientId: staff.id, hasPhoto: true, baseVersion: 1 }));
    expect((await query("SELECT offering_status FROM obligations WHERE id=$1", [o.id]))[0].offering_status).toBe("pending");
  });
  it("keeps old attendance with the old cell when someone moves", async () => {
    await admin.api("PATCH", `people/${person}`, { unitId: cell2.id });
    expect((await query("SELECT DISTINCT cell_id FROM attendance_marks WHERE person_id=$1", [person]))).toEqual([{ cell_id: cell.id }]);
    await admin.api("PATCH", `people/${person}`, { unitId: cell.id });
  });
});

describe("a report resent after the reply was lost", () => {
  it("replaces the phone's own earlier copy without calling it a conflict", async () => {
    await week();
    const o = await ob(cell.id, "service");
    const a = report({ marks: [{ personId: person, mark: "present" }] });
    await cell.api("POST", `reports/${o.id}/submit`, a);
    expect(await cell.api("POST", `reports/${o.id}/submit`, report({ marks: [{ personId: person, mark: "absent" }], replaces: [a.submissionId] }))).toMatchObject({ status: 200, version: 2 });
  });
});

describe("sign-in", () => {
  it("gives office accounts a username, and no longer takes their number", async () => {
    const name = async (n: string) => (await query("SELECT office_username($1) u", [n]))[0].u;
    expect(await name("Pastor Ama Esi Mensah")).toBe("amamensah");
    expect(await name("Kofi-Yaw O'Neil")).toBe("kofioneil");
    expect(await name("Sam Staff")).toBe("samstaff2");
    expect(await name("Empowered")).toBe("empowered2"); // a unit has it
    await expect(startLogin("0240000003", "password1", "u")).rejects.toThrow("Wrong username");
    await expect(startLogin(" SamStaff ", "password1", "u")).resolves.toMatchObject({ people: [{ name: "Sam Staff" }] });
    const change = (username: string) => admin.api("PATCH", `accounts/users/${staff.id}`, { username });
    for (const bad of ["a b", "0240000003", "ab"]) expect((await change(bad)).status).toBe(400);
    for (const taken of ["adaadmin", "empowered"]) expect((await change(taken)).status).toBe(409);
    expect((await change("Sammy")).status).toBe(200);
    await expect(startLogin("sammy", "password1", "u")).resolves.toBeTruthy();
    expect((await change("samstaff")).status).toBe(200);
    // Not for people who can't manage accounts, and an admin can't touch the Pastor's.
    for (const api of [external.api, cell.api]) expect((await api("PATCH", `accounts/users/${staff.id}`, { username: "mine" })).status).toBe(403);
    expect((await admin.api("PATCH", `accounts/users/${pastor.id}`, { username: "mine" })).status).toBe(403);
  });
  it("locks a code after five wrong tries", async () => {
    const { startLogin, sendCode, verifyCode } = await import("@/server/auth");
    const { codeFor } = await import("./helpers");
    const s = await startLogin("samstaff", "password1", "x");
    await sendCode(s.challenge, s.people[0].id);
    const right = await codeFor("0240000003"), wrong = right === "000000" ? "000001" : "000000";
    for (let i = 0; i < 5; i++) await expect(verifyCode(s.challenge, wrong)).rejects.toThrow();
    await expect(verifyCode(s.challenge, right)).rejects.toThrow("expired");
  });
  it("slows down password guessing", async () => {
    const { startLogin } = await import("@/server/auth");
    for (let i = 0; i < 10; i++) await expect(startLogin("nobody", "x", "y")).rejects.toThrow("Wrong username");
    await expect(startLogin("nobody", "x", "y")).rejects.toThrow("Too many");
  });
});

describe("details to complete", () => {
  const notes = () => query("SELECT body FROM notifications WHERE dedupe_key LIKE 'details:%' AND unit_id=$1", [cell2.id]);
  it("reminds the cell leader from the next day, in the daytime, once a week, until complete", async () => {
    await query("UPDATE people SET archived_at=now() WHERE unit_id=$1", [cell2.id]);
    await query("DELETE FROM notifications WHERE dedupe_key LIKE 'details:%'");
    const { id } = await cell2.api("POST", "people", { unitId: cell2.id, name: "Akua New", phone: "0245550009" });
    await remindDetails(10);
    expect(await notes()).toHaveLength(0); // added today
    await query("UPDATE people SET created_at = now() - interval '1 day' WHERE id=$1", [id]);
    await remindDetails(3);
    expect(await notes()).toHaveLength(0); // night
    await remindDetails(10); await remindDetails(11);
    expect(await notes()).toEqual([{ body: "Empowered Cell 3: some details are missing." }]);
    await query("UPDATE notifications SET created_at = now() - interval '8 days', dedupe_key = dedupe_key || 'old' WHERE dedupe_key LIKE 'details:%'");
    await remindDetails(10);
    expect(await notes()).toHaveLength(2);
    await query("UPDATE notifications SET created_at = now() - interval '8 days', dedupe_key = dedupe_key || 'old' WHERE dedupe_key LIKE 'details:%'");
    await cell2.api("PATCH", `people/${id}`, { residence: "Tema", schoolWork: "Nurse", birthMonth: 4, joinedYear: 2026, foundation: "completed" });
    await remindDetails(10);
    expect(await notes()).toHaveLength(2);
  });
});

describe("paying a fee by MoMo", () => {
  it("credits once, only when Moolre's status says so", async () => {
    Object.assign(process.env, { MOOLRE_USER: "u", MOOLRE_PUBKEY: "p", MOOLRE_ACCOUNT: "a" });
    await week();
    await expire((await ob(cell2.id, "service")).id); await tx(closeDue);
    const [{ b: before }] = await query("SELECT sum(pesewas)::int b FROM ledger_entries WHERE unit_id=$1", [cell2.id]);
    expect(before).toBeGreaterThan(0);
    let state: unknown = { status: 1, code: "TP01", data: { txstatus: 0, amount: "50.00" } };
    vi.stubGlobal("fetch", async () => Response.json(state));
    const pay = (pesewas: number) => cell2.api("POST", "payments", { unitId: cell2.id, pesewas, phone: "0240000012", channel: "MTN" });
    expect((await pay(before + 1)).status).toBe(400);
    const p = await pay(5000);
    expect(p.state).toBe("waiting");
    expect((await pay(5000)).error).toMatch(/still being confirmed/);
    expect(await checkPayment(p.id)).toBe("waiting");
    state = { status: 1, data: { txstatus: 1, amount: "1.00" } };
    expect(await checkPayment(p.id)).toBe("waiting"); // wrong amount is never credited
    state = { status: 1, data: { txstatus: 1, amount: "50.00", transactionid: 9 } };
    expect(await Promise.all([checkPayment(p.id), checkPayment(p.id)])).toEqual(["approved", "approved"]);
    expect((await query("SELECT sum(pesewas)::int b FROM ledger_entries WHERE unit_id=$1", [cell2.id]))[0].b).toBe(before - 5000);
    vi.unstubAllGlobals();
    void level;
  });
});

describe("security", () => {
  it("doesn't reveal who has a number outside the leader's own part of the church", async () => {
    const out = await cell2.api("POST", "people", { unitId: cell2.id, name: "Probe", phone: "0241112222" });
    expect(out.status).toBe(409);
    expect(out.code).toBe("same_phone");
    expect(out.error).not.toContain("Ama Mensah");
    expect((await cell.api("POST", "people", { unitId: cell.id, name: "Probe", phone: "0241112222" })).error).toContain("Ama Mensah");
  });
  it("signs out a lost phone when the login is reset, through every unit it leads", async () => {
    const who = { name: "Lost Phone", phone: "0240000050" };
    const a = await unit(fel.api, fel.id, "Cell", "Lost A", who), b = await unit(fel.api, fel.id, "Cell", "Lost B", who);
    expect((await fel.api("POST", `units/${a.id}/login`, { text: false })).status).toBe(200);
    expect((await a.api("GET", "bundle")).status).toBe(401);
    expect((await b.api("GET", "bundle")).status).toBe(401);
    expect((await fel.api("GET", "bundle")).status).toBe(200);
  });
  it("ends a staff member's other sessions when they change their password", async () => {
    const u = await user("Two Phones", "0240000051", "Staff");
    const other = client(await signIn("0240000051", "password1", "0240000051"));
    expect((await other("POST", "auth/password", { password: "password2" })).status).toBe(200);
    expect((await other("GET", "bundle")).status).toBe(200);
    expect((await u.api("GET", "bundle")).status).toBe(401);
  });
  it("holds the guessing limit when tries arrive together, without locking out the real leader", async () => {
    const tries = await Promise.allSettled(Array.from({ length: 25 }, () => startLogin(cell.login.username, "wrong", "attacker")));
    expect(tries.filter((t) => t.status === "rejected" && t.reason.status === 401).length).toBe(10);
    await expect(startLogin(cell.login.username, "password1", "leader's phone")).resolves.toBeTruthy();
  });
  it("lets a whole congregation sign in from one connection", async () => {
    for (let i = 0; i < 65; i++) await startLogin(cell.login.username, "password1", "church wifi");
  }, 30_000);
  it("sends at most three codes for one sign-in, even when asked at once", async () => {
    const s = await startLogin(cell2.login.username, "password1", "x");
    const sent = await Promise.allSettled(Array.from({ length: 6 }, () => sendCode(s.challenge, s.people[0].id)));
    expect(sent.filter((r) => r.status === "fulfilled").length).toBe(3);
    await query("DELETE FROM rate_hits WHERE key LIKE 'code:%'");
  });
  it("won't text one number over and over", async () => {
    const texted = [];
    for (let i = 0; i < 7; i++) texted.push((await fel.api("POST", "units", { parentId: fel.id, levelId: await level("Cell"), name: `Spam ${i}`, leader: { name: "Target", phone: "0240000052" }, text: true })).texted);
    expect(texted).toEqual([true, true, true, true, true, false, false]);
  });
  it("refuses oversized requests and malformed ids or origins cleanly", async () => {
    expect((await client()("POST", "auth/start", { username: "x", password: "y".repeat(3_000_000) })).status).toBe(413);
    expect((await admin.api("GET", "people?unit=nonsense")).status).toBe(400);
    const { handle } = await import("@/server/api");
    const r = await handle(new Request("http://localhost/api/v1/notifications/read", { method: "POST", headers: { host: "localhost", origin: "null" } }), ["notifications", "read"], cell.token);
    expect(r.status).toBe(403);
  });
});

describe("church IDs", () => {
  const add = (name: string, phone: string, extra = {}) => cell.api("POST", "people", { unitId: cell.id, name, phone, ...extra });
  const codeOf = async (id: string) => (await query("SELECT code FROM people WHERE id=$1", [id]))[0].code as string;
  it("gives every unit its own ID that survives a rename and a move", async () => {
    const codes = (await query("SELECT code FROM units")).map((u) => u.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect((await query("SELECT code FROM units WHERE parent_id IS NULL"))[0].code).toMatch(/^TACCCH0001\d{4}$/);
    const made = await admin.api("POST", "units", { parentId: fel.id, levelId: await level("Cell"), name: "Mover", leader: null, text: false });
    const other = await admin.api("POST", "units", { parentId: await root(), levelId: await level("Fellowship"), name: "Elsewhere", leader: null, text: false });
    const before = (await query("SELECT code FROM units WHERE id=$1", [made.id]))[0].code;
    expect(before).toMatch(/^TACCCELL\d{8}$/);
    expect((await admin.api("PATCH", `units/${made.id}`, { name: "Moved", parentId: other.id })).status).toBe(200);
    expect((await query("SELECT code FROM units WHERE id=$1", [made.id]))[0].code).toBe(before);
  });
  it("keeps one ID when a visitor joins, changes number, leaves and comes back, or leads", async () => {
    await query("INSERT INTO visitors (id, unit_id, name, phone) VALUES ($1,$2,'Efua Id','0247770001')", [randomUUID(), cell.id]);
    const [{ code }] = await query("SELECT code FROM visitors WHERE phone='0247770001'");
    expect(code).toMatch(/^TACCP\d{8}$/);
    const a = await add(" efua  ID ", "0247770001");
    expect(await codeOf(a.id)).toBe(code);
    await cell.api("PATCH", `people/${a.id}`, { phone: "0247770002" });
    expect(await codeOf(a.id)).toBe(code);
    await cell.api("PATCH", `people/${a.id}`, { archive: true });
    expect(await codeOf((await add("Efua Id", "0247770002")).id)).toBe(code);
    await query("INSERT INTO leadership_terms (unit_id, role, name, phone) VALUES ($1,'assistant','Efua Id','0247770002')", [cell.id]);
    expect((await query("SELECT code FROM leadership_terms WHERE phone='0247770002'"))[0].code).toBe(code);
  });
  it("never gives two people one ID, even with one phone or one name", async () => {
    const ids = [await add("Twin", "0247770003"), await add("Other", "0247770003", { sharedPhone: true }), await add("Twin", "0247770003", { sharedPhone: true })];
    expect(new Set(await Promise.all(ids.map((r) => codeOf(r.id)))).size).toBe(3);
  });
  it("agrees on one ID when two phones add the same visitor at once", async () => {
    await Promise.all(Array.from({ length: 8 }, () => query("INSERT INTO visitors (id, unit_id, name, phone) VALUES ($1,$2,'Same Time','0247770004')", [randomUUID(), cell.id])));
    expect((await query("SELECT DISTINCT code FROM visitors WHERE phone='0247770004'")).length).toBe(1);
  });
  it("can't be changed, finds the person, and reaches the leader's phone", async () => {
    const { id } = await add("Findable", "0247770005");
    const code = await codeOf(id);
    await expect(query("UPDATE people SET code='P-1' WHERE id=$1", [id])).rejects.toThrow("never changes");
    expect((await admin.api("GET", `people?q=${code.toLowerCase()}`)).people.map((p: { id: string }) => p.id)).toEqual([id]);
    const b = await cell.api("GET", "bundle");
    expect(b.units[0].code).toMatch(/^TACCCELL/);
    expect(b.me.code).toMatch(/^TACCP\d/);
    expect(b.units[0].people.find((p: { id: string }) => p.id === id).code).toBe(code);
  });
  it("carries the church and the year, and keeps counting past 9999", async () => {
    const yy = new Date().toISOString().slice(0, 4);
    expect((await query("SELECT church_id('P', 9999) a, church_id('P', 123456) b"))[0]).toEqual({ a: `TACCP9999${yy}`, b: `TACCP123456${yy}` });
    const { id } = await add("Before Change", "0247770006");
    const before = await codeOf(id);
    expect((await cell.api("PUT", "settings/church", { abbr: "ABC" })).status).toBe(403);
    expect((await admin.api("PUT", "settings/church", { abbr: "a b" })).status).toBe(400);
    expect((await admin.api("PUT", "settings/church", { abbr: "acc" })).status).toBe(200);
    expect(await codeOf((await add("After Change", "0247770007")).id)).toMatch(/^ACCP\d/);
    expect(await codeOf(id)).toBe(before);
    await admin.api("PUT", "settings/church", { abbr: "TACC" });
  });
  it("gives a new kind of unit its own prefix", async () => {
    await query("INSERT INTO levels (name, rank) VALUES ('Fellow circle', 90), ('Fellow band', 91), ('123', 92)");
    expect((await query("SELECT prefix FROM levels WHERE rank >= 90 ORDER BY rank")).map((l) => l.prefix)).toEqual(["FELL", "FELLB", "UNIT"]);
    await query("DELETE FROM levels WHERE rank >= 90");
  });
});

describe("saving leaders time", () => {
  const texts = () => readFile(process.env.SMS_LOG!, "utf8").then((t) => t.length, () => 0);
  it("puts reminders in the app only, with the time and a link, and never as a text", async () => {
    await week();
    await query("UPDATE services SET reminders = ARRAY[now() - interval '1 minute']; UPDATE weeks SET published_at = now() - interval '1 hour'");
    const before = await texts();
    await sendReminders();
    const o = await ob(cell.id, "service");
    const [n] = (await cell.api("GET", "bundle")).notifications;
    expect(n).toMatchObject({ link: `report/${o.id}`, kind: "rem", about: o.id, todo: true, ...dueWords("Sunday service", "Empowered Cell 2", o.due_at) });
    expect(`${n.title} ${n.body}`).not.toMatch(/fee/i);
    expect(await texts()).toBe(before);
  });
  it("starts the 90 days again each time the app is used", async () => {
    await query("UPDATE sessions SET expires_at = now() + interval '3 days'");
    await cell.api("GET", "bundle");
    const left = await query("SELECT round(extract(epoch FROM expires_at - now()) / 86400)::int d, count(*)::int n FROM sessions GROUP BY 1 ORDER BY 1");
    expect(left[left.length - 1]).toEqual({ d: 90, n: 1 }); // only the one being used
    await query("UPDATE sessions SET expires_at = now() + interval '90 days'");
  });
  it("lets a leader ask for a closed report to be opened, once a day, and only for their own", async () => {
    await week();
    const o = await ob(cell.id, "service");
    expect((await cell.api("POST", `reports/${o.id}/ask`)).status).toBe(409);
    await query("UPDATE obligations SET status='missed', closed_at=now(), due_at=now() - interval '1 minute' WHERE id=$1", [o.id]);
    expect((await cell2.api("POST", `reports/${o.id}/ask`)).status).toBe(403);
    await cell.api("POST", `reports/${o.id}/ask`); await cell.api("POST", `reports/${o.id}/ask`);
    const notes = await query("SELECT u.name, n.title FROM notifications n JOIN users u ON u.id = n.user_id WHERE n.dedupe_key LIKE 'ask:%' ORDER BY 1");
    expect(notes.length).toBe(new Set(notes.map((n) => n.name)).size);
    expect(notes.map((n) => n.name)).toContain("Ada Admin");
    expect(notes[0].title).toBe("Empowered Cell 2 wants to send a late report");
  });
});

describe("reminder words", () => {
  const now = new Date("2027-01-03T09:00:00Z"), due = new Date("2027-01-03T23:59:00Z");
  it("says tonight, today or the day", () => {
    expect(dueWords("Sunday service", "Grace Cell", due, now)).toEqual({ title: "Sunday service is due tonight", body: "Grace Cell: send it before 11:59pm." });
    expect(dueWords("Sunday service", "Grace Cell", new Date("2027-01-03T14:00:00Z"), now).title).toBe("Sunday service is due today");
    expect(dueWords("Cell meeting", "Grace Cell", new Date("2027-01-09T23:59:00Z"), now)).toEqual({ title: "Cell meeting is due Sat 9 Jan", body: "Grace Cell: send it before 11:59pm." });
  });
  it("offers one more reminder only when it would still help", () => {
    expect(laterTime(due, now)).toEqual({ at: new Date("2027-01-03T22:00:00Z"), label: "10pm" });
    expect(laterTime(new Date("2027-01-06T23:00:00Z"), new Date("2027-01-06T20:00:00Z"))?.label).toBe("10pm");
    expect(laterTime(due, new Date("2027-01-03T21:45:00Z"))).toBeNull();
    expect(laterTime(due, new Date("2027-01-02T09:00:00Z"))).toBeNull();
  });
});

describe("alerts on phones", () => {
  const at = (n: string) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) } });
  const rung = async () => (await readFile(process.env.PUSH_LOG!, "utf8").catch(() => "")).trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const clear = () => writeFile(process.env.PUSH_LOG!, "");
  const remind = async () => {
    await query("UPDATE services SET reminders = ARRAY[now() - interval '1 minute'] WHERE cancelled_at IS NULL");
    await query("UPDATE weeks SET published_at = now() - interval '1 hour'");
    await sendReminders();
  };
  beforeAll(async () => { await week(); await query("UPDATE notifications SET pushed_at = now()"); await clear(); });

  it("only takes addresses of the browsers' own services", async () => {
    for (const endpoint of ["http://fcm.googleapis.com/x", "https://169.254.169.254/latest", "https://fcm.googleapis.com.evil.example/x", "https://fcm.googleapis.com:8443/x", "https://localhost/x"])
      expect((await cell.api("POST", "alerts", { ...at("x"), endpoint })).status).toBe(400);
    expect(await query("SELECT 1 FROM push_subscriptions")).toHaveLength(0);
  });
  it("rings the unit's own phones, once", async () => {
    expect((await cell.api("POST", "alerts", at("yaa"))).status).toBe(200);
    expect((await cell2.api("POST", "alerts", at("kofi"))).status).toBe(200);
    await remind(); await sendPushes(); await sendPushes();
    const mine = (await rung()).filter((r) => r.endpoint.endsWith("/yaa"));
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ act: "Open report", link: expect.stringMatching(/^report\//), title: expect.stringMatching(/^Sunday service is due/) });
    expect(JSON.stringify(mine)).not.toMatch(/fee/i);
  });
  it("reminds again later, unless the report has gone in", async () => {
    const o = await ob(cell.id, "service");
    const [n] = await query("SELECT id FROM notifications WHERE dedupe_key LIKE $1", [`rem:${o.id}:%`]);
    expect((await cell2.api("POST", "notifications/later", { id: n.id })).status).toBe(409); // not theirs
    const [s] = await query("SELECT session_hash FROM push_subscriptions WHERE endpoint LIKE '%/yaa'");
    const set = () => query("INSERT INTO push_later VALUES ($1,$2, now() - interval '1 second')", [n.id, s.session_hash]);
    await clear(); await set(); await sendPushes();
    expect(await rung()).toMatchObject([{ endpoint: at("yaa").endpoint, later: null }]);
    await query("UPDATE obligations SET status = 'submitted' WHERE id = $1", [o.id]);
    await clear(); await set(); await sendPushes();
    expect(await rung()).toHaveLength(0);
    expect((await cell.api("GET", "bundle")).notifications.find((x: { id: number }) => x.id === n.id).todo).toBe(false);
  });
  it("stops at sign-out", async () => {
    const token = await signIn(cell.login.username, "password1", "0240000011"), out = client(token);
    await out("POST", "alerts", at("old-phone"));
    await out("POST", "auth/logout");
    expect(await query("SELECT 1 FROM push_subscriptions WHERE endpoint LIKE '%old-phone'")).toHaveLength(0);
  });
});

describe("support", () => {
  let help: typeof admin;
  beforeAll(async () => { help = await user("Kwame Help", "0240000077", "Support"); });

  it("is for support only", async () => {
    for (const who of [admin, pastor, staff, external, cell])
      for (const [m, path, b] of [["GET", "support"], ["GET", "support/logs"], ["POST", "support/login", { kind: "user", id: admin.id }]] as const)
        expect((await who.api(m, path, b)).status).toBe(403);
    expect((await help.api("GET", "support")).status).toBe(200);
  });
  it("lists each person once, with their last sign-in", async () => {
    await cell.api("GET", "bundle?installed=1");
    const users = (await help.api("GET", "support")).users as Record<string, unknown>[];
    const yaa = users.filter((u) => u.name === "Yaa Osei");
    expect(yaa).toHaveLength(1);
    expect(yaa[0]).toMatchObject({ kind: "leader", installed: true, alerts: true, fresh: false });
    expect(+new Date(yaa[0].lastIn as string)).toBeGreaterThan(Date.now() - 3600e3);
    expect(JSON.stringify(users)).not.toMatch(/(?<![\da-f-])0\d{9}(?![\da-f])/);
  });
  it("follows somebody to their new phone", async () => {
    const yaa = async () => ((await help.api("GET", "support")).users as Record<string, unknown>[]).find((u) => u.name === "Yaa Osei");
    const terms = "(SELECT id FROM leadership_terms WHERE name = 'Yaa Osei')", on = (d: string, mins: number) => query(`INSERT INTO sessions (token_hash, term_id, device, created_at, seen_at, expires_at) SELECT $1, id, $1, now() + make_interval(mins => $2), now() + make_interval(mins => $2), now() + interval '9 days' FROM leadership_terms WHERE name = 'Yaa Osei' LIMIT 1`, [d, mins]);
    await query(`UPDATE sessions SET device = 'iPhone' WHERE term_id IN ${terms}`);
    await query(`INSERT INTO audit_log (actor, action, entity, entity_id, detail) SELECT 'Yaa', 'auth.in', 'leader', id, '{"device":"iPhone"}' FROM leadership_terms WHERE name = 'Yaa Osei'`);
    expect(await yaa()).toMatchObject({ device: "iPhone", installed: true, alerts: true, before: null });
    // The old phone had both. The new one has neither yet, and that is what the page says.
    await on("Android phone", 1);
    expect(await yaa()).toMatchObject({ device: "Android phone", before: "iPhone", installed: false, alerts: false });
    // A computer is not their phone.
    await on("Computer", 2);
    expect(await yaa()).toMatchObject({ device: "Android phone", computer: true });
    await query("DELETE FROM sessions WHERE device IN ('Android phone', 'Computer')");
  });
  it("forgets a phone whose alerts were turned off", async () => {
    await cell.api("POST", "alerts", { endpoint: "https://fcm.googleapis.com/fcm/send/off", keys: { p256dh: "B".repeat(87), auth: "B".repeat(22) } });
    await cell.api("GET", "bundle?installed=1&alerts=0");
    expect((await query("SELECT 1 FROM push_subscriptions WHERE endpoint LIKE '%/off'"))).toHaveLength(0);
  });
  it("sees no money anywhere", async () => {
    for (const path of ["fees", "offerings", `fees/${cell.id}`]) expect((await help.api("GET", path)).status).toBe(403);
    const o = await ob(cell.id, "meeting");
    await query("UPDATE obligations SET offering_pesewas = 25050, offering_status = 'pending', recipient_id = $2 WHERE id = $1", [o.id, admin.id]);
    const seen = JSON.stringify([await help.api("GET", `events/${o.meeting_id}/reports`), await help.api("GET", `reports/${o.id}`), await help.api("GET", "overview")]);
    expect(seen).not.toContain("25050");
    expect(JSON.stringify(await admin.api("GET", `events/${o.meeting_id}/reports`))).toContain("25050");
    expect((await help.api("POST", "fees/waive", { obligationId: o.id, reason: "please" })).status).toBe(403);
  });
  it("logs sign-ins and texts without passwords, codes or whole numbers", async () => {
    const pass = "secret-wrong-pass";
    await startLogin(cell.login.username, pass, "logs").catch(() => {});
    await startLogin("my-password-by-mistake", pass, "logs").catch(() => {});
    const c = await startLogin(cell.login.username, "password1", "logs");
    await sendCode(c.challenge, c.people[0].id);
    const all = (await help.api("GET", "support/logs")) as unknown as { action: string; about: string; who: string; problem: boolean }[];
    expect(all[0]).toMatchObject({ action: "text.sent", about: "Sign-in code to 024 ••• 0011" });
    expect(all[1]).toMatchObject({ action: "auth.wrong", who: "Empowered Cell 2", problem: true });
    const raw = JSON.stringify(await query("SELECT * FROM audit_log WHERE action LIKE 'auth.%' OR action LIKE 'text.%'"));
    // A random record id can hold ten digits in a row, so ids are left out.
    expect(raw.replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, "id")).not.toMatch(/0\d{9}|secret-wrong|by-mistake/);
    const problems = (await help.api("GET", "support/logs?kind=problems")) as unknown as { problem: boolean }[];
    expect(problems.length).toBeGreaterThan(0);
    expect(problems.every((l) => l.problem)).toBe(true);
    expect((await help.api("GET", "support/logs?kind=nope")).status).toBe(400);
    expect(JSON.stringify(await admin.api("GET", "history"))).not.toContain("auth.");
  });
  it("sends a first login again, but never touches one in use", async () => {
    const u = await admin.api("POST", "units", { parentId: fel.id, levelId: await level("Cell"), name: "New Cell", leader: { name: "Nii New", phone: "0240000088" }, text: false });
    const nii = (await help.api("GET", "support")).users.find((x: { name: string }) => x.name === "Nii New");
    expect(nii).toMatchObject({ lastIn: null, fresh: true });
    const r = await help.api("POST", "support/login", { kind: "leader", id: nii.id });
    expect(r.status).toBe(200);
    expect(JSON.stringify(r)).not.toMatch(/password/i);
    await expect(startLogin(u.login.username, u.login.password, "again")).rejects.toThrow(); // the first one no longer works
    const kojo = (await help.api("GET", "support")).users.find((x: { name: string }) => x.name === "Yaa Osei");
    expect((await help.api("POST", "support/login", { kind: "leader", id: kojo.id })).status).toBe(409);
    expect((await help.api("POST", "support/login", { kind: "user", id: admin.id })).status).toBe(409);
  });
});

describe("staff who look after part of the church", () => {
  let part: typeof admin, other: Awaited<ReturnType<typeof unit>>, otherCell: Awaited<ReturnType<typeof unit>>;
  beforeAll(async () => {
    other = await unit(admin.api, await root(), "Fellowship", "Far Fellowship", { name: "Far Leader", phone: "0240000301" });
    otherCell = await unit(other.api, other.id, "Cell", "Far Cell", { name: "Far Cell Leader", phone: "0240000302" });
    await otherCell.api("POST", "people", { unitId: otherCell.id, name: "Far Member", phone: "0240000303" });
    part = await user("Joy Part", "0240000310", "Staff");
    expect((await admin.api("PATCH", `accounts/users/${part.id}`, { unitIds: [fel.id] })).status).toBe(200);
    await week();
  });

  it("must be said, and must be real", async () => {
    const { roles } = await admin.api("GET", "accounts"), roleId = roles.find((r: { name: string }) => r.name === "Staff").id, b = { name: "X", phone: "0240000311", roleId };
    expect((await admin.api("POST", "accounts/users", b)).status).toBe(400); // left out never means everything
    expect((await admin.api("POST", "accounts/users", { ...b, unitIds: [] })).status).toBe(400);
    expect((await admin.api("POST", "accounts/users", { ...b, unitIds: [randomUUID()] })).status).toBe(400);
    expect((await admin.api("PATCH", `accounts/users/${admin.id}`, { unitIds: [fel.id] })).status).toBe(400); // not your own
  });
  it("sees its own part and nothing else", async () => {
    const b = await part.api("GET", "bundle");
    expect(b.me.scope).toMatchObject([{ id: fel.id }]);
    expect((await part.api("GET", "overview")).unit.id).toBe(fel.id);
    expect((await part.api("GET", `overview?unit=${cell.id}`)).status).toBe(200);
    const far = await ob(otherCell.id, "service");
    await query("UPDATE obligations SET status = 'review_late' WHERE id = $1", [far.id]);
    await query("INSERT INTO ledger_entries (unit_id, obligation_id, kind, pesewas, reason, actor) VALUES ($1,$2,'charge',10000,'test','test')", [otherCell.id, far.id]);
    await query("UPDATE obligations SET offering_pesewas = 100, offering_status = 'pending', recipient_id = $2 WHERE id = $1", [far.id, admin.id]);
    for (const path of [`overview?unit=${await root()}`, `overview?unit=${other.id}`, `people?unit=${other.id}`, `people?unit=${await root()}`, `fees/${otherCell.id}`, `reports/${far.id}`, `events/${far.service_id}/reports?unit=${other.id}`, `events/${far.service_id}/reports?unit=${await root()}`])
      expect((await part.api("GET", path)).status, path).toBe(403);
    for (const path of ["units", "people", "people?q=Far", "fees", "reviews", "offerings", `events/${far.service_id}/reports`, "bundle", "overview"])
      expect(JSON.stringify(await part.api("GET", path)), path).not.toMatch(/Far |0240000303/);
    for (const path of ["units", "people", "fees", "reviews", "offerings"]) // the office still sees it
      expect(JSON.stringify(await admin.api("GET", path)), path).toMatch(/Far /);
    expect((await admin.api("GET", "bundle")).counts.units).toBeGreaterThan(b.counts.units);
  });
  it("changes its own part and nothing else", async () => {
    const far = await ob(otherCell.id, "service");
    expect((await part.api("POST", `reviews/${far.id}`, { approve: true, note: "" })).status).toBe(403);
    await query("UPDATE obligations SET status = 'missed', closed_at = now() WHERE id = $1", [far.id]);
    expect((await part.api("POST", "reopen", { ids: [far.id], until: new Date(Date.now() + 36e5).toISOString() })).status).toBe(403);
    expect((await part.api("PATCH", `units/${otherCell.id}`, { name: "Mine now" })).status).toBe(403);
    expect((await part.api("PATCH", `units/${cell.id}`, { parentId: other.id })).status).toBe(403);
    expect((await part.api("POST", `units/${otherCell.id}/login`, { text: false })).status).toBe(403);
    expect((await part.api("POST", "units", { parentId: await root(), levelId: await level("Fellowship"), name: "New", leader: null, text: false })).status).toBe(403);
    expect((await part.api("POST", "people", { unitId: otherCell.id, name: "No", phone: "0240000320" })).status).toBe(403);
    expect((await part.api("POST", "people", { unitId: cell.id, name: "Yes Please", phone: "0240000321" })).status).toBe(200);
    expect((await part.api("POST", "units", { parentId: fel.id, levelId: await level("Cell"), name: "Part Cell", leader: null, text: false })).status).toBe(200);
  });
  it("has no power over the whole church, even with the Admin role", async () => {
    await query("UPDATE users SET role_id = (SELECT id FROM roles WHERE name = 'Admin') WHERE id = $1", [part.id]);
    for (const [m, path, b] of [["GET", "accounts"], ["GET", "history"], ["GET", "support"], ["POST", "weeks", { name: "W", startsOn: "2030-01-07" }], ["POST", "settings/rates", { pesewas: 1 }]] as const)
      expect((await part.api(m, path, b)).status, path).toBe(403);
    await query("UPDATE users SET role_id = (SELECT id FROM roles WHERE name = 'Staff') WHERE id = $1", [part.id]);
  });
  it("is offered and told about its own part only", async () => {
    const names = async (who: typeof cell) => (await who.api("GET", "bundle")).recipients.map((r: { name: string }) => r.name);
    expect(await names(cell)).toContain("Joy Part");
    expect(await names(otherCell)).not.toContain("Joy Part");
    const far = await ob(otherCell.id, "service"), near = await ob(cell.id, "service");
    await query("UPDATE obligations SET status = 'missed', closed_at = now(), reopened_until = NULL WHERE id = ANY($1)", [[far.id, near.id]]);
    expect((await otherCell.api("POST", `reports/${far.id}/ask`)).status).toBe(200);
    expect((await cell.api("POST", `reports/${near.id}/ask`)).status).toBe(200);
    const told = (await query("SELECT dedupe_key k FROM notifications WHERE user_id = $1 AND dedupe_key LIKE 'ask:%'", [part.id])).map((n) => n.k);
    expect(told.some((k) => k.includes(near.id))).toBe(true);
    expect(told.some((k) => k.includes(far.id))).toBe(false);
  });
});

describe("a cell leader is a member of the cell", () => {
  type P = { id: string; name: string; phone: string; leads: boolean };
  let home: U, far: U;
  const list = async (u: U): Promise<P[]> => (await admin.api("GET", `people?unit=${u.id}`)).people;
  const lead = (u: U, name: string, phone: string) => admin.api("POST", `units/${u.id}/leader`, { name, phone, text: false });
  beforeAll(async () => {
    home = await unit(fel.api, fel.id, "Cell", "Home Cell", { name: "Abena Lead", phone: "0240000401" });
    far = await unit(fel.api, fel.id, "Cell", "Next Cell", { name: "Kwesi Lead", phone: "0240000402" });
  });

  it("is on the list from the start, and can be marked", async () => {
    const b = await home.api("GET", "bundle"), me = b.units[0].people;
    expect(me).toMatchObject([{ name: "Abena Lead", leads: true }]);
    await week();
    const o = await ob(home.id, "service");
    expect((await home.api("POST", `reports/${o.id}/submit`, report({ marks: [{ personId: me[0].id, mark: "present" }] }))).status).toBe(200);
    expect((await home.api("GET", `reports/${o.id}`)).counts.present).toBe(1);
  });
  it("isn't added twice when already a member, by a short name or after a new number", async () => {
    await home.api("POST", "people", { unitId: home.id, name: "Efua", phone: "0240000403" });
    await home.api("POST", "people", { unitId: home.id, name: "Child Mensah", phone: "0240000403", sharedPhone: true });
    expect((await lead(home, "Efua Mensah", "0240000403")).status).toBe(200);
    let l = await list(home);
    expect(l.map((p) => [p.name, p.leads])).toEqual([["Abena Lead", false], ["Child Mensah", false], ["Efua Mensah", true]]); // the old leader stays
    await lead(home, "Efua Mensah", "0240000404");
    l = await list(home);
    expect(l).toHaveLength(3);
    expect(l.find((p) => p.leads)).toMatchObject({ name: "Efua Mensah", phone: "0240000404" });
  });
  it("moves over from another cell, unless they lead that one", async () => {
    await lead(far, "Abena Lead", "0240000401");
    expect((await list(home)).some((p) => p.name === "Abena Lead")).toBe(false);
    expect((await list(far)).find((p) => p.name === "Abena Lead")?.leads).toBe(true);
    await lead(home, "Abena Lead", "0240000401"); // now leads both
    expect((await list(far)).some((p) => p.name === "Abena Lead")).toBe(true);
    expect((await list(home)).some((p) => p.name === "Abena Lead")).toBe(false);
  });
  it("can't be removed or moved while leading, and a cell with only its leader can close", async () => {
    await lead(home, "Efua Mensah", "0240000404");
    const me = (await list(home)).find((p) => p.leads)!;
    expect((await fel.api("PATCH", `people/${me.id}`, { archive: true })).status).toBe(409);
    expect((await admin.api("PATCH", `people/${me.id}`, { unitId: far.id })).status).toBe(409);
    expect((await admin.api("PATCH", `units/${home.id}`, { archive: true })).status).toBe(409); // others are still in it
    for (const p of await list(home)) if (!p.leads) await admin.api("PATCH", `people/${p.id}`, { archive: true });
    expect((await admin.api("PATCH", `units/${home.id}`, { archive: true })).status).toBe(200);
    expect(await query("SELECT 1 FROM people WHERE id=$1 AND archived_at IS NULL", [me.id])).toHaveLength(0);
  });
  it("doesn't put a fellowship leader in a cell", async () => {
    expect(await query("SELECT 1 FROM people WHERE phone='0240000010'")).toHaveLength(0);
  });
  it("asks for foundation school until somebody answers", async () => {
    const { id } = await cell.api("POST", "people", { unitId: cell.id, name: "Full Person", phone: "0240000410", residence: "Osu", schoolWork: "Nurse", birthDay: 1, birthMonth: 2, joinedYear: 2020 });
    const n = async () => (await cell.api("GET", "bundle")).units[0].incomplete, before = await n();
    await cell.api("PATCH", `people/${id}`, { foundation: "not_started" });
    expect(await n()).toBe(before - 1);
  });
});

describe("loading leaders from a CSV", () => {
  const load = (rows: string[], ...args: string[]) => spawnSync("npx", ["tsx", "scripts/import-leaders.ts", ...args], { input: ["Kind,Unit,Under,Leader,Phone", ...rows].join("\n"), encoding: "utf8", env: process.env });
  const row = ["Cell,Sheet Cell 1,Empowered,\"Sheet One, Esq\",0240000501", "Cell,Sheet Medical Cell,Empowered,\"Sheet One, Esq\",0240000501", "Cell,Sheet Cell 10,Empowered,Sheet Ten,0240000502", "Cell,Sheet Cell 2,Empowered,Sheet Two,0240000503"];
  const n = async () => (await query("SELECT count(*)::int n FROM units WHERE name LIKE 'Sheet%'"))[0].n;
  it("adds all or nothing, once, with logins that work", async () => {
    expect(load([...row, "Cell,Sheet Bad,Empowered,No Number,123"]).status).toBe(1);
    expect(load(row, "--try").stderr).toContain("4 units added, 4 leaders added");
    expect(await n()).toBe(0);
    const made = load(row);
    expect(made.stdout.trim().split("\n")).toHaveLength(5);
    const [, user, pass] = made.stdout.match(/0240000503,([^,]+),(\S+)/)!;
    const two = client(await signIn(user, pass, "0240000503"));
    expect((await two("GET", "bundle")).me.name).toBe("Sheet Two");
    expect(load(row).stderr).toContain("0 units added, 0 leaders added, 4 already there");
    // One person leading two cells is a member of one, and one sign-in opens both.
    expect(await query("SELECT 1 FROM people WHERE phone='0240000501' AND archived_at IS NULL")).toHaveLength(1);
    const names = (await admin.api("GET", "units")).units.map((u: { name: string }) => u.name).filter((x: string) => x.startsWith("Sheet Cell"));
    expect(names).toEqual(["Sheet Cell 1", "Sheet Cell 2", "Sheet Cell 10"]);
  }, 40_000);
});

describe("keeping the old leader as an assistant", () => {
  it("happens in one step, and only when asked", async () => {
    const u = await unit(admin.api, await root(), "Cell", "Swap Cell", { name: "Swap First", phone: "0240000701" });
    const now = async () => (await admin.api("GET", "units")).units.find((x: { id: string }) => x.id === u.id).leaders.map((l: { name: string; role: string }) => `${l.name} ${l.role}`);
    const change = (name: string, phone: string, keepOld?: boolean) => admin.api("POST", `units/${u.id}/leader`, { name, phone, text: false, keepOld });
    const r = await change("Swap Second", "0240000702", true);
    expect(await now()).toEqual(["Swap Second leader", "Swap First assistant"]);
    // The old phone is signed out. A password of their own and a code to their own number let them back in.
    expect((await u.api("GET", "bundle")).status).toBe(401);
    const token = await signIn(r.old.login.username, r.old.login.password, "0240000701");
    expect((await client(token)("GET", "bundle")).units[0]).toMatchObject({ id: u.id, role: "assistant" });
    // An assistant made leader is not listed twice, and a corrected name doesn't leave a copy behind.
    await change("Swap First", "0240000701", true);
    expect(await now()).toEqual(["Swap First leader", "Swap Second assistant"]);
    await change("Swap First Mensah", "0240000701", true);
    expect(await now()).toEqual(["Swap First Mensah leader", "Swap Second assistant"]);
    await change("Swap Third", "0240000703");
    expect(await now()).toEqual(["Swap Third leader", "Swap Second assistant"]);
    // Nobody is counted twice as a member of the cell.
    expect((await query("SELECT name FROM people WHERE unit_id = $1 AND archived_at IS NULL ORDER BY name", [u.id])).map((p) => p.name)).toEqual(["Swap First Mensah", "Swap Second", "Swap Third"]);
  });
});

describe("who can be given an offering", () => {
  it("is never a pastor or support, whatever the role is called", async () => {
    const cell = await unit(admin.api, await root(), "Cell", "Giving Cell", { name: "Giving Lead", phone: "0240000951" });
    const names = async () => (await cell.api("GET", "bundle")).recipients.map((r: { name: string }) => r.name);
    await user("Giving Staff", "0240000952", "Staff"); await user("Giving Pastor", "0240000953", "Pastor"); await user("Giving Support", "0240000954", "Support");
    expect(await names()).toContain("Giving Staff");
    expect(await names()).not.toContain("Giving Pastor");
    expect(await names()).not.toContain("Giving Support");
    const role = (permissions: string[]) => admin.api("POST", "accounts/roles", { name: "Helps with everything", permissions });
    expect(await role(["view.all", "offering.receive", "support.view"])).toMatchObject({ status: 400, error: "Pastors and support can't receive offerings." });
    expect((await role(["view.all", "offering.receive"])).status).toBe(200);
    await user("Giving Helper", "0240000955", "Helps with everything");
    expect(await names()).toContain("Giving Helper");
    // The database refuses too, and giving a role the support pages takes its people off the list.
    await expect(query("UPDATE roles SET permissions = permissions || ARRAY['support.view'] WHERE name='Helps with everything'")).rejects.toThrow("no_offerings_for_pastors_or_support");
    await query("UPDATE roles SET permissions = ARRAY['view.all','support.view'] WHERE name='Helps with everything'");
    expect(await names()).not.toContain("Giving Helper");
  });
});

describe("one number everywhere", () => {
  const where = async (phone: string) => (await query("SELECT (SELECT count(*) FROM leadership_terms WHERE ended_at IS NULL AND phone=$1)::int led, (SELECT count(*) FROM people WHERE archived_at IS NULL AND phone=$1)::int people, (SELECT count(*) FROM users WHERE active AND phone=$1)::int office", [phone]))[0];
  const person = async (phone: string) => (await query("SELECT id FROM people WHERE phone=$1 AND archived_at IS NULL", [phone]))[0].id as string;
  let fel: Awaited<ReturnType<typeof unit>>, cell: Awaited<ReturnType<typeof unit>>, second: Awaited<ReturnType<typeof unit>>;
  beforeAll(async () => {
    fel = await unit(admin.api, await root(), "Fellowship", "Number Fellowship", { name: "Number Top", phone: "0240000901" });
    cell = await unit(fel.api, fel.id, "Cell", "Number Cell", { name: "Number Lead", phone: "0240000902" });
    second = await unit(fel.api, fel.id, "Cell", "Number Cell 2", { name: "Number Lead", phone: "0240000902" });
  });
  it("follows a leader to every unit, signs them out, and keeps their password", async () => {
    const r = await fel.api("PATCH", `people/${await person("0240000902")}`, { phone: "024 000 0903" });
    expect(r).toMatchObject({ status: 200, signedOut: true, officeKept: false });
    expect(await where("0240000902")).toEqual({ led: 0, people: 0, office: 0 });
    expect(await where("0240000903")).toEqual({ led: 2, people: 1, office: 0 });
    expect((await cell.api("GET", "bundle")).status).toBe(401);
    expect((await second.api("GET", "bundle")).status).toBe(401);
    const back = client(await signIn(cell.login.username, "password1", "0240000903"));
    expect((await back("GET", "bundle")).units.map((u: { name: string }) => u.name).sort()).toEqual(["Number Cell", "Number Cell 2"]);
    cell.api = back;
  });
  it("lets only somebody above change a leader's, and a leader their assistants'", async () => {
    const add = async (name: string, phone: string) => { const r = await cell.api("POST", `units/${cell.id}/assistants`, { name, phone, text: false }); return client(await signIn(r.login.username, r.login.password, phone)); };
    const helper = await add("Number Helper", "0240000904");
    await add("Number Other", "0240000905");
    await helper("POST", "auth/password", { password: "helper-own" });
    const lead = await person("0240000903"), leaders = (await cell.api("GET", "units")).units.find((u: { id: string }) => u.id === cell.id).leaders;
    const number = (api: typeof helper, name: string, phone: string) => api("POST", `units/${cell.id}/leaders/${leaders.find((l: { name: string }) => l.name === name).id}/number`, { phone });
    // An assistant can't take the leader's codes, by either road, nor another assistant's.
    const no = await helper("PATCH", `people/${lead}`, { phone: "0240000904" });
    expect(no).toMatchObject({ status: 403, error: "Number Lead leads Number Cell. Only someone above them can change their number." });
    expect((await number(helper, "Number Lead", "0240000999")).status).toBe(403);
    expect((await number(helper, "Number Other", "0240000999")).status).toBe(403);
    expect(await where("0240000903")).toEqual({ led: 2, people: 1, office: 0 });
    // The rest of the leader's details can still be edited with the number left as it is.
    expect((await helper("PATCH", `people/${lead}`, { phone: "0240000903", residence: "Osu" })).status).toBe(200);
    expect((await number(cell.api, "Number Other", "0240000906")).status).toBe(200);
    // Two leaders can't share a number: it would open each other's units.
    expect((await number(fel.api, "Number Lead", "0240000901")).status).toBe(409);
    expect((await number(fel.api, "Number Lead", "0240000904")).status).toBe(409);
    // Their own number, which has to be proved by signing in again.
    expect((await number(helper, "Number Helper", "0240000907")).status).toBe(200);
    expect((await helper("GET", "bundle")).status).toBe(401);
    expect((await client(await signIn(cell.login.username, "helper-own", "0240000907"))("GET", "bundle")).me.name).toBe("Number Helper");
  });
  it("stops a cell leader changing a member who leads somewhere else, but not a relative on the same phone", async () => {
    await query("UPDATE leadership_terms SET phone='0240000908', name='Kofi Number Away' WHERE unit_id=$1 AND role='leader' AND ended_at IS NULL", [fel.id]);
    const top = (await cell.api("POST", "people", { unitId: cell.id, name: "Kofi Number Away", phone: "0240000908" })).id, child = (await cell.api("POST", "people", { unitId: cell.id, name: "Esi Away", phone: "0240000908", sharedPhone: true })).id;
    expect((await cell.api("PATCH", `people/${top}`, { phone: "0240000909" })).status).toBe(403);
    expect(await cell.api("PATCH", `people/${child}`, { phone: "0240000910" })).toMatchObject({ status: 200, signedOut: false });
    expect(await where("0240000908")).toEqual({ led: 1, people: 1, office: 0 });
  });
  it("reaches the office account only for those who manage accounts", async () => {
    const staff = await user("Number Lead", "0240000911", "Staff");
    await admin.api("PATCH", `accounts/users/${staff.id}`, { phone: "0240000912" });
    await admin.api("PATCH", `people/${await person("0240000903")}`, { phone: "0240000913" });
    await query("UPDATE users SET phone='0240000913' WHERE id=$1", [staff.id]);
    const top = client(await signIn(fel.login.username, "password1", "0240000908"));
    expect(await top("PATCH", `people/${await person("0240000913")}`, { phone: "0240000914" })).toMatchObject({ status: 200, officeKept: true });
    expect(await where("0240000913")).toEqual({ led: 0, people: 0, office: 1 });
    await query("UPDATE users SET phone='0240000914' WHERE id=$1", [staff.id]);
    // Changed in Accounts, it reaches their cells too.
    expect((await admin.api("PATCH", `accounts/users/${staff.id}`, { phone: "0240000915" })).status).toBe(200);
    expect(await where("0240000915")).toEqual({ led: 2, people: 1, office: 1 });
  });
  it("changes everywhere when the same leader is entered again with a new number", async () => {
    await admin.api("POST", `units/${cell.id}/leader`, { name: "Number Lead", phone: "0240000916", text: false });
    expect(await where("0240000916")).toMatchObject({ led: 2, people: 1 });
  });
});

describe("a password for each assistant", () => {
  it("opens only their own name, is replaced at first sign-in, and outlives a change of leader", async () => {
    const u = await unit(admin.api, await root(), "Cell", "Own Cell", { name: "Own Lead", phone: "0240000801" });
    const r = await u.api("POST", `units/${u.id}/assistants`, { name: "Own Helper", phone: "0240000802", text: true });
    expect(r).toMatchObject({ status: 200, texted: true, login: { username: u.login.username, phone: "0240000802" } });
    const sent = (await readFile(process.env.SMS_LOG!, "utf8")).trim().split("\n").map((l) => JSON.parse(l)).filter((m) => m.phone === "0240000802");
    expect(sent.pop().text).toContain(r.login.password);
    const start = (p: string) => startLogin(u.login.username, p, randomUUID());
    const names = async (p: string) => (await start(p)).people.map((x) => x.name);
    expect(await names(r.login.password)).toEqual(["Own Helper"]);
    expect(await names("password1")).toEqual(["Own Lead"]);
    await expect(start("not-it-at-all")).rejects.toThrow("Wrong username");
    // Neither password can send a code to the other person.
    const [lead, helper] = (await u.api("GET", "units")).units[0].leaders;
    expect(helper).toMatchObject({ role: "assistant", ownPassword: true });
    expect(JSON.stringify([lead, helper])).not.toContain("hash");
    await expect(sendCode((await start("password1")).challenge, helper.id)).rejects.toThrow("Choose who you are");
    await expect(sendCode((await start(r.login.password)).challenge, lead.id)).rejects.toThrow("Choose who you are");
    // The first password has to be replaced. Only theirs changes.
    const api = client(await signIn(u.login.username, r.login.password, "0240000802"));
    expect((await api("GET", "bundle")).me).toMatchObject({ name: "Own Helper", mustChange: true });
    expect((await api("POST", "auth/password", { password: "helpers-own" })).status).toBe(200);
    expect((await api("GET", "bundle")).me.mustChange).toBe(false);
    await expect(start(r.login.password)).rejects.toThrow("Wrong username");
    expect(await names("password1")).toEqual(["Own Lead"]);
    // A new leader, or a reset of the unit's password, leaves the assistant signed in with the same password.
    await admin.api("POST", `units/${u.id}/login`, { text: false });
    await admin.api("POST", `units/${u.id}/leader`, { name: "Own Second", phone: "0240000803", text: false });
    expect((await api("GET", "bundle")).status).toBe(200);
    expect(await names("helpers-own")).toEqual(["Own Helper"]);
    // A new password signs them out. Somebody outside the unit can't send one.
    const other = await unit(admin.api, await root(), "Cell", "Nosy Cell", { name: "Nosy Lead", phone: "0240000804" });
    expect((await other.api("POST", `units/${u.id}/assistants/${helper.id}/login`, { text: false })).status).toBe(403);
    expect((await other.api("POST", `units/${other.id}/assistants/${helper.id}/login`, { text: false })).status).toBe(409);
    const again = await admin.api("POST", `units/${u.id}/assistants/${helper.id}/login`, { text: false });
    expect((await api("GET", "bundle")).status).toBe(401);
    await expect(start("helpers-own")).rejects.toThrow("Wrong username");
    expect(await names(again.login.password)).toEqual(["Own Helper"]);
  });
  it("leaves assistants from before on the unit's password until they get one", async () => {
    const u = await unit(admin.api, await root(), "Cell", "Older Cell", { name: "Older Lead", phone: "0240000811" });
    const [t] = await query("INSERT INTO leadership_terms (unit_id, role, name, phone) VALUES ($1,'assistant','Older Helper','0240000812') RETURNING id", [u.id]);
    const names = async (p: string) => (await startLogin(u.login.username, p, randomUUID())).people.map((x) => x.name);
    expect(await names("password1")).toEqual(["Older Lead", "Older Helper"]);
    const r = await u.api("POST", `units/${u.id}/assistants/${t.id}/login`, { text: false });
    expect(await names("password1")).toEqual(["Older Lead"]);
    expect(await names(r.login.password)).toEqual(["Older Helper"]);
  });
});

describe("an assistant added before their number is known", () => {
  it("can't sign in until the number is added, then gets their own church ID", async () => {
    const cell = await unit(admin.api, await root(), "Cell", "Later Cell", { name: "Later Lead", phone: "0240000601" });
    const leaders = async () => (await admin.api("GET", "units")).units.find((u: { id: string }) => u.id === cell.id).leaders;
    expect((await cell.api("POST", `units/${cell.id}/assistants`, { name: "Later Helper", phone: null })).status).toBe(200);
    const [, helper] = await leaders();
    expect(helper).toMatchObject({ name: "Later Helper", role: "assistant", phone: null, code: null, noNumber: true });
    const step = await startLogin(cell.login.username, "password1", randomUUID());
    expect(step.people.map((p) => p.name)).toEqual(["Later Lead"]);
    await expect(sendCode(step.challenge, helper.id)).rejects.toThrow("Choose who you are");
    const number = (phone: string) => cell.api("POST", `units/${cell.id}/assistants/${helper.id}/number`, { phone });
    expect((await number("0240000601")).status).toBe(409);
    expect((await number("12")).status).toBe(400);
    const member = await cell.api("POST", "people", { unitId: cell.id, name: "Later Helper", phone: "0240000602" });
    const added = await number("0240000602");
    expect(added.status).toBe(200);
    expect((await number("0240000603")).status).toBe(409);
    const [, now] = await leaders();
    expect(now).toMatchObject({ name: "Later Helper", phone: "0240000602", noNumber: false });
    expect(now.code).toBe((await query("SELECT code FROM people WHERE id=$1", [member.id]))[0].code);
    expect((await client(await signIn(added.login.username, added.login.password, "0240000602"))("GET", "bundle")).me.name).toBe("Later Helper");
    await expect(query("INSERT INTO leadership_terms (unit_id, role, name) VALUES ($1,'leader','No Number')", [cell.id])).rejects.toThrow();
  });
});

describe("tidying weeks", () => {
  const svc = async (o: object = {}) => {
    const [w] = await query("SELECT starts_on FROM weeks WHERE id = $1", [weekId]), [t] = await query("SELECT id FROM service_types WHERE weekday = 0");
    return { weekId, typeId: t.id, name: "Evening service", date: new Date(Date.parse(w.starts_on) + 6 * 864e5).toISOString().slice(0, 10), time: "17:00", venue: "", mode: "onsite", reminders: [], due: "23:59", unitIds: [await root()], ...o };
  };
  const ids = async () => (await query("SELECT id FROM weeks ORDER BY starts_on")).map((w) => w.id);
  const unpaid = () => query("ALTER TABLE ledger_entries DISABLE TRIGGER USER; DELETE FROM ledger_entries WHERE obligation_id IS NOT NULL; ALTER TABLE ledger_entries ENABLE TRIGGER USER; DELETE FROM receipts");
  beforeEach(async () => { await unpaid(); await week(); });

  it("gives every service in a week its own name", async () => {
    const r = await admin.api("POST", "services", await svc({ name: " sunday  SERVICE " }));
    expect(r.status).toBe(409);
    const two = await admin.api("POST", "services", await svc());
    expect(two.status).toBe(200);
    expect((await admin.api("PATCH", `services/${two.id}`, await svc({ name: "Sunday service" }))).status).toBe(409);
    expect((await admin.api("PATCH", `services/${two.id}`, await svc({ venue: "Hall" }))).status).toBe(200);
    // A cancelled one gives its name back.
    await admin.api("POST", `services/${two.id}/cancel`);
    expect((await admin.api("POST", "services", await svc())).status).toBe(200);
    const both = await Promise.all([1, 2].map(async () => (await admin.api("POST", "services", await svc({ name: "Third" }))).status));
    expect(both.sort()).toEqual([200, 409]);
  });
  it("does not publish two services with one name", async () => {
    await query("UPDATE weeks SET published_at = NULL");
    await query("INSERT INTO services (week_id, type_id, name, starts_at, due_at) SELECT week_id, type_id, name, starts_at, due_at FROM services WHERE week_id = $1", [weekId]);
    expect((await admin.api("PATCH", `weeks/${weekId}`, { publish: true })).status).toBe(409);
    expect((await query("SELECT published_at FROM weeks"))[0].published_at).toBeNull();
  });
  it("says who each service is for", async () => {
    await admin.api("POST", "services", await svc({ unitIds: [fel.id] }));
    const s = (await admin.api("GET", `weeks/${weekId}`)).services as { name: string; joint: boolean; for_units: string[] }[];
    expect(s.find((x) => x.name === "Sunday service")?.joint).toBe(true);
    expect(s.find((x) => x.name === "Evening service")).toMatchObject({ joint: false, for_units: [(await query("SELECT name FROM units WHERE id = $1", [fel.id]))[0].name] });
  });
  it("deletes a week nobody reported in, with its notices", async () => {
    const o = await ob(cell.id, "service");
    await query("INSERT INTO notifications (unit_id, title, body, dedupe_key) VALUES ($1, 'x', 'x', $2)", [cell.id, `rem:${o.id}:1`]);
    expect((await admin.api("GET", `weeks/${weekId}`)).keep).toBe(false);
    expect((await cell.api("DELETE", `weeks/${weekId}`)).status).toBe(403);
    expect((await admin.api("DELETE", `weeks/${weekId}`)).status).toBe(200);
    expect(await ids()).toEqual([]);
    expect(await query("SELECT 1 FROM obligations")).toEqual([]);
    expect(await query("SELECT 1 FROM notifications WHERE dedupe_key LIKE 'rem:%'")).toEqual([]);
  });
  it("does not draft a deleted week again", async () => {
    await query("UPDATE weeks SET starts_on = current_date - 5, ends_on = current_date + 1");
    const next = await tx(draftNextWeek);
    expect(next).toBeTruthy();
    expect((await admin.api("DELETE", `weeks/${next}`)).status).toBe(200);
    expect(await tx(draftNextWeek)).toBeNull();
  });
  it("only archives a week with a report, and keeps the report", async () => {
    const o = await ob(cell.id, "service"), other = await ob(cell2.id, "service");
    expect((await cell.api("POST", `reports/${o.id}/submit`, report({ marks: [{ personId: person, mark: "present" }] }))).status).toBe(200);
    expect((await admin.api("DELETE", `weeks/${weekId}`)).status).toBe(409);
    expect((await admin.api("GET", `weeks/${weekId}`)).keep).toBe(true);
    expect((await admin.api("POST", `weeks/${weekId}/archive`)).status).toBe(200);
    const status = async (x: string) => (await query("SELECT status FROM obligations WHERE id = $1", [x]))[0].status;
    expect([await status(o.id), await status(other.id)]).toEqual(["submitted", "cancelled"]);
    // It can't be changed, leaders no longer pick it, and the office still can.
    expect((await admin.api("POST", "services", await svc())).status).toBe(409);
    expect((await admin.api("PATCH", `weeks/${weekId}`, { name: "No" })).status).toBe(409);
    expect((await admin.api("POST", `services/${o.service_id}/cancel`)).status).toBe(409);
    expect((await fel.api("GET", "overview")).weeks).toEqual([]);
    expect((await admin.api("GET", `overview?week=${weekId}`)).week).toMatchObject({ id: weekId, archived: true });
    // Nothing is charged for it afterwards.
    await query("UPDATE obligations SET due_at = now() - interval '1 minute' WHERE id = $1", [other.id]); await tx(closeDue);
    expect(await fees(other.id)).toEqual([]);
    await query("UPDATE obligations SET due_at = now() + interval '5 hours', closed_at = NULL WHERE id = $1", [other.id]);
    expect((await admin.api("POST", `weeks/${weekId}/restore`)).status).toBe(200);
    expect(await status(other.id)).toBe("expected");
  });
  it("only archives a week with fees, and frees its dates", async () => {
    const o = await ob(cell.id, "service");
    await expire(o.id); await tx(closeDue);
    expect((await fees(o.id)).length).toBe(1);
    expect((await admin.api("DELETE", `weeks/${weekId}`)).status).toBe(409);
    expect((await admin.api("POST", `weeks/${weekId}/archive`)).status).toBe(200);
    expect((await fees(o.id)).length).toBe(1);
    const [{ starts_on }] = await query("SELECT starts_on FROM weeks");
    expect((await admin.api("POST", "weeks", { name: "Week 1 again", startsOn: starts_on })).status).toBe(200);
    expect((await admin.api("POST", `weeks/${weekId}/restore`)).status).toBe(409);
  });
});

describe("one person leading several units", () => {
  it("is told which units sit inside another one they lead", async () => {
    const boss = { name: "Jerry Many", phone: "0240000990" };
    const top = await unit(admin.api, await root(), "Fellowship", "Many Fellowship", boss);
    await admin.api("POST", "units", { parentId: top.id, levelId: await level("Cell"), name: "Many Cell", leader: boss, text: false });
    const us = (await top.api("GET", "bundle")).units as { name: string; within: boolean; incomplete: number }[];
    expect(Object.fromEntries(us.map((u) => [u.name, u.within]))).toEqual({ "Many Fellowship": false, "Many Cell": true });
    expect(us.filter((u) => !u.within).reduce((n, u) => n + u.incomplete, 0)).toBe(1);
  });
});
