import { expect, test, type Browser, type Page } from "@playwright/test";
import { query } from "../src/server/db";
import { sendReminders } from "../src/server/jobs";
import { client, root, signIn, unit, user } from "../tests/helpers";
import { desk, phone, shot } from "./shot";

const errors: string[] = [];
/** A browser whose push service answers, so the whole path runs without calling a real one. */
async function open(b: Browser, o: object, token: string, permission = "default") {
  const c = await b.newContext(o);
  await c.addCookies([{ name: "docket_session", value: token, url: process.env.APP_URL! }]);
  await c.addInitScript(() => { if (!localStorage.getItem("docket-passkey-later")) localStorage.setItem("docket-passkey-later", String(Date.now() + 864e5)); });
  await c.addInitScript((first) => {
    let now = localStorage.getItem("test-permission") ?? first;
    Object.defineProperty(Notification, "permission", { get: () => now });
    Notification.requestPermission = async () => { now = "granted"; localStorage.setItem("test-permission", now); return "granted"; };
    const key = (n: number) => "B".repeat(n), id = Math.random().toString(36).slice(2);
    PushManager.prototype.getSubscription = async () => null;
    PushManager.prototype.subscribe = async () => ({ toJSON: () => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${id}`, keys: { p256dh: key(87), auth: key(22) } }) }) as unknown as PushSubscription;
  }, permission);
  const p = await c.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => { if (/Content Security Policy/i.test(m.text())) errors.push(m.text()); });
  return p;
}
const ready = (p: Page) => expect(p.getByRole("status", { name: "Loading" })).toHaveCount(0);

test("alerts, notices and the support pages", async ({ browser }) => {
  const admin = await user("Ada Admin", "0240000201", "Admin");
  await user("Kwame Help", "0240000203", "Support");
  const fel = await unit(admin.api, await root(), "Fellowship", "Test Fellowship", { name: "Kojo Antwi", phone: "0240000210" });
  const cell = await unit(fel.api, fel.id, "Cell", "Test Cell", { name: "Yaa Osei", phone: "0240000211" });
  const monday = new Date(Date.now() - ((new Date().getUTCDay() + 6) % 7) * 864e5).toISOString().slice(0, 10);
  const { id: week } = await admin.api("POST", "weeks", { name: "Week 1", startsOn: monday });
  await query("UPDATE week_meetings SET due_at = now() + interval '5 hours', reminders = ARRAY[now() - interval '1 minute']");
  await admin.api("PATCH", `weeks/${week}`, { publish: true });
  await query("UPDATE weeks SET published_at = now() - interval '1 hour'");
  // One person whose login was never used, and one text that failed.
  await admin.api("POST", "units", { parentId: fel.id, levelId: (await query("SELECT id FROM levels WHERE name='Cell'"))[0].id, name: "Grace Cell", leader: { name: "Nii Armah", phone: "0240000212" }, text: false });
  await query("INSERT INTO audit_log (actor, action, entity, detail) VALUES ('Docket', 'text.failed', 'text', $1)", [JSON.stringify({ kind: "login", to: "024 ••• 0212", why: "The number is not reachable" })]);

  // Asked once, in our words; then the phone rings for what is new.
  const leader = await open(browser, phone, cell.token);
  await leader.goto("/");
  await expect(leader.getByRole("heading", { name: "Get reminders on this phone" })).toBeVisible();
  await shot(leader, "ask");
  await leader.getByRole("button", { name: "Turn on" }).click();
  await expect(leader.locator("nav:visible").first()).toBeVisible();
  expect(await query("SELECT 1 FROM push_subscriptions")).toHaveLength(1);
  await leader.goto("/#/me");
  await expect(leader.getByText("Reminders on this phone")).toBeVisible();
  await shot(leader, "profile");
  await leader.goto("/#/");

  // A reminder arrives while the app is open: the banner shows, and leads to the report.
  await sendReminders();
  await leader.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  const banner = leader.getByRole("status").filter({ hasText: "Cell meeting is due" });
  await expect(banner).toBeVisible();
  await shot(leader, "banner");
  await leader.goto("/#/notices");
  await expect(leader.getByRole("heading", { name: "To do" })).toBeVisible();
  await expect(leader.getByRole("link", { name: "Start meeting report" })).toBeVisible();
  await shot(leader, "notices");
  await leader.getByRole("link", { name: "Start meeting report" }).click();
  await expect(leader).toHaveURL(/#\/report\//);

  // The service worker itself: it shows the alert with its buttons, and nothing when it is broken.
  const c = leader.context();
  await c.grantPermissions(["notifications"]);
  const cdp = await c.newCDPSession(leader);
  const reg = new Promise<string>((ok) => cdp.on("ServiceWorker.workerRegistrationUpdated", (e) => { if (e.registrations[0]) ok(e.registrations[0].registrationId); }));
  await cdp.send("ServiceWorker.enable");
  const registrationId = await reg;
  const sw = c.serviceWorkers()[0] ?? (await c.waitForEvent("serviceworker"));
  await sw.evaluate(() => { const s = self as unknown as { registration: ServiceWorkerRegistration; shown: unknown[]; clients: { matchAll: () => Promise<unknown[]> } }; s.shown = []; s.registration.showNotification = async (title, o) => void s.shown.push({ title, ...o }); s.clients.matchAll = async () => []; });
  await cdp.send("ServiceWorker.deliverPushMessage", { origin: process.env.APP_URL!, registrationId, data: JSON.stringify({ id: 1, tag: "rem:x", title: "Sunday service is due tonight", body: "Test Cell: send it before 11:59pm.", link: "report/x", act: "Open report", later: "10pm" }) });
  await expect.poll(() => sw.evaluate(() => (self as unknown as { shown: unknown[] }).shown)).toMatchObject([{ title: "Sunday service is due tonight", tag: "rem:x", badge: "/badge.png", actions: [{ action: "open", title: "Open report" }, { action: "later", title: "Remind me at 10pm" }] }]);

  // The office: the bell opens a list over the page.
  const [o] = await query("SELECT id FROM obligations WHERE unit_id = $1 LIMIT 1", [cell.id]);
  await query("UPDATE obligations SET due_at = now() - interval '1 hour', status = 'missed', closed_at = now() WHERE id = $1", [o.id]);
  await cell.api("POST", `reports/${o.id}/ask`);
  const office = await open(browser, desk, await signIn("0240000201", "password1", "0240000201"), "denied");
  await office.goto("/");
  await office.getByRole("link", { name: /^Notices, 1 new/ }).click();
  await expect(office.getByRole("region", { name: "Notices" })).toBeVisible();
  await expect(office.getByText("For support only")).toHaveCount(0);
  await shot(office, "panel");
  await office.keyboard.press("Escape");
  await expect(office.getByRole("region", { name: "Notices" })).toHaveCount(0);
  await office.goto("/#/support");
  await expect(office.getByRole("heading", { level: 1, name: "Support" })).toHaveCount(0);

  // Staff for one section: chosen when the account is made, and the whole app keeps to it.
  await office.goto("/#/accounts");
  await office.getByRole("button", { name: "Add person" }).click();
  const sheet = office.getByRole("dialog");
  await sheet.getByLabel("Name").fill("Joy Part");
  await sheet.getByLabel("Phone number").fill("0240000220");
  await sheet.getByLabel("Role").selectOption({ label: "Staff" });
  await expect(sheet.getByRole("button", { name: "Add person" })).toBeDisabled(); // nothing chosen yet
  await sheet.getByRole("checkbox", { name: "Test Fellowship" }).check();
  await shot(office, "add-staff");
  await sheet.getByRole("button", { name: "Add person" }).click();
  await expect(office.getByText("Password", { exact: true })).toBeVisible();
  await office.getByRole("button", { name: "Done" }).click();
  await expect(office.getByText("Only Test Fellowship")).toBeVisible();
  await shot(office, "accounts");
  await expect(office.getByText("joypart, 0240000220", { exact: false })).toBeVisible();
  await office.getByText("Joy Part").first().click();
  await sheet.getByLabel("Username").fill("joy.office");
  await shot(office, "edit-staff");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(office.getByText("joy.office, 0240000220", { exact: false })).toBeVisible();
  await query("UPDATE users SET must_change = false, password_hash = (SELECT password_hash FROM users WHERE phone = '0240000201') WHERE phone = '0240000220'");
  const joyToken = await signIn("0240000220", "password1", "0240000220");
  const joy = await open(browser, desk, joyToken, "denied"), joyPhone = await open(browser, phone, joyToken, "denied");
  for (const [p, size] of [[joy, "desk"], [joyPhone, "phone"]] as const) for (const path of ["", "units", "people", "weeks", "fees", "me"]) {
    await p.goto(`/#/${path}`);
    await expect(p.getByRole("heading", { level: 1 })).toBeVisible();
    await ready(p);
    await expect(p.getByText("PFCC 1")).toHaveCount(0);
    await shot(p, `part-${path || "home"}-${size}`);
  }
  for (const name of ["Settings", "Accounts", "History"]) await expect(joy.getByRole("link", { name })).toHaveCount(0);

  // Support, on a computer and on a phone.
  const token = await signIn("0240000203", "password1", "0240000203");
  const help = await open(browser, desk, token, "denied"), small = await open(browser, phone, token, "denied");
  for (const [p, size] of [[help, "desk"], [small, "phone"]] as const) for (const [path, title] of [["support", "Support"], ["users", "Users"], ["logs", "Logs"]]) {
    await p.goto(`/#/${path}`);
    await expect(p.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await ready(p);
    await shot(p, `${path}-${size}`);
  }
  await expect(help.getByRole("link", { name: "Offerings" })).toHaveCount(0);
  await expect(help.getByRole("link", { name: "Fees" })).toHaveCount(0);
  await help.getByRole("button", { name: "Problems" }).click();
  await expect(help.getByText("Could not send a text")).toBeVisible();
  await expect(help.getByText("Signed in")).toHaveCount(0);
  await shot(help, "problems");
  await help.goto("/#/users/never");
  await expect(help.getByText("Nii Armah")).toBeVisible();
  await expect(help.getByText("Yaa Osei")).toHaveCount(0);
  await help.getByRole("button", { name: "Send login" }).click();
  await expect(help.getByText("Login sent to Nii Armah")).toBeVisible();
  await help.goto("/#/overview"); await ready(help);
  await shot(help, "support-overview");

  // Signing out takes this phone off the list.
  await leader.goto("/#/me");
  await client(cell.token)("POST", "auth/logout");
  expect(await query("SELECT 1 FROM push_subscriptions")).toHaveLength(0);
  expect(errors).toEqual([]);
});
