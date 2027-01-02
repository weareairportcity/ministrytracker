import { expect, test, type Browser } from "@playwright/test";
import { query } from "../src/server/db";
import { tick } from "../src/server/jobs";
import { root, signIn, unit, user } from "../tests/helpers";
import { desk, phone, shot } from "./shot";

const errors: string[] = [];
async function open(b: Browser, o: object, token: string, asked = true) {
  const c = await b.newContext(o);
  if (asked) await c.addInitScript(() => { if (!localStorage.getItem("docket-passkey-later")) localStorage.setItem("docket-passkey-later", String(Date.now() + 864e5)); });
  await c.addCookies([{ name: "docket_session", value: token, url: process.env.APP_URL! }]);
  const p = await c.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => { if (/Content Security Policy/i.test(m.text())) errors.push(m.text()); });
  return p;
}

test("a missed report: fee, reopening, waiver, and the office screens", async ({ browser }) => {
  const admin = await user("Ada Admin", "0240000101", "Admin");
  await user("Pastor John", "0240000102", "Pastor");
  const fel = await unit(admin.api, await root(), "Fellowship", "Test Fellowship", { name: "Kojo Antwi", phone: "0240000110" });
  const cell = await unit(fel.api, fel.id, "Cell", "Test Cell", { name: "Yaa Osei", phone: "0240000111" });
  const monday = new Date(Date.now() - ((new Date().getUTCDay() + 6) % 7) * 864e5).toISOString().slice(0, 10);
  const { id: week } = await admin.api("POST", "weeks", { name: "Week 1", startsOn: monday });
  await query("UPDATE week_meetings SET due_at = now() + interval '1 hour', reminders = '{}'");
  await admin.api("PATCH", `weeks/${week}`, { publish: true });

  // The login existed in time, the app was up, and the clock passes the deadline. The real job runs.
  await query("UPDATE unit_accounts SET first_issued_at = now() - interval '3 days'");
  await query("INSERT INTO heartbeats SELECT generate_series(date_trunc('minute', now()) - interval '4 hours', now(), interval '1 minute') ON CONFLICT DO NOTHING");
  const [{ id: meeting }] = await query("UPDATE week_meetings SET due_at = now() - interval '1 minute' WHERE level_id = (SELECT id FROM levels WHERE name='Cell') RETURNING id");
  await query("UPDATE obligations SET due_at = now() - interval '1 minute' WHERE meeting_id = $1", [meeting]);
  await tick(async () => true);

  const leader = await open(browser, phone, cell.token);
  await leader.goto("/");
  await expect(leader.getByText("GHS 100").first()).toBeVisible();
  await shot(leader, "leader-home-fee");
  await leader.goto("/#/fees");
  await expect(leader.getByText("Cell meeting not submitted", { exact: false })).toBeVisible();
  await shot(leader, "leader-fees");
  const [{ id: missed }] = await query("SELECT id FROM obligations WHERE meeting_id=$1", [meeting]);
  await leader.goto(`/#/report/${missed}`);
  await leader.getByRole("button", { name: "Ask to reopen" }).click();
  await expect(leader.getByText("We asked the office.", { exact: false })).toBeVisible();
  await shot(leader, "leader-late");

  const office = await open(browser, desk, await signIn("0240000101", "password1", "0240000101"));
  await office.goto(`/#/event/${meeting}/`);
  await office.getByRole("checkbox").first().check();
  await shot(office, "admin-reopen");
  await office.getByRole("button", { name: "Reopen 1" }).click();
  await office.getByRole("dialog").getByRole("button", { name: "Reopen" }).click();
  await expect(office.getByText("Reopened", { exact: true }).first()).toBeVisible();
  await office.goto(`/#/fees/${cell.id}`);
  await expect(office.getByRole("heading", { name: "History" })).toBeVisible();
  await expect(office.getByRole("button", { name: "Waive" })).toHaveCount(0);
  await office.goto("/#/settings");
  await expect(office.getByText("Standard fee").first()).toBeVisible();
  await shot(office, "admin-settings");

  const pastor = await open(browser, phone, await signIn("0240000102", "password1", "0240000102"), false);
  await pastor.goto("/");
  await expect(pastor.getByRole("heading", { name: "Sign in with a passkey" })).toBeVisible();
  await shot(pastor, "pastor-ask-passkey");
  await pastor.getByRole("button", { name: "Not now" }).click();
  await pastor.goto("/#/me");
  await expect(pastor.getByText("None yet.", { exact: false })).toBeVisible();
  await shot(pastor, "pastor-profile");
  // A sign-in from a while ago: the password is asked for first.
  await query("UPDATE sessions SET created_at = now() - interval '1 hour'");
  await pastor.getByRole("button", { name: "Add", exact: true }).click();
  await pastor.getByRole("button", { name: "Add a passkey" }).click();
  await expect(pastor.getByLabel("Your password")).toBeVisible();
  await shot(pastor, "pastor-add-passkey");
  await pastor.goto("/");
  await expect(pastor.getByText("Reports in").first()).toBeVisible();
  await shot(pastor, "pastor-overview");
  // A service's totals wait for its second reminder. Before that they would only be zeros.
  const was = await query("SELECT id, starts_at, reminders FROM services");
  await query("UPDATE services SET starts_at = now() - interval '3 hours', reminders = ARRAY[now() - interval '2 hours', now() + interval '1 hour']");
  await pastor.reload();
  await expect(pastor.getByText("Reports in").first()).toBeVisible();
  await expect(pastor.getByText("First timers", { exact: true })).toHaveCount(0);
  await shot(pastor, "pastor-overview-before");
  await query("UPDATE services SET reminders = ARRAY[now() - interval '2 hours', now() - interval '1 minute']");
  await pastor.reload();
  await expect(pastor.getByText("First timers", { exact: true })).toBeVisible();
  await shot(pastor, "pastor-overview-after");
  for (const w of was) await query("UPDATE services SET starts_at=$2, reminders=$3 WHERE id=$1", [w.id, w.starts_at, w.reminders]);
  await pastor.goto(`/#/fees/${cell.id}`);
  await pastor.getByRole("button", { name: "Waive" }).click();
  await pastor.getByLabel("Reason").fill("First week");
  await pastor.getByRole("button", { name: "Waive fee" }).click();
  await expect(pastor.getByText("Waived", { exact: true })).toBeVisible();
  await shot(pastor, "pastor-waived");
  for (const [path, title] of [["settings", "Settings"], ["accounts", "Accounts"], ["reviews", "Reviews"], ["history", "History"], ["more", "More"]]) {
    await pastor.goto(`/#/${path}`);
    await expect(pastor.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(pastor.getByRole("status", { name: "Loading" })).toHaveCount(0);
    await shot(pastor, `pastor-${path}`);
  }

  // The leader sees it reopened, and the one fee is still the only one.
  await leader.goto("/"); await leader.reload();
  await expect(leader.getByText("Reopened", { exact: true })).toBeVisible();
  await shot(leader, "leader-reopened");
  expect((await query("SELECT count(*)::int n FROM ledger_entries WHERE kind='charge'"))[0].n).toBe(1);

  // The office makes a fellowship's reports optional: its leader is offered them, not asked.
  await pastor.goto("/#/settings");
  await expect(pastor.getByText("Nobody yet")).toBeVisible();
  await pastor.locator("section", { has: pastor.getByRole("heading", { name: "Optional reports" }) }).getByRole("button", { name: "Add" }).click();
  await pastor.getByLabel("Unit").selectOption({ value: fel.id });
  await shot(pastor, "pastor-optional-add");
  await pastor.getByRole("button", { name: "Make optional" }).click();
  await expect(pastor.getByText("Fellowship and all under it")).toBeVisible();
  await pastor.evaluate(() => window.scrollTo(0, 0)); // or the floating button half covers a pencil
  await shot(pastor, "pastor-settings-optional");
  await pastor.goto(`/#/unit/${cell.id}`);
  await expect(pastor.getByText("Because Test Fellowship's are.")).toBeVisible();
  const members = pastor.locator("section", { has: pastor.getByRole("heading", { name: /^Members/ }) });
  await expect(members.getByRole("link").first()).toBeVisible();
  await shot(pastor, "pastor-cell-members");
  await members.getByRole("link").first().click();
  await expect(pastor.getByText("Foundation school")).toBeVisible();
  await pastor.goto(`/#/unit/${fel.id}`);
  await expect(members.getByText("Test Cell", { exact: false }).first()).toBeVisible();
  await shot(pastor, "pastor-fellowship-members");
  const other = await open(browser, phone, fel.token);
  await other.goto("/");
  await expect(other.getByText("Your reports are optional. Send one if you want to.")).toBeVisible();
  await expect(other.getByText("Optional", { exact: true }).first()).toBeVisible();
  await shot(other, "leader-optional-home");
  await other.goto("/#/notices");
  await expect(other.getByText("Your reports are now optional")).toBeVisible();
  await shot(other, "leader-optional-notice");
  // Its leader can say who watched online: they are neither here nor absent.
  const names = ["Abena Owusu", "Daniel Tetteh", "Efua Sarpong"];
  for (const [i, name] of names.entries()) await admin.api("POST", "people", { unitId: cell.id, name, phone: `024000020${i}` });
  const [{ id: open1 }] = await query("SELECT id FROM obligations WHERE unit_id=$1 AND meeting_id IS NOT NULL", [fel.id]);
  await other.goto(`/#/report/${open1}`); await other.reload();
  await other.getByRole("button", { name: names[0], exact: true }).click();
  for (const n of names.slice(1)) await other.getByRole("button", { name: `${n} watched online` }).click();
  await expect(other.getByText("2 online, 1 will be absent")).toBeVisible();
  await shot(other, "leader-online-list");
  await other.getByRole("button", { name: "Continue" }).click();
  await expect(other.getByText("1 person at the meeting, 2 online, 1 absent.")).toBeVisible();
  await shot(other, "leader-online-check");
  await other.goto(`/#/report/${open1}`);
  await other.getByRole("button", { name: "Swipe" }).click();
  await other.getByRole("button", { name: "Go through again" }).click();
  await shot(other, "leader-online-swipe");
  const first = await other.getByTestId("card").locator("p").first().textContent();
  await other.getByRole("button", { name: "Online", exact: true }).click();
  await expect(other.getByText("3 left")).toBeVisible();
  await expect(other.getByTestId("card")).not.toContainText(first!);
  await other.getByRole("button", { name: "Undo" }).click();
  await expect(other.getByTestId("card")).toContainText(first!);
  await other.getByRole("button", { name: "List" }).click();
  await other.getByRole("button", { name: "Continue" }).click();
  await other.getByRole("link", { name: "Continue" }).click();
  await other.getByLabel("Offering (GHS)").fill("0");
  await other.getByLabel("Meeting photo").setInputFiles({ name: "m.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64") });
  await other.getByRole("button", { name: "Send report" }).click();
  await expect(other.getByRole("heading", { name: "Report sent" })).toBeVisible();
  await shot(other, "leader-online-sent");
  expect((await query("SELECT mark, count(*)::int n FROM attendance_marks WHERE obligation_id=$1 GROUP BY 1 ORDER BY 1", [open1]))).toEqual([{ mark: "absent", n: 1 }, { mark: "online", n: 2 }, { mark: "present", n: 1 }]);
  await pastor.goto(`/#/view/${open1}`);
  await expect(pastor.getByText("Not counted as present or absent")).toBeVisible();
  await shot(pastor, "pastor-online-report");
  await pastor.goto(`/#/overview/${fel.id}`);
  await expect(pastor.getByText("2 online").first()).toBeVisible();
  await shot(pastor, "pastor-online-overview");
  // Back to a report nobody sent, for what follows.
  for (const t of ["attendance_marks", "receipts"]) await query(`DELETE FROM ${t} WHERE obligation_id=$1`, [open1]);
  await query("UPDATE obligations SET version=0, status='expected', submitted_by=NULL, received_at=NULL, photo_expected=false, photo_key=NULL WHERE id=$1", [open1]);
  await query("UPDATE week_meetings SET due_at = now() - interval '1 minute' WHERE level_id = (SELECT id FROM levels WHERE name='Fellowship')");
  const [{ id: free }] = await query("UPDATE obligations SET due_at = now() - interval '1 minute' WHERE unit_id=$1 AND meeting_id IS NOT NULL RETURNING id", [fel.id]);
  await tick(async () => true);
  await other.goto(`/#/report/${free}/view`); await other.reload();
  await expect(other.getByText("This report was optional, so there is no fee.", { exact: false })).toBeVisible();
  await shot(other, "leader-optional-closed");
  await leader.reload();
  await expect(leader.getByText("Reopened", { exact: true })).toBeVisible();
  await shot(leader, "leader-optional-owes");
  await pastor.goto(`/#/unit/${fel.id}`);
  await shot(pastor, "pastor-unit-optional");
  await pastor.getByRole("button", { name: "Make needed" }).click();
  await shot(pastor, "pastor-make-needed");
  await pastor.getByRole("dialog").getByRole("button", { name: "Make needed" }).click();
  await expect(pastor.getByText("Reminders and fees apply.")).toBeVisible();
  expect((await query("SELECT count(*)::int n FROM ledger_entries WHERE kind='charge'"))[0].n).toBe(1);

  // A lost phone: resetting the login signs it out and takes the church's names and numbers off it.
  const kept = () => leader.evaluate(() => new Promise<boolean>((ok) => { const r = indexedDB.open("docket", 1); r.onsuccess = () => { const g = r.result.transaction("kv").objectStore("kv").get("bundle"); g.onsuccess = () => { r.result.close(); ok(g.result !== undefined); }; }; }));
  expect(await kept()).toBe(true);
  await admin.api("POST", `units/${cell.id}/login`, { text: false });
  await leader.reload();
  await expect(leader.getByRole("heading", { name: "Please sign in again" })).toBeVisible();
  expect(await kept()).toBe(false);
  await shot(leader, "leader-signed-out");
  await leader.getByRole("button", { name: "Sign in" }).click();
  await expect(leader.getByLabel("Password", { exact: true })).toBeVisible();

  // A new leader, with the old one kept as an assistant.
  await pastor.goto(`/#/unit/${cell.id}`);
  await pastor.getByRole("button", { name: "Change leader" }).click();
  const swap = pastor.getByRole("dialog");
  await expect(swap.getByRole("button", { name: /Abena Owusu/ })).toBeVisible();
  await shot(pastor, "pastor-pick-leader");
  await swap.getByRole("button", { name: "Someone not on the list" }).click();
  await swap.getByLabel("Name").fill("Abena Newlead");
  await swap.getByLabel("Phone number").fill("0240000119");
  await swap.getByRole("checkbox", { name: /^Keep .* as an assistant/ }).check();
  await shot(pastor, "pastor-change-leader");
  await swap.getByRole("button", { name: "Save" }).click();
  // First the new leader's login, then the old leader's own.
  await expect(pastor.getByRole("dialog", { name: "Login for Test Cell" })).toBeVisible();
  await pastor.getByRole("button", { name: "Done" }).click();
  await expect(pastor.getByRole("dialog", { name: "Login for Yaa Osei" })).toBeVisible();
  await shot(pastor, "pastor-old-leader-login");
  await pastor.getByRole("button", { name: "Done" }).click();
  await expect(pastor.getByText(/^Assistant, /)).toBeVisible();
  await expect(pastor.getByText("Abena Newlead").first()).toBeVisible();
  await expect(members.getByText("Abena Newlead")).toBeVisible(); // the list below keeps up
  await shot(pastor, "pastor-leader-changed");
  // An assistant picked from the members.
  await pastor.getByRole("button", { name: "Add assistant" }).click();
  await swap.getByRole("searchbox").fill("owusu");
  await swap.getByRole("button", { name: /Abena Owusu/ }).click();
  await shot(pastor, "pastor-picked-assistant");
  await swap.getByRole("button", { name: "Save" }).click();
  await expect(pastor.getByRole("dialog", { name: "Login for Abena Owusu" })).toBeVisible();
  await pastor.getByRole("button", { name: "Done" }).click();
  await pastor.getByRole("button", { name: "Edit Abena Owusu" }).click();
  await expect(swap.getByRole("button", { name: "New password" })).toBeVisible();
  await shot(pastor, "pastor-edit-assistant");
  await swap.getByLabel("Phone number").fill("0240000299");
  await swap.getByRole("button", { name: "Save number" }).click();
  await expect(pastor.getByText("Number changed")).toBeVisible();
  await expect(members.getByText(/0240000299/)).toBeVisible(); // their member record too
  await shot(pastor, "pastor-two-assistants");
  // A member starts a new cell, and moves to it.
  await pastor.goto("/#/people");
  await pastor.getByRole("link", { name: /Daniel Tetteh/ }).first().click();
  await expect(pastor.getByRole("link", { name: "Start a new cell" })).toBeVisible();
  await shot(pastor, "pastor-member-new-cell");
  await pastor.getByRole("link", { name: "Start a new cell" }).click();
  await swap.getByLabel("Cell name").fill("Second Cell");
  await expect(swap.getByText("Daniel moves from Test Cell to the new cell.")).toBeVisible();
  await shot(pastor, "pastor-new-cell-moves");
  await swap.getByRole("button", { name: "Create cell" }).click();
  await pastor.getByRole("button", { name: "Done" }).click();
  await pastor.getByRole("link", { name: /Second Cell/ }).click();
  await expect(members.getByText("Daniel Tetteh")).toBeVisible();
  await shot(pastor, "pastor-second-cell");
  // The leader of a cell starts another: they stay where they are and lead both.
  await pastor.goto("/#/people");
  await pastor.getByRole("link", { name: /Abena Newlead/ }).first().click();
  await pastor.getByRole("link", { name: "Start a new cell" }).click();
  await swap.getByLabel("Cell name").fill("Third Cell");
  await expect(swap.getByText("so they stay there and lead both")).toBeVisible();
  await shot(pastor, "pastor-new-cell-stays");
  await swap.getByRole("button", { name: "Create cell" }).click();
  await pastor.getByRole("button", { name: "Done" }).click();
  await pastor.goto(`/#/unit/${cell.id}`);
  await expect(members.getByText("Abena Newlead")).toBeVisible();
  expect(errors).toEqual([]);
});
